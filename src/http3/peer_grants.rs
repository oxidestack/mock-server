//! The client's flow-control grants from its QUIC transport parameters, as Netty reads them with
//! `QuicChannel.peerTransportParameters()` for `Http3StreamWriteStallHandler.holderBytes`. quinn keeps the decoded
//! parameters to itself, so the server's TLS sessions are wrapped: a session answers `handshake_data` with its
//! inner handshake data and the grants read from `transport_parameters` (whose fields are crate-private, so they are
//! written back out and the two varints read from the wire form).

use std::any::Any;
use std::sync::Arc;

use quinn::crypto::{self, ExportKeyingMaterialError, HeaderKey, KeyPair, Keys, PacketKey, UnsupportedVersion};
use quinn::{ConnectionId, Side};
use quinn::crypto::rustls::QuicServerConfig;
use quinn_proto::TransportError;
use quinn_proto::transport_parameters::TransportParameters;

use crate::server::client_hello_groups;
use crate::tls::PerGroup;

/// `initial_max_data` (RFC 9000 section 18.2).
const INITIAL_MAX_DATA: u64 = 0x04;
/// `initial_max_stream_data_bidi_local`: the credit the client grants each stream it opens, so each request stream.
const INITIAL_MAX_STREAM_DATA_BIDI_LOCAL: u64 = 0x05;

/// What the client granted: the connection's credit and each request stream's.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub(crate) struct Grants {
    pub(crate) initial_max_data: u64,
    pub(crate) initial_max_stream_data_bidi_local: u64,
}

/// The grants of `connection`'s client, `None` before its first flight was read (never, for an accepted connection).
pub(crate) fn of(connection: &quinn::Connection) -> Option<Grants> {
    connection.handshake_data()?.downcast::<Handshake>().ok()?.grants
}

/// The server's QUIC TLS configurations, one per key-exchange group ([`PerGroup`]), their sessions wrapped in
/// [`GrantsSession`].
pub(super) struct GrantsServerConfig(pub(super) PerGroup<Arc<QuicServerConfig>>);

impl crypto::ServerConfig for GrantsServerConfig {
    fn initial_keys(&self, version: u32, dst_cid: &ConnectionId) -> Result<Keys, UnsupportedVersion> {
        self.0.likeliest().initial_keys(version, dst_cid)
    }

    fn retry_tag(&self, version: u32, orig_dst_cid: &ConnectionId, packet: &[u8]) -> [u8; 16] {
        self.0.likeliest().retry_tag(version, orig_dst_cid, packet)
    }

    fn start_session(self: Arc<Self>, version: u32, params: &TransportParameters) -> Box<dyn crypto::Session> {
        let config = self.0.likeliest().clone();
        Box::new(GrantsSession {
            inner: config.clone().start_session(version, params),
            hello: Some(Hello { configs: self, config, version, params: *params, read: vec![0; RECORD_HEADER] }),
        })
    }
}

/// [`GrantsSession::handshake_data`]: the inner session's, and the client's grants.
pub(crate) struct Handshake {
    #[allow(dead_code)]
    pub(crate) inner: Box<dyn Any>,
    pub(crate) grants: Option<Grants>,
}

/// A session started for the likeliest key-exchange group; once the whole ClientHello is in, it is started again where
/// the client lists another group first.
struct GrantsSession {
    inner: Box<dyn crypto::Session>,
    /// `None` once the ClientHello went to `inner`.
    hello: Option<Hello>,
}

struct Hello {
    configs: Arc<GrantsServerConfig>,
    /// What `inner` was started from.
    config: Arc<QuicServerConfig>,
    version: u32,
    params: TransportParameters,
    /// The ClientHello read so far, behind the space of a TLS record's header (QUIC has none), as
    /// [`client_hello_groups`] reads it.
    read: Vec<u8>,
}

const RECORD_HEADER: usize = 5;
const CLIENT_HELLO: u8 = 1;
/// A longer ClientHello is left to rustls, which refuses it.
const MAX_CLIENT_HELLO: usize = 0xffff;

impl Hello {
    /// Whether `inner` can read what there is: a whole ClientHello, or what rustls refuses anyway.
    fn complete(&self) -> bool {
        match self.read[RECORD_HEADER..] {
            [CLIENT_HELLO, a, b, c, ref body @ ..] => {
                let length = usize::from(a) << 16 | usize::from(b) << 8 | usize::from(c);
                body.len() >= length || length > MAX_CLIENT_HELLO
            }
            [] | [CLIENT_HELLO, ..] => false,
            _ => true,
        }
    }
}

impl GrantsSession {
    fn grants(&self) -> Option<Grants> {
        let params = self.inner.transport_parameters().ok()??;
        let mut wire = Vec::new();
        params.write(&mut wire);
        Some(decode(&wire))
    }
}

/// The two grants of a transport parameters' wire form (`id`, `length`, value, each id and the values varints); one
/// left out is 0, its default.
fn decode(wire: &[u8]) -> Grants {
    let mut grants = Grants::default();
    let mut at = 0;
    while let Some((id, next)) = varint(wire, at) {
        let Some((length, next)) = varint(wire, next) else { break };
        let end = next + length as usize;
        let Some(value) = wire.get(next..end) else { break };
        let read = || varint(value, 0).map(|(v, _)| v).unwrap_or(0);
        match id {
            INITIAL_MAX_DATA => grants.initial_max_data = read(),
            INITIAL_MAX_STREAM_DATA_BIDI_LOCAL => grants.initial_max_stream_data_bidi_local = read(),
            _ => {}
        }
        at = end;
    }
    grants
}

fn varint(buf: &[u8], at: usize) -> Option<(u64, usize)> {
    let first = *buf.get(at)?;
    let size = 1usize << (first >> 6);
    let bytes = buf.get(at..at + size)?;
    let value = bytes[1..].iter().fold(u64::from(first & 0x3f), |v, b| (v << 8) | u64::from(*b));
    Some((value, at + size))
}

impl crypto::Session for GrantsSession {
    fn initial_keys(&self, dst_cid: &ConnectionId, side: Side) -> Keys {
        self.inner.initial_keys(dst_cid, side)
    }

    fn handshake_data(&self) -> Option<Box<dyn Any>> {
        let inner = self.inner.handshake_data()?;
        Some(Box::new(Handshake { inner, grants: self.grants() }))
    }

    fn peer_identity(&self) -> Option<Box<dyn Any>> {
        self.inner.peer_identity()
    }

    fn early_crypto(&self) -> Option<(Box<dyn HeaderKey>, Box<dyn PacketKey>)> {
        self.inner.early_crypto()
    }

    fn early_data_accepted(&self) -> Option<bool> {
        self.inner.early_data_accepted()
    }

    fn is_handshaking(&self) -> bool {
        self.inner.is_handshaking()
    }

    fn read_handshake(&mut self, buf: &[u8]) -> Result<bool, TransportError> {
        let Some(hello) = &mut self.hello else { return self.inner.read_handshake(buf) };
        hello.read.extend_from_slice(buf);
        if !hello.complete() {
            return Ok(false);
        }
        let config = hello.configs.0.for_groups(client_hello_groups(&hello.read));
        if !Arc::ptr_eq(config, &hello.config) {
            self.inner = crypto::ServerConfig::start_session(config.clone(), hello.version, &hello.params);
        }
        let read = self.inner.read_handshake(&hello.read[RECORD_HEADER..]);
        self.hello = None;
        read
    }

    fn transport_parameters(&self) -> Result<Option<TransportParameters>, TransportError> {
        self.inner.transport_parameters()
    }

    fn write_handshake(&mut self, buf: &mut Vec<u8>) -> Option<Keys> {
        self.inner.write_handshake(buf)
    }

    fn next_1rtt_keys(&mut self) -> Option<KeyPair<Box<dyn PacketKey>>> {
        self.inner.next_1rtt_keys()
    }

    fn is_valid_retry(&self, orig_dst_cid: &ConnectionId, header: &[u8], payload: &[u8]) -> bool {
        self.inner.is_valid_retry(orig_dst_cid, header, payload)
    }

    fn export_keying_material(&self, output: &mut [u8], label: &[u8], context: &[u8]) -> Result<(), ExportKeyingMaterialError> {
        self.inner.export_keying_material(output, label, context)
    }
}
