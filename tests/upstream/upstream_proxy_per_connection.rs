//! `UpstreamProxyLookedUpPerConnectionIntegrationTest`: a proxy set by name in `forwardHttpProxy`,
//! `forwardHttpsProxy` or `forwardSocksProxy` is looked up for each connection made to it, not once at startup. A
//! name that does not resolve when the server starts still lets it start; forwards fail while it does not resolve,
//! reach the proxy once it does, and follow it to a new address. Upstream resolves from a JVM hosts file in a child
//! JVM; here the server runs in this process and the names are pinned with `mock_server::set_test_host`.

use std::net::{IpAddr, Ipv4Addr, Ipv6Addr, SocketAddr};
use std::sync::{Arc, Mutex};

use serde_json::json;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};

use crate::common;

#[derive(Clone, Copy, Debug)]
enum Kind {
    Http,
    Connect,
    Socks5,
}

impl Kind {
    fn property(self) -> &'static str {
        match self {
            Kind::Http => "forwardHttpProxy",
            Kind::Connect => "forwardHttpsProxy",
            Kind::Socks5 => "forwardSocksProxy",
        }
    }
}

/// A proxy of one kind that records what it was asked to reach and carries it there.
struct Proxy {
    port: u16,
    seen: Arc<Mutex<Vec<String>>>,
}

impl Proxy {
    fn seen(&self) -> usize {
        self.seen.lock().unwrap().len()
    }
}

async fn start_proxy(kind: Kind, at: SocketAddr) -> Option<Proxy> {
    let listener = TcpListener::bind(at).await.ok()?;
    let port = listener.local_addr().unwrap().port();
    let seen: Arc<Mutex<Vec<String>>> = Default::default();
    let recorded = seen.clone();
    tokio::spawn(async move {
        while let Ok((socket, _)) = listener.accept().await {
            tokio::spawn(serve(kind, socket, recorded.clone()));
        }
    });
    Some(Proxy { port, seen })
}

async fn head(socket: &mut TcpStream) -> Option<String> {
    let mut head = Vec::new();
    let mut byte = [0u8; 1];
    while !head.ends_with(b"\r\n\r\n") {
        socket.read_exact(&mut byte).await.ok()?;
        head.push(byte[0]);
    }
    Some(String::from_utf8_lossy(&head).into_owned())
}

async fn serve(kind: Kind, mut socket: TcpStream, seen: Arc<Mutex<Vec<String>>>) {
    match kind {
        Kind::Http => {
            let Some(head) = head(&mut socket).await else { return };
            seen.lock().unwrap().push(head.lines().next().unwrap_or_default().to_string());
            let _ = socket.write_all(b"HTTP/1.1 200 OK\r\ncontent-length: 5\r\nconnection: close\r\n\r\nproxy").await;
        }
        Kind::Connect => {
            let Some(head) = head(&mut socket).await else { return };
            let authority = head.split(' ').nth(1).unwrap_or_default().to_string();
            seen.lock().unwrap().push(authority.clone());
            let Ok(mut target) = TcpStream::connect(authority).await else { return };
            if socket.write_all(b"HTTP/1.1 200 Connection established\r\n\r\n").await.is_err() {
                return;
            }
            let _ = tokio::io::copy_bidirectional(&mut socket, &mut target).await;
        }
        Kind::Socks5 => {
            let mut greeting = [0u8; 2];
            if socket.read_exact(&mut greeting).await.is_err() {
                return;
            }
            let mut methods = vec![0u8; greeting[1] as usize];
            if socket.read_exact(&mut methods).await.is_err() || socket.write_all(&[5, 0]).await.is_err() {
                return;
            }
            let mut request = [0u8; 4];
            if socket.read_exact(&mut request).await.is_err() {
                return;
            }
            let host = match request[3] {
                1 => {
                    let mut a = [0u8; 4];
                    if socket.read_exact(&mut a).await.is_err() {
                        return;
                    }
                    Ipv4Addr::from(a).to_string()
                }
                3 => {
                    let mut len = [0u8; 1];
                    if socket.read_exact(&mut len).await.is_err() {
                        return;
                    }
                    let mut name = vec![0u8; len[0] as usize];
                    if socket.read_exact(&mut name).await.is_err() {
                        return;
                    }
                    String::from_utf8_lossy(&name).into_owned()
                }
                _ => return,
            };
            let mut port = [0u8; 2];
            if socket.read_exact(&mut port).await.is_err() {
                return;
            }
            let authority = format!("{host}:{}", u16::from_be_bytes(port));
            seen.lock().unwrap().push(authority.clone());
            let Ok(mut target) = TcpStream::connect(authority).await else { return };
            if socket.write_all(&[5, 0, 0, 1, 0, 0, 0, 0, 0, 0]).await.is_err() {
                return;
            }
            let _ = tokio::io::copy_bidirectional(&mut socket, &mut target).await;
        }
    }
}

/// A plain HTTP destination answering `destination`; with `tls`, one that closes each connection at once, as the
/// handshake the forward starts is not one it can answer.
async fn destination(tls: bool) -> u16 {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = listener.local_addr().unwrap().port();
    tokio::spawn(async move {
        while let Ok((mut socket, _)) = listener.accept().await {
            if tls {
                continue;
            }
            tokio::spawn(async move {
                if head(&mut socket).await.is_some() {
                    let _ = socket.write_all(b"HTTP/1.1 200 OK\r\ncontent-length: 11\r\nconnection: close\r\n\r\ndestination").await;
                }
            });
        }
    });
    port
}

/// A server forwarding `path` to the destination: over TLS for `forwardHttpsProxy`, which carries only secure
/// requests (the destination does not speak TLS, so that forward ends in an error after the tunnel is open).
async fn forward(kind: Kind, proxy: &str, target: u16) -> (common::Running, String) {
    let running = common::start(&[(kind.property(), proxy), ("logLevel", "WARN")]).await;
    let path = format!("/target-{}", kind.property());
    common::expect(running.port, &json!({"httpRequest": {"path": path}, "httpForward": {"host": "127.0.0.1", "port": target, "scheme": if matches!(kind, Kind::Connect) { "HTTPS" } else { "HTTP" }}})).await;
    (running, path)
}

/// Sends the request; whether the forward was answered by the destination or the HTTP proxy.
async fn answered(running: &common::Running, path: &str) -> bool {
    let r = common::send(running.port, "GET", path, "").await;
    r.status == 200 && (r.body == "destination" || r.body == "proxy")
}

async fn scenario(kind: Kind) {
    let target = destination(matches!(kind, Kind::Connect)).await;
    let name = kind.property().to_lowercase();
    let (absent, moving) = (format!("absent-{name}.upstream-proxy.test"), format!("moving-{name}.upstream-proxy.test"));
    let carries = !matches!(kind, Kind::Connect);

    // absent at startup: the server starts, forwards fail while the name does not resolve, then reach the proxy
    let proxy = start_proxy(kind, "127.0.0.1:0".parse().unwrap()).await.unwrap();
    mock_server::set_test_host(&absent, None);
    let (running, path) = forward(kind, &format!("{absent}:{}", proxy.port), target).await;
    assert!(!answered(&running, &path).await, "{kind:?}: a forward fails while the proxy name does not resolve");
    assert_eq!(proxy.seen(), 0, "{kind:?}");
    mock_server::set_test_host(&absent, Some(IpAddr::V4(Ipv4Addr::LOCALHOST)));
    let reached = answered(&running, &path).await;
    assert_eq!(reached, carries, "{kind:?}");
    assert_eq!(proxy.seen(), 1, "{kind:?}: carried by the proxy once its name resolves");
    running.server.shutdown().await;

    // moved: 127.0.0.1 first, then a second loopback address on the same port (127.0.0.2 on Linux, ::1 on macOS)
    let first = start_proxy(kind, "127.0.0.1:0".parse().unwrap()).await.unwrap();
    let mut second = None;
    for candidate in [IpAddr::V4(Ipv4Addr::new(127, 0, 0, 2)), IpAddr::V6(Ipv6Addr::LOCALHOST)] {
        if let Some(proxy) = start_proxy(kind, SocketAddr::new(candidate, first.port)).await {
            second = Some((candidate, proxy));
            break;
        }
    }
    let Some((moved_to, second)) = second else {
        eprintln!("{kind:?}: no second loopback address on port {}; the move is not checked", first.port);
        return;
    };
    mock_server::set_test_host(&moving, Some(IpAddr::V4(Ipv4Addr::LOCALHOST)));
    let (running, path) = forward(kind, &format!("{moving}:{}", first.port), target).await;
    answered(&running, &path).await;
    assert_eq!((first.seen(), second.seen()), (1, 0), "{kind:?}: before the move");
    mock_server::set_test_host(&moving, Some(moved_to));
    answered(&running, &path).await;
    assert_eq!((first.seen(), second.seen()), (1, 1), "{kind:?}: after the move, forwards follow the proxy");
    running.server.shutdown().await;
}

#[tokio::test(flavor = "multi_thread")]
async fn http_proxy_name_is_looked_up_per_connection() {
    scenario(Kind::Http).await;
}

#[tokio::test(flavor = "multi_thread")]
async fn connect_proxy_name_is_looked_up_per_connection() {
    scenario(Kind::Connect).await;
}

#[tokio::test(flavor = "multi_thread")]
async fn socks5_proxy_name_is_looked_up_per_connection() {
    scenario(Kind::Socks5).await;
}
