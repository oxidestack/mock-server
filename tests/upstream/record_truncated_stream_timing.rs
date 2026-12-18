//! `recordTruncatedStreamTiming` (upstream 61cb2cf68): a streamed forward recorded truncated (the upstream closes
//! without ending, goes idle, or the capture limit is passed) keeps the chunk delays of the chunks captured before the
//! cut, and is still marked truncated; off, the timing is dropped as before.

use std::time::Duration;

use serde_json::{Value, json};
use tokio::io::{AsyncReadExt, AsyncWriteExt};

use crate::common;

/// How an upstream's stream stops.
#[derive(Clone, Copy)]
enum Cut {
    /// the connection closes without the chunked body's last chunk, part way through a fifth event
    Close,
    /// the connection stays open and quiet
    Idle,
    /// a fifth event follows, for a capture limit to pass
    More,
    /// events follow for as long as the connection takes them
    Endless,
}

/// An upstream answering its one connection with a chunked `text/event-stream` of three events 150 ms apart, then
/// a fourth cut off part way (`Cut::Close`), nothing (`Cut::Idle`), or a few whole ones (`Cut::More`).
async fn upstream(cut: Cut) -> u16 {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = listener.local_addr().unwrap().port();
    tokio::spawn(async move {
        let (mut socket, _) = listener.accept().await.unwrap();
        let mut head = Vec::new();
        while !head.ends_with(b"\r\n\r\n") {
            head.push(socket.read_u8().await.unwrap());
        }
        let chunk = |text: &str| format!("{:x}\r\n{text}\r\n", text.len()).into_bytes();
        socket.write_all(b"HTTP/1.1 200 OK\r\ncontent-type: text/event-stream\r\ntransfer-encoding: chunked\r\n\r\n").await.unwrap();
        for event in 0..3 {
            socket.write_all(&chunk(&format!("data: event{event}\n\n"))).await.unwrap();
            tokio::time::sleep(Duration::from_millis(150)).await;
        }
        match cut {
            Cut::Close => {
                socket.write_all(&chunk("data: ev")).await.unwrap();
            }
            Cut::Idle => {
                tokio::time::sleep(Duration::from_secs(30)).await;
            }
            Cut::Endless => {
                let mut event = 3;
                while socket.write_all(&chunk(&format!("data: event{event}\n\n"))).await.is_ok() {
                    event += 1;
                    tokio::time::sleep(Duration::from_millis(150)).await;
                }
            }
            Cut::More => {
                for event in 3..6 {
                    let _ = socket.write_all(&chunk(&format!("data: event{event}\n\n"))).await;
                    tokio::time::sleep(Duration::from_millis(150)).await;
                }
            }
        }
    });
    port
}

/// Records the one forward of `cut` and returns the recorded expectation.
async fn recorded(cut: Cut, property: &str, extra: &[(&str, &str)]) -> Value {
    recorded_after(cut, property, extra, false).await
}

/// As `recorded`; with `client_leaves` the client resets its connection after the third event instead of reading to
/// the end.
async fn recorded_after(cut: Cut, property: &str, extra: &[(&str, &str)], client_leaves: bool) -> Value {
    let mut properties = vec![("streamingResponsesEnabled", "true"), ("recordTruncatedStreamTiming", property)];
    properties.extend_from_slice(extra);
    let server = common::start(&properties).await;
    let upstream = upstream(cut).await;
    common::expect(server.port, &json!({"httpRequest": {"path": "/cut"}, "httpForward": {"host": "127.0.0.1", "port": upstream}})).await;
    let mut socket = tokio::net::TcpStream::connect(("127.0.0.1", server.port)).await.unwrap();
    socket.write_all(b"GET /cut HTTP/1.1\r\nHost: localhost\r\nAccept: text/event-stream\r\n\r\n").await.unwrap();
    let mut rest = Vec::new();
    if client_leaves {
        let mut buffer = [0u8; 4096];
        while String::from_utf8_lossy(&rest).matches("data: event").count() < 3 {
            let read = tokio::time::timeout(Duration::from_secs(20), socket.read(&mut buffer)).await.unwrap().unwrap();
            assert!(read > 0, "the stream is open");
            rest.extend_from_slice(&buffer[..read]);
        }
        #[allow(deprecated)]
        socket.set_linger(Some(Duration::ZERO)).unwrap();
        drop(socket);
    } else {
        let _ = tokio::time::timeout(Duration::from_secs(20), socket.read_to_end(&mut rest)).await;
    }
    let mut last = Value::Null;
    for _ in 0..100 {
        let body = common::send(server.port, "PUT", "/mockserver/retrieve?type=RECORDED_EXPECTATIONS", "{}").await.body;
        let list: Value = serde_json::from_str(&body).unwrap();
        if let Some(first) = list.get(0) {
            last = first.clone();
            break;
        }
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
    server.server.shutdown().await;
    assert!(!last.is_null(), "the forward was recorded");
    last
}

fn header(expectation: &Value, name: &str) -> Option<String> {
    let headers = &expectation["httpResponse"]["headers"];
    let value = match headers {
        Value::Array(list) => list.iter().find(|h| h["name"].as_str().is_some_and(|n| n.eq_ignore_ascii_case(name)))?["values"][0].clone(),
        other => other.as_object()?.iter().find(|(k, _)| k.eq_ignore_ascii_case(name))?.1[0].clone(),
    };
    value.as_str().map(str::to_string)
}

fn delays(expectation: &Value) -> Vec<u64> {
    header(expectation, "x-mockserver-chunk-delays-ms").unwrap().split(',').map(|d| d.trim().parse().unwrap()).collect()
}

#[tokio::test(flavor = "multi_thread")]
async fn an_upstream_close_keeps_the_timing_of_the_chunks_before_it_when_on() {
    let recorded = recorded(Cut::Close, "true", &[]).await;
    assert_eq!(header(&recorded, "x-mockserver-stream-truncated").as_deref(), Some("true"));
    let delays = delays(&recorded);
    assert_eq!(delays.len(), 4, "{delays:?}");
    assert!(delays[1..].iter().all(|d| (100..2000).contains(d)), "{delays:?}");
}

#[tokio::test(flavor = "multi_thread")]
async fn an_upstream_close_drops_the_timing_when_off() {
    let recorded = recorded(Cut::Close, "false", &[]).await;
    assert_eq!(header(&recorded, "x-mockserver-stream-truncated").as_deref(), Some("true"));
    assert_eq!(header(&recorded, "x-mockserver-chunk-delays-ms"), None);
}

#[tokio::test(flavor = "multi_thread")]
async fn an_idle_timeout_keeps_the_timing_when_on() {
    let recorded = recorded(Cut::Idle, "true", &[("streamIdleTimeoutSeconds", "1")]).await;
    assert_eq!(header(&recorded, "x-mockserver-stream-truncated").as_deref(), Some("true"));
    assert_eq!(delays(&recorded).len(), 3);
}

#[tokio::test(flavor = "multi_thread")]
async fn the_capture_limit_keeps_the_timing_up_to_the_cut_when_on() {
    // 15 bytes hold the first event and part of the second; the chunks after the cut are not timed
    let recorded = recorded(Cut::More, "true", &[("maxStreamingCaptureBytes", "15")]).await;
    assert_eq!(header(&recorded, "x-mockserver-stream-truncated").as_deref(), Some("true"));
    assert_eq!(delays(&recorded).len(), 2);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_client_close_drops_the_timing_unless_the_property_keeps_it() {
    // recordClientClosedStreamsComplete is off: the stream is truncated, and keeps its timing only when asked to
    let off = recorded_after(Cut::Endless, "false", &[], true).await;
    assert_eq!(header(&off, "x-mockserver-stream-truncated").as_deref(), Some("true"));
    assert_eq!(header(&off, "x-mockserver-chunk-delays-ms"), None);
    assert_eq!(header(&off, "x-mockserver-first-chunk-delay-ms"), None);
    let on = recorded_after(Cut::Endless, "true", &[], true).await;
    assert_eq!(header(&on, "x-mockserver-stream-truncated").as_deref(), Some("true"));
    assert!(delays(&on).len() >= 3);
}
