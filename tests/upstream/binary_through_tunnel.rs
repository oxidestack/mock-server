//! Port of `BinaryThroughTunnelIntegrationTest` (upstream 25abf647e): a client that uses the server as a CONNECT or
//! SOCKS proxy for a protocol that is not HTTP has its tunnel's bytes relayed to the tunnel's destination as a binary
//! connection: matched against binary expectations, logged, guarded by the forward-target checks, upgraded to TLS part
//! way through when the protocol does so, and never relayed back into the server's own listeners.

use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::time::Duration;

use serde_json::json;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};

use crate::common;

const SSL_REQUEST: [u8; 8] = [0, 0, 0, 8, 4, 0xd2, 0x16, 0x2f];
const STARTUP: &[u8] = &[0, 0, 0, 23, 0, 3, 0, 0, b'u', b's', b'e', b'r', 0, b'p', b'o', b's', b't', b'g', b'r', b'e', b's', 0, 0];
const AUTHENTICATION_OK_AND_READY: &[u8] = &[b'R', 0, 0, 0, 8, 0, 0, 0, 0, b'Z', 0, 0, 0, 5, b'I'];
const QUERY: &[u8] = &[b'Q', 0, 0, 0, 13, b'S', b'E', b'L', b'E', b'C', b'T', b' ', b'1', 0];
const READY: &[u8] = &[b'Z', 0, 0, 0, 5, b'I'];

#[derive(Clone, Copy, Debug)]
enum Tunnel {
    Connect,
    Socks5,
}

const TUNNELS: [Tunnel; 2] = [Tunnel::Connect, Tunnel::Socks5];

async fn read_exact(socket: &mut TcpStream, n: usize) -> Vec<u8> {
    let mut bytes = vec![0u8; n];
    tokio::time::timeout(Duration::from_secs(10), socket.read_exact(&mut bytes)).await.expect("read within 10s").expect("read");
    bytes
}

async fn read_line(socket: &mut TcpStream) -> String {
    let mut line = Vec::new();
    while !line.ends_with(b"\n") {
        line.extend(read_exact(socket, 1).await);
    }
    String::from_utf8(line).unwrap()
}

/// Whether the server closes the connection within 10 s, with nothing more than `closed` read.
async fn closed_by_server(socket: &mut TcpStream) -> bool {
    let mut byte = [0u8; 1];
    matches!(tokio::time::timeout(Duration::from_secs(10), socket.read(&mut byte)).await, Ok(Ok(0) | Err(_)))
}

async fn tunnel(kind: Tunnel, proxy: u16, host: &str, port: u16) -> TcpStream {
    let mut socket = TcpStream::connect(("127.0.0.1", proxy)).await.unwrap();
    socket.set_nodelay(true).unwrap();
    match kind {
        Tunnel::Connect => {
            socket.write_all(format!("CONNECT {host}:{port} HTTP/1.1\r\nHost: {host}:{port}\r\n\r\n").as_bytes()).await.unwrap();
            let mut head = Vec::new();
            while !head.ends_with(b"\r\n\r\n") {
                head.extend(read_exact(&mut socket, 1).await);
            }
            assert!(String::from_utf8_lossy(&head).starts_with("HTTP/1.1 200"), "{}", String::from_utf8_lossy(&head));
        }
        Tunnel::Socks5 => {
            socket.write_all(&[5, 1, 0]).await.unwrap();
            assert_eq!(read_exact(&mut socket, 2).await, vec![5, 0]);
            let mut command = vec![5, 1, 0, 3, host.len() as u8];
            command.extend(host.as_bytes());
            command.extend(port.to_be_bytes());
            socket.write_all(&command).await.unwrap();
            let reply = read_exact(&mut socket, 4).await;
            assert_eq!(reply[1], 0, "SOCKS5 success");
            let length = match reply[3] {
                1 => 4,
                4 => 16,
                _ => read_exact(&mut socket, 1).await[0] as usize,
            };
            read_exact(&mut socket, length + 2).await;
        }
    }
    socket
}

/// A backend that answers each line it reads with the line, and counts its connections.
struct LineEcho {
    port: u16,
    connections: Arc<AtomicUsize>,
}

async fn line_echo() -> LineEcho {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = listener.local_addr().unwrap().port();
    let connections = Arc::new(AtomicUsize::new(0));
    let counted = connections.clone();
    tokio::spawn(async move {
        while let Ok((mut socket, _)) = listener.accept().await {
            counted.fetch_add(1, Ordering::SeqCst);
            tokio::spawn(async move {
                let mut buf = [0u8; 1024];
                while let Ok(n) = socket.read(&mut buf).await {
                    if n == 0 || socket.write_all(&buf[..n]).await.is_err() {
                        break;
                    }
                }
            });
        }
    });
    LineEcho { port, connections }
}

/// A PostgreSQL-like backend: it answers an `SSLRequest` with `N`, a startup with authentication ok and ready, a query
/// with ready; the messages it received, in order, are kept.
async fn postgres_like() -> (u16, Arc<std::sync::Mutex<Vec<Vec<u8>>>>) {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = listener.local_addr().unwrap().port();
    let received = Arc::new(std::sync::Mutex::new(Vec::new()));
    let kept = received.clone();
    tokio::spawn(async move {
        while let Ok((mut socket, _)) = listener.accept().await {
            let kept = kept.clone();
            tokio::spawn(async move {
                let mut buf = [0u8; 1024];
                while let Ok(n) = socket.read(&mut buf).await {
                    if n == 0 {
                        break;
                    }
                    kept.lock().unwrap().push(buf[..n].to_vec());
                    let reply: &[u8] = match buf[0] {
                        0 if n == SSL_REQUEST.len() => b"N",
                        0 => AUTHENTICATION_OK_AND_READY,
                        _ => READY,
                    };
                    if socket.write_all(reply).await.is_err() {
                        break;
                    }
                }
            });
        }
    });
    (port, received)
}

async fn exchange(socket: &mut TcpStream, request: &[u8], reply: &[u8]) {
    socket.write_all(request).await.unwrap();
    assert_eq!(read_exact(socket, reply.len()).await, reply);
}

#[tokio::test]
async fn should_relay_a_client_first_binary_protocol_through_each_kind_of_tunnel() {
    for kind in TUNNELS {
        let (backend, received) = postgres_like().await;
        let server = common::start(&[("proxySetup", "false")]).await;
        let mut client = tunnel(kind, server.port, "127.0.0.1", backend).await;

        exchange(&mut client, &SSL_REQUEST, b"N").await;
        exchange(&mut client, STARTUP, AUTHENTICATION_OK_AND_READY).await;
        exchange(&mut client, QUERY, READY).await;

        assert_eq!(*received.lock().unwrap(), vec![SSL_REQUEST.to_vec(), STARTUP.to_vec(), QUERY.to_vec()], "{kind:?}: each message reached the destination as sent");
    }
}

#[tokio::test]
async fn should_relay_the_greeting_of_a_server_that_speaks_first_through_a_tunnel() {
    for kind in TUNNELS {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let backend = listener.local_addr().unwrap().port();
        let connections = Arc::new(AtomicUsize::new(0));
        let counted = connections.clone();
        tokio::spawn(async move {
            while let Ok((mut socket, _)) = listener.accept().await {
                counted.fetch_add(1, Ordering::SeqCst);
                tokio::spawn(async move {
                    socket.write_all(b"220 ready\n").await.unwrap();
                    let mut buf = [0u8; 256];
                    while let Ok(n) = socket.read(&mut buf).await {
                        if n == 0 {
                            break;
                        }
                        let mut reply = b"250 ".to_vec();
                        reply.extend_from_slice(&buf[..n]);
                        if socket.write_all(&reply).await.is_err() {
                            break;
                        }
                    }
                });
            }
        });
        let server = common::start(&[("proxySetup", "false"), ("forwardBinaryServerFirstWaitMillis", "200")]).await;
        let mut client = tunnel(kind, server.port, "127.0.0.1", backend).await;

        assert_eq!(read_line(&mut client).await, "220 ready\n", "{kind:?}: the client has sent nothing");
        client.write_all(b"HELO client\n").await.unwrap();
        assert_eq!(read_line(&mut client).await, "250 HELO client\n", "{kind:?}");
        assert_eq!(connections.load(Ordering::SeqCst), 1, "{kind:?}: one upstream connection");
    }
}

#[tokio::test]
async fn should_open_no_upstream_connection_for_a_silent_tunnel_by_default() {
    let backend = line_echo().await;
    let server = common::start(&[("proxySetup", "false")]).await;
    let mut client = tunnel(Tunnel::Connect, server.port, "127.0.0.1", backend.port).await;

    let mut byte = [0u8; 1];
    assert!(tokio::time::timeout(Duration::from_millis(1500), client.read(&mut byte)).await.is_err(), "nothing is sent to a silent client");
    assert_eq!(backend.connections.load(Ordering::SeqCst), 0);
    client.write_all(b"hello\n").await.unwrap();
    assert_eq!(read_line(&mut client).await, "hello\n");
}

#[tokio::test]
async fn should_answer_a_tunnelled_binary_message_from_an_expectation_and_log_it() {
    let server = common::start(&[("proxySetup", "false"), ("logLevel", "INFO")]).await;
    common::expect(server.port, &json!({"httpRequest": {"binaryData": "cGluZwo="}, "binaryResponse": {"binaryData": "cG9uZwo="}})).await;
    // nothing listens at the destination, so only the expectation can answer
    let unused = TcpListener::bind("127.0.0.1:0").await.unwrap().local_addr().unwrap().port();
    for kind in TUNNELS {
        let mut client = tunnel(kind, server.port, "127.0.0.1", unused).await;
        client.write_all(b"ping\n").await.unwrap();
        assert_eq!(read_line(&mut client).await, "pong\n", "{kind:?}");
    }
    let logs = common::send(server.port, "PUT", "/mockserver/retrieve?type=LOGS", "").await.body;
    assert!(logs.contains("received binary request"), "logged as a binary request: {logs}");
}

#[tokio::test]
async fn should_refuse_a_tunnelled_binary_connection_to_a_destination_the_forward_checks_block() {
    let backend = line_echo().await;
    let server = common::start(&[("proxySetup", "false"), ("forwardProxyBlockPrivateNetworks", "true")]).await;
    let mut client = tunnel(Tunnel::Connect, server.port, "127.0.0.1", backend.port).await;

    client.write_all(b"hello\n").await.unwrap();

    assert!(closed_by_server(&mut client).await, "the client's connection is closed");
    assert_eq!(backend.connections.load(Ordering::SeqCst), 0, "nothing reached the destination");
}

#[tokio::test]
async fn should_refuse_a_tunnelled_binary_connection_back_into_the_server_itself() {
    let server = common::start(&[("proxySetup", "false"), ("logLevel", "INFO")]).await;
    let mut refused = 0;
    for kind in TUNNELS {
        for host in ["127.0.0.1", "localhost"] {
            let mut client = tunnel(kind, server.port, host, server.port).await;
            // a SOCKS5 greeting, to open a tunnel inside this one
            client.write_all(&[5, 1, 0]).await.unwrap();
            assert!(closed_by_server(&mut client).await, "{kind:?} to {host}: the client's connection is closed");
            refused += 1;
        }
    }
    let logs = common::send(server.port, "PUT", "/mockserver/retrieve?type=LOGS", "").await.body;
    assert_eq!(logs.matches("MockServer's own listeners").count(), refused, "logged as refused: {logs}");
}

#[tokio::test]
async fn should_still_relay_tunnelled_binary_to_another_server() {
    let other = common::start(&[("proxySetup", "false")]).await;
    common::expect(other.port, &json!({"httpRequest": {"binaryData": "cGluZwo="}, "binaryResponse": {"binaryData": "cG9uZwo="}})).await;
    let server = common::start(&[("proxySetup", "false")]).await;
    for kind in TUNNELS {
        let mut client = tunnel(kind, server.port, "127.0.0.1", other.port).await;
        client.write_all(b"ping\n").await.unwrap();
        assert_eq!(read_line(&mut client).await, "pong\n", "{kind:?}");
    }
}

#[tokio::test]
async fn should_never_look_again_at_tunnelled_bytes_that_start_like_another_protocol() {
    let backend = line_echo().await;
    let decoy = line_echo().await;
    let server = common::start(&[("proxySetup", "false")]).await;
    let messages: Vec<Vec<u8>> = vec![
        format!("PROXIED_127.0.0.1:{}\n", decoy.port).into_bytes(),
        vec![5, 1, 0, b'\n'],
        vec![4, 1, 0, 80, 127, 0, 0, 1, b'u', 0, b'\n'],
    ];
    for kind in TUNNELS {
        for message in &messages {
            let mut client = tunnel(kind, server.port, "127.0.0.1", backend.port).await;
            client.write_all(message).await.unwrap();
            assert_eq!(read_exact(&mut client, message.len()).await, *message, "{kind:?}");
        }
    }
    assert_eq!(backend.connections.load(Ordering::SeqCst), 2 * messages.len(), "each tunnel reached its own destination");
    assert_eq!(decoy.connections.load(Ordering::SeqCst), 0, "none was re-targeted");
}

#[tokio::test]
async fn should_take_every_tunnelled_byte_as_http_when_assume_all_requests_are_http() {
    let backend = line_echo().await;
    let server = common::start(&[("proxySetup", "false"), ("assumeAllRequestsAreHttp", "true")]).await;
    let mut client = tunnel(Tunnel::Connect, server.port, "127.0.0.1", backend.port).await;

    client.write_all(b"hello\r\n\r\n").await.unwrap();

    assert!(read_exact(&mut client, 12).await.starts_with(b"HTTP/1.1 400"));
    assert_eq!(backend.connections.load(Ordering::SeqCst), 0);
}

#[tokio::test]
async fn should_still_relay_http_with_an_unusual_method_through_a_tunnel() {
    let server = common::start(&[("proxySetup", "false")]).await;
    common::expect(server.port, &json!({"httpRequest": {"method": "PROPFIND", "path": "/dav"}, "httpResponse": {"statusCode": 207}})).await;
    for kind in TUNNELS {
        let mut client = tunnel(kind, server.port, "127.0.0.1", server.port).await;
        client.write_all(b"PROPFIND /dav HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Length: 0\r\n\r\n").await.unwrap();
        assert_eq!(read_exact(&mut client, 12).await, b"HTTP/1.1 207", "{kind:?}");
    }
}
