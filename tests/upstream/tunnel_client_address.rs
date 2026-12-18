//! A request through a CONNECT or SOCKS tunnel is recorded with the address of the client that opened the tunnel
//! (upstream 969151d5, 9.3.0), over HTTP/1.1 and HTTP/2, never the loopback leg's, and neither `X-Forwarded-For` nor
//! anything sent inside the tunnel changes it.

use serde_json::json;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;

use crate::common;

const HOST: &str = "mocked.example.test";

async fn server() -> common::Running {
    let server = common::start(&[]).await;
    let template = "{'statusCode': 200, 'body': '$request.remoteAddress'}";
    common::expect(server.port, &json!({"httpRequest": {"path": "/hello"}, "httpResponseTemplate": {"templateType": "VELOCITY", "template": template}})).await;
    server
}

async fn read_until(socket: &mut TcpStream, end: &[u8]) -> Vec<u8> {
    let mut buf = Vec::new();
    let read = async {
        while !buf.ends_with(end) {
            buf.push(socket.read_u8().await.unwrap());
        }
    };
    tokio::time::timeout(std::time::Duration::from_secs(15), read).await.expect("bytes arrive");
    buf
}

/// The body of the response read to its end.
async fn http1_body(socket: &mut TcpStream) -> String {
    let mut all = Vec::new();
    tokio::time::timeout(std::time::Duration::from_secs(15), socket.read_to_end(&mut all)).await.expect("the tunnel ends").unwrap();
    let text = String::from_utf8_lossy(&all).into_owned();
    text.split_once("\r\n\r\n").map(|(_, b)| b.to_string()).unwrap_or(text)
}

async fn through_connect(port: u16) -> TcpStream {
    let mut socket = TcpStream::connect(("127.0.0.1", port)).await.unwrap();
    socket.write_all(format!("CONNECT {HOST}:80 HTTP/1.1\r\nHost: {HOST}:80\r\n\r\n").as_bytes()).await.unwrap();
    let head = read_until(&mut socket, b"\r\n\r\n").await;
    assert!(String::from_utf8_lossy(&head).starts_with("HTTP/1.1 200"));
    socket
}

fn client_address(socket: &TcpStream) -> String {
    socket.local_addr().unwrap().to_string()
}

#[tokio::test(flavor = "multi_thread")]
async fn a_connect_tunnel_records_the_clients_address() {
    let server = server().await;
    let mut socket = through_connect(server.port).await;
    let client = client_address(&socket);
    socket.write_all(format!("GET /hello HTTP/1.1\r\nHost: {HOST}\r\nX-Forwarded-For: 203.0.113.9\r\nConnection: close\r\n\r\n").as_bytes()).await.unwrap();
    assert_eq!(http1_body(&mut socket).await, client);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_socks5_tunnel_records_the_clients_address() {
    let server = server().await;
    let mut socket = TcpStream::connect(("127.0.0.1", server.port)).await.unwrap();
    socket.write_all(&[5, 1, 0]).await.unwrap();
    let mut greeting = [0u8; 2];
    socket.read_exact(&mut greeting).await.unwrap();
    let mut request = vec![5, 1, 0, 3, HOST.len() as u8];
    request.extend(HOST.as_bytes());
    request.extend(80u16.to_be_bytes());
    socket.write_all(&request).await.unwrap();
    let mut reply = [0u8; 4];
    socket.read_exact(&mut reply).await.unwrap();
    assert_eq!(reply[1], 0);
    let mut rest = vec![0u8; 1 + HOST.len() + 2];
    socket.read_exact(&mut rest).await.unwrap();
    let client = client_address(&socket);
    socket.write_all(format!("GET /hello HTTP/1.1\r\nHost: {HOST}\r\nConnection: close\r\n\r\n").as_bytes()).await.unwrap();
    assert_eq!(http1_body(&mut socket).await, client);
}

#[tokio::test(flavor = "multi_thread")]
async fn every_stream_of_an_http2_tunnel_records_the_same_address() {
    let server = server().await;
    let socket = through_connect(server.port).await;
    let client = client_address(&socket);
    let (sender, connection) = h2::client::handshake(socket).await.unwrap();
    tokio::spawn(connection);
    let mut sender = sender.ready().await.unwrap();
    for _ in 0..2 {
        let request = http::Request::builder().uri(format!("http://{HOST}/hello")).body(()).unwrap();
        let (response, _) = sender.send_request(request, true).unwrap();
        let response = response.await.unwrap();
        let mut body = response.into_body();
        let mut text = Vec::new();
        while let Some(chunk) = body.data().await {
            text.extend_from_slice(&chunk.unwrap());
        }
        assert_eq!(String::from_utf8(text).unwrap(), client);
    }
}
