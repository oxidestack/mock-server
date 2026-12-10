//! A server answers nothing until its startup log is written. A client that polls `PUT /mockserver/status` takes the
//! first 200 for "ready" and then clears the event log (the upstream suites do, in a `@Before`), so a startup entry
//! logged after that answer would land in a log the client believes is empty: the proxy setup block, which the
//! standalone launch logs at WARN, failed "nothing logged at WARN or above" assertions that way in CI.

#[path = "support/scratch_cwd.rs"]
mod scratch_cwd;
#[path = "support/tcp_port.rs"]
mod tcp_port;

use std::io::{Read, Write};
use std::net::TcpStream;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

fn put(port: u16, path: &str) -> Option<String> {
    let mut stream = TcpStream::connect(("127.0.0.1", port)).ok()?;
    stream.set_read_timeout(Some(Duration::from_secs(5))).ok()?;
    stream.write_all(format!("PUT {path} HTTP/1.1\r\nHost: localhost\r\nContent-Length: 0\r\nConnection: close\r\n\r\n").as_bytes()).ok()?;
    let mut reply = Vec::new();
    stream.read_to_end(&mut reply).ok()?;
    Some(String::from_utf8_lossy(&reply).into_owned())
}

/// What the first 200 of `PUT /mockserver/status` finds in the event log, polling without a pause from before the
/// server starts, as a readiness probe does.
fn log_at_first_ready(port: u16, stop: Arc<AtomicBool>) -> Option<String> {
    let give_up = Instant::now() + Duration::from_secs(60);
    while !stop.load(Ordering::Relaxed) && Instant::now() < give_up {
        if put(port, "/mockserver/status").is_some_and(|reply| reply.starts_with("HTTP/1.1 200")) {
            return put(port, "/mockserver/retrieve?type=LOGS");
        }
    }
    None
}

#[test]
fn the_startup_log_is_complete_when_the_first_request_is_answered() {
    scratch_cwd::enter();
    let runtime = tokio::runtime::Builder::new_multi_thread().worker_threads(2).enable_all().build().unwrap();
    let mut started = 0;
    for _ in 0..tcp_port::START_ATTEMPTS * 8 {
        if started == 40 {
            break;
        }
        let port = tcp_port::free_tcp_port();
        // The CLI path: it turns `proxySetupLogging` on, as the standalone launch does.
        let config = mock_server::Config::from_args(&["-serverPort".to_string(), port.to_string()], Default::default()).expect("config");
        let stop = Arc::new(AtomicBool::new(false));
        let poller = std::thread::spawn({
            let stop = stop.clone();
            move || log_at_first_ready(port, stop)
        });
        let server = match runtime.block_on(mock_server::Server::start(config)) {
            Ok(server) => server,
            Err(_) => {
                // Another process took the probed port first.
                stop.store(true, Ordering::Relaxed);
                let _ = poller.join();
                continue;
            }
        };
        let log = poller.join().unwrap().expect("a 200 from /mockserver/status and its log");
        runtime.block_on(async { server.stop_async().await.unwrap() });
        assert!(log.contains("MockServer proxy setup"), "the first 200 came before the proxy setup block was logged: {log}");
        started += 1;
    }
    assert_eq!(started, 40, "servers that started");
}
