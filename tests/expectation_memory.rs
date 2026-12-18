//! What a stored expectation weighs, measured with a counting allocator: 1,000 expectations of the benchmark's `json`
//! row (bench/run.sh: a POST /orders matched on a JSON body field, answered 201 with a short body) are created in one
//! call and the live heap they leave, divided by their count, is bounded by a multiple of their JSON text. The only test
//! in its binary, so nothing else allocates while it measures.
//!
//! The server logs at WARN: at INFO each expectation also leaves its `creating expectation` entry in the event log,
//! which is the log's weight (its byte budget), not the expectation's.

use std::alloc::{GlobalAlloc, Layout, System};
use std::io::{Read, Write};
use std::sync::atomic::{AtomicIsize, Ordering};

struct Counting;

static LIVE: AtomicIsize = AtomicIsize::new(0);

// SAFETY: every method forwards to the system allocator with the caller's arguments unchanged; the counter is an atomic
// that never allocates.
unsafe impl GlobalAlloc for Counting {
    unsafe fn alloc(&self, layout: Layout) -> *mut u8 {
        LIVE.fetch_add(layout.size() as isize, Ordering::Relaxed);
        // SAFETY: the caller's contract for `alloc`, passed on unchanged
        unsafe { System.alloc(layout) }
    }

    unsafe fn dealloc(&self, ptr: *mut u8, layout: Layout) {
        LIVE.fetch_sub(layout.size() as isize, Ordering::Relaxed);
        // SAFETY: the caller's contract for `dealloc`, passed on unchanged
        unsafe { System.dealloc(ptr, layout) }
    }

    unsafe fn alloc_zeroed(&self, layout: Layout) -> *mut u8 {
        LIVE.fetch_add(layout.size() as isize, Ordering::Relaxed);
        // SAFETY: the caller's contract for `alloc_zeroed`, passed on unchanged
        unsafe { System.alloc_zeroed(layout) }
    }

    unsafe fn realloc(&self, ptr: *mut u8, layout: Layout, new_size: usize) -> *mut u8 {
        LIVE.fetch_add(new_size as isize - layout.size() as isize, Ordering::Relaxed);
        // SAFETY: the caller's contract for `realloc`, passed on unchanged
        unsafe { System.realloc(ptr, layout, new_size) }
    }
}

#[global_allocator]
static GLOBAL: Counting = Counting;

fn call(s: &mut std::net::TcpStream, method: &str, path: &str, body: &str) -> u16 {
    write!(s, "{method} {path} HTTP/1.1\r\nHost: localhost\r\nContent-Type: application/json\r\nContent-Length: {}\r\n\r\n{body}", body.len()).unwrap();
    let mut head = Vec::new();
    let mut byte = [0u8; 1];
    while !head.ends_with(b"\r\n\r\n") {
        assert_eq!(s.read(&mut byte).unwrap(), 1, "connection closed");
        head.push(byte[0]);
    }
    let head = String::from_utf8(head).unwrap();
    let length: usize =
        head.lines().find_map(|l| l.to_ascii_lowercase().strip_prefix("content-length:").map(|v| v.trim().parse().unwrap())).unwrap_or(0);
    let mut sink = vec![0u8; length];
    s.read_exact(&mut sink).unwrap();
    head[9..12].parse().unwrap()
}

/// The benchmark's `json` row expectation `i` (bench/run.sh, `expectations json`).
fn json_row(i: usize) -> String {
    format!(
        "{{\"httpRequest\":{{\"method\":\"POST\",\"path\":\"/orders\",\"body\":{{\"type\":\"JSON\",\"json\":{{\"order\":{{\"id\":\"e{i}\"}}}},\"matchType\":\"ONLY_MATCHING_FIELDS\"}}}},\"httpResponse\":{{\"statusCode\":201,\"body\":\"e{i}\"}}}}"
    )
}

const COUNT: usize = 1000;

/// What a stored expectation of this row may weigh, in tenths of its JSON text. The goal is 4 times; a stored
/// expectation is its struct, its compiled matcher and action, and the text it keeps, and was 20 times its text (3.7 KiB)
/// before the cuts that brought it to about 9 (1.7 KiB, with the connection's buffers no longer counted), then 7.7 (1.43 KiB) with the body matcher's expected JSON in one compact slice, then 6.7 (1.26 KiB) with the lazily derived forms behind one pointer, the reply's rare fields in its boxed framing and the matcher's strings boxed. Lower this as
/// the fixed per-expectation cost shrinks.
const MAX_TENTHS_OF_ITS_TEXT: isize = 69;

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_stored_json_row_expectation_weighs_a_bounded_multiple_of_its_text() {
    let config = mock_server::Config::for_tests().with_property("logLevel", "WARN").with_property("disableLogging", "true");
    let server = mock_server::Server::start(config).await.unwrap();
    let port = server.ports()[0];
    let (text, per) = tokio::task::spawn_blocking(move || {
        let mut s = std::net::TcpStream::connect(("127.0.0.1", port)).unwrap();
        // one first, so what any first one sets up once is not counted
        assert_eq!(call(&mut s, "PUT", "/mockserver/expectation", &format!("[{}]", json_row(100_000))), 201);
        assert_eq!(call(&mut s, "PUT", "/mockserver/reset", ""), 200);
        let rows: Vec<String> = (0..COUNT).map(json_row).collect();
        let text = rows.iter().map(String::len).sum::<usize>() / COUNT;
        let body = format!("[{}]", rows.join(","));
        drop(rows);
        drop(s);
        let before = LIVE.load(Ordering::Relaxed);
        // on a connection of its own, closed before the count is read: a connection's read and write buffers grow to the
        // size of the 190 KB call and are kept while it stays open, which is the connection's weight, not the store's
        let mut s = std::net::TcpStream::connect(("127.0.0.1", port)).unwrap();
        assert_eq!(call(&mut s, "PUT", "/mockserver/expectation", &body), 201);
        drop(s);
        // the handler lets go of what it built for the answer, and the server of the connection, once it is closed
        std::thread::sleep(std::time::Duration::from_millis(300));
        let per = (LIVE.load(Ordering::Relaxed) - before) / COUNT as isize;
        (text as isize, per)
    })
    .await
    .unwrap();
    eprintln!("{COUNT} json-row expectations of {text} bytes of JSON each: {per} bytes retained each, {:.1}x", per as f64 / text as f64);
    assert!(10 * per <= MAX_TENTHS_OF_ITS_TEXT * text, "each expectation of {text} bytes of JSON retains {per} bytes");
    server.shutdown().await;
}
