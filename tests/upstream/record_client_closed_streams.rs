//! `recordClientClosedStreamsComplete` (upstream 6d5f2b687 with its review fixes): a streamed forward whose client
//! closes it part way is recorded complete, with its chunk delays and `x-mockserver-stream-closed-by-client`; off, and
//! for any close MockServer makes, it stays truncated. A close-delimited upstream is covered like a chunked one.

use std::time::Duration;

use serde_json::{Value, json};
use tokio::io::{AsyncReadExt, AsyncWriteExt};

use crate::common;

/// An upstream answering its one connection with a `text/event-stream`, an event every 20 ms for as long as the
/// connection takes them: chunked, or (`close_delimited`) ended by closing the connection.
async fn endless_upstream(close_delimited: bool) -> u16 {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = listener.local_addr().unwrap().port();
    tokio::spawn(async move {
        let (mut socket, _) = listener.accept().await.unwrap();
        let mut head = Vec::new();
        while !head.ends_with(b"\r\n\r\n") {
            head.push(socket.read_u8().await.unwrap());
        }
        let head: &[u8] = if close_delimited {
            b"HTTP/1.1 200 OK\r\ncontent-type: text/event-stream\r\nconnection: close\r\n\r\n"
        } else {
            b"HTTP/1.1 200 OK\r\ncontent-type: text/event-stream\r\ntransfer-encoding: chunked\r\n\r\n"
        };
        if socket.write_all(head).await.is_ok() {
            loop {
                let event = b"data: more\n\n";
                let chunk = if close_delimited { event.to_vec() } else { [format!("{:x}\r\n", event.len()).into_bytes(), event.to_vec(), b"\r\n".to_vec()].concat() };
                if socket.write_all(&chunk).await.is_err() {
                    break;
                }
                tokio::time::sleep(Duration::from_millis(20)).await;
            }
        }
    });
    port
}

async fn server_forwarding(property: &str, close_delimited: bool) -> (common::Running, u16) {
    let server = common::start(&[("streamingResponsesEnabled", "true"), ("recordClientClosedStreamsComplete", property)]).await;
    let upstream = endless_upstream(close_delimited).await;
    common::expect(server.port, &json!({"httpRequest": {"path": "/forward/.*"}, "httpForward": {"host": "127.0.0.1", "port": upstream}})).await;
    (server, upstream)
}

/// The headers of the one forward recorded, once it has been.
async fn recorded_headers(port: u16) -> Vec<String> {
    let mut last = String::new();
    for _ in 0..100 {
        let body = common::send(port, "PUT", "/mockserver/retrieve?type=RECORDED_EXPECTATIONS", "{}").await.body;
        last = body.clone();
        let recorded: Value = serde_json::from_str(&body).unwrap();
        if let Some(headers) = recorded.get(0).map(|r| &r["httpResponse"]["headers"]).filter(|h| !h.is_null()) {
            return match headers {
                Value::Array(list) => list.iter().map(|h| h["name"].as_str().unwrap().to_ascii_lowercase()).collect(),
                other => other.as_object().unwrap().keys().map(|k| k.to_ascii_lowercase()).collect(),
            };
        }
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
    panic!("the forward was recorded: {last}");
}

async fn http1_client_leaves(port: u16, upstream: u16) {
    let mut socket = tokio::net::TcpStream::connect(("127.0.0.1", port)).await.unwrap();
    socket.write_all(format!("GET /forward/endless HTTP/1.1\r\nHost: 127.0.0.1:{upstream}\r\nAccept: text/event-stream\r\n\r\n").as_bytes()).await.unwrap();
    let mut buffer = [0u8; 4096];
    let mut seen = Vec::new();
    // a few events, so the chunk delays have something to record
    while String::from_utf8_lossy(&seen).matches("data: more").count() < 3 {
        let read = tokio::time::timeout(Duration::from_secs(20), socket.read(&mut buffer)).await.unwrap().unwrap();
        assert!(read > 0, "the stream is open");
        seen.extend_from_slice(&buffer[..read]);
    }
    // an abortive close: the next write to this connection fails
    #[allow(deprecated)]
    socket.set_linger(Some(Duration::ZERO)).unwrap();
}

#[tokio::test(flavor = "multi_thread")]
async fn http1_client_close_is_recorded_complete_when_on() {
    let (server, upstream) = server_forwarding("true", false).await;
    http1_client_leaves(server.port, upstream).await;
    let headers = recorded_headers(server.port).await;
    assert!(headers.contains(&"x-mockserver-stream-closed-by-client".to_string()), "{headers:?}");
    assert!(headers.contains(&"x-mockserver-chunk-delays-ms".to_string()), "{headers:?}");
    assert!(!headers.contains(&"x-mockserver-stream-truncated".to_string()), "{headers:?}");
    server.server.shutdown().await;
}

#[tokio::test(flavor = "multi_thread")]
async fn http1_client_close_stays_truncated_when_off() {
    let (server, upstream) = server_forwarding("false", false).await;
    http1_client_leaves(server.port, upstream).await;
    let headers = recorded_headers(server.port).await;
    assert!(headers.contains(&"x-mockserver-stream-truncated".to_string()), "{headers:?}");
    assert!(!headers.contains(&"x-mockserver-stream-closed-by-client".to_string()), "{headers:?}");
    server.server.shutdown().await;
}

#[tokio::test(flavor = "multi_thread")]
async fn close_delimited_upstream_is_truncated_when_off_and_complete_when_the_client_closed_it_on() {
    for (property, closed_by_client) in [("false", false), ("true", true)] {
        let (server, upstream) = server_forwarding(property, true).await;
        http1_client_leaves(server.port, upstream).await;
        let headers = recorded_headers(server.port).await;
        assert_eq!(headers.contains(&"x-mockserver-stream-closed-by-client".to_string()), closed_by_client, "{property}: {headers:?}");
        assert_eq!(headers.contains(&"x-mockserver-stream-truncated".to_string()), !closed_by_client, "{property}: {headers:?}");
        server.server.shutdown().await;
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn http2_client_reset_is_recorded_complete_when_on_and_truncated_when_off() {
    for (property, closed_by_client) in [("true", true), ("false", false)] {
        let (server, upstream) = server_forwarding(property, false).await;
        let socket = tokio::net::TcpStream::connect(("127.0.0.1", server.port)).await.unwrap();
        let (mut sender, connection) = h2::client::handshake(socket).await.unwrap();
        let driver = tokio::spawn(connection);
        let request = http::Request::builder().uri(format!("http://127.0.0.1:{upstream}/forward/endless")).body(()).unwrap();
        let (response, _) = sender.send_request(request, true).unwrap();
        let mut body = response.await.unwrap().into_body();
        for _ in 0..3 {
            tokio::time::timeout(Duration::from_secs(20), body.data()).await.unwrap().unwrap().unwrap();
        }
        // dropping the unfinished body resets the stream
        drop(body);
        let headers = recorded_headers(server.port).await;
        assert_eq!(headers.contains(&"x-mockserver-stream-closed-by-client".to_string()), closed_by_client, "{property}: {headers:?}");
        assert_eq!(headers.contains(&"x-mockserver-stream-truncated".to_string()), !closed_by_client, "{property}: {headers:?}");
        driver.abort();
        server.server.shutdown().await;
    }
}

/// How an HTTP/3 client leaves a stream it has read a few events of.
#[derive(Clone, Copy)]
enum H3Leaves {
    /// An application close of the QUIC connection (`CONNECTION_CLOSE` with an application error code).
    ClosesConnection,
}

async fn http3_client_leaves(h3: u16, upstream: u16, how: H3Leaves) {
    let mut tls = rustls::ClientConfig::builder_with_provider(std::sync::Arc::new(rustls::crypto::ring::default_provider()))
        .with_protocol_versions(&[&rustls::version::TLS13])
        .unwrap()
        .dangerous()
        .with_custom_certificate_verifier(std::sync::Arc::new(crate::http3_mcp::TrustAll))
        .with_no_client_auth();
    tls.alpn_protocols = vec![b"h3".to_vec()];
    let crypto = quinn::crypto::rustls::QuicClientConfig::try_from(tls).unwrap();
    let mut endpoint = quinn::Endpoint::client("127.0.0.1:0".parse().unwrap()).unwrap();
    endpoint.set_default_client_config(quinn::ClientConfig::new(std::sync::Arc::new(crypto)));
    let connection = endpoint.connect(([127, 0, 0, 1], h3).into(), "localhost").unwrap().await.unwrap();
    let (mut driver, mut sender) = h3::client::new(h3_quinn::Connection::new(connection.clone())).await.unwrap();
    let drive = tokio::spawn(async move { std::future::poll_fn(|cx| driver.poll_close(cx)).await });
    let request = http::Request::builder().uri(format!("https://127.0.0.1:{h3}/forward/endless?{upstream}")).body(()).unwrap();
    let mut stream = sender.send_request(request).await.unwrap();
    stream.finish().await.unwrap();
    stream.recv_response().await.unwrap();
    for _ in 0..3 {
        tokio::time::timeout(Duration::from_secs(20), stream.recv_data()).await.unwrap().unwrap().expect("the stream is open");
    }
    match how {
        H3Leaves::ClosesConnection => connection.close(0u32.into(), b""),
    }
    // let the close reach the server before this client goes
    tokio::time::sleep(Duration::from_millis(500)).await;
    drop(stream);
    drop(sender);
    drive.abort();
    endpoint.close(0u32.into(), b"");
}

#[tokio::test(flavor = "multi_thread")]
async fn http3_client_close_is_recorded_complete_when_on_and_truncated_when_off() {
    // h3-quinn 0.0.10 panics in `stop_sending` after a `recv_data`, so a STOP_SENDING from this client is not tested
    for how in [H3Leaves::ClosesConnection] {
        for (property, closed_by_client) in [("true", true), ("false", false)] {
            let upstream = endless_upstream(false).await;
            let (server, h3) = common::start_with_http3(&[("streamingResponsesEnabled", "true"), ("recordClientClosedStreamsComplete", property)]).await;
            common::expect(server.port, &json!({"httpRequest": {"path": "/forward/.*"}, "httpForward": {"host": "127.0.0.1", "port": upstream}})).await;
            http3_client_leaves(h3, upstream, how).await;
            let headers = recorded_headers(server.port).await;
            let case = format!("{property}, {}", "connection close");
            assert_eq!(headers.contains(&"x-mockserver-stream-closed-by-client".to_string()), closed_by_client, "{case}: {headers:?}");
            assert_eq!(headers.contains(&"x-mockserver-stream-truncated".to_string()), !closed_by_client, "{case}: {headers:?}");
            assert!(!closed_by_client || headers.contains(&"x-mockserver-chunk-delays-ms".to_string()), "{case}: {headers:?}");
            server.server.shutdown().await;
        }
    }
}

/// A close-delimited upstream answer that MockServer closes itself (a write stall: the client reads nothing) is
/// truncated, with the property off and on (upstream 396150e9d).
#[tokio::test(flavor = "multi_thread")]
async fn close_delimited_upstream_closed_by_a_write_stall_is_truncated_off_and_on() {
    for property in ["false", "true"] {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let upstream = listener.local_addr().unwrap().port();
        tokio::spawn(async move {
            let (mut socket, _) = listener.accept().await.unwrap();
            let mut head = Vec::new();
            while !head.ends_with(b"\r\n\r\n") {
                head.push(socket.read_u8().await.unwrap());
            }
            if socket.write_all(b"HTTP/1.1 200 OK\r\ncontent-type: text/event-stream\r\nconnection: close\r\n\r\n").await.is_ok() {
                let block = vec![b'x'; 64 * 1024];
                while socket.write_all(&block).await.is_ok() {}
            }
        });
        let server = common::start(&[("streamingResponsesEnabled", "true"), ("responseWriteStallTimeoutMillis", "500"), ("recordClientClosedStreamsComplete", property)]).await;
        common::expect(server.port, &json!({"httpRequest": {"path": "/forward/.*"}, "httpForward": {"host": "127.0.0.1", "port": upstream}})).await;
        let mut socket = tokio::net::TcpStream::connect(("127.0.0.1", server.port)).await.unwrap();
        socket.write_all(format!("GET /forward/endless HTTP/1.1\r\nHost: 127.0.0.1:{upstream}\r\nAccept: text/event-stream\r\n\r\n").as_bytes()).await.unwrap();
        // the client reads nothing, so MockServer's writes stall and it closes the connection
        let headers = recorded_headers(server.port).await;
        assert!(headers.contains(&"x-mockserver-stream-truncated".to_string()), "{property}: {headers:?}");
        assert!(!headers.contains(&"x-mockserver-stream-closed-by-client".to_string()), "{property}: {headers:?}");
        drop(socket);
        server.server.shutdown().await;
    }
}
