//! A regex match that takes long does not hold its runtime worker: on a server with one worker, a second request is
//! answered while a catastrophic schema `pattern` is still being matched for the first.

use std::io::{ErrorKind, Read, Write};
use std::net::TcpStream;
use std::time::{Duration, Instant};

fn send(port: u16, method: &str, path: &str, body: &str) -> TcpStream {
    let mut s = TcpStream::connect(("127.0.0.1", port)).unwrap();
    s.set_read_timeout(Some(Duration::from_secs(300))).unwrap();
    write!(s, "{method} {path} HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\nContent-Type: application/json\r\nContent-Length: {}\r\n\r\n{body}", body.len()).unwrap();
    s
}

fn status(mut s: TcpStream) -> u16 {
    let mut answer = Vec::new();
    s.read_to_end(&mut answer).unwrap();
    String::from_utf8_lossy(&answer[9..12]).parse().unwrap()
}

/// Whether nothing of the answer has arrived.
fn unanswered(s: &TcpStream) -> bool {
    s.set_nonblocking(true).unwrap();
    let peeked = s.peek(&mut [0]);
    s.set_nonblocking(false).unwrap();
    matches!(peeked, Err(e) if e.kind() == ErrorKind::WouldBlock)
}

#[tokio::test(flavor = "multi_thread", worker_threads = 1)]
async fn a_request_is_answered_while_another_requests_regex_still_runs() {
    let config = mock_server::Config::for_tests().with_property("logLevel", "WARN").with_property("disableLogging", "true");
    let server = mock_server::Server::start(config).await.unwrap();
    let port = server.ports()[0];
    tokio::task::spawn_blocking(move || {
        // A back reference to a group that never takes part: every way to cut the `a`s is tried, and fails.
        let expectations = r#"[{"httpRequest":{"path":"/slow","body":{"type":"JSON_SCHEMA","jsonSchema":{"type":"string","pattern":"^(a|a)*(c)?\\2$"}}},"httpResponse":{"statusCode":200}},
            {"httpRequest":{"path":"/fast"},"httpResponse":{"statusCode":202}}]"#;
        assert_eq!(status(send(port, "PUT", "/mockserver/expectation", expectations)), 201);
        let slow = send(port, "POST", "/slow", &format!("\"{}!\"", "a".repeat(22)));
        // Long enough for the match to have begun.
        std::thread::sleep(Duration::from_millis(100));
        let started = Instant::now();
        assert_eq!(status(send(port, "GET", "/fast", "")), 202);
        let fast = started.elapsed();
        assert!(unanswered(&slow), "the slow match ended before the second request was answered ({fast:?})");
        status(slow);
        let slow = started.elapsed();
        eprintln!("second request answered in {fast:?}, the slow one {slow:?} after it was sent");
        // Held by the match, the worker answers the second request only when that ends.
        assert!(fast < slow / 4, "the second request waited {fast:?} of the slow one's {slow:?}");
    })
    .await
    .unwrap();
    server.shutdown().await;
}
