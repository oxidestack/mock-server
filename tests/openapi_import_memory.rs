//! What importing an OpenAPI spec costs in memory, measured with a counting allocator: `PUT /mockserver/openapi`
//! makes one expectation per operation, each naming the whole spec, and answers with all of them. MockServer's
//! expectations share the one spec string, and each is written out only into the answer; ours held the spec, and a
//! tree of it many times its size, once per expectation and again in each one's log entry, so a 350-operation spec of
//! 220 KB ran a 4 GiB container out of memory. The only test in its binary, so nothing else allocates while it
//! measures.

use std::alloc::{GlobalAlloc, Layout, System};
use std::io::{Read, Write};
use std::sync::atomic::{AtomicIsize, Ordering};

use serde_json::{Value, json};

struct Counting;

static LIVE: AtomicIsize = AtomicIsize::new(0);
static PEAK: AtomicIsize = AtomicIsize::new(0);

fn grew(size: isize) {
    let live = LIVE.fetch_add(size, Ordering::Relaxed) + size;
    PEAK.fetch_max(live, Ordering::Relaxed);
}

unsafe impl GlobalAlloc for Counting {
    unsafe fn alloc(&self, layout: Layout) -> *mut u8 {
        grew(layout.size() as isize);
        unsafe { System.alloc(layout) }
    }

    unsafe fn dealloc(&self, ptr: *mut u8, layout: Layout) {
        LIVE.fetch_sub(layout.size() as isize, Ordering::Relaxed);
        unsafe { System.dealloc(ptr, layout) }
    }

    unsafe fn alloc_zeroed(&self, layout: Layout) -> *mut u8 {
        grew(layout.size() as isize);
        unsafe { System.alloc_zeroed(layout) }
    }

    unsafe fn realloc(&self, ptr: *mut u8, layout: Layout, new_size: usize) -> *mut u8 {
        grew(new_size as isize - layout.size() as isize);
        unsafe { System.realloc(ptr, layout, new_size) }
    }
}

#[global_allocator]
static GLOBAL: Counting = Counting;

const WORDS: [&str; 4] = ["alpha", "bravo", "charlie", "delta"];

/// tools/scale's synthetic OpenAPI 3.0 document: `resources` resources of four operations each (list, create, get,
/// delete), about 1 KB of spec per operation, every schema reached through `$ref`s.
fn synthetic_spec(resources: usize) -> String {
    let mut paths = serde_json::Map::new();
    let mut schemas = serde_json::Map::new();
    schemas.insert(
        "Address".into(),
        json!({"type": "object", "required": ["street", "city"], "properties": {
            "street": {"type": "string", "example": "1 Main St"}, "city": {"type": "string"},
            "zip": {"type": "string", "pattern": "^[0-9]{5}$"}, "country": {"type": "string", "enum": ["US", "DE", "KZ"]}}}),
    );
    schemas.insert(
        "Error".into(),
        json!({"type": "object", "required": ["code"], "properties": {
            "code": {"type": "integer", "format": "int32"}, "message": {"type": "string"}}}),
    );
    for i in 0..resources {
        let schema = format!("Resource{i}");
        schemas.insert(
            schema.clone(),
            json!({"type": "object", "required": ["id", "name"], "properties": {
                "id": {"type": "string", "format": "uuid"},
                "name": {"type": "string", "minLength": 1, "maxLength": 64, "example": WORDS[i % 4]},
                "count": {"type": "integer", "format": "int64", "minimum": 0},
                "price": {"type": "number", "format": "double"},
                "active": {"type": "boolean"},
                "created": {"type": "string", "format": "date-time"},
                "tags": {"type": "array", "items": {"type": "string"}, "maxItems": 5},
                "address": {"$ref": "#/components/schemas/Address"},
                "kind": {"type": "string", "enum": WORDS}}}),
        );
        let reference = json!({"$ref": format!("#/components/schemas/{schema}")});
        let error = json!({"description": "error", "content": {"application/json": {"schema": {"$ref": "#/components/schemas/Error"}}}});
        let id_parameter = json!([{"name": "id", "in": "path", "required": true, "schema": {"type": "string"}}]);
        paths.insert(
            format!("/resource{i}"),
            json!({
                "get": {"operationId": format!("list{schema}"), "parameters": [
                    {"name": "limit", "in": "query", "schema": {"type": "integer", "maximum": 100}},
                    {"name": "X-Request-Id", "in": "header", "schema": {"type": "string", "format": "uuid"}}],
                    "responses": {"200": {"description": "ok", "content": {"application/json": {
                        "schema": {"type": "array", "items": reference}}}}, "default": error}},
                "post": {"operationId": format!("create{schema}"),
                    "requestBody": {"required": true, "content": {"application/json": {"schema": reference}}},
                    "responses": {"201": {"description": "created", "content": {"application/json": {"schema": reference}}}, "400": error}}
            }),
        );
        paths.insert(
            format!("/resource{i}/{{id}}"),
            json!({
                "get": {"operationId": format!("get{schema}"), "parameters": id_parameter,
                    "responses": {"200": {"description": "ok", "content": {"application/json": {"schema": reference}}}, "404": error}},
                "delete": {"operationId": format!("delete{schema}"), "parameters": id_parameter,
                    "responses": {"204": {"description": "deleted"}, "404": error}}
            }),
        );
    }
    json!({"openapi": "3.0.3", "info": {"title": "Synthetic", "version": "1.0.0"},
        "servers": [{"url": "https://api.example.com/v1"}], "paths": paths, "components": {"schemas": schemas}})
    .to_string()
}

/// Reads one response off a keep-alive connection: its status and body, the body read into a buffer of its length so
/// that the client adds about one answer to what the server allocates.
fn response(s: &mut std::net::TcpStream) -> (u16, Vec<u8>) {
    let mut head = Vec::new();
    let mut byte = [0u8; 1];
    while !head.ends_with(b"\r\n\r\n") {
        assert_eq!(s.read(&mut byte).unwrap(), 1, "connection closed");
        head.push(byte[0]);
    }
    let head = String::from_utf8(head).unwrap();
    let length: usize =
        head.lines().find_map(|l| l.to_ascii_lowercase().strip_prefix("content-length:").map(|v| v.trim().parse().unwrap())).unwrap_or(0);
    let mut body = vec![0u8; length];
    s.read_exact(&mut body).unwrap();
    (head[9..12].parse().unwrap(), body)
}

fn call(s: &mut std::net::TcpStream, method: &str, path: &str, body: &str) -> (u16, Vec<u8>) {
    write!(s, "{method} {path} HTTP/1.1\r\nHost: localhost\r\nContent-Type: application/json\r\nContent-Length: {}\r\n\r\n{body}", body.len()).unwrap();
    response(s)
}

const RESOURCES: usize = 25;

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn importing_a_spec_keeps_one_copy_of_it() {
    // INFO, as by default: each expectation's `creating expectation` entry is retained in the event log; the console
    // is off, as the test harness captures what the server's threads print, which would count as retained
    let config = mock_server::Config::for_tests().with_property("logLevel", "INFO").with_property("disableLogging", "true");
    let server = mock_server::Server::start(config).await.unwrap();
    let port = server.ports()[0];
    let (spec_bytes, answer_bytes, peak, retained, cached) = tokio::task::spawn_blocking(move || {
        let mut s = std::net::TcpStream::connect(("127.0.0.1", port)).unwrap();
        // a small import first, so what any first one sets up once is not counted
        let small = json!({"specUrlOrPayload": synthetic_spec(1)}).to_string();
        assert_eq!(call(&mut s, "PUT", "/mockserver/openapi", &small).0, 201);
        assert_eq!(call(&mut s, "PUT", "/mockserver/reset", "").0, 200);
        let spec = synthetic_spec(RESOURCES);
        let body = json!({"specUrlOrPayload": spec}).to_string();
        let before = LIVE.load(Ordering::Relaxed);
        PEAK.store(before, Ordering::Relaxed);
        let (status, answer) = call(&mut s, "PUT", "/mockserver/openapi", &body);
        // what the server and the answer's buffer took, before the test reads the answer
        let peak = PEAK.load(Ordering::Relaxed) - before;
        assert_eq!(status, 201);
        let answer_bytes = answer.len();
        let expectations: Vec<Value> = serde_json::from_slice(&answer).unwrap();
        assert_eq!(expectations.len(), RESOURCES * 4);
        drop((answer, expectations));
        let retained = LIVE.load(Ordering::Relaxed) - before - body.len() as isize;
        // a reset drops the expectations and their log entries; the parse cache keeps the spec's trees until they expire
        assert_eq!(call(&mut s, "PUT", "/mockserver/reset", "").0, 200);
        let cached = LIVE.load(Ordering::Relaxed) - before - body.len() as isize;
        (spec.len(), answer_bytes, peak, retained, cached)
    })
    .await
    .unwrap();
    let operations = RESOURCES * 4;
    eprintln!(
        "{operations} operations from a {spec_bytes}-byte spec, a {answer_bytes}-byte answer: peak {peak} bytes, retained {retained} bytes, {cached} bytes of them by the parse cache"
    );
    let spec_bytes = spec_bytes as isize;
    // each expectation, its operation's compiled matcher, its action and its log entry: less than one copy of the
    // spec's text, which none of them holds (about half of it here). Each held the spec and a tree of it, 30 times
    // the spec's size, when an import of this spec retained 3090 times it.
    let per_expectation = (retained - cached) / operations as isize;
    assert!(per_expectation < spec_bytes, "each of {operations} expectations of a {spec_bytes}-byte spec retained {per_expectation} bytes");
    // the parse cache: the spec's model, its request view and its JSON form, a few trees of it
    assert!(cached < 100 * spec_bytes, "the parse cache of a {spec_bytes}-byte spec holds {cached} bytes");
    // what the import builds and lets go besides: the answer (and the client's buffer of it), and the trees of one
    // expectation at a time
    assert!(peak < retained + 3 * answer_bytes as isize, "importing {operations} operations of a {spec_bytes}-byte spec peaked at {peak} bytes");
    server.shutdown().await;
}
