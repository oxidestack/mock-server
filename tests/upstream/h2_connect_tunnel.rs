//! A CONNECT request inside an HTTP/2 stream (RFC 9113 section 8.5): answered `200`, the stream then carries the
//! tunnel's bytes both ways, with the proxy authentication of an HTTP/1.1 CONNECT (`ProxyAuthenticationEntryPointMatrixIntegrationTest`,
//! entry point `HTTP2_CONNECT`).

use bytes::Bytes;
use serde_json::json;
use tokio::io::{AsyncReadExt, AsyncWriteExt};

use crate::common;

const USERNAME: &str = "user";
const PASSWORD: &str = "pass";
const TARGET: &str = "mocked.example.test:80";

fn basic(username: &str, password: &str) -> String {
    use base64::Engine;
    format!("Basic {}", base64::engine::general_purpose::STANDARD.encode(format!("{username}:{password}")))
}

async fn proxy() -> common::Running {
    let server = common::start(&[("proxyAuthenticationUsername", USERNAME), ("proxyAuthenticationPassword", PASSWORD)]).await;
    common::expect(server.port, &json!({"httpRequest": {"path": "/hello"}, "httpResponse": {"statusCode": 201, "body": "hello"}})).await;
    server
}

/// The CONNECT of one HTTP/2 stream: its response, and the stream's two halves once it is open.
async fn connect_stream(port: u16, credentials: Option<&str>, end_stream: bool) -> (http::response::Parts, h2::SendStream<Bytes>, h2::RecvStream) {
    let socket = tokio::net::TcpStream::connect(("127.0.0.1", port)).await.unwrap();
    let (sender, connection) = h2::client::handshake(socket).await.unwrap();
    tokio::spawn(connection);
    let mut sender = sender.ready().await.unwrap();
    let mut request = http::Request::builder().method("CONNECT").uri(TARGET);
    if let Some(credentials) = credentials {
        request = request.header("proxy-authorization", credentials);
    }
    let (response, send) = sender.send_request(request.body(()).unwrap(), end_stream).unwrap();
    let response = tokio::time::timeout(std::time::Duration::from_secs(20), response).await.expect("a response").unwrap();
    let (parts, recv) = response.into_parts();
    (parts, send, recv)
}

async fn read_until(recv: &mut h2::RecvStream, text: &str) -> String {
    let mut seen = Vec::new();
    while !String::from_utf8_lossy(&seen).contains(text) {
        let chunk = tokio::time::timeout(std::time::Duration::from_secs(20), recv.data()).await.expect("data or the end").expect("the stream is open").unwrap();
        let _ = recv.flow_control().release_capacity(chunk.len());
        seen.extend_from_slice(&chunk);
    }
    String::from_utf8_lossy(&seen).into_owned()
}

/// What an HTTP/1.1 CONNECT with the same credentials is answered: the status line's code and `proxy-authenticate`.
async fn http1_connect(port: u16, credentials: Option<&str>) -> (u16, Option<String>) {
    let mut socket = tokio::net::TcpStream::connect(("127.0.0.1", port)).await.unwrap();
    let auth = credentials.map(|c| format!("Proxy-Authorization: {c}\r\n")).unwrap_or_default();
    socket.write_all(format!("CONNECT {TARGET} HTTP/1.1\r\nHost: {TARGET}\r\n{auth}\r\n").as_bytes()).await.unwrap();
    let mut head = Vec::new();
    while !head.ends_with(b"\r\n\r\n") {
        head.push(socket.read_u8().await.unwrap());
    }
    let head = String::from_utf8_lossy(&head).into_owned();
    let status = head.split(' ').nth(1).unwrap().parse().unwrap();
    let challenge = head.lines().find_map(|l| l.split_once(": ").filter(|(n, _)| n.eq_ignore_ascii_case("proxy-authenticate")).map(|(_, v)| v.to_string()));
    (status, challenge)
}

#[tokio::test(flavor = "multi_thread")]
async fn an_authorised_connect_stream_tunnels_bytes_both_ways() {
    let server = proxy().await;
    let (head, mut send, mut recv) = connect_stream(server.port, Some(&basic(USERNAME, PASSWORD)), false).await;
    assert_eq!(head.status, 200);
    send.send_data(Bytes::from_static(b"GET /hello HTTP/1.1\r\nHost: mocked.example.test\r\n\r\n"), false).unwrap();
    let answer = read_until(&mut recv, "hello").await;
    assert!(answer.starts_with("HTTP/1.1 201"), "the tunnelled request is served: {answer}");
    // a second exchange on the same tunnel
    send.send_data(Bytes::from_static(b"GET /hello HTTP/1.1\r\nHost: mocked.example.test\r\n\r\n"), true).unwrap();
    assert!(read_until(&mut recv, "hello").await.starts_with("HTTP/1.1 201"));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_connect_stream_that_ends_with_its_headers_is_answered_200_and_ends() {
    let server = proxy().await;
    let (head, _send, mut recv) = connect_stream(server.port, Some(&basic(USERNAME, PASSWORD)), true).await;
    assert_eq!(head.status, 200);
    let ended = tokio::time::timeout(std::time::Duration::from_secs(20), recv.data()).await.expect("the stream ends");
    assert!(ended.is_none(), "nothing came back on a tunnel that had nothing sent");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_connect_stream_without_or_with_wrong_credentials_is_refused_as_an_http1_connect_is() {
    let server = proxy().await;
    let wrong = basic(USERNAME, "not-the-password");
    for credentials in [None, Some(wrong.as_str())] {
        let (status, challenge) = http1_connect(server.port, credentials).await;
        assert_eq!(status, 407);
        for end_stream in [true, false] {
            let (head, _send, _recv) = connect_stream(server.port, credentials, end_stream).await;
            assert_eq!(head.status.as_u16(), status, "{credentials:?}");
            assert_eq!(head.headers.get("proxy-authenticate").map(|v| v.to_str().unwrap().to_string()), challenge, "{credentials:?}");
        }
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_connect_stream_needs_no_credentials_when_none_are_configured() {
    let server = common::start(&[]).await;
    let (head, _send, _recv) = connect_stream(server.port, None, true).await;
    assert_eq!(head.status, 200);
}

#[tokio::test(flavor = "multi_thread")]
async fn an_ordinary_request_on_the_same_connection_is_unaffected() {
    let server = proxy().await;
    let socket = tokio::net::TcpStream::connect(("127.0.0.1", server.port)).await.unwrap();
    let (sender, connection) = h2::client::handshake(socket).await.unwrap();
    tokio::spawn(connection);
    let mut sender = sender.ready().await.unwrap();
    let request = http::Request::builder().uri(format!("http://127.0.0.1:{}/hello", server.port)).header("proxy-authorization", basic(USERNAME, PASSWORD)).body(()).unwrap();
    let (response, _) = sender.send_request(request, true).unwrap();
    assert_eq!(response.await.unwrap().status(), 201);
}
