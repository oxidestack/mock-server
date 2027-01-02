//! The key-exchange group of a TLS handshake the server terminates is the first of the client's list it has, as
//! MockServer's JDK engine takes it: over TCP, inside a CONNECT tunnel and over QUIC. rustls 0.23.48 and later would take
//! P-384 wherever the client offers it.

use std::sync::Arc;

use rustls::NamedGroup;
use rustls::crypto::SupportedKxGroup;
use rustls::crypto::ring::kx_group::{SECP256R1, SECP384R1, X25519};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;

use crate::common;

type Groups = &'static [&'static dyn SupportedKxGroup];

/// What a client offers, and the group it gets.
const OFFERS: [(Groups, NamedGroup); 5] = [
    (&[X25519, SECP256R1, SECP384R1], NamedGroup::X25519),
    (&[SECP256R1, SECP384R1, X25519], NamedGroup::secp256r1),
    (&[X25519, SECP384R1], NamedGroup::X25519),
    (&[SECP384R1, X25519], NamedGroup::secp384r1),
    (&[SECP384R1], NamedGroup::secp384r1),
];

fn client(groups: Groups, versions: &[&'static rustls::SupportedProtocolVersion]) -> rustls::ClientConfig {
    let provider = rustls::crypto::CryptoProvider { kx_groups: groups.to_vec(), ..mock_server::ring_provider() };
    rustls::ClientConfig::builder_with_provider(Arc::new(provider))
        .with_protocol_versions(versions)
        .unwrap()
        .dangerous()
        .with_custom_certificate_verifier(Arc::new(crate::http3_mcp::TrustAll))
        .with_no_client_auth()
}

async fn group_over(stream: TcpStream, config: rustls::ClientConfig) -> NamedGroup {
    let tls = tokio_rustls::TlsConnector::from(Arc::new(config)).connect("localhost".try_into().unwrap(), stream).await.unwrap();
    tls.get_ref().1.negotiated_key_exchange_group().unwrap().name()
}

#[tokio::test(flavor = "multi_thread")]
async fn a_tls_handshake_takes_the_first_group_the_client_lists() {
    let server = common::start(&[]).await;
    for (groups, expected) in OFFERS {
        for version in [&rustls::version::TLS13, &rustls::version::TLS12] {
            let stream = TcpStream::connect(("127.0.0.1", server.port)).await.unwrap();
            assert_eq!(group_over(stream, client(groups, &[version])).await, expected, "{groups:?} {version:?}");
        }
    }
    server.server.shutdown().await;
}

#[tokio::test(flavor = "multi_thread")]
async fn a_tls_handshake_in_a_connect_tunnel_takes_the_first_group_the_client_lists() {
    let server = common::start(&[]).await;
    for (groups, expected) in OFFERS {
        let mut stream = TcpStream::connect(("127.0.0.1", server.port)).await.unwrap();
        stream.write_all(b"CONNECT example.test:443 HTTP/1.1\r\nHost: example.test:443\r\n\r\n").await.unwrap();
        let mut head = Vec::new();
        while !head.ends_with(b"\r\n\r\n") {
            head.push(stream.read_u8().await.unwrap());
        }
        assert!(head.starts_with(b"HTTP/1.1 200 OK"), "{}", String::from_utf8_lossy(&head));
        assert_eq!(group_over(stream, client(groups, &[&rustls::version::TLS13])).await, expected, "{groups:?}");
    }
    server.server.shutdown().await;
}

/// The group a [`Watched`] client last made a key share for. It makes one for its first group, and another only when the
/// server asks for a different one, so after the handshake this is the group in use, which quinn does not tell.
static STARTED: std::sync::Mutex<Option<NamedGroup>> = std::sync::Mutex::new(None);

#[derive(Debug)]
struct Watched(&'static dyn SupportedKxGroup);

impl SupportedKxGroup for Watched {
    fn start(&self) -> Result<Box<dyn rustls::crypto::ActiveKeyExchange>, rustls::Error> {
        *STARTED.lock().unwrap() = Some(self.name());
        self.0.start()
    }

    fn name(&self) -> NamedGroup {
        self.0.name()
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_quic_handshake_takes_the_first_group_the_client_lists() {
    let (server, port) = common::start_with_http3(&[]).await;
    for (groups, expected) in OFFERS {
        let watched = groups.iter().map(|group| &*Box::leak(Box::new(Watched(*group))) as &'static dyn SupportedKxGroup).collect::<Vec<_>>();
        let mut tls = client(watched.leak(), &[&rustls::version::TLS13]);
        tls.alpn_protocols = vec![b"h3".to_vec()];
        let crypto = quinn::crypto::rustls::QuicClientConfig::try_from(tls).unwrap();
        let mut endpoint = quinn::Endpoint::client("127.0.0.1:0".parse().unwrap()).unwrap();
        endpoint.set_default_client_config(quinn::ClientConfig::new(Arc::new(crypto)));
        let connection = endpoint.connect(([127, 0, 0, 1], port).into(), "localhost").unwrap().await.unwrap();
        assert_eq!(STARTED.lock().unwrap().take(), Some(expected), "{groups:?}");
        connection.close(0u32.into(), b"");
    }
    server.server.shutdown().await;
}
