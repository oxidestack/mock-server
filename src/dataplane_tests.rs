//! The bytes a stored response is written as, and the log lines that quote it, pinned for the shapes whose response
//! and logged form are shared from request to request rather than built for each.

use tokio::io::{AsyncReadExt, AsyncWriteExt};

/// Everything the server writes on one connection for `requests`, the last of which asks to close it.
async fn exchange(port: u16, requests: &str) -> String {
    let mut stream = tokio::net::TcpStream::connect(("127.0.0.1", port)).await.unwrap();
    stream.write_all(requests.as_bytes()).await.unwrap();
    let mut response = Vec::new();
    let _ = tokio::time::timeout(std::time::Duration::from_secs(10), stream.read_to_end(&mut response)).await;
    String::from_utf8(response).unwrap()
}

async fn put(port: u16, path: &str, body: &str) -> String {
    exchange(port, &format!("PUT {path} HTTP/1.1\r\nHost: localhost:{port}\r\nConnection: close\r\nContent-Length: {}\r\n\r\n{body}", body.len())).await
}

const HEADERS: &str = r#"{"Content-Type":["application/json"],"Cache-Control":["no-cache, no-store"],"ETag":["\"33a64df551425fcc\""],"X-Request-Id":["5d6f1b0e"],"Vary":["Accept-Encoding"]}"#;

/// The bench's `headers` row in small: headers in the order and case given, a JSON body; any method, so that a `HEAD`
/// matches it too.
fn headers_row(path: &str, id: &str) -> String {
    format!(
        r#"{{"httpRequest":{{"path":"{path}"}},"httpResponse":{{"statusCode":200,"headers":{HEADERS},"body":{{"type":"JSON","json":{{"customer":{{"id":"{id}","tier":"gold","addresses":[{{"line1":"1 Example Street","primary":true}}]}}}}}}}}}}"#
    )
}

const BODY: &str = "{\n  \"customer\" : {\n    \"id\" : \"e0\",\n    \"tier\" : \"gold\",\n    \"addresses\" : [ {\n      \"line1\" : \"1 Example Street\",\n      \"primary\" : true\n    } ]\n  }\n}";

fn head(connection: &str, length: usize) -> String {
    format!(
        "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nCache-Control: no-cache, no-store\r\nETag: \"33a64df551425fcc\"\r\nX-Request-Id: 5d6f1b0e\r\nVary: Accept-Encoding\r\nconnection: {connection}\r\ncontent-length: {length}\r\n\r\n"
    )
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_json_response_with_headers_is_written_the_same_for_every_request() {
    let server = crate::Server::start(crate::Config::for_tests()).await.unwrap();
    let port = server.ports()[0];
    assert!(put(port, "/mockserver/expectation", &format!("[{},{}]", headers_row("/e0", "e0"), headers_row("/e1", "e1"))).await.starts_with("HTTP/1.1 201"));
    let get = |path: &str, connection: &str| format!("GET {path} HTTP/1.1\r\nHost: localhost:{port}\r\nConnection: {connection}\r\n\r\n");
    // kept alive, then again, then closed: the same bytes but for the connection header
    let written = exchange(port, &format!("{}{}{}", get("/e0", "keep-alive"), get("/e0", "keep-alive"), get("/e0", "close"))).await;
    let keep_alive = format!("{}{BODY}", head("keep-alive", BODY.len()));
    assert_eq!(written, format!("{keep_alive}{keep_alive}{}{BODY}", head("close", BODY.len())));
    // HEAD: the head a GET has, its content-length the body's, and no body
    let written = exchange(port, &format!("HEAD /e0 HTTP/1.1\r\nHost: localhost:{port}\r\nConnection: close\r\n\r\n")).await;
    assert_eq!(written, head("close", BODY.len()));
    // the other expectation's response is its own
    let written = exchange(port, &get("/e1", "close")).await;
    assert_eq!(written, format!("{}{}", head("close", BODY.len()), BODY.replace("\"e0\"", "\"e1\"")));
    server.shutdown().await;
}

/// A JSON body's media type: without a `Content-Type` header the body's own (with its charset) is written after
/// `connection`; a `charset` on the body names the encoding of the bytes.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_json_body_names_its_content_type_and_charset() {
    let server = crate::Server::start(crate::Config::for_tests()).await.unwrap();
    let port = server.ports()[0];
    let expectations = r#"[
        {"httpRequest":{"path":"/plain"},"httpResponse":{"headers":{"X-A":["1"]},"body":{"type":"JSON","json":{"name":"é"}}}},
        {"httpRequest":{"path":"/latin"},"httpResponse":{"body":{"type":"JSON","json":{"name":"é"},"contentType":"application/json; charset=ISO-8859-1"}}}
    ]"#;
    assert!(put(port, "/mockserver/expectation", expectations).await.starts_with("HTTP/1.1 201"));
    let get = |path: &str| format!("GET {path} HTTP/1.1\r\nHost: localhost:{port}\r\nConnection: close\r\n\r\n");
    let body = "{\n  \"name\" : \"é\"\n}";
    let written = exchange(port, &get("/plain")).await;
    assert_eq!(
        written,
        format!("HTTP/1.1 200 OK\r\nX-A: 1\r\nconnection: close\r\ncontent-type: application/json; charset=utf-8\r\ncontent-length: {}\r\n\r\n{body}", body.len())
    );
    let mut stream = tokio::net::TcpStream::connect(("127.0.0.1", port)).await.unwrap();
    stream.write_all(get("/latin").as_bytes()).await.unwrap();
    let mut written = Vec::new();
    let _ = tokio::time::timeout(std::time::Duration::from_secs(10), stream.read_to_end(&mut written)).await;
    let latin: Vec<u8> = body.chars().map(|c| c as u32 as u8).collect();
    let mut expected = format!("HTTP/1.1 200 OK\r\nconnection: close\r\ncontent-type: application/json; charset=iso-8859-1\r\ncontent-length: {}\r\n\r\n", latin.len()).into_bytes();
    expected.extend_from_slice(&latin);
    assert_eq!(String::from_utf8_lossy(&written), String::from_utf8_lossy(&expected));
    server.shutdown().await;
}

/// The writer's headers (CORS for all responses, `defaultResponseHeaders`) are added to the shared response for one
/// request without changing it for the next, nor what the log shows for an earlier one.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn writer_headers_leave_the_stored_response_as_it_was() {
    let config = crate::Config::for_tests().with_property("enableCORSForAllResponses", "true").with_property("defaultResponseHeaders", "X-Default=d");
    let server = crate::Server::start(config).await.unwrap();
    let port = server.ports()[0];
    assert!(put(port, "/mockserver/expectation", &format!("[{}]", headers_row("/e0", "e0"))).await.starts_with("HTTP/1.1 201"));
    let get = |origin: &str| format!("GET /e0 HTTP/1.1\r\nHost: localhost:{port}\r\nOrigin: {origin}\r\nConnection: close\r\n\r\n");
    for origin in ["https://a.example", "https://b.example"] {
        let written = exchange(port, &get(origin)).await;
        let (head, body) = written.split_once("\r\n\r\n").unwrap();
        assert_eq!(body, BODY);
        assert!(head.contains(&format!("\r\naccess-control-allow-origin: {origin}\r\n")), "{head}");
        assert!(head.contains("\r\nVary: Accept-Encoding\r\naccess-control-allow-origin: "), "the model's headers come first: {head}");
        assert!(head.contains("\r\nX-Default: d\r\nconnection: close\r\ncontent-length: "), "{head}");
    }
    // each request's response as logged carries its own origin
    let answer = put(port, "/mockserver/retrieve?type=REQUEST_RESPONSES", r#"{"path":"/e0"}"#).await;
    let (_, logged) = answer.split_once("\r\n\r\n").unwrap();
    let a = logged.find("\"access-control-allow-origin\" : [ \"https://a.example\" ]").expect("the first origin is logged");
    let b = logged.find("\"access-control-allow-origin\" : [ \"https://b.example\" ]").expect("the second origin is logged");
    assert!(a < b);
    assert_eq!(logged.matches("access-control-allow-origin").count(), 2, "{logged}");
    assert_eq!(logged.matches("\"X-Default\" : [ \"d\" ]").count(), 2, "{logged}");
    server.shutdown().await;
}

/// A template's response is rendered for each request: none of it is shared between requests.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_template_response_follows_each_request() {
    let server = crate::Server::start(crate::Config::for_tests()).await.unwrap();
    let port = server.ports()[0];
    let expectation = r#"{"httpRequest":{"path":"/t/.*"},"httpResponseTemplate":{"templateType":"VELOCITY","template":"{ \"statusCode\": 200, \"headers\": { \"X-Path\": [\"$request.path\"] }, \"body\": \"$request.path\" }"}}"#;
    assert!(put(port, "/mockserver/expectation", expectation).await.starts_with("HTTP/1.1 201"));
    for path in ["/t/a", "/t/bb"] {
        let written = exchange(port, &format!("GET {path} HTTP/1.1\r\nHost: localhost:{port}\r\nConnection: close\r\n\r\n")).await;
        assert_eq!(written, format!("HTTP/1.1 200 OK\r\nX-Path: {path}\r\nconnection: close\r\ncontent-length: {}\r\n\r\n{path}", path.len()));
    }
    server.shutdown().await;
}

/// The `returning response` line of a stored response quotes the response and the action, the same text for every
/// request that is served it.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn the_returning_response_line_quotes_the_stored_response() {
    let server = crate::Server::start(crate::Config::for_tests()).await.unwrap();
    let port = server.ports()[0];
    assert!(put(port, "/mockserver/expectation", &format!("[{}]", headers_row("/e0", "e0"))).await.starts_with("HTTP/1.1 201"));
    let get = format!("GET /e0 HTTP/1.1\r\nHost: localhost:{port}\r\nConnection: close\r\n\r\n");
    exchange(port, &get).await;
    exchange(port, &get).await;
    let logs = put(port, "/mockserver/retrieve?type=LOGS", r#"{"path":"/e0"}"#).await;
    // the headers in the order the log prints them (a `HashMap`'s), the body bare
    let response = "{\n  \"statusCode\" : 200,\n  \"headers\" : {\n    \"X-Request-Id\" : [ \"5d6f1b0e\" ],\n    \"Vary\" : [ \"Accept-Encoding\" ],\n    \"ETag\" : [ \"\\\"33a64df551425fcc\\\"\" ],\n    \"Content-Type\" : [ \"application/json\" ],\n    \"Cache-Control\" : [ \"no-cache, no-store\" ]\n  },\n  \"body\" : {\n    \"customer\" : {\n      \"id\" : \"e0\",\n      \"tier\" : \"gold\",\n      \"addresses\" : [ {\n        \"line1\" : \"1 Example Street\",\n        \"primary\" : true\n      } ]\n    }\n  }\n}";
    let line = format!("returning response:\n\n  {}\n\n for request:", response.replace('\n', "\n  "));
    assert_eq!(logs.matches(&line).count(), 2, "{logs}");
    let action = format!(" for action:\n\n  {}\n\n from expectation:", response.replace('\n', "\n  "));
    assert_eq!(logs.matches(&action).count(), 2, "{logs}");
    server.shutdown().await;
}

/// A request posting a large body that fails an OpenAPI operation's body schema: the scan, the operation's
/// did-not-match entry and its because, and the closest match share one validation of the body, where each read and
/// validated the whole body again (scale row `openapi-validate-request-5mb/miss`); the next request validates afresh.
#[tokio::test(flavor = "current_thread")]
async fn a_large_body_missing_an_openapi_operation_is_validated_once() {
    use serde_json::json;
    let state = crate::state::State::new(crate::Config::for_tests(), Vec::new());
    let item = json!({"type": "object", "properties": {"id": {"type": "integer", "minimum": 0}, "name": {"type": "string"}}});
    let schema = json!({"type": "object", "required": ["items"], "properties": {"items": {"type": "array", "items": item}}});
    let spec = json!({
        "openapi": "3.0.0", "info": {"title": "bulk", "version": "1"},
        "paths": {"/bulk": {"post": {"operationId": "bulkCreate",
            "requestBody": {"required": true, "content": {"application/json": {"schema": schema}}},
            "responses": {"201": {"description": "created"}}}}}
    });
    let definition = json!({"httpRequest": {"specUrlOrPayload": spec.to_string(), "operationId": "bulkCreate"}, "httpResponse": {"statusCode": 201}});
    state.store.upsert(vec![crate::control::compile_expectation(&state, definition.as_object().unwrap())]);
    let body = |broken: bool| {
        let items: Vec<_> = (0..20_000).map(|i| json!({"id": if broken && i == 19_999 { -1 } else { i }, "name": "item name"})).collect();
        let body = json!({"items": items}).to_string();
        assert!(body.len() >= crate::blocking::LARGE_BODY);
        body
    };
    let post = |body: String| {
        let mut request = crate::request::HttpRequest { method: "POST".into(), path: "/bulk".into(), body: bytes::Bytes::from(body), ..Default::default() };
        request.headers.push(("Content-Type".to_string(), vec!["application/json".to_string()]));
        std::sync::Arc::new(request)
    };
    let status = |outcome: crate::handler::Outcome| match outcome {
        crate::handler::Outcome::Respond(reply) => reply.status,
        _ => panic!("a response"),
    };
    let validations = crate::matcher::schema_validations;
    let before = validations();
    assert_eq!(status(super::handle(&state, post(body(true))).await), 404);
    assert_eq!(validations() - before, 1);
    assert_eq!(status(super::handle(&state, post(body(false))).await), 201);
    assert_eq!(validations() - before, 2);
    // the miss's entries hold the schema failure all the same
    let logs: Vec<String> = state.log.messages(|_| true, |_| true).into_iter().map(|(_, line)| line).collect();
    assert!(logs.iter().any(|l| l.contains("didn't match") && l.contains("json schema match failed")), "{} lines", logs.len());
}

/// A request posting a large XML body that an `XPATH` and an `XML` expectation both miss: the scan, each did-not-match
/// entry and its because, and the closest match share one evaluation of the expression and one comparison of the
/// documents, where each read the whole body again (scale rows `body-xpath-5mb/miss`, `body-xml-exact-5mb/miss`);
/// the next request evaluates afresh.
#[tokio::test(flavor = "current_thread")]
async fn a_large_xml_body_missing_its_matchers_is_evaluated_once() {
    use serde_json::json;
    let state = crate::state::State::new(crate::Config::for_tests(), Vec::new());
    let document = |broken: bool| {
        let items: String =
            (0..12_000).map(|i| format!("<item id=\"{}\"><name>item {i}</name></item>", if broken && i == 11_999 { -1 } else { i })).collect();
        let body = format!("<?xml version=\"1.0\" encoding=\"UTF-8\"?><catalog>{items}</catalog>");
        assert!(body.len() >= crate::blocking::LARGE_BODY);
        body
    };
    for body in [json!({"type": "XPATH", "xpath": "/catalog/item[@id='11999']/name"}), json!({"type": "XML", "xml": document(false)})] {
        let definition = json!({"httpRequest": {"method": "POST", "path": "/big", "body": body}, "httpResponse": {"statusCode": 200}});
        state.store.upsert(vec![crate::control::compile_expectation(&state, definition.as_object().unwrap())]);
    }
    let post = |body: String| {
        let mut request = crate::request::HttpRequest { method: "POST".into(), path: "/big".into(), body: bytes::Bytes::from(body), ..Default::default() };
        request.headers.push(("Content-Type".to_string(), vec!["application/xml".to_string()]));
        std::sync::Arc::new(request)
    };
    let status = |outcome: crate::handler::Outcome| match outcome {
        crate::handler::Outcome::Respond(reply) => reply.status,
        _ => panic!("a response"),
    };
    let evaluations = crate::matcher::xml_evaluations;
    let (xpaths, comparisons) = evaluations();
    assert_eq!(status(super::handle(&state, post(document(true))).await), 404);
    assert_eq!(evaluations(), (xpaths + 1, comparisons + 1));
    assert_eq!(status(super::handle(&state, post(document(false))).await), 200);
    assert_eq!(evaluations().0, xpaths + 2);
    // the miss's entries hold both failures all the same
    let logs: Vec<String> = state.log.messages(|_| true, |_| true).into_iter().map(|(_, line)| line).collect();
    assert!(logs.iter().any(|l| l.contains("didn't match") && l.contains("xpath match failed")), "{} lines", logs.len());
    assert!(logs.iter().any(|l| l.contains("didn't match") && l.contains("xml match failed")), "{} lines", logs.len());
}

/// What a `tracing` subscriber of a test writes, shared with the test.
#[derive(Clone, Default)]
struct Captured(std::sync::Arc<std::sync::Mutex<Vec<u8>>>);

impl std::io::Write for Captured {
    fn write(&mut self, buf: &[u8]) -> std::io::Result<usize> {
        self.0.lock().unwrap().extend_from_slice(buf);
        Ok(buf.len())
    }

    fn flush(&mut self) -> std::io::Result<()> {
        Ok(())
    }
}

/// A request with a multi-megabyte text body, matched and then missed by a string expectation of the whole text:
/// its console lines quote the first [`crate::recorded::CONSOLE_BODY_SHOWN`] bytes of the body and its length, so the
/// text written for them stays as long whatever the body's size, where each line wrote the whole body decoded,
/// escaped and indented (scale rows `body-string-exact-5mb/match` and `/miss`); the event log quotes it whole.
#[tokio::test(flavor = "current_thread")]
async fn a_large_body_is_cut_short_on_the_console_lines_about_it() {
    use serde_json::json;
    let state = crate::state::State::new(crate::Config::for_tests(), Vec::new());
    let text: String = (0..60_000).map(|i| format!("{{\"id\":{i},\"sku\":\"S-{i}\"}},")).collect();
    let length = text.len();
    assert!(length > 16 * crate::recorded::CONSOLE_BODY_SHOWN);
    let definition = json!({"httpRequest": {"method": "POST", "path": "/big", "body": {"type": "STRING", "string": text}}, "httpResponse": {"statusCode": 200}});
    state.store.upsert(vec![crate::control::compile_expectation(&state, definition.as_object().unwrap())]);
    let post = |body: String| {
        let mut request = crate::request::HttpRequest { method: "POST".into(), path: "/big".into(), body: bytes::Bytes::from(body), ..Default::default() };
        request.headers.push(("Content-Type".to_string(), vec!["text/plain".to_string()]));
        std::sync::Arc::new(request)
    };
    let status = |outcome: crate::handler::Outcome| match outcome {
        crate::handler::Outcome::Respond(reply) => reply.status,
        _ => panic!("a response"),
    };
    crate::log::pin_tracing_interest();
    let captured = Captured::default();
    let writer = captured.clone();
    let subscriber = tracing_subscriber::fmt().with_ansi(false).with_max_level(tracing::Level::TRACE).with_writer(move || writer.clone()).finish();
    let console = {
        let _default = tracing::subscriber::set_default(subscriber);
        assert_eq!(status(super::handle(&state, post(text.clone())).await), 200);
        assert_eq!(status(super::handle(&state, post(text.replacen("\"S-0\"", "\"S-X\"", 1))).await), 404);
        String::from_utf8(captured.0.lock().unwrap().clone()).unwrap()
    };
    // each line quotes the request cut, and the expectation (its string the body) and a because quoting both cut too:
    // at most three cut quotes a line, however long the body
    let note = format!("(the console shows the first {} bytes of the body's {length})", crate::recorded::CONSOLE_BODY_SHOWN);
    let lines: Vec<&str> = console.split("\n20").collect();
    let about_request = ["received request", "returning response", "no expectation for"];
    assert_eq!(lines.iter().filter(|l| about_request.iter().any(|what| l.contains(what))).count(), 4, "{} bytes", console.len());
    assert!(lines.iter().any(|l| l.contains("matched expectation")) && lines.iter().any(|l| l.contains("didn't match")));
    for line in &lines {
        assert!(
            line.len() < 3 * crate::log::CONSOLE_BLOCK_SHOWN,
            "{} bytes, {} notes: {}\n...\n{}",
            line.len(),
            line.matches("the console shows").count(),
            &line[..line.floor_char_boundary(300)],
            &line[line.floor_char_boundary(line.len() - 1500.min(line.len()))..]
        );
        if about_request.iter().any(|what| line.contains(what)) {
            assert_eq!(line.matches(&note).count(), 1, "{}", &line[..200]);
        }
    }
    // the event log's entries quote the body whole
    let logs: Vec<String> = state.log.messages(|_| true, |_| true).into_iter().map(|(_, line)| line).collect();
    let whole = |what: &str| logs.iter().any(|l| l.contains(what) && l.contains("S-59999") && !l.contains("the console shows"));
    assert!(about_request.iter().all(|what| whole(what)), "{} entries", logs.len());
}

/// `reportedVersion` changes the version every control-plane answer reports (the header the Java client compares with
/// its own major and minor, and the status document); without it the image's version is reported.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn the_reported_version_follows_the_setting_and_defaults_to_the_image() {
    let default = crate::Server::start(crate::Config::for_tests()).await.unwrap();
    let port = default.ports()[0];
    let written = put(port, "/mockserver/status", "").await;
    assert!(written.contains(&format!("\r\nversion: {}\r\n", crate::MOCKSERVER_VERSION)), "{written}");
    assert!(written.contains(&format!("\"version\" : \"{}\"", crate::MOCKSERVER_VERSION)), "{written}");
    default.shutdown().await;

    let set = crate::Server::start(crate::Config::for_tests().with_property("reportedVersion", "5.15.0")).await.unwrap();
    let port = set.ports()[0];
    let written = put(port, "/mockserver/status", "").await;
    assert!(written.contains("\r\nversion: 5.15.0\r\n"), "{written}");
    assert!(written.contains("\"version\" : \"5.15.0\""), "{written}");
    assert!(!written.contains(crate::MOCKSERVER_VERSION), "{written}");
    set.shutdown().await;
}

/// The closest-match hint cache (`HintCache`): a hint kept for one request is served again only for the same request
/// against the same expectations and configuration.
mod hint_cache {
    use serde_json::json;
    use std::sync::Arc;

    const HINT: &str = "x-mockserver-closest-match-hint";

    fn state() -> Arc<crate::state::State> {
        crate::state::State::new(crate::Config::for_tests(), Vec::new())
    }

    fn put(state: &crate::state::State, definition: serde_json::Value) {
        state.store.upsert(vec![crate::control::compile_expectation(state, definition.as_object().unwrap())]);
    }

    fn request(method: &str, path: &str, headers: &[(&str, &str)], body: &str) -> Arc<crate::request::HttpRequest> {
        let mut request = crate::request::HttpRequest { method: method.into(), path: path.into(), body: bytes::Bytes::from(body.to_string()), ..Default::default() };
        for (name, value) in headers {
            request.headers.push((name.to_string(), vec![value.to_string()]));
        }
        Arc::new(request)
    }

    /// The hint the 404 for `request` carries.
    async fn hint(state: &Arc<crate::state::State>, request: &Arc<crate::request::HttpRequest>) -> Option<String> {
        match super::super::handle(state, request.clone()).await {
            crate::handler::Outcome::Respond(reply) => {
                assert_eq!(reply.status, 404);
                reply.headers.iter().find(|(name, _)| name == HINT).map(|(_, value)| value.clone())
            }
            _ => panic!("a response"),
        }
    }

    fn cached() -> bool {
        super::super::HINT_CACHE.with(|cache| cache.borrow().is_some())
    }

    fn forget() {
        super::super::HINT_CACHE.with(|cache| *cache.borrow_mut() = None);
    }

    #[tokio::test(flavor = "current_thread")]
    async fn the_same_request_gets_the_same_hint_and_is_kept() {
        forget();
        let state = state();
        put(&state, json!({"id": "a", "httpRequest": {"method": "POST", "path": "/a"}, "httpResponse": {}}));
        let request = request("GET", "/a", &[], "");
        let first = hint(&state, &request).await.expect("a hint");
        assert!(first.starts_with("expectation a: method did not match"), "{first}");
        assert!(cached());
        for _ in 0..3 {
            assert_eq!(hint(&state, &request).await.as_deref(), Some(first.as_str()));
        }
    }

    #[tokio::test(flavor = "current_thread")]
    async fn adding_removing_or_updating_an_expectation_changes_the_hint() {
        forget();
        let state = state();
        let request = request("GET", "/x", &[], "");
        // nothing configured: no hint
        assert_eq!(hint(&state, &request).await, None);
        put(&state, json!({"id": "a", "httpRequest": {"method": "POST", "path": "/x"}, "httpResponse": {}}));
        let with_a = hint(&state, &request).await.expect("a hint");
        assert!(with_a.starts_with("expectation a:"), "{with_a}");
        assert_eq!(hint(&state, &request).await.as_deref(), Some(with_a.as_str()));
        // one that comes first in match order, as close
        put(&state, json!({"id": "b", "priority": 10, "httpRequest": {"method": "POST", "path": "/x"}, "httpResponse": {}}));
        let with_b = hint(&state, &request).await.expect("a hint");
        assert!(with_b.starts_with("expectation b: method did not match"), "{with_b}");
        assert_eq!(hint(&state, &request).await.as_deref(), Some(with_b.as_str()));
        // the same id updated: it asks for another method
        put(&state, json!({"id": "b", "priority": 10, "httpRequest": {"method": "PUT", "path": "/x"}, "httpResponse": {}}));
        let updated = hint(&state, &request).await.expect("a hint");
        assert!(updated.starts_with("expectation b: method did not match") && updated != with_b && updated.contains("PUT"), "{updated}");
        assert_eq!(hint(&state, &request).await.as_deref(), Some(updated.as_str()));
        // removed: back to a
        state.store.remove_where(|e| e.id == "b");
        let removed = hint(&state, &request).await.expect("a hint");
        assert!(removed.starts_with("expectation a:"), "{removed}");
        state.store.clear();
        assert_eq!(hint(&state, &request).await, None);
    }

    #[tokio::test(flavor = "current_thread")]
    async fn a_request_that_differs_in_a_header_a_body_or_a_path_has_its_own_hint() {
        forget();
        let state = state();
        put(&state, json!({"id": "e", "httpRequest": {"path": "/e", "headers": {"x": ["1"]}}, "httpResponse": {}}));
        let requests = [
            request("GET", "/e", &[("x", "2")], ""),
            request("GET", "/e", &[("x", "3")], ""),
            request("GET", "/f", &[("x", "1")], ""),
            request("GET", "/g", &[("x", "1")], ""),
        ];
        let mut hints = Vec::new();
        for r in &requests {
            hints.push(hint(&state, r).await.expect("a hint"));
        }
        // each kept hint is served again only to its own request
        for _ in 0..2 {
            for (r, expected) in requests.iter().zip(&hints) {
                assert_eq!(hint(&state, r).await.as_deref(), Some(expected.as_str()));
            }
        }
        for i in 0..hints.len() {
            for j in i + 1..hints.len() {
                assert_ne!(hints[i], hints[j], "{i} and {j}: {}", hints[i]);
            }
        }
        // a body
        state.store.clear();
        put(&state, json!({"id": "b", "httpRequest": {"path": "/b", "body": "abc"}, "httpResponse": {}}));
        let bodies = [request("POST", "/b", &[], "q1"), request("POST", "/b", &[], "q2")];
        let first = [hint(&state, &bodies[0]).await.unwrap(), hint(&state, &bodies[1]).await.unwrap()];
        assert_ne!(first[0], first[1]);
        assert_eq!(hint(&state, &bodies[0]).await.as_deref(), Some(first[0].as_str()));
        assert_eq!(hint(&state, &bodies[1]).await.as_deref(), Some(first[1].as_str()));
    }

    #[tokio::test(flavor = "current_thread")]
    async fn a_configuration_change_is_never_answered_from_the_cache() {
        forget();
        let state = state();
        put(&state, json!({"id": "a", "httpRequest": {"method": "POST", "path": "/a"}, "httpResponse": {}}));
        let request = request("GET", "/a", &[], "");
        let first = hint(&state, &request).await.expect("a hint");
        // what the cache holds is keyed by the runtime generation and `detailedMatchFailures`
        let generation = state.config.runtime_generation();
        let active = state.store.active_candidates();
        assert!(super::super::HintCache::hit(&active, generation, true, &request).is_some());
        assert!(super::super::HintCache::hit(&active, generation + 1, true, &request).is_none());
        assert!(super::super::HintCache::hit(&active, generation, false, &request).is_none());
        // the hint disabled over the API leaves none, enabled again it is worked out afresh
        state.config.set_runtime("closestMatchHintEnabled", "false".to_string());
        assert_eq!(hint(&state, &request).await, None);
        state.config.set_runtime("closestMatchHintEnabled", "true".to_string());
        assert_eq!(hint(&state, &request).await.as_deref(), Some(first.as_str()));
        // toggled `detailedMatchFailures`: a new generation, so a new scan whose answer is held for it
        state.config.set_runtime("detailedMatchFailures", "false".to_string());
        assert!(super::super::HintCache::hit(&state.store.active_candidates(), state.config.runtime_generation(), false, &request).is_none());
        assert_eq!(hint(&state, &request).await.as_deref(), Some(first.as_str()));
        assert!(super::super::HintCache::hit(&state.store.active_candidates(), state.config.runtime_generation(), false, &request).is_some());
        assert!(super::super::HintCache::hit(&state.store.active_candidates(), state.config.runtime_generation(), true, &request).is_none());
    }

    #[tokio::test(flavor = "current_thread")]
    async fn a_wasm_matcher_a_large_body_or_a_log_level_that_diagnoses_bypass_the_cache() {
        // a WASM body matcher: its module can change while the expectation stays
        forget();
        let state = state();
        put(&state, json!({"id": "w", "httpRequest": {"path": "/w", "body": {"type": "WASM", "moduleName": "nope"}}, "httpResponse": {}}));
        let r = request("POST", "/w", &[], "x");
        let _ = hint(&state, &r).await;
        assert!(!cached(), "a WASM matcher is never kept");
        // a body over 4 KiB
        forget();
        let state = self::state();
        put(&state, json!({"id": "a", "httpRequest": {"method": "POST", "path": "/a"}, "httpResponse": {}}));
        let big = "x".repeat(super::super::HINT_CACHE_MAX_BODY + 1);
        let _ = hint(&state, &request("GET", "/a", &[], &big)).await;
        assert!(!cached(), "a large body is never kept");
        let _ = hint(&state, &request("GET", "/a", &[], "small")).await;
        assert!(cached());
        // the DEBUG diff reads more than the hint: nothing is kept
        forget();
        state.config.set_runtime("logLevel", "DEBUG".to_string());
        state.refresh_log_level();
        let _ = hint(&state, &request("GET", "/a", &[], "")).await;
        assert!(!cached(), "a scan that logs is never kept");
    }

    fn from_peer(request: &crate::request::HttpRequest, peer: &str) -> Arc<crate::request::HttpRequest> {
        Arc::new(crate::request::HttpRequest { remote_address: peer.into(), ..request.clone() })
    }

    /// The first connection on a local address carries it with its host name (`localhost/127.0.0.1:1080`), the
    /// others without: no matcher reads it, so their requests share the hint.
    #[tokio::test(flavor = "current_thread")]
    async fn the_same_request_on_a_named_local_address_is_answered_from_the_cache() {
        forget();
        let state = state();
        put(&state, json!({"id": "a", "httpRequest": {"method": "POST", "path": "/a"}, "httpResponse": {}}));
        let named = Arc::new(crate::request::HttpRequest { local_address: "localhost/127.0.0.1:1080".into(), ..(*request("GET", "/a", &[], "")).clone() });
        let plain = Arc::new(crate::request::HttpRequest { local_address: "127.0.0.1:1080".into(), ..(*named).clone() });
        let hint_named = hint(&state, &named).await;
        let (active, generation) = (state.store.active_candidates(), state.config.runtime_generation());
        assert_eq!(super::super::HintCache::hit(&active, generation, true, &plain), Some(hint_named));
    }

    /// A client spreads its requests over many connections, each from its own port: while no expectation reads the
    /// peer address, the hint worked out for one connection serves the others.
    #[tokio::test(flavor = "current_thread")]
    async fn the_same_request_from_another_connection_is_answered_from_the_cache() {
        forget();
        let state = state();
        for i in 0..20 {
            put(&state, json!({"id": format!("e{i}"), "httpRequest": {"method": "GET", "path": format!("/e{i}")}, "httpResponse": {}}));
        }
        let first = from_peer(&request("GET", "/none", &[], ""), "127.0.0.1:50001");
        let hint_first = hint(&state, &first).await;
        let second = from_peer(&first, "127.0.0.1:50002");
        let (active, generation) = (state.store.active_candidates(), state.config.runtime_generation());
        assert_eq!(super::super::HintCache::hit(&active, generation, true, &second), Some(hint_first.clone()));
        assert_eq!(hint(&state, &second).await, hint_first);
    }

    /// A `clientIp` matcher reads the peer address, and its difference names it with its port: each connection has
    /// its own hint.
    #[tokio::test(flavor = "current_thread")]
    async fn a_client_ip_matcher_keys_the_hint_by_the_peer_address() {
        forget();
        let state = state();
        put(&state, json!({"id": "ip", "httpRequest": {"path": "/ip", "clientIp": "10.0.0.0/8"}, "httpResponse": {}}));
        let first = from_peer(&request("GET", "/ip", &[], ""), "127.0.0.1:50001");
        let second = from_peer(&first, "127.0.0.1:50002");
        let hint_first = hint(&state, &first).await.expect("a hint");
        let (active, generation) = (state.store.active_candidates(), state.config.runtime_generation());
        assert!(super::super::HintCache::hit(&active, generation, true, &first).is_some());
        assert!(super::super::HintCache::hit(&active, generation, true, &second).is_none());
        let hint_second = hint(&state, &second).await.expect("a hint");
        assert!(hint_first.contains("50001") && hint_second.contains("50002"), "{hint_first} / {hint_second}");
    }

    /// A scan that met a regex timeout logs it each time, so it is run again each time.
    #[tokio::test(flavor = "current_thread")]
    async fn a_scan_that_met_a_regex_timeout_is_not_kept() {
        forget();
        let config = crate::Config::for_tests().with_property("regexMatchingTimeoutMillis", "100");
        let state = crate::state::State::new(config, Vec::new());
        put(&state, json!({"id": "c", "httpRequest": {"headers": {"x-catastrophic": ["(.*a){10}$"]}}, "httpResponse": {}}));
        let r = request("GET", "/c", &[("x-catastrophic", "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaab")], "");
        let timeouts = |state: &crate::state::State| state.log.messages(|_| true, |_| true).into_iter().filter(|(_, line)| line.contains("regex evaluation timed out")).count();
        let _ = hint(&state, &r).await;
        let first = timeouts(&state);
        assert!(first > 0, "the pattern times out");
        assert!(!cached(), "a timed-out scan is never kept");
        let _ = hint(&state, &r).await;
        assert!(timeouts(&state) > first, "met and logged again");
        assert!(!cached());
    }
}
