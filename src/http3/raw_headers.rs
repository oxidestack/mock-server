//! What sits between quinn and h3 on the streams a client opens, reading their frames before h3 does.
//!
//! Field section limits: `Http3Server` advertises `maxHeaderSize` as `SETTINGS_MAX_FIELD_SECTION_SIZE`,
//! and Netty's `Http3FrameCodec` closes the whole connection with `H3_EXCESSIVE_LOAD` for a HEADERS frame longer than
//! that (before reading it), as `Http3HeadersSink` does for a field section whose size as RFC 9114 section 4.2.2
//! counts it (each field's name and value plus 32 bytes, pseudo-headers included) is over it; trailers alike. h3 alone
//! would answer `431` inside `ResolvedRequest::resolve`, before the caller sees anything. So every HEADERS frame is
//! checked here first; one over the limit is noted in [`Refusals`] under the stream's id and its request is not handed
//! on (h3 sees a stand-in request, [`REFUSED_SECTION`], or the end of the stream after its DATA), for `http3.rs` to
//! end the stream and close the connection as Netty does.
//!
//! The raw pseudo-headers of a CONNECT-UDP request. `Http3ConnectUdpHandler` reads Netty's `Http3Headers` as sent: it
//! compares `:protocol` with `connect-udp` case-insensitively and splits `:authority` itself (`parseAuthority`). The
//! `h3` crate parses `:protocol` into `h3::ext::Protocol`, which knows only lower-case `connect-udp`, and `:authority`
//! into `http::uri::Authority`, and resets the stream with `H3_MESSAGE_ERROR` on anything else. So in an extended
//! CONNECT whose `:protocol` is `connect-udp` in any case, the protocol is lower-cased, and an `:authority` h3 would
//! reject is swapped for [`PLACEHOLDER_AUTHORITY`] while the raw value waits in [`RawAuthorities`] under the stream's
//! id for `connect_udp`.
//!
//! What Netty hands on and h3 would not. Netty reads `:protocol` for CONNECT-UDP alone, so any other is taken out of
//! the section. It accepts `host` fields that agree with each other and with `:authority`, case aside, and hands all of
//! them on, where h3 takes one, spelled as `:authority` is; and it takes a field section of any length up to
//! `maxHeaderSize`, where h3 closes the connection for one over 1 MiB. Such fields are taken out of the section before
//! h3 reads it and wait in [`Asides`] under the stream's id, for `http3.rs` to put back into the request.
//!
//! Netty's codec ends a request it refuses with a FIN, h3 with a reset, so a pseudo-header or `host` field Netty
//! refuses is reported here, h3 handed a request `http3.rs` never serves.
//!
//! Frames of unknown types, on request streams and the control stream, are dropped here: Netty skips any number of
//! them, where h3 closes the connection with `H3_EXCESSIVE_LOAD` past 4096 or 16 MiB a second.
//!
//! The other frames h3 takes otherwise than Netty ([`frame_rules`]): the control stream's are checked and answered
//! here, a request stream's misplaced ones end it as Netty ends it, and one the stream's end cuts short is no error.
//!
//! A field section that refers to a QPACK dynamic table passes untouched.

use std::collections::HashMap;
use std::sync::atomic::{AtomicU8, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::task::{Context, Poll, ready};

use bytes::{Buf, Bytes, BytesMut};
use h3::quic::{self, ConnectionErrorIncoming, StreamErrorIncoming, StreamId};

use super::frame_rules::{self, Control, FRAME_UNEXPECTED, Untaken, Violation};
use super::push_promise::{self, Push};
use crate::write_stall::{Http3Bidi, Http3Send, Http3Stalls};

/// Raw `:authority` values swapped out of CONNECT-UDP requests, by QUIC stream id.
pub(super) type RawAuthorities = Arc<Notes<String>>;

/// What the reading of a connection's streams leaves for their requests, by QUIC stream id. Nearly every request has
/// nothing noted, and takes no lock to learn it.
pub(super) struct Notes<T> {
    held: AtomicUsize,
    map: Mutex<HashMap<u64, T>>,
}

impl<T> Default for Notes<T> {
    fn default() -> Self {
        Notes { held: AtomicUsize::new(0), map: Mutex::default() }
    }
}

impl<T> Notes<T> {
    fn insert(&self, id: u64, note: T) {
        let mut map = self.map.lock().unwrap();
        map.insert(id, note);
        self.held.store(map.len(), Ordering::Release);
    }

    /// The stream's note, if any. One is inserted by the stream's own reading, which its request's task has seen the
    /// outcome of, so a count of none cannot hide it.
    pub(super) fn take(&self, id: u64) -> Option<T> {
        if self.held.load(Ordering::Acquire) == 0 {
            return None;
        }
        let mut map = self.map.lock().unwrap();
        let note = map.remove(&id);
        self.held.store(map.len(), Ordering::Release);
        note
    }
}

/// The fields taken out of a request's header section, by QUIC stream id.
pub(super) type Asides = Arc<Notes<Aside>>;

/// What [`adapt`] took out of a header section, for the request h3 resolves.
#[derive(Debug, Default, PartialEq)]
pub(super) struct Aside {
    /// Fields to append to the request's, in the order they were sent.
    pub(super) fields: Vec<FieldLine>,
    /// The request's own pseudo-headers, where h3 was handed stand-ins for ones it cannot take.
    pub(super) head: Option<Head>,
    /// No `:authority` was sent: the authority h3 gives the request is its first `host` field, which is among the
    /// request's fields already.
    pub(super) host_only: bool,
    /// The `Http3HeadersValidationException` Netty refuses the section with: nothing is served.
    pub(super) refused: Option<String>,
}

/// The pseudo-headers of a request as sent.
#[derive(Debug, Clone, PartialEq)]
pub(super) struct Head {
    pub(super) method: Box<[u8]>,
    pub(super) path: Box<[u8]>,
    pub(super) authority: Option<Box<[u8]>>,
}

/// Field sections refused for their size, by QUIC stream id.
pub(super) type Refusals = Arc<Notes<Refusal>>;

/// A request stream the server does not take as h3 read it.
#[derive(Debug)]
pub(super) enum Refusal {
    /// A header or trailer section larger than `maxHeaderSize`.
    Section { trailers: bool, reason: String },
    /// A frame or trailer section Netty's codec refuses.
    Fault(Fault),
    /// The stream ended before a whole HEADERS frame: Netty leaves it open.
    Unfinished,
    /// The stream ended inside a DATA frame: what arrived of it is the body.
    Cut,
}

/// What the handler logs, then the FIN that ends the stream.
#[derive(Debug)]
pub(super) struct Fault {
    /// One entry each, in the order the codec came to them.
    pub(super) reasons: Vec<String>,
    /// The connection is closed too, with this code and reason.
    pub(super) close: Option<(u32, String)>,
    /// The request had arrived whole, and is handled without an answer.
    pub(super) serve: bool,
}

/// What the codec has read past without giving the stream up, as nearly no stream has.
#[derive(Default)]
struct Past {
    /// What the handler is to log of a request stream.
    reasons: Vec<String>,
    /// One of them closed the connection.
    closed: bool,
    /// The decoder still holds this frame, by its type and length: what comes next is its payload.
    held: Option<(u64, u64)>,
    /// On the control stream, nothing more has arrived since the decoder failed.
    waiting: bool,
    /// The decoder failed a second time, as the stream's end was read: the request is not handed on.
    unserved: bool,
}

/// What h3 sees in place of an `:authority` it would reject.
const PLACEHOLDER_AUTHORITY: &str = "raw-authority.invalid:1";

/// What h3 sees in place of a refused header section: `GET https://refused.invalid/` (static-table lines, then
/// `:authority` by name reference), which h3 resolves as a request and `http3.rs` never serves.
const REFUSED_SECTION: &[u8] = b"\x00\x00\xd1\xd7\xc1\x50\x0frefused.invalid";

/// `Http3FrameValidationUtils.frameTypeUnexpected`.
const UNEXPECTED: &str = "Frame type unexpected";

/// The HEADERS frame type.
const HEADERS: u64 = 0x01;

/// The type of a control stream (RFC 9114 section 6.2.1).
const CONTROL_STREAM: u64 = 0x00;

/// A control frame longer than this is h3's to read.
const MAX_CONTROL_FRAME: u64 = 4096;

/// The longest HEADERS frame h3 takes (`MAX_ENCODED_FIELD_FRAME`).
const H3_MAX_FIELD_FRAME: u64 = 1024 * 1024;

/// Entries for one request stream's frames read past, before the stream is given up.
const MAX_PAST_REASONS: usize = 16;

/// Reads of dropped frames in one poll before the task yields.
const READS_PER_POLL: u32 = 32;

/// The pseudo-headers Netty knows; `:status` means nothing in a request and is not handed on.
const PSEUDO_HEADERS: [&[u8]; 6] = [b":method", b":scheme", b":authority", b":path", b":protocol", b":status"];
const METHOD: u8 = 1;
const SCHEME: u8 = 1 << 1;
const AUTHORITY: u8 = 1 << 2;
const PATH: u8 = 1 << 3;
const PROTOCOL: u8 = 1 << 4;

/// An RFC 9110 `tchar`.
fn token_byte(b: u8) -> bool {
    b.is_ascii_alphanumeric() || b"!#$%&'*+-.^_`|~".contains(&b)
}

/// The first byte `HttpHeaderValidationUtil` refuses in a field value: a control other than a tab, DEL, or a space or
/// tab that leads it. Anything past ASCII passes, as does trailing whitespace.
fn prohibited(value: &[u8]) -> Option<(u8, usize)> {
    let at = match value.first() {
        Some(b' ' | b'\t') => Some(0),
        _ => value.iter().position(|&b| (b < 0x20 && b != b'\t') || b == 0x7f),
    }?;
    Some((value[at], at))
}

/// What `DefaultHttp3Headers` refuses a field for, its name first.
fn invalid_field(name: &[u8], value: &[u8]) -> Option<String> {
    let text = crate::request::header_text;
    if name.is_empty() {
        return Some("empty headers are not allowed []".into());
    }
    if name[0] != b':' {
        if name.iter().any(u8::is_ascii_uppercase) {
            return Some(format!("invalid header name [{}]", text(name)));
        }
        if !name.iter().all(|&b| token_byte(b)) {
            return Some(format!("Invalid header name '{}'.", text(name)));
        }
    }
    let (byte, at) = prohibited(value)?;
    Some(format!("Value of header '{}' contains prohibited character 0x{byte:02X} at index {at}.", text(name)))
}

/// What `Http3HeadersSink` and the codec refuse a header section for, in the order the fields are read.
pub(super) fn refusal(fields: &[(&[u8], &[u8])]) -> Option<String> {
    let (mut seen, mut regular, mut authority, mut host, mut method) = (0u8, false, None::<&[u8]>, None::<&[u8]>, None::<&[u8]>);
    for &(name, value) in fields {
        if name.first() == Some(&b':') {
            let name_text = String::from_utf8_lossy(name);
            if regular {
                return Some(format!("Pseudo-header field '{name_text}' found after regular header."));
            }
            let Some(bit) = PSEUDO_HEADERS.iter().position(|p| *p == name).map(|i| 1u8 << i) else {
                return Some(format!("Invalid HTTP/3 pseudo-header '{name_text}' encountered."));
            };
            if seen & bit != 0 {
                return Some(format!("Pseudo-header field '{name_text}' exists already."));
            }
            seen |= bit;
            match bit {
                METHOD => method = Some(value),
                AUTHORITY => authority = Some(value),
                _ => {}
            }
        } else {
            regular = true;
            match name {
                b"connection" | b"keep-alive" | b"proxy-connection" | b"transfer-encoding" | b"upgrade" => {
                    return Some(format!("Illegal connection-specific header '{}' encountered.", String::from_utf8_lossy(name)));
                }
                b"te" if value != b"trailers" => return Some(format!("te header field included with invalid value: {}", crate::request::header_text(value))),
                b"host" => {
                    if host.is_some_and(|first| !first.eq_ignore_ascii_case(value)) {
                        return Some("Conflicting 'host' header fields.".into());
                    }
                    host = Some(value);
                }
                _ => {}
            }
        }
        if let Some(message) = invalid_field(name, value) {
            return Some(message);
        }
    }
    if let (Some(authority), Some(host)) = (authority, host)
        && !authority.eq_ignore_ascii_case(host)
    {
        return Some("Conflicting ':authority' pseudo-header and 'host' header field.".into());
    }
    let connect = method.is_some_and(|m| m.eq_ignore_ascii_case(b"CONNECT"));
    let complete = if !connect {
        seen & (METHOD | SCHEME | PATH) == METHOD | SCHEME | PATH && (authority.is_some() || host.is_some())
    } else if seen & PROTOCOL != 0 {
        if seen & (SCHEME | AUTHORITY | PATH) != SCHEME | AUTHORITY | PATH {
            return Some("Not all mandatory pseudo-headers included for Extended CONNECT.".into());
        }
        true
    } else {
        authority.is_some() && seen & (SCHEME | PATH) == 0
    };
    if !complete {
        return Some("Not all mandatory pseudo-headers included.".into());
    }
    content_length(fields).err()
}

/// `HttpUtil.normalizeAndGetContentLength`: the one number the `content-length` fields give, each value split at
/// commas; `None` without the field.
fn content_length(fields: &[(&[u8], &[u8])]) -> Result<Option<u64>, String> {
    let text = crate::request::header_text;
    let mut values = fields.iter().filter(|(n, _)| *n == b"content-length").flat_map(|(_, v)| v.split(|&b| b == b',')).map(<[u8]>::trim_ascii);
    let Some(first) = values.next() else { return Ok(None) };
    if let Some(other) = values.find(|v| *v != first) {
        return Err(format!("Multiple Content-Length values found: [{}, {}]", text(first), text(other)));
    }
    let digits = !first.is_empty() && first.iter().all(u8::is_ascii_digit);
    let number = digits.then(|| std::str::from_utf8(first).ok()?.parse::<i64>().ok()).flatten();
    match number {
        Some(n) => Ok(Some(n as u64)),
        None => Err(format!("Content-Length value is not a number: {}", text(first))),
    }
}

/// Whether h3 takes a request pseudo-header's value and hands it on as sent; any other goes round it ([`Head`]).
fn plain_pseudo(name: &[u8], value: &[u8]) -> bool {
    match name {
        b":method" => !value.is_empty() && value.iter().all(|&b| token_byte(b)),
        b":scheme" => value == b"https" || value == b"http",
        b":authority" if plain_host(value) => true,
        b":authority" => {
            !value.is_empty() && value.iter().all(|&b| b.is_ascii_alphanumeric() || b".-_[]:".contains(&b)) && http::uri::Authority::try_from(value).is_ok()
        }
        b":path" => value.first() == Some(&b'/') && value.iter().all(|&b| b.is_ascii_graphic() && !b"\"#<>\\^`{|}".contains(&b)),
        _ => true,
    }
}

/// A name and maybe a port, as nearly every `:authority` is: one `http` takes, known without parsing it.
fn plain_host(authority: &[u8]) -> bool {
    let (host, port) = match authority.iter().position(|&b| b == b':') {
        Some(at) => (&authority[..at], &authority[at + 1..]),
        None => (authority, &b"0"[..]),
    };
    !host.is_empty() && host.iter().all(|&b| b.is_ascii_alphanumeric() || b == b'.' || b == b'-') && (1..=5).contains(&port.len()) && port.iter().all(u8::is_ascii_digit)
}

/// A frame type neither h3 nor Netty has a reading for (RFC 9114 section 7.2), the reserved HTTP/2 types aside.
/// WebTransport's 0x41 is one: h3 reads it, Netty does not.
fn unknown_frame(kind: u64) -> bool {
    !matches!(kind, 0x0..=0x9 | 0xd)
}

/// What every request stream of a connection checks its field sections against, and where it notes what it finds.
pub(super) struct Sections {
    /// `maxHeaderSize`.
    pub(super) limit: u64,
    /// `None` with CONNECT-UDP disabled: nothing is rewritten.
    pub(super) raw: Option<RawAuthorities>,
    pub(super) refusals: Refusals,
    pub(super) asides: Asides,
    pub(super) link: Arc<Link>,
}

/// The connection itself, for what its unidirectional streams end it over.
pub(super) struct Link {
    pub(super) quic: quinn::Connection,
    pub(super) state: Arc<crate::state::State>,
    /// The critical streams the client has opened, one bit for each type.
    opened: AtomicU8,
}

impl Link {
    pub(super) fn new(quic: quinn::Connection, state: Arc<crate::state::State>) -> Arc<Link> {
        Arc::new(Link { quic, state, opened: AtomicU8::new(0) })
    }

    /// The client's address as the handlers name it: none once the connection is gone, as a channel of Netty's then
    /// has no parent to ask.
    fn peer(&self) -> crate::recorded::Arg {
        if self.quic.close_reason().is_some() {
            return crate::recorded::Arg::from(String::new());
        }
        let remote = self.quic.remote_address();
        crate::http1::socket_address_arg(std::net::SocketAddr::new(remote.ip().to_canonical(), remote.port()))
    }

    /// `Http3ExceptionHandler` for an exception out of the codec on a unidirectional stream.
    fn decoder_fault(&self, reason: String) {
        let entry = crate::recorded::LogEntry::at(crate::recorded::Level::Warn, "SSL or decoder fault on stream of HTTP/3 connection from:{}:{}:{}");
        let class = "shaded_package.io.netty.handler.codec.DecoderException".to_string();
        crate::log::warn_event(&self.state, entry.args([self.peer(), crate::recorded::Arg::from(class), crate::recorded::Arg::from(reason)]));
    }

    fn close(&self, violation: Violation) {
        if let Some(name) = violation.logged {
            let entry = crate::recorded::LogEntry::at(crate::recorded::Level::Warn, "closing HTTP/3 connection from:{}for connection error:{}");
            crate::log::warn_event(&self.state, entry.args([self.peer(), crate::recorded::Arg::from(name.to_string())]));
        }
        self.quic.close(quinn::VarInt::from_u32(violation.code), violation.reason.as_bytes());
    }
}

/// `h3_quinn::Connection` whose client-opened streams pass through [`Peeked`], their send sides watched for write stalls
/// (`write_stall::Http3Bidi`).
pub(super) struct Connection {
    inner: h3_quinn::Connection,
    sections: Arc<Sections>,
    state: Arc<crate::state::State>,
    stalls: Http3Stalls,
}

impl Connection {
    pub(super) fn new(connection: quinn::Connection, sections: Arc<Sections>, state: Arc<crate::state::State>) -> Self {
        // `Http3StreamWriteStallHandler` reads the grants from `peerTransportParameters()`
        let grants = super::peer_grants::of(&connection);
        let holder_bytes = grants.map_or(0, |g| crate::write_stall::http3_holder_bytes(g.initial_max_data, g.initial_max_stream_data_bidi_local));
        Connection { inner: h3_quinn::Connection::new(connection), sections, state, stalls: Http3Stalls::new(holder_bytes) }
    }
}

impl quic::Connection<Bytes> for Connection {
    type RecvStream = Peeked<h3_quinn::RecvStream>;
    type OpenStreams = Opener;

    fn poll_accept_recv(&mut self, cx: &mut Context<'_>) -> Poll<Result<Self::RecvStream, ConnectionErrorIncoming>> {
        let stream = ready!(quic::Connection::<Bytes>::poll_accept_recv(&mut self.inner, cx))?;
        let frames = Frames::new(self.sections.clone(), quic::RecvStream::recv_id(&stream), Role::UniUnread);
        Poll::Ready(Ok(Peeked { inner: stream, frames: Some(frames) }))
    }

    fn poll_accept_bidi(&mut self, cx: &mut Context<'_>) -> Poll<Result<Self::BidiStream, ConnectionErrorIncoming>> {
        let stream = ready!(quic::Connection::<Bytes>::poll_accept_bidi(&mut self.inner, cx))?;
        let frames = Frames::new(self.sections.clone(), quic::RecvStream::recv_id(&stream), Role::Request);
        let (state, stalls) = (&self.state, &self.stalls);
        Poll::Ready(Ok(Peeked { inner: Http3Bidi::new(stream, |id| stalls.stream(state, id)), frames: Some(frames) }))
    }

    fn opener(&self) -> Self::OpenStreams {
        Opener(quic::Connection::<Bytes>::opener(&self.inner))
    }
}

impl quic::OpenStreams<Bytes> for Connection {
    type BidiStream = Peeked<Http3Bidi>;
    type SendStream = h3_quinn::SendStream<Bytes>;

    fn poll_open_bidi(&mut self, cx: &mut Context<'_>) -> Poll<Result<Self::BidiStream, StreamErrorIncoming>> {
        let stream = ready!(quic::OpenStreams::<Bytes>::poll_open_bidi(&mut self.inner, cx))?;
        Poll::Ready(Ok(Peeked { inner: Http3Bidi::new(stream, |_| None), frames: None }))
    }

    fn poll_open_send(&mut self, cx: &mut Context<'_>) -> Poll<Result<Self::SendStream, StreamErrorIncoming>> {
        quic::OpenStreams::<Bytes>::poll_open_send(&mut self.inner, cx)
    }

    fn close(&mut self, code: h3::error::Code, reason: &[u8]) {
        quic::OpenStreams::<Bytes>::close(&mut self.inner, code, reason)
    }
}

/// The connection's stream opener; streams it opens are never read here.
pub(super) struct Opener(h3_quinn::OpenStreams);

impl quic::OpenStreams<Bytes> for Opener {
    type BidiStream = Peeked<Http3Bidi>;
    type SendStream = h3_quinn::SendStream<Bytes>;

    fn poll_open_bidi(&mut self, cx: &mut Context<'_>) -> Poll<Result<Self::BidiStream, StreamErrorIncoming>> {
        let stream = ready!(quic::OpenStreams::<Bytes>::poll_open_bidi(&mut self.0, cx))?;
        Poll::Ready(Ok(Peeked { inner: Http3Bidi::new(stream, |_| None), frames: None }))
    }

    fn poll_open_send(&mut self, cx: &mut Context<'_>) -> Poll<Result<Self::SendStream, StreamErrorIncoming>> {
        quic::OpenStreams::<Bytes>::poll_open_send(&mut self.0, cx)
    }

    fn close(&mut self, code: h3::error::Code, reason: &[u8]) {
        quic::OpenStreams::<Bytes>::close(&mut self.0, code, reason)
    }
}

/// A stream whose frames are read here before h3 sees them; `frames` is `None` on a stream the server opened.
pub(super) struct Peeked<S> {
    inner: S,
    frames: Option<Frames>,
}

/// What a stream the client opened is, as its frames are read.
#[derive(Clone, Copy, PartialEq)]
enum Role {
    Request,
    /// A unidirectional stream whose type has not arrived yet.
    UniUnread,
    Control,
}

/// A client's stream's frames as they pass: a request's HEADERS frames are collected whole and checked (the first maybe
/// rewritten), frames of unknown types are dropped, any other frame passes through as it arrives.
struct Frames {
    sections: Arc<Sections>,
    role: Role,
    /// What is left of the unknown frame being dropped (its header included).
    skip: u64,
    /// [`Sections::asides`] holds an entry of this stream, which goes with the stream.
    aside: bool,
    /// The stream's id, read once: h3-quinn's stream has none to give while a read is in progress.
    id: StreamId,
    /// Bytes read from the stream and not yet handed on.
    buf: BytesMut,
    /// What is left of the frame passing through (its header included).
    pass: u64,
    /// The request's header section has been handed on: a later HEADERS frame is its trailers.
    headers_seen: bool,
    /// The stream has ended.
    ended: bool,
    /// The stream was refused: nothing more is handed on.
    refused: bool,
    /// The client's control stream, and what it has said.
    control: Option<Control>,
    past: Option<Box<Past>>,
}

/// Why [`Frames::next`] has nothing to hand on.
enum Stop {
    /// More must be read first.
    Read,
    /// The stream ended inside a DATA frame.
    Cut,
    /// The stream ended before a whole HEADERS frame.
    Unfinished,
    Fault(Fault),
    /// The connection ends.
    Close(Violation),
}

impl Frames {
    fn new(sections: Arc<Sections>, id: StreamId, role: Role) -> Self {
        Frames { sections, role, skip: 0, aside: false, id, buf: BytesMut::new(), pass: 0, headers_seen: false, ended: false, refused: false, control: None, past: None }
    }

    /// The next bytes to hand h3 (`None`: the end of the stream), or why there are none.
    fn next(&mut self) -> Result<Option<Bytes>, Stop> {
        let id = self.id;
        loop {
            if self.refused {
                return Ok(None);
            }
            if self.skip > 0 && !self.buf.is_empty() {
                let n = self.buf.len().min(usize::try_from(self.skip).unwrap_or(usize::MAX));
                self.skip -= n as u64;
                self.buf.advance(n);
                continue;
            }
            if self.pass > 0 && !self.buf.is_empty() {
                let n = self.buf.len().min(usize::try_from(self.pass).unwrap_or(usize::MAX));
                self.pass -= n as u64;
                return Ok(Some(self.buf.split_to(n).freeze()));
            }
            if let Some(past) = &self.past {
                // the connection is closed by now: a client that sends such frames on and on is not listened to
                if past.reasons.len() >= MAX_PAST_REASONS {
                    return Err(Stop::Fault(self.fault(None)));
                }
                if past.waiting {
                    return Err(Stop::Read);
                }
            }
            if self.buf.is_empty() {
                return match self.role {
                    _ if !self.ended => Err(Stop::Read),
                    Role::Request if self.faulted() => Err(Stop::Fault(self.fault(None))),
                    Role::Request if !self.headers_seen => Err(Stop::Unfinished),
                    Role::Request if self.pass > 0 => Err(Stop::Cut),
                    Role::Control if self.control.is_some() => Err(Stop::Close(Violation { code: 0x104, reason: "Critical stream closed.".into(), logged: None })),
                    _ => Ok(None),
                };
            }
            if self.role == Role::UniUnread {
                let Some((kind, at)) = varint(&self.buf, 0) else {
                    return if self.ended { Ok(Some(self.buf.split().freeze())) } else { Err(Stop::Read) };
                };
                if let Some(reason) = self.refused_uni(kind) {
                    return Err(Stop::Close(Violation { code: 0x103, reason: reason.into(), logged: None }));
                }
                // any other stream (QPACK's, unknown ones) is not made of frames: it passes whole
                self.control = (kind == CONTROL_STREAM).then(Control::default);
                (self.role, self.pass) = (Role::Control, if kind == CONTROL_STREAM { at as u64 } else { u64::MAX });
                continue;
            }
            let held = self.past.as_ref().and_then(|past| past.held);
            let header = match held {
                Some((kind, length)) => Some((kind, length, 0)),
                None => varint(&self.buf, 0).and_then(|(kind, at)| varint(&self.buf, at).map(|(length, at)| (kind, length, at))),
            };
            let Some((kind, length, at)) = header else {
                // a misplaced type is faulted as soon as it is read, its frame whole or not
                if self.ended
                    && self.headers_seen
                    && self.role == Role::Request
                    && let Some((code, reason)) = varint(&self.buf, 0).and_then(|(kind, _)| frame_rules::misplaced(kind, 1, true))
                {
                    return Err(Stop::Fault(self.fault(Some((reason, Some(code))))));
                }
                if let Some((kind, _)) = varint(&self.buf, 0) {
                    self.control_refusal(kind)?;
                }
                return self.cut_short();
            };
            // Netty refuses a longer one with `H3_EXCESSIVE_LOAD`, as h3 does when it is left to it
            if unknown_frame(kind) && length <= i32::MAX as u64 {
                self.skip = at as u64 + length;
                continue;
            }
            if self.role == Role::Request {
                // refused by the stream's validation, which the codec reads on past
                if kind == frame_rules::DATA && !self.headers_seen {
                    self.unexpected();
                    self.skip = (at as u64).saturating_add(length);
                    continue;
                }
                if let Some((code, reason)) = frame_rules::misplaced(kind, length, self.headers_seen) {
                    return Err(Stop::Fault(self.fault(Some((reason, Some(code))))));
                }
                if kind == frame_rules::PUSH_PROMISE {
                    self.push_promise(length, at)?;
                    continue;
                }
            } else if held.is_none() {
                self.control_refusal(kind)?;
            }
            if let Some(control) = &mut self.control
                && frame_rules::control_type(kind)
                && length <= MAX_CONTROL_FRAME
            {
                let end = at + length as usize;
                if self.buf.len() < end {
                    return self.cut_short();
                }
                match control.frame(kind, &self.buf[at..end]) {
                    Ok(handed) => {
                        self.buf.advance(end);
                        if let Some(past) = &mut self.past {
                            past.held = None;
                        }
                        match handed {
                            Some(handed) => return Ok(Some(handed)),
                            None => continue,
                        }
                    }
                    Err(Untaken::Violation(violation)) => return Err(Stop::Close(violation)),
                    Err(Untaken::Decoder { reason, read }) => {
                        self.buf.advance(at + read);
                        let past = self.past.get_or_insert_default();
                        (past.held, past.waiting) = (Some((kind, length)), true);
                        self.sections.link.decoder_fault(reason);
                        return Err(Stop::Read);
                    }
                }
            }
            if kind != HEADERS || self.role != Role::Request {
                self.pass = at as u64 + length;
                continue;
            }
            let limit = self.sections.limit;
            if length > limit {
                // `Http3FrameCodec.enforceMaxPayloadLength`, before the frame is read
                let reason = format!("Received an invalid frame len {length} for frame of type 1.");
                return Ok(self.refuse(id, reason));
            }
            let end = at + length as usize;
            if self.buf.len() < end {
                return self.cut_short();
            }
            let frame = self.buf.split_to(end).freeze();
            let measure = measure(&frame[at..], limit);
            if measure.is_some_and(|m| m.size > limit) {
                // `Http3HeadersSink.finish`
                return Ok(self.refuse(id, format!("Header size exceeded max allowed size ({limit})")));
            }
            if self.headers_seen && lines(&frame[at..]).is_some_and(|(_, lines)| lines.iter().any(|l| l.field.as_ref().is_some_and(|(n, _)| n.first() == Some(&b':')))) {
                let mut fault = self.fault(Some(("Pseudo-header(s) included in trailers.".into(), None)));
                fault.serve = true;
                return Err(Stop::Fault(fault));
            }
            let first = !self.headers_seen;
            self.headers_seen = true;
            let long = length > H3_MAX_FIELD_FRAME;
            return Ok(Some(match measure {
                // trailers are not read; one h3 would refuse for its length goes on empty
                _ if !first => {
                    if long {
                        headers_frame(&[0, 0])
                    } else {
                        frame
                    }
                }
                Some(m) if m.unusual || long => self.adapted(frame, at),
                _ => frame,
            }));
        }
    }

    /// The control stream's frame of a type the validator refuses, whatever of it has arrived.
    fn control_refusal(&self, kind: u64) -> Result<(), Stop> {
        match self.control.as_ref().filter(|_| frame_rules::control_type(kind)).and_then(|control| control.refused_type(kind)) {
            Some(violation) => Err(Stop::Close(violation)),
            None => Ok(()),
        }
    }

    /// A `PUSH_PROMISE` with a payload on a request stream, which starts at `at` in the buffer.
    fn push_promise(&mut self, length: u64, at: usize) -> Result<(), Stop> {
        let outcome = match push_promise::too_long(length, self.sections.limit) {
            Some(refused) => refused,
            None => {
                let end = at + length as usize;
                if self.buf.len() < end {
                    // nothing to hand on, whichever way the stream is cut
                    return match self.cut_short() {
                        Err(stop) => Err(stop),
                        Ok(_) => Ok(()),
                    };
                }
                push_promise::decode(&self.buf[at..], length as usize, self.sections.limit)
            }
        };
        match outcome {
            Push::Decoded => {
                self.buf.advance(at + length as usize);
                self.unexpected().held = None;
            }
            Push::Raised { reason, read } => {
                self.buf.advance(at + read);
                let past = self.past.get_or_insert_default();
                past.unserved = past.held.is_some();
                past.held = Some((frame_rules::PUSH_PROMISE, length));
                past.reasons.push(reason);
                if past.unserved {
                    return Err(Stop::Fault(self.fault(None)));
                }
            }
            Push::Refused { reason, close } => return Err(Stop::Fault(self.fault(Some((reason, close))))),
        }
        Ok(())
    }

    /// A frame the request stream's validation refuses, closing the connection, as the codec reads on.
    fn unexpected(&mut self) -> &mut Past {
        let past = self.past.get_or_insert_default();
        past.closed = true;
        past.reasons.push(UNEXPECTED.into());
        past
    }

    /// There is something to log of the request stream.
    fn faulted(&self) -> bool {
        self.past.as_ref().is_some_and(|past| !past.reasons.is_empty())
    }

    /// The connection was closed over a frame read past.
    fn closing(&self) -> bool {
        self.past.as_ref().is_some_and(|past| past.closed)
    }

    /// The request stream's fault: what was read past, then what gives the stream up (`last`, with the code that
    /// closes the connection unless an earlier one has).
    fn fault(&mut self, last: Option<(String, Option<u32>)>) -> Fault {
        let past = self.past.get_or_insert_default();
        let mut reasons = std::mem::take(&mut past.reasons);
        let mut close = past.closed.then(|| (FRAME_UNEXPECTED, UNEXPECTED.into()));
        if let Some((reason, code)) = last {
            close = close.or_else(|| code.map(|code| (code, reason.clone())));
            reasons.push(reason);
        }
        Fault { reasons, close, serve: false }
    }

    /// A frame of which the buffer holds only the beginning. One the stream's end cuts short is nothing on a request
    /// stream, and h3's to refuse elsewhere.
    fn cut_short(&mut self) -> Result<Option<Bytes>, Stop> {
        match self.role {
            _ if !self.ended => Err(Stop::Read),
            Role::Request if self.faulted() => Err(Stop::Fault(self.fault(None))),
            Role::Request if !self.headers_seen => Err(Stop::Unfinished),
            Role::Request => {
                self.buf.clear();
                Ok(None)
            }
            _ => Ok(Some(self.buf.split().freeze())),
        }
    }

    /// Why a unidirectional stream of type `kind` ends the connection: a push stream, or a second critical one.
    fn refused_uni(&self, kind: u64) -> Option<&'static str> {
        let (bit, again) = match kind {
            CONTROL_STREAM => (1, "Received multiple control streams."),
            0x1 => return Some("Server received push stream."),
            0x2 => (2, "Received multiple QPACK encoder streams."),
            0x3 => (4, "Received multiple QPACK decoder streams."),
            _ => return None,
        };
        (self.sections.link.opened.fetch_or(bit, Ordering::Relaxed) & bit != 0).then_some(again)
    }

    /// A request's first HEADERS frame (its section starting at `at`) as h3 is to read it, what [`adapt`] took out of
    /// it noted for `http3.rs`.
    fn adapted(&mut self, frame: Bytes, at: usize) -> Bytes {
        let Some(adapted) = adapt(&frame[at..], self.sections.raw.is_some()) else { return frame };
        let id = self.id.into_inner();
        if let (Some(raw), Some(authority)) = (&self.sections.raw, adapted.authority) {
            raw.insert(id, authority);
        }
        if adapted.aside != Aside::default() {
            self.aside = true;
            self.sections.asides.insert(id, adapted.aside);
        }
        adapted.section.map_or(frame, |section| headers_frame(&section))
    }

    /// A section over `maxHeaderSize`: [`Frames::end`].
    fn refuse(&mut self, id: StreamId, reason: String) -> Option<Bytes> {
        let trailers = self.headers_seen;
        self.end(id, Refusal::Section { trailers, reason })
    }

    /// Notes why the stream is not taken further, and what h3 is handed instead: a stand-in request for a header
    /// section, the stream's end once one has been handed on.
    fn end(&mut self, id: StreamId, refusal: Refusal) -> Option<Bytes> {
        self.refused = true;
        self.buf.clear();
        self.sections.refusals.insert(id.into_inner(), refusal);
        if self.headers_seen {
            return None;
        }
        let mut out = BytesMut::new();
        put_varint(&mut out, HEADERS);
        put_varint(&mut out, REFUSED_SECTION.len() as u64);
        out.extend_from_slice(REFUSED_SECTION);
        Some(out.freeze())
    }
}

impl Drop for Frames {
    fn drop(&mut self) {
        // the control stream's held frame is decoded once more as the connection goes
        if self.past.as_ref().is_some_and(|past| past.waiting) {
            self.past.iter_mut().for_each(|past| past.waiting = false);
            loop {
                match self.next() {
                    Ok(Some(_)) => {}
                    Err(Stop::Close(violation)) => break self.sections.link.close(violation),
                    _ => break,
                }
            }
        }
        // still there when h3 refused the request, which `http3.rs` then never sees
        if self.aside {
            self.sections.asides.take(self.id.into_inner());
        }
    }
}

impl<S: quic::RecvStream> quic::RecvStream for Peeked<S> {
    type Buf = Bytes;

    fn poll_data(&mut self, cx: &mut Context<'_>) -> Poll<Result<Option<Bytes>, StreamErrorIncoming>> {
        let Some(frames) = &mut self.frames else {
            let chunk = ready!(self.inner.poll_data(cx))?;
            return Poll::Ready(Ok(chunk.map(|mut c| c.copy_to_bytes(c.remaining()))));
        };
        let mut reads = 0;
        loop {
            let id = frames.id;
            match frames.next() {
                Ok(out) => return Poll::Ready(Ok(out)),
                Err(Stop::Read) => {}
                Err(Stop::Unfinished) => return Poll::Ready(Ok(frames.end(id, Refusal::Unfinished))),
                Err(Stop::Cut) => {
                    // an end of the stream h3 would refuse, a reset it does not: the body is what arrived
                    frames.pass = 0;
                    frames.end(id, Refusal::Cut);
                    return Poll::Ready(Err(StreamErrorIncoming::StreamTerminated { error_code: 0x100 }));
                }
                Err(Stop::Fault(mut fault)) => {
                    // served where the stream's end is here with it, as Netty reads both before the close
                    let unserved = frames.past.as_ref().is_some_and(|past| past.unserved);
                    fault.serve = !unserved && frames.headers_seen && (fault.serve || frames.ended || matches!(self.inner.poll_data(cx), Poll::Ready(Ok(None))));
                    return Poll::Ready(Ok(frames.end(id, Refusal::Fault(fault))));
                }
                Err(Stop::Close(violation)) => {
                    frames.refused = true;
                    frames.sections.link.close(violation);
                    return Poll::Pending;
                }
            }
            // nothing came of these reads: a flood of dropped frames must not keep the worker
            reads += 1;
            if reads > READS_PER_POLL {
                cx.waker().wake_by_ref();
                return Poll::Pending;
            }
            let read = match self.inner.poll_data(cx) {
                Poll::Ready(read) => read?,
                // the connection is closed over a frame read past, whatever else the client has to send
                Poll::Pending if frames.closing() => {
                    let fault = frames.fault(None);
                    return Poll::Ready(Ok(frames.end(id, Refusal::Fault(fault))));
                }
                Poll::Pending => return Poll::Pending,
            };
            if let Some(past) = &mut frames.past {
                past.waiting = false;
            }
            match read {
                Some(mut chunk) => {
                    // the middle of a frame passing through goes on as it came
                    if frames.buf.is_empty() && chunk.remaining() as u64 <= frames.pass {
                        frames.pass -= chunk.remaining() as u64;
                        return Poll::Ready(Ok(Some(chunk.copy_to_bytes(chunk.remaining()))));
                    }
                    while chunk.has_remaining() {
                        let piece = chunk.chunk();
                        frames.buf.extend_from_slice(piece);
                        let n = piece.len();
                        chunk.advance(n);
                    }
                }
                None => frames.ended = true,
            }
        }
    }

    fn stop_sending(&mut self, error_code: u64) {
        self.inner.stop_sending(error_code)
    }

    fn recv_id(&self) -> StreamId {
        self.inner.recv_id()
    }
}

impl<S: quic::SendStream<Bytes>> quic::SendStream<Bytes> for Peeked<S> {
    fn poll_ready(&mut self, cx: &mut Context<'_>) -> Poll<Result<(), StreamErrorIncoming>> {
        self.inner.poll_ready(cx)
    }

    fn send_data<T: Into<h3::quic::WriteBuf<Bytes>>>(&mut self, data: T) -> Result<(), StreamErrorIncoming> {
        self.inner.send_data(data)
    }

    fn poll_finish(&mut self, cx: &mut Context<'_>) -> Poll<Result<(), StreamErrorIncoming>> {
        self.inner.poll_finish(cx)
    }

    fn reset(&mut self, reset_code: u64) {
        self.inner.reset(reset_code)
    }

    fn send_id(&self) -> StreamId {
        self.inner.send_id()
    }
}

impl<S: quic::SendStreamUnframed<Bytes>> quic::SendStreamUnframed<Bytes> for Peeked<S> {
    fn poll_send<D: Buf>(&mut self, cx: &mut Context<'_>, buf: &mut D) -> Poll<Result<usize, StreamErrorIncoming>> {
        self.inner.poll_send(cx, buf)
    }
}

impl quic::BidiStream<Bytes> for Peeked<Http3Bidi> {
    type SendStream = Http3Send<h3_quinn::SendStream<Bytes>>;
    type RecvStream = Peeked<h3_quinn::RecvStream>;

    fn split(self) -> (Self::SendStream, Self::RecvStream) {
        let (send, recv) = self.inner.split();
        (send, Peeked { inner: recv, frames: self.frames })
    }
}

/// A HEADERS frame around `section`.
fn headers_frame(section: &[u8]) -> Bytes {
    let mut out = BytesMut::new();
    put_varint(&mut out, HEADERS);
    put_varint(&mut out, section.len() as u64);
    out.extend_from_slice(section);
    out.freeze()
}

/// What a header section's fields ask of it.
#[derive(Clone, Copy)]
struct Measure {
    /// Its size as RFC 9114 section 4.2.2 counts it (`QpackHeaderField.sizeOf` summed), counted until it passes the
    /// limit.
    size: u64,
    /// It is not the plain request h3 reads as Netty does: something to take out, refuse or hand round h3
    /// ([`adapt`] tells which).
    unusual: bool,
}

/// [`Measure`] of a field section; `None` for a section that refers to the dynamic table (never advertised, so h3's to
/// refuse) or is malformed.
fn measure(section: &[u8], limit: u64) -> Option<Measure> {
    let (required_insert_count, at) = integer(section, 0, 8)?;
    if required_insert_count != 0 {
        return None;
    }
    let (_delta_base, mut at) = integer(section, at, 7)?;
    let mut measure = Measure { size: 0, unusual: false };
    let (mut seen, mut regular, mut length) = (0u8, false, false);
    // every field of a section goes through these
    let (mut name_buffer, mut value_buffer) = (Vec::new(), Vec::new());
    while at < section.len() && measure.size <= limit {
        let (line, next) = coded_line(section, at)?;
        let (name, value) = line?;
        let (name, value) = (name.read(&mut name_buffer)?, value.read(&mut value_buffer)?);
        measure.size += (name.len() + value.len()) as u64 + 32;
        measure.unusual |= prohibited(value).is_some();
        if name.first() == Some(&b':') {
            let bit = PSEUDO_HEADERS[..4].iter().position(|p| *p == name).map_or(0, |i| 1 << i);
            measure.unusual |= regular || bit == 0 || seen & bit != 0 || !plain_pseudo(name, value) || (bit == METHOD && value.eq_ignore_ascii_case(b"CONNECT"));
            seen |= bit;
        } else {
            regular = true;
            measure.unusual |= name.is_empty()
                || !name.iter().all(|&b| token_byte(b) && !b.is_ascii_uppercase())
                || match name {
                    b"host" | b"connection" | b"keep-alive" | b"proxy-connection" | b"transfer-encoding" | b"upgrade" => true,
                    b"te" => value != b"trailers",
                    // anything but one number in its shortest form is refused or rewritten
                    b"content-length" => {
                        std::mem::replace(&mut length, true) || !(value == b"0" || value.first().is_some_and(|&b| b != b'0') && value.len() < 19 && value.iter().all(u8::is_ascii_digit))
                    }
                    _ => false,
                };
        }
        at = next;
    }
    measure.unusual |= seen & (METHOD | SCHEME | PATH) != METHOD | SCHEME | PATH || seen & AUTHORITY == 0;
    Some(measure)
}

/// One field line of a field section: where it lies, and its name and value when this shim can tell them.
struct Line {
    span: std::ops::Range<usize>,
    field: Option<(Vec<u8>, Vec<u8>)>,
}

/// A header section as h3 is to read it (`None`: as sent), the raw `:authority` of a CONNECT-UDP request swapped out
/// of it, and what was taken out of it.
#[derive(Debug, Default)]
struct Adapted {
    section: Option<Vec<u8>>,
    authority: Option<String>,
    aside: Aside,
}

/// [`Adapted`] for a header section, CONNECT-UDP served or not; `None` for one to leave to h3 as it is, which cannot
/// be read here.
fn adapt(section: &[u8], connect_udp: bool) -> Option<Adapted> {
    let (start, lines) = lines(section)?;
    let fields: Vec<(&[u8], &[u8])> = lines.iter().map(|l| l.field.as_ref().map(|(n, v)| (n.as_slice(), v.as_slice()))).collect::<Option<_>>()?;
    if let Some(message) = refusal(&fields) {
        return Some(Adapted { section: Some(REFUSED_SECTION.to_vec()), authority: None, aside: Aside { refused: Some(message), ..Aside::default() } });
    }
    let regular = fields.iter().position(|(n, _)| n.first() != Some(&b':')).unwrap_or(fields.len());
    let find = |name: &[u8]| fields.iter().position(|(n, _)| *n == name);
    let mut out = Adapted::default();
    // lines left out of the section, and lines written anew
    let mut dropped = vec![false; fields.len()];
    let mut replaced: HashMap<usize, (&str, String)> = HashMap::new();
    let mut stand_ins = Vec::new();

    let value_of = |name: &[u8]| find(name).map(|i| fields[i].1);
    let connect = value_of(b":method").is_some_and(|m| m.eq_ignore_ascii_case(b"CONNECT"));
    let protocol = find(b":protocol");
    let relay = connect_udp && connect && protocol.is_some_and(|i| fields[i].1.eq_ignore_ascii_case(b"connect-udp"));
    if let Some(status) = find(b":status") {
        dropped[status] = true;
    }
    // pseudo-headers h3 cannot take as sent: it reads stand-ins, and `http3.rs` the request's own (a CONNECT-UDP
    // request's `:authority` is swapped below)
    if !relay && fields[..regular].iter().any(|(n, v)| !plain_pseudo(n, v)) {
        let method = value_of(b":method").unwrap_or_default();
        let stand_in: &[u8] = if connect { b"CONNECT" } else if method.eq_ignore_ascii_case(b"HEAD") { b"HEAD" } else { b"GET" };
        out.aside.head = Some(Head { method: method.into(), path: value_of(b":path").unwrap_or_default().into(), authority: value_of(b":authority").map(Box::from) });
        dropped[..regular].iter_mut().for_each(|d| *d = true);
        literal(&mut stand_ins, b":method", stand_in);
        if !connect {
            literal(&mut stand_ins, b":scheme", b"https");
            literal(&mut stand_ins, b":path", b"/");
        }
        literal(&mut stand_ins, b":authority", PLACEHOLDER_AUTHORITY.as_bytes());
    }
    // the `content-length` fields become one, in its shortest form
    if let Ok(Some(number)) = content_length(&fields) {
        let shortest = number.to_string();
        let mut lengths = (0..fields.len()).filter(|&i| fields[i].0 == b"content-length");
        if let Some(first) = lengths.next() {
            if fields[first].1 != shortest.as_bytes() {
                replaced.insert(first, ("content-length", shortest));
            }
            lengths.for_each(|i| dropped[i] = true);
        }
    }
    match protocol {
        Some(protocol) if relay => {
            if fields[protocol].1 != b"connect-udp" {
                replaced.insert(protocol, (":protocol", "connect-udp".into()));
            }
            if let Some(authority) = find(b":authority") {
                let text = std::str::from_utf8(fields[authority].1).ok();
                if text.and_then(|t| t.parse::<http::uri::Authority>().ok()).is_none() {
                    out.authority = Some(String::from_utf8_lossy(fields[authority].1).into_owned());
                    replaced.insert(authority, (":authority", PLACEHOLDER_AUTHORITY.into()));
                }
            }
        }
        Some(protocol) => dropped[protocol] = true,
        None => {}
    }

    let long = section.len() as u64 > H3_MAX_FIELD_FRAME;
    // a field h3 refuses stays, for it to refuse the request
    let taken = |n: &[u8], v: &[u8]| long && http::HeaderName::from_lowercase(n).is_ok() && http::HeaderValue::from_bytes(v).is_ok();
    let authority = value_of(b":authority");
    let first_host = find(b"host");
    out.aside.host_only = first_host.is_some() && authority.is_none() && out.aside.head.is_none();
    for (i, (name, value)) in fields.iter().enumerate().skip(regular) {
        let host = *name == b"host";
        // without `:authority`, h3 reads it from the first `host`, which stays if h3 takes it
        if host && authority.is_none() && first_host == Some(i) && out.aside.head.is_none() && plain_pseudo(b":authority", value) {
            continue;
        }
        if host || taken(name, value) {
            dropped[i] = true;
            out.aside.fields.push((name.to_vec(), value.to_vec()));
        }
    }

    // a `host` h3 cannot take, no `:authority` sent: a stand-in one, and the field goes with the rest
    if out.aside.head.is_none() && authority.is_none() && first_host.is_some_and(|i| !plain_pseudo(b":authority", fields[i].1)) {
        out.aside.host_only = false;
        out.aside.head = Some(Head {
            method: value_of(b":method").unwrap_or_default().into(),
            path: value_of(b":path").unwrap_or_default().into(),
            authority: None,
        });
        literal(&mut stand_ins, b":authority", PLACEHOLDER_AUTHORITY.as_bytes());
    }
    if !replaced.is_empty() || !stand_ins.is_empty() || dropped.contains(&true) {
        let mut written = section[..start].to_vec();
        written.extend_from_slice(&stand_ins);
        for (i, line) in lines.iter().enumerate() {
            match replaced.get(&i) {
                Some((name, value)) => literal(&mut written, name.as_bytes(), value.as_bytes()),
                None if dropped[i] => {}
                None => written.extend_from_slice(&section[line.span.clone()]),
            }
        }
        out.section = Some(written);
    }
    Some(out)
}

/// A field section's lines, and where the first one starts; `None` for one that refers to the dynamic table or is
/// malformed.
fn lines(section: &[u8]) -> Option<(usize, Vec<Line>)> {
    let (required_insert_count, at) = integer(section, 0, 8)?;
    if required_insert_count != 0 {
        return None;
    }
    let (_delta_base, mut at) = integer(section, at, 7)?;
    let start = at;
    let mut lines = Vec::new();
    while at < section.len() {
        let (field, next) = field_line(section, at)?;
        lines.push(Line { span: at..next, field });
        at = next;
    }
    Some((start, lines))
}

/// A field line's name and value.
pub(super) type FieldLine = (Vec<u8>, Vec<u8>);

/// A string of a field line as it lies in the section, or the static table's.
#[derive(Clone, Copy)]
struct Coded<'a> {
    bytes: &'a [u8],
    huffman: bool,
}

impl<'a> Coded<'a> {
    fn plain(bytes: &'a [u8]) -> Self {
        Coded { bytes, huffman: false }
    }

    /// The string, decoded into `buffer` where it is Huffman-coded.
    fn read(self, buffer: &'a mut Vec<u8>) -> Option<&'a [u8]> {
        if !self.huffman {
            return Some(self.bytes);
        }
        buffer.clear();
        crate::huffman::decode(self.bytes, buffer)?;
        Some(buffer)
    }

    fn to_vec(self) -> Option<Vec<u8>> {
        let mut buffer = Vec::new();
        self.read(&mut buffer).map(<[u8]>::to_vec)
    }
}

/// One field line at `at` (RFC 9204 section 4.5): its name and value when it is static-table indexed or a literal
/// (`None` for an index past the static table), and where the next line starts. `None` for a reference to
/// the dynamic table or a malformed line.
pub(super) fn field_line(section: &[u8], at: usize) -> Option<(Option<FieldLine>, usize)> {
    let (line, next) = coded_line(section, at)?;
    let Some((name, value)) = line else { return Some((None, next)) };
    Some((Some((name.to_vec()?, value.to_vec()?)), next))
}

/// [`field_line`], its strings not decoded yet.
fn coded_line(section: &[u8], at: usize) -> Option<(Option<(Coded<'_>, Coded<'_>)>, usize)> {
    let first = *section.get(at)?;
    if first & 0x80 != 0 {
        // indexed field line; T must say static
        if first & 0x40 == 0 {
            return None;
        }
        let (index, next) = integer(section, at, 6)?;
        return Some((static_entry(index).map(|(n, v)| (Coded::plain(n), Coded::plain(v))), next));
    }
    if first & 0xc0 == 0x40 {
        // literal field line with a name reference
        if first & 0x10 == 0 {
            return None;
        }
        let (index, next) = integer(section, at, 4)?;
        let (value, next) = string(section, next, 7)?;
        let Some((name, _)) = static_entry(index) else {
            value.to_vec()?;
            return Some((None, next));
        };
        return Some((Some((Coded::plain(name), value)), next));
    }
    if first & 0xe0 == 0x20 {
        // literal field line with a literal name
        let (name, next) = string(section, at, 3)?;
        let (value, next) = string(section, next, 7)?;
        return Some((Some((name, value)), next));
    }
    None
}

/// A field line at `at` that ends where its value should begin.
pub(super) fn value_missing(section: &[u8], at: usize) -> bool {
    let next = match section.get(at) {
        Some(&first) if first & 0xd0 == 0x50 => integer(section, at, 4).filter(|(index, _)| static_entry(*index).is_some()).map(|(_, next)| next),
        Some(&first) if first & 0xe0 == 0x20 => string(section, at, 3).filter(|(name, _)| name.to_vec().is_some()).map(|(_, next)| next),
        _ => None,
    };
    next == Some(section.len())
}

/// A static-table entry (RFC 9204 appendix A).
fn static_entry(index: u64) -> Option<(&'static [u8], &'static [u8])> {
    STATIC.get(usize::try_from(index).ok()?).map(|(n, v)| (n.as_bytes(), v.as_bytes()))
}

/// A string literal whose Huffman flag sits just above its `prefix`-bit length.
fn string(section: &[u8], at: usize, prefix: u8) -> Option<(Coded<'_>, usize)> {
    let huffman = section.get(at)? & (1 << prefix) != 0;
    let (length, at) = integer(section, at, prefix)?;
    let end = at.checked_add(usize::try_from(length).ok()?)?;
    Some((Coded { bytes: section.get(at..end)?, huffman }, end))
}

/// A prefixed integer (RFC 7541 section 5.1) in the low `prefix` bits of the byte at `at`.
pub(super) fn integer(buf: &[u8], at: usize, prefix: u8) -> Option<(u64, usize)> {
    let max = (1u64 << prefix) - 1;
    let mut value = u64::from(*buf.get(at)?) & max;
    let mut at = at + 1;
    if value < max {
        return Some((value, at));
    }
    let mut shift = 0;
    loop {
        let byte = *buf.get(at)?;
        at += 1;
        value = value.checked_add(u64::from(byte & 0x7f).checked_shl(shift)?)?;
        if byte & 0x80 == 0 {
            return Some((value, at));
        }
        shift += 7;
        if shift > 56 {
            return None;
        }
    }
}

fn put_integer(out: &mut Vec<u8>, flags: u8, prefix: u8, value: usize) {
    let max = (1usize << prefix) - 1;
    if value < max {
        out.push(flags | value as u8);
        return;
    }
    out.push(flags | max as u8);
    let mut rest = value - max;
    while rest >= 0x80 {
        out.push((rest as u8 & 0x7f) | 0x80);
        rest >>= 7;
    }
    out.push(rest as u8);
}

/// A literal field line with a literal name, neither Huffman-coded.
fn literal(out: &mut Vec<u8>, name: &[u8], value: &[u8]) {
    put_integer(out, 0x20, 3, name.len());
    out.extend_from_slice(name);
    put_integer(out, 0x00, 7, value.len());
    out.extend_from_slice(value);
}

/// A QUIC variable-length integer (RFC 9000 section 16).
pub(super) fn varint(buf: &[u8], at: usize) -> Option<(u64, usize)> {
    let first = *buf.get(at)?;
    let size = 1usize << (first >> 6);
    let bytes = buf.get(at..at + size)?;
    let value = bytes[1..].iter().fold(u64::from(first & 0x3f), |v, b| (v << 8) | u64::from(*b));
    Some((value, at + size))
}

pub(super) fn put_varint(out: &mut BytesMut, n: u64) {
    match n {
        0..0x40 => out.extend_from_slice(&[n as u8]),
        0x40..0x4000 => out.extend_from_slice(&((n as u16) | 0x4000).to_be_bytes()),
        0x4000..0x4000_0000 => out.extend_from_slice(&((n as u32) | 0x8000_0000).to_be_bytes()),
        _ => out.extend_from_slice(&(n | 0xc000_0000_0000_0000).to_be_bytes()),
    }
}

/// RFC 9204 Appendix A.
const STATIC: [(&str, &str); 99] = [
    (":authority", ""),
    (":path", "/"),
    ("age", "0"),
    ("content-disposition", ""),
    ("content-length", "0"),
    ("cookie", ""),
    ("date", ""),
    ("etag", ""),
    ("if-modified-since", ""),
    ("if-none-match", ""),
    ("last-modified", ""),
    ("link", ""),
    ("location", ""),
    ("referer", ""),
    ("set-cookie", ""),
    (":method", "CONNECT"),
    (":method", "DELETE"),
    (":method", "GET"),
    (":method", "HEAD"),
    (":method", "OPTIONS"),
    (":method", "POST"),
    (":method", "PUT"),
    (":scheme", "http"),
    (":scheme", "https"),
    (":status", "103"),
    (":status", "200"),
    (":status", "304"),
    (":status", "404"),
    (":status", "503"),
    ("accept", "*/*"),
    ("accept", "application/dns-message"),
    ("accept-encoding", "gzip, deflate, br"),
    ("accept-ranges", "bytes"),
    ("access-control-allow-headers", "cache-control"),
    ("access-control-allow-headers", "content-type"),
    ("access-control-allow-origin", "*"),
    ("cache-control", "max-age=0"),
    ("cache-control", "max-age=2592000"),
    ("cache-control", "max-age=604800"),
    ("cache-control", "no-cache"),
    ("cache-control", "no-store"),
    ("cache-control", "public, max-age=31536000"),
    ("content-encoding", "br"),
    ("content-encoding", "gzip"),
    ("content-type", "application/dns-message"),
    ("content-type", "application/javascript"),
    ("content-type", "application/json"),
    ("content-type", "application/x-www-form-urlencoded"),
    ("content-type", "image/gif"),
    ("content-type", "image/jpeg"),
    ("content-type", "image/png"),
    ("content-type", "text/css"),
    ("content-type", "text/html; charset=utf-8"),
    ("content-type", "text/plain"),
    ("content-type", "text/plain;charset=utf-8"),
    ("range", "bytes=0-"),
    ("strict-transport-security", "max-age=31536000"),
    ("strict-transport-security", "max-age=31536000; includesubdomains"),
    ("strict-transport-security", "max-age=31536000; includesubdomains; preload"),
    ("vary", "accept-encoding"),
    ("vary", "origin"),
    ("x-content-type-options", "nosniff"),
    ("x-xss-protection", "1; mode=block"),
    (":status", "100"),
    (":status", "204"),
    (":status", "206"),
    (":status", "302"),
    (":status", "400"),
    (":status", "403"),
    (":status", "421"),
    (":status", "425"),
    (":status", "500"),
    ("accept-language", ""),
    ("access-control-allow-credentials", "FALSE"),
    ("access-control-allow-credentials", "TRUE"),
    ("access-control-allow-headers", "*"),
    ("access-control-allow-methods", "get"),
    ("access-control-allow-methods", "get, post, options"),
    ("access-control-allow-methods", "options"),
    ("access-control-expose-headers", "content-length"),
    ("access-control-request-headers", "content-type"),
    ("access-control-request-method", "get"),
    ("access-control-request-method", "post"),
    ("alt-svc", "clear"),
    ("authorization", ""),
    ("content-security-policy", "script-src 'none'; object-src 'none'; base-uri 'none'"),
    ("early-data", "1"),
    ("expect-ct", ""),
    ("forwarded", ""),
    ("if-range", ""),
    ("origin", ""),
    ("purpose", "prefetch"),
    ("server", ""),
    ("timing-allow-origin", "*"),
    ("upgrade-insecure-requests", "1"),
    ("user-agent", ""),
    ("x-forwarded-for", ""),
    ("x-frame-options", "deny"),
    ("x-frame-options", "sameorigin"),
];

#[cfg(test)]
mod tests {
    use super::*;

    fn section(fields: &[(&str, &str)]) -> Vec<u8> {
        let mut out = vec![0, 0];
        for (name, value) in fields {
            literal(&mut out, name.as_bytes(), value.as_bytes());
        }
        out
    }

    fn fields(section: &[u8]) -> Vec<(String, String)> {
        let (_, at) = integer(section, 0, 8).unwrap();
        let (_, mut at) = integer(section, at, 7).unwrap();
        let mut out = Vec::new();
        while at < section.len() {
            let (field, next) = field_line(section, at).unwrap();
            let (n, v) = field.unwrap();
            out.push((String::from_utf8(n).unwrap(), String::from_utf8(v).unwrap()));
            at = next;
        }
        out
    }

    #[test]
    fn upper_case_protocol_is_lower_cased() {
        let s = section(&[(":method", "CONNECT"), (":scheme", "https"), (":authority", "h:53"), (":path", "/"), (":protocol", "CONNECT-UDP")]);
        let Adapted { section: Some(out), authority: raw, .. } = adapt(&s, true).unwrap() else { panic!() };
        assert_eq!(raw, None);
        assert_eq!(fields(&out)[4], (":protocol".into(), "connect-udp".into()));
        assert_eq!(fields(&out)[2], (":authority".into(), "h:53".into()));
    }

    #[test]
    fn an_authority_h3_rejects_is_swapped() {
        for authority in ["bad host:53", "host:80:90", "::1:53", ""] {
            let s = section(&[(":method", "CONNECT"), (":scheme", "https"), (":authority", authority), (":path", "/"), (":protocol", "connect-udp")]);
            let Adapted { section: Some(out), authority: raw, .. } = adapt(&s, true).unwrap() else { panic!() };
            assert_eq!(raw.as_deref(), Some(authority));
            assert_eq!(fields(&out)[2], (":authority".into(), PLACEHOLDER_AUTHORITY.into()));
        }
    }

    #[test]
    fn other_requests_pass_untouched() {
        let untouched = |fields: &[(&str, &str)]| {
            let adapted = adapt(&section(fields), true).unwrap();
            adapted.section.is_none() && adapted.authority.is_none() && adapted.aside == Aside::default()
        };
        let get = [(":method", "GET"), (":scheme", "https"), (":authority", "a.test"), (":path", "/")];
        assert!(untouched(&get));
        assert!(untouched(&[(":method", "CONNECT"), (":scheme", "https"), (":authority", "h:53"), (":path", "/"), (":protocol", "connect-udp")]));
        assert!(!measure(&section(&[(":method", "GET"), (":scheme", "https"), (":authority", "a.test"), (":path", "/")]), 1 << 20).unwrap().unusual);
        // a static-table `:method CONNECT` and a Huffman-coded `:protocol` value (`connect-udp` upper-cased)
        let mut s = vec![0, 0, 0xc0 | 15];
        // `CONNECT-UDP` Huffman-coded (RFC 7541 appendix B)
        let encoded = [0xbd, 0xab, 0x4e, 0x9c, 0x17, 0xb7, 0xad, 0xc2, 0xfe, 0xbf];
        literal(&mut s, b":scheme", b"https");
        literal(&mut s, b":path", b"/");
        literal(&mut s, b":authority", b"h:53");
        literal_name_huffman_value(&mut s, b":protocol", &encoded);
        let out = adapt(&s, true).unwrap().section.unwrap();
        assert_eq!(fields(&out)[4], (":protocol".into(), "connect-udp".into()));
    }

    /// A whole request's fields, `extra` after them.
    fn request<'a>(extra: &[(&'a str, &'a str)]) -> Vec<(&'a str, &'a str)> {
        [&[(":method", "GET"), (":scheme", "https"), (":authority", "a.test"), (":path", "/")], extra].concat()
    }

    #[test]
    fn a_protocol_netty_does_not_read_is_taken_out() {
        for connect_udp in [false, true] {
            let adapted = adapt(&section(&request(&[(":protocol", "connect-udp")])), connect_udp).unwrap();
            assert_eq!(fields(&adapted.section.unwrap()), fields(&section(&request(&[]))));
        }
    }

    #[test]
    fn host_fields_that_agree_are_taken_out() {
        let host = |v: &str| (b"host".to_vec(), v.as_bytes().to_vec());
        let s = section(&request(&[("host", "A.test"), ("x", "y"), ("host", "a.test")]));
        let adapted = adapt(&s, false).unwrap();
        assert_eq!(adapted.aside, Aside { fields: vec![host("A.test"), host("a.test")], ..Aside::default() });
        assert_eq!(fields(&adapted.section.unwrap()), fields(&section(&request(&[("x", "y")]))));
        // without `:authority` the first stays
        let s = section(&[(":method", "GET"), (":scheme", "https"), (":path", "/"), ("host", "a.test"), ("host", "A.test")]);
        let adapted = adapt(&s, false).unwrap();
        assert_eq!(adapted.aside, Aside { fields: vec![host("A.test")], host_only: true, ..Aside::default() });
        assert_eq!(fields(&adapted.section.unwrap())[3], ("host".into(), "a.test".into()));
    }

    #[test]
    fn what_h3_cannot_take_goes_round_it() {
        let s = section(&[(":method", "GE T"), (":scheme", "https"), (":authority", ""), (":path", "/h h")]);
        let adapted = adapt(&s, false).unwrap();
        let head = Head { method: b"GE T".as_slice().into(), path: b"/h h".as_slice().into(), authority: Some(Box::default()) };
        assert_eq!(adapted.aside.head, Some(head));
        assert_eq!(fields(&adapted.section.unwrap()), fields(&section(&[(":method", "GET"), (":scheme", "https"), (":path", "/"), (":authority", PLACEHOLDER_AUTHORITY)])));
        // `content-length` fields that agree become one, in its shortest form
        let adapted = adapt(&section(&request(&[("content-length", "00,0"), ("content-length", "00")])), false);
        assert_eq!(adapted.unwrap().aside.refused.as_deref(), Some("Multiple Content-Length values found: [00, 0]"));
        let adapted = adapt(&section(&request(&[("content-length", "0,0"), ("content-length", "0")])), false).unwrap();
        assert_eq!(fields(&adapted.section.unwrap()), fields(&section(&request(&[("content-length", "0")]))));
    }

    #[test]
    fn what_netty_refuses_is_handed_to_h3_as_a_request_never_served() {
        let bare = |fields: &[(&'static str, &'static str)]| fields.to_vec();
        for (fields, message) in [
            (request(&[("host", "b.test")]), "Conflicting ':authority' pseudo-header and 'host' header field."),
            (request(&[("host", "a.test"), ("host", "b.test")]), "Conflicting 'host' header fields."),
            (bare(&[(":method", "GET"), (":method", "GET")]), "Pseudo-header field ':method' exists already."),
            (bare(&[("x", "1"), (":path", "/")]), "Pseudo-header field ':path' found after regular header."),
            (bare(&[(":foo", "1")]), "Invalid HTTP/3 pseudo-header ':foo' encountered."),
            (bare(&[(":status", "200")]), "Not all mandatory pseudo-headers included."),
            (bare(&[(":method", "CONNECT"), (":authority", "h:1"), (":path", "/")]), "Not all mandatory pseudo-headers included."),
            (bare(&[(":method", "CONNECT"), (":protocol", "ws")]), "Not all mandatory pseudo-headers included for Extended CONNECT."),
            (request(&[("X-Up", "1")]), "invalid header name [X-Up]"),
            (request(&[("x a", "1")]), "Invalid header name 'x a'."),
            (request(&[("", "1")]), "empty headers are not allowed []"),
            (request(&[("x-a", " v")]), "Value of header 'x-a' contains prohibited character 0x20 at index 0."),
            (request(&[("x-a", "a\r")]), "Value of header 'x-a' contains prohibited character 0x0D at index 1."),
            (request(&[("upgrade", "h2c")]), "Illegal connection-specific header 'upgrade' encountered."),
            (request(&[("te", "Trailers")]), "te header field included with invalid value: Trailers"),
            (request(&[("content-length", "-1")]), "Content-Length value is not a number: -1"),
        ] {
            let adapted = adapt(&section(&fields), false).unwrap();
            assert_eq!(adapted.section.as_deref(), Some(REFUSED_SECTION), "{fields:?}");
            assert_eq!(adapted.aside.refused.as_deref(), Some(message));
        }
    }

    #[test]
    fn a_section_too_long_for_h3_keeps_its_pseudo_headers() {
        let big = "a".repeat(H3_MAX_FIELD_FRAME as usize);
        let s = section(&request(&[("x-big", &big)]));
        let adapted = adapt(&s, false).unwrap();
        assert_eq!(fields(&adapted.section.unwrap()), fields(&section(&request(&[]))));
        assert_eq!(adapted.aside.fields.len(), 1);
    }

    fn literal_name_huffman_value(out: &mut Vec<u8>, name: &[u8], encoded: &[u8]) {
        put_integer(out, 0x20, 3, name.len());
        out.extend_from_slice(name);
        put_integer(out, 0x80, 7, encoded.len());
        out.extend_from_slice(encoded);
    }

    /// What [`plain_host`] takes without parsing, `http` takes as sent.
    #[test]
    fn a_plain_host_is_an_authority() {
        for host in ["a", "a.test", "a-b.test:1", "127.0.0.1:1080", "localhost:65535", "a.test:99999", "-", ".", "1:0", "a..b:00001"] {
            assert!(plain_host(host.as_bytes()), "{host}");
            assert_eq!(http::uri::Authority::try_from(host).unwrap().as_str(), host);
        }
        for host in ["", ":1", "a:", "a:b", "a:1:2", "[::1]:1", "a_b", "u@a", "a:123456", "a b"] {
            assert!(!plain_host(host.as_bytes()), "{host}");
        }
    }
}
