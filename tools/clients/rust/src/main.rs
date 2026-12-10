// The smoke scenario through the Rust client: reset, create an expectation, send a matching request, verify it,
// clear it, reset. Any mismatch panics and the process exits 101.
use std::io::{Read, Write};
use std::net::TcpStream;

use mockserver_client::{ClientBuilder, HttpRequest, HttpResponse, VerificationTimes};

fn get(host: &str, port: u16, path: &str) -> (u16, String) {
    let mut stream = TcpStream::connect((host, port)).expect("connect");
    write!(stream, "GET {path} HTTP/1.0\r\nHost: {host}:{port}\r\n\r\n").expect("send");
    let mut raw = String::new();
    stream.read_to_string(&mut raw).expect("read");
    let status = raw.split(' ').nth(1).and_then(|s| s.parse().ok()).expect("status line");
    let body = raw.split_once("\r\n\r\n").map(|(_, b)| b.to_string()).unwrap_or_default();
    (status, body)
}

fn main() {
    let host = std::env::var("MS_HOST").unwrap_or_else(|_| "localhost".into());
    let port: u16 = std::env::var("MS_PORT").ok().and_then(|p| p.parse().ok()).unwrap_or(1080);
    let client = ClientBuilder::new(&host, port).build().unwrap();
    client.reset().unwrap();
    client
        .when(HttpRequest::new().method("GET").path("/smoke/rust"))
        .respond(HttpResponse::new().status_code(200).body("world"))
        .unwrap();
    assert_eq!(get(&host, port, "/smoke/rust"), (200, "world".to_string()), "matching request");
    client
        .verify(HttpRequest::new().path("/smoke/rust"), VerificationTimes::exactly(1))
        .unwrap();
    client.clear(Some(&HttpRequest::new().path("/smoke/rust")), None).unwrap();
    assert_ne!(get(&host, port, "/smoke/rust"), (200, "world".to_string()), "cleared expectation");
    client.reset().unwrap();
    println!("rust client: ok");
}
