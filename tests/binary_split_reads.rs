//! A binary message that reaches the server in several reads (a slow link, a proxy that forwards in chunks) is one
//! message, answered by the binary expectation that matches it whole, not cut into messages of its own that are
//! each refused as an unknown format.

#[path = "support/scratch_cwd.rs"]
mod scratch_cwd;

use std::time::Duration;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;

const SIZE: usize = 50_001;

async fn put_expectation(port: u16) {
    let body = serde_json::json!([{"httpRequest": {"binaryData": "AAAA".repeat(16667)}, "binaryResponse": {"binaryData": "AQID"}}]).to_string();
    let mut stream = TcpStream::connect(("127.0.0.1", port)).await.unwrap();
    let request = format!("PUT /mockserver/expectation HTTP/1.1\r\nHost: localhost\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len());
    stream.write_all(request.as_bytes()).await.unwrap();
    let mut reply = Vec::new();
    stream.read_to_end(&mut reply).await.unwrap();
    assert!(String::from_utf8_lossy(&reply).starts_with("HTTP/1.1 201"), "expectation created");
}

/// Sends the message in pieces of `sizes`, pausing `gap` between writes, and returns what the server answers.
async fn answer_to(port: u16, sizes: &[usize], gap: Duration) -> Vec<u8> {
    let message = vec![0u8; SIZE];
    let mut stream = TcpStream::connect(("127.0.0.1", port)).await.unwrap();
    stream.set_nodelay(true).unwrap();
    let mut at = 0;
    let mut sizes = sizes.iter().cycle();
    while at < message.len() {
        let end = (at + sizes.next().unwrap()).min(message.len());
        if stream.write_all(&message[at..end]).await.is_err() {
            break;
        }
        at = end;
        tokio::time::sleep(gap).await;
    }
    let mut buf = [0u8; 4096];
    match tokio::time::timeout(Duration::from_secs(5), stream.read(&mut buf)).await {
        Ok(Ok(n)) => buf[..n].to_vec(),
        other => panic!("no answer: {other:?}"),
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_message_split_across_reads_is_answered_whole() {
    scratch_cwd::enter();
    let server = mock_server::Server::start(mock_server::Config::for_tests()).await.expect("server starts");
    let port = server.ports()[0];
    put_expectation(port).await;
    for (sizes, gap) in [
        (vec![SIZE], Duration::ZERO),
        (vec![16_000, 20_000], Duration::from_millis(4)),
        (vec![16_384], Duration::from_millis(5)),
        (vec![9_000], Duration::from_millis(2)),
        (vec![32_768], Duration::from_millis(4)),
        // a first read shorter than any buffer, as a forwarding proxy may pass on the first segment by itself
        (vec![1_000, 49_001], Duration::from_millis(5)),
        (vec![1_448], Duration::from_millis(1)),
        (vec![4_096], Duration::from_millis(3)),
    ] {
        let answer = answer_to(port, &sizes, gap).await;
        assert_eq!(answer, [1, 2, 3], "chunks {sizes:?} every {gap:?}: {}", String::from_utf8_lossy(&answer));
    }
    server.stop_async().await.unwrap();
}

/// A message of 10 KiB that matches an expectation is answered as soon as it is read, not after a wait for more.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_whole_matched_message_is_answered_without_waiting_for_more() {
    scratch_cwd::enter();
    let server = mock_server::Server::start(mock_server::Config::for_tests()).await.expect("server starts");
    let port = server.ports()[0];
    let message = vec![7u8; 10 * 1024];
    let body = serde_json::json!([
        {"httpRequest": {"binaryData": base64_of(&message)}, "binaryResponse": {"binaryData": "AQID"}},
        {"httpRequest": {"binaryData": base64_of(&[vec![7u8; 10 * 1024], vec![8u8; 100]].concat())}, "binaryResponse": {"binaryData": "BAUG"}},
    ])
    .to_string();
    let mut http = TcpStream::connect(("127.0.0.1", port)).await.unwrap();
    http.write_all(format!("PUT /mockserver/expectation HTTP/1.1\r\nHost: localhost\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len()).as_bytes()).await.unwrap();
    let mut reply = Vec::new();
    http.read_to_end(&mut reply).await.unwrap();
    let mut fastest = Duration::MAX;
    for _ in 0..5 {
        let mut stream = TcpStream::connect(("127.0.0.1", port)).await.unwrap();
        stream.set_nodelay(true).unwrap();
        let started = std::time::Instant::now();
        stream.write_all(&message).await.unwrap();
        let mut buf = [0u8; 16];
        let n = tokio::time::timeout(Duration::from_secs(5), stream.read(&mut buf)).await.expect("answered").unwrap();
        assert_eq!(&buf[..n], [1, 2, 3]);
        fastest = fastest.min(started.elapsed());
    }
    // the wait for more bytes is 20 ms; the fastest of five answers carries none of it
    assert!(fastest < Duration::from_millis(15), "answered in {fastest:?}");
    server.stop_async().await.unwrap();
}

/// A short message that no expectation begins with is refused as soon as it is read; one that only begins a longer
/// expectation, after which the client sends nothing, is refused once the short wait for its rest is over.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_message_that_begins_no_expectation_is_refused_without_waiting() {
    scratch_cwd::enter();
    let server = mock_server::Server::start(mock_server::Config::for_tests()).await.expect("server starts");
    let port = server.ports()[0];
    put_expectation(port).await;
    for (message, slowest) in [(vec![9u8; 100], Duration::from_millis(15)), (vec![0u8; 100], Duration::from_millis(500))] {
        let mut fastest = Duration::MAX;
        for _ in 0..5 {
            let mut stream = TcpStream::connect(("127.0.0.1", port)).await.unwrap();
            stream.set_nodelay(true).unwrap();
            let started = std::time::Instant::now();
            stream.write_all(&message).await.unwrap();
            let mut buf = [0u8; 16];
            let n = tokio::time::timeout(Duration::from_secs(5), stream.read(&mut buf)).await.expect("answered").unwrap();
            assert_eq!(&buf[..n], b"unknown message ");
            fastest = fastest.min(started.elapsed());
        }
        assert!(fastest < slowest, "{} bytes of {} refused in {fastest:?}", message.len(), message[0]);
    }
    server.stop_async().await.unwrap();
}

fn base64_of(bytes: &[u8]) -> String {
    use base64::Engine;
    base64::engine::general_purpose::STANDARD.encode(bytes)
}
