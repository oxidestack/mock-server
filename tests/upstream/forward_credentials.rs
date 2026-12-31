//! `forwardCredentialHeadersByHost` (upstream 731a97c3f, 9.3.0), against upstreams that record the bytes they receive:
//! the credential reaches only the configured host, only when the connection target, the one `Host` header and the
//! request target all name it, never on `TRACE`; plain HTTP only for an `http://host:port` entry; a TLS entry needs a
//! verified upstream and is sent on a connection of its own that is never pooled; WebSocket upgrades and webhooks
//! carry it; no log, record or configuration read shows the value; `systemValue` never reads its variable.

use std::io::{Read, Write};
use std::net::TcpListener;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde_json::{Value, json};
use tokio::io::{AsyncReadExt, AsyncWriteExt};

use crate::common;

const SECRET: &str = "fch-secret-value-one";
const TENANT: &str = "acme";

/// An upstream on an ephemeral port that records the head of each request and answers `200 ok`, keeping the connection.
struct Upstream {
    port: u16,
    heads: Arc<Mutex<Vec<String>>>,
    /// Every byte a plain upstream read, in arrival order.
    raw: Arc<Mutex<Vec<u8>>>,
    accepted: Arc<AtomicUsize>,
}

impl Upstream {
    /// A plain HTTP upstream.
    fn plain() -> Upstream {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let upstream = Upstream { port: listener.local_addr().unwrap().port(), heads: Default::default(), raw: Default::default(), accepted: Default::default() };
        let (heads, accepted, raw) = (upstream.heads.clone(), upstream.accepted.clone(), upstream.raw.clone());
        std::thread::spawn(move || {
            for stream in listener.incoming() {
                let Ok(mut stream) = stream else { return };
                accepted.fetch_add(1, Ordering::SeqCst);
                let (heads, raw) = (heads.clone(), raw.clone());
                std::thread::spawn(move || {
                    let _ = stream.set_read_timeout(Some(Duration::from_secs(10)));
                    let mut data = Vec::new();
                    let mut chunk = [0u8; 4096];
                    loop {
                        while let Some(end) = data.windows(4).position(|w| w == b"\r\n\r\n") {
                            let head = String::from_utf8_lossy(&data[..end]).into_owned();
                            data.drain(..end + 4);
                            heads.lock().unwrap().push(head.clone());
                            if head.to_ascii_lowercase().contains("upgrade: websocket") {
                                let key = header(&head, "sec-websocket-key").unwrap_or_default();
                                let accept = tokio_tungstenite::tungstenite::handshake::derive_accept_key(key.as_bytes());
                                let _ = stream.write_all(format!("HTTP/1.1 101 Switching Protocols\r\nupgrade: websocket\r\nconnection: upgrade\r\nsec-websocket-accept: {accept}\r\n\r\n").as_bytes());
                                std::thread::sleep(Duration::from_millis(500));
                                return;
                            }
                            let _ = stream.write_all(b"HTTP/1.1 200 OK\r\ncontent-length: 2\r\n\r\nok");
                        }
                        match stream.read(&mut chunk) {
                            Ok(n) if n > 0 => {
                                raw.lock().unwrap().extend_from_slice(&chunk[..n]);
                                data.extend_from_slice(&chunk[..n]);
                            }
                            _ => return,
                        }
                    }
                });
            }
        });
        upstream
    }

    /// A TLS upstream serving `cert` and `key` (under `tests/files/tls`).
    async fn tls(cert: &str, key: &str) -> Upstream {
        use rustls_pki_types::pem::PemObject;
        let chain = rustls_pki_types::CertificateDer::pem_file_iter(tls_file(cert)).unwrap().collect::<Result<Vec<_>, _>>().unwrap();
        let key = rustls_pki_types::PrivateKeyDer::from_pem_file(tls_file(key)).unwrap();
        let provider = Arc::new(rustls::crypto::ring::default_provider());
        let config = rustls::ServerConfig::builder_with_provider(provider).with_safe_default_protocol_versions().unwrap().with_no_client_auth().with_single_cert(chain, key).unwrap();
        let acceptor = tokio_rustls::TlsAcceptor::from(Arc::new(config));
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let upstream = Upstream { port: listener.local_addr().unwrap().port(), heads: Default::default(), raw: Default::default(), accepted: Default::default() };
        let (heads, accepted) = (upstream.heads.clone(), upstream.accepted.clone());
        tokio::spawn(async move {
            while let Ok((tcp, _)) = listener.accept().await {
                let (acceptor, heads, accepted) = (acceptor.clone(), heads.clone(), accepted.clone());
                tokio::spawn(async move {
                    let Ok(mut tls) = acceptor.accept(tcp).await else { return };
                    accepted.fetch_add(1, Ordering::SeqCst);
                    let mut data = Vec::new();
                    let mut chunk = [0u8; 4096];
                    loop {
                        while let Some(end) = data.windows(4).position(|w| w == b"\r\n\r\n") {
                            heads.lock().unwrap().push(String::from_utf8_lossy(&data[..end]).into_owned());
                            data.drain(..end + 4);
                            let _ = tls.write_all(b"HTTP/1.1 200 OK\r\ncontent-length: 2\r\n\r\nok").await;
                        }
                        match tls.read(&mut chunk).await {
                            Ok(n) if n > 0 => data.extend_from_slice(&chunk[..n]),
                            _ => return,
                        }
                    }
                });
            }
        });
        upstream
    }

    /// The head of the one request `path` the upstream received, waiting for it.
    async fn head_of(&self, path: &str) -> Option<String> {
        let marker = format!(" {path} HTTP/");
        common::eventually_async(|| async { self.heads.lock().unwrap().iter().find(|h| h.lines().next().is_some_and(|l| l.contains(&marker))).cloned() }).await
    }

    /// The bytes after `name:` up to the end of that header line, as the upstream read them.
    fn raw_header(&self, name: &str) -> Option<Vec<u8>> {
        let raw = self.raw.lock().unwrap();
        let needle = format!("\r\n{name}:").into_bytes();
        let from = raw.windows(needle.len()).position(|w| w.eq_ignore_ascii_case(&needle))? + needle.len();
        let end = raw[from..].windows(2).position(|w| w == b"\r\n")?;
        Some(raw[from..from + end].to_vec())
    }

    fn received(&self, path: &str) -> Option<String> {
        let marker = format!(" {path} HTTP/");
        self.heads.lock().unwrap().iter().find(|h| h.lines().next().is_some_and(|l| l.contains(&marker))).cloned()
    }
}

fn header(head: &str, name: &str) -> Option<String> {
    head.lines().skip(1).find_map(|l| l.split_once(':').filter(|(k, _)| k.trim().eq_ignore_ascii_case(name)).map(|(_, v)| v.trim().to_string()))
}

fn tls_file(name: &str) -> String {
    std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/files/tls").join(name).display().to_string()
}

fn config() -> mock_server::Config {
    mock_server::Config::for_tests().with_env("FCH_TOKEN", SECRET).with_env("FCH_TENANT", TENANT)
}

/// A forward expectation for `path` that connects to `localhost:port` and says `host` in its `Host` header.
fn forward(path: &str, port: u16, host: &str, secure: bool, edit: impl FnOnce(&mut Value)) -> Value {
    let scheme = if secure { "HTTPS" } else { "HTTP" };
    let mut over = json!({"path": format!("/up{path}"), "headers": {"Host": [host]}, "socketAddress": {"host": "localhost", "port": port, "scheme": scheme}});
    edit(&mut over);
    json!({"httpRequest": {"path": path}, "httpOverrideForwardedRequest": {"requestOverride": over}})
}

async fn expect_all(port: u16, expectations: Vec<Value>) {
    for expectation in expectations {
        common::expect(port, &expectation).await;
    }
}

/// Everything a client can read back must be free of the value.
async fn assert_value_never_shown(port: u16) {
    for read in [("PUT", "/mockserver/retrieve?type=LOGS"), ("PUT", "/mockserver/retrieve?type=REQUESTS"), ("PUT", "/mockserver/retrieve?type=REQUEST_RESPONSES"), ("PUT", "/mockserver/retrieve?type=RECORDED_EXPECTATIONS"), ("GET", "/mockserver/configuration"), ("PUT", "/mockserver/configuration")] {
        let body = if read.1 == "/mockserver/configuration" && read.0 == "PUT" { "{}" } else { "" };
        let response = common::send(port, read.0, read.1, body).await;
        assert!(!response.body.contains(SECRET), "{} {} shows the value", read.0, read.1);
        assert!(!response.body.contains("FCH_TOKEN"), "{} {} names the variable", read.0, read.1);
    }
}

/// Plain HTTP: a `http://host:port` entry adds its headers when the target, the one `Host` and the path agree, and
/// not on any other request.
#[tokio::test(flavor = "multi_thread")]
async fn plain_entry_adds_headers_only_when_everything_agrees() {
    let up = Upstream::plain();
    let entry = format!("http://localhost:{}=Authorization:FCH_TOKEN;X-Tenant:FCH_TENANT", up.port);
    let server = common::start_with(config(), &[("forwardCredentialHeadersByHost", &entry)]).await;
    let p = up.port;
    expect_all(
        server.port,
        vec![
            forward("/match", p, &format!("localhost:{p}"), false, |_| {}),
            forward("/case", p, &format!("LOCALHOST:{p}"), false, |_| {}),
            forward("/replaces", p, &format!("localhost:{p}"), false, |o| o["headers"]["Authorization"] = json!(["client-sent"])),
            forward("/mismatch", p, "other.example", false, |_| {}),
            forward("/otherport", p, &format!("localhost:{}", p.wrapping_add(1)), false, |_| {}),
            forward("/trace", p, &format!("localhost:{p}"), false, |o| o["method"] = json!("TRACE")),
            forward("/absolute", p, &format!("localhost:{p}"), false, |o| o["path"] = json!(format!("http://localhost:{p}/abs"))),
            forward("/twohosts", p, "x", false, |o| o["headers"]["Host"] = json!([format!("localhost:{p}"), format!("localhost:{p}")])),
            forward("/spaced", p, &format!(" localhost:{p}"), false, |_| {}),
        ],
    )
    .await;
    for path in ["/match", "/case", "/replaces", "/mismatch", "/otherport", "/trace", "/absolute", "/twohosts", "/spaced"] {
        let r = common::send(server.port, "GET", path, "").await;
        assert_eq!(r.status, 200, "{path}: {}", r.head);
    }
    for path in ["/up/match", "/up/case", "/up/replaces"] {
        let head = up.head_of(path).await.unwrap_or_else(|| panic!("upstream saw {path}: {:?}", up.heads.lock().unwrap()));
        assert_eq!(header(&head, "authorization").as_deref(), Some(SECRET), "{path}\n{head}");
        assert_eq!(header(&head, "x-tenant").as_deref(), Some(TENANT), "{path}");
    }
    let replaced = up.received("/up/replaces").unwrap();
    assert_eq!(replaced.lines().filter(|l| l.to_ascii_lowercase().starts_with("authorization:")).count(), 1, "{replaced}");
    for path in ["/up/mismatch", "/up/otherport", "/up/trace", "/up/spaced"] {
        if let Some(head) = up.head_of(path).await {
            assert!(!head.contains(SECRET), "{path} must not carry the credential\n{head}");
        }
    }
    // an absolute-form or doubled-Host request is never credentialed, whatever the upstream made of it
    for head in up.heads.lock().unwrap().iter().filter(|h| h.contains("/abs ") || h.contains("/abs?") || h.lines().next().is_some_and(|l| l.contains("http://"))) {
        assert!(!head.contains(SECRET), "{head}");
    }
    assert_value_never_shown(server.port).await;
    server.server.shutdown().await;
}

/// An entry without `http://` is for TLS, so a plain request gets nothing; so does an entry for another port.
#[tokio::test(flavor = "multi_thread")]
async fn a_tls_entry_or_another_port_adds_nothing_to_plain_http() {
    let up = Upstream::plain();
    let p = up.port;
    let entry = format!("localhost=Authorization:FCH_TOKEN,localhost:{p}=Authorization:FCH_TOKEN,http://localhost:{}=Authorization:FCH_TOKEN", p.wrapping_add(1));
    let server = common::start_with(config(), &[("forwardCredentialHeadersByHost", &entry)]).await;
    common::expect(server.port, &forward("/x", p, &format!("localhost:{p}"), false, |_| {})).await;
    assert_eq!(common::send(server.port, "GET", "/x", "").await.status, 200);
    let head = up.head_of("/up/x").await.expect("upstream saw the request");
    assert!(!head.contains(SECRET), "{head}");
    server.server.shutdown().await;
}

/// A TLS entry with a verified upstream: the header arrives, each request on a connection of its own.
#[tokio::test(flavor = "multi_thread")]
async fn tls_entry_sends_on_a_new_connection_each_time() {
    let up = Upstream::tls("foreign-leaf-cert.pem", "foreign-leaf-key.pem").await;
    let p = up.port;
    let trust = tls_file("foreign-leaf-cert.pem");
    let entry = format!("localhost:{p}=Authorization:FCH_TOKEN");
    let server = common::start_with(
        config(),
        &[
            ("forwardCredentialHeadersByHost", &entry),
            ("forwardProxyTLSX509CertificatesTrustManagerType", "CUSTOM"),
            ("forwardProxyTLSCustomTrustX509Certificates", &trust),
        ],
    )
    .await;
    expect_all(
        server.port,
        vec![
            forward("/one", p, &format!("localhost:{p}"), true, |_| {}),
            forward("/two", p, &format!("localhost:{p}"), true, |_| {}),
            forward("/mismatch", p, "other.example", true, |_| {}),
        ],
    )
    .await;
    for path in ["/one", "/two"] {
        let r = common::send(server.port, "GET", path, "").await;
        assert_eq!((r.status, r.body.as_str()), (200, "ok"), "{path}: {}", r.head);
        let head = up.head_of(&format!("/up{path}")).await.expect("upstream saw it");
        assert_eq!(header(&head, "authorization").as_deref(), Some(SECRET), "{head}");
    }
    assert_eq!(up.accepted.load(Ordering::SeqCst), 2, "a credential connection is never pooled");
    // a request that gets no credential is forwarded as before, whatever the entry says
    assert_eq!(common::send(server.port, "GET", "/mismatch", "").await.status, 200);
    assert!(!up.head_of("/up/mismatch").await.expect("upstream saw it").contains(SECRET));
    assert_value_never_shown(server.port).await;
    server.server.shutdown().await;
}

/// Without a verified upstream (the default `ANY`), or with only the server's own authority to trust, a TLS entry is
/// ignored with a warning and the request goes without the credential.
#[tokio::test(flavor = "multi_thread")]
async fn a_tls_entry_is_ignored_without_a_verified_upstream() {
    let own_authority = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("src/tls/CertificateAuthorityCertificate.pem").display().to_string();
    for trust in [vec![], vec![("forwardProxyTLSX509CertificatesTrustManagerType", "CUSTOM"), ("forwardProxyTLSCustomTrustX509Certificates", own_authority.as_str())], vec![("forwardProxyTLSX509CertificatesTrustManagerType", "JVM"), ("forwardProxyTLSHostnameVerificationEnabled", "false")]] {
        let up = Upstream::tls("fixed-ok-cert.pem", "fixed-ok-key.pem").await;
        let entry = format!("localhost:{}=Authorization:FCH_TOKEN", up.port);
        let mut properties = vec![("forwardCredentialHeadersByHost", entry.as_str())];
        properties.extend(trust.iter().copied());
        let server = common::start_with(config(), &properties).await;
        common::expect(server.port, &forward("/x", up.port, &format!("localhost:{}", up.port), true, |_| {})).await;
        let r = common::send(server.port, "GET", "/x", "").await;
        assert_eq!(r.status, 200, "{trust:?}: {}", r.head);
        assert!(!up.head_of("/up/x").await.expect("upstream saw it").contains(SECRET), "{trust:?}");
        let logs = common::logs(server.port).await;
        assert!(logs.contains("ignores its TLS entries, and sends their headers nowhere"), "{trust:?}: {logs}");
        assert!(!logs.contains(SECRET));
        server.server.shutdown().await;
    }
}

/// Startup names ignored entries by position only, and says which hosts get which header names.
#[tokio::test(flavor = "multi_thread")]
async fn startup_logs_names_never_values_and_ignored_entries_by_position() {
    let config = config().with_env("FCH_LINE", "a\nb").with_env("FCH_EURO", "\u{20ac}");
    let text = "bad,http://api.example.test:8080=Authorization:FCH_TOKEN,http://nohost.example=X-A:FCH_TOKEN,\
                http://h.example.test:81=Host:FCH_TOKEN;X-B:FCH_UNSET;X-C:FCH_LINE;X-D:FCH_EURO;X-E:MOCKSERVER_X;X-F:FCH_TENANT";
    let server = common::start_with(config, &[("forwardCredentialHeadersByHost", text)]).await;
    let logs = common::logs(server.port).await;
    assert!(logs.contains("adds these headers, valued from environment variables read at startup, to every request forwarded or proxied to:"), "{logs}");
    assert!(logs.contains("http://api.example.test:8080 [Authorization]") && logs.contains("http://h.example.test:81 [X-F]"), "{logs}");
    for position in [
        "entry 1 is ignored",
        "entry 3 is ignored",
        "entry 4 header 1 is ignored",
        "entry 4 header 5 is ignored",
        "the environment variable for entry 4 header 2 is not set",
        "the environment variable for entry 4 header 3 holds a line break",
        "the environment variable for entry 4 header 4 holds a character above U+00FF",
    ] {
        assert!(logs.contains(position), "{position}\n{logs}");
    }
    for never in [SECRET, "FCH_UNSET", "FCH_LINE", "FCH_EURO", "MOCKSERVER_X", "nohost"] {
        assert!(!logs.contains(never), "{never}\n{logs}");
    }
    server.server.shutdown().await;
}

/// `PUT /mockserver/configuration` ignores the property with a warning that shows no value, and never returns it;
/// while it is set the three template class settings are startup-only too.
#[tokio::test(flavor = "multi_thread")]
async fn a_configuration_update_cannot_change_it_or_the_template_class_settings() {
    let server = common::start_with(config(), &[("forwardCredentialHeadersByHost", "http://api.example.test:8080=Authorization:FCH_TOKEN")]).await;
    let update = r#"{"forwardCredentialHeadersByHost": "evil.example=Authorization:FCH_TOKEN", "velocityDisallowClassLoading": false, "javascriptAllowedClasses": "java.lang.System", "javascriptDisallowedClasses": "x"}"#;
    let r = common::send(server.port, "PUT", "/mockserver/configuration", update).await;
    assert_eq!(r.status, 200, "{}", r.body);
    let current = common::send(server.port, "GET", "/mockserver/configuration", "").await.body;
    assert!(!current.contains("forwardCredentialHeadersByHost") && !current.contains("evil.example"), "{current}");
    let value: Value = serde_json::from_str(&current).unwrap();
    assert_eq!(value["velocityDisallowClassLoading"], json!(true), "{current}");
    assert_eq!(value["javascriptAllowedClasses"], json!(""), "{current}");
    let logs = common::logs(server.port).await;
    assert!(logs.contains("forwardCredentialHeadersByHost"), "{logs}");
    assert!(logs.contains("javascriptAllowedClasses") && logs.contains("velocityDisallowClassLoading"), "{logs}");
    assert!(!logs.contains("evil.example"), "{logs}");
    server.server.shutdown().await;
}

/// `systemValue` never reads a variable the property names, even one the allow list covers, and the start warns about
/// the covering entry and about class settings.
#[tokio::test(flavor = "multi_thread")]
async fn system_value_never_reads_a_credential_variable() {
    let properties = [
        ("forwardCredentialHeadersByHost", "http://api.example.test:8080=Authorization:FCH_TOKEN"),
        ("templateSystemValueAllowList", "FCH_*,OTHER_VAR"),
        ("velocityDisallowClassLoading", "false"),
    ];
    let server = common::start_with(config().with_env("OTHER_VAR", "plain"), &properties).await;
    let template = "{'statusCode': 200, 'body': \"tok=[$systemValue.env('FCH_TOKEN')] tenant=[$systemValue.env('FCH_TENANT')] other=[$systemValue.env('OTHER_VAR')]\"}";
    common::expect(server.port, &json!({"httpRequest": {"path": "/sv"}, "httpResponseTemplate": {"templateType": "VELOCITY", "template": template}})).await;
    let r = common::send(server.port, "GET", "/sv", "").await;
    assert_eq!(r.body, "tok=[] tenant=[acme] other=[plain]", "{}", r.head);
    let logs = common::logs(server.port).await;
    assert!(logs.contains("covers the environment variables forwardCredentialHeadersByHost reads for") && logs.contains("entry 1 header 1"), "{logs}");
    assert!(logs.contains("velocityDisallowClassLoading is false") && logs.contains("so a template may reach a Java class that reads them"), "{logs}");
    assert!(logs.contains("the environment variables forwardCredentialHeadersByHost reads are never readable by templates"), "{logs}");
    assert!(!logs.contains(SECRET));
    server.server.shutdown().await;
}

/// An unmatched WebSocket upgrade relayed to its `Host` carries the credential upstream, and the client's own header
/// of that name does not reach it.
#[tokio::test(flavor = "multi_thread")]
async fn a_relayed_websocket_upgrade_carries_the_credential() {
    let up = Upstream::plain();
    let p = up.port;
    let entry = format!("http://localhost:{p}=Authorization:FCH_TOKEN");
    let server = common::start_with(config(), &[("forwardCredentialHeadersByHost", &entry)]).await;
    let port = server.port;
    let reply = tokio::task::spawn_blocking(move || {
        let mut s = std::net::TcpStream::connect(("127.0.0.1", port)).unwrap();
        s.set_read_timeout(Some(Duration::from_secs(10))).unwrap();
        write!(s, "GET /ws HTTP/1.1\r\nHost: localhost:{p}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\nAuthorization: from-the-client\r\n\r\n").unwrap();
        let mut buf = [0u8; 1024];
        let n = s.read(&mut buf).unwrap_or(0);
        String::from_utf8_lossy(&buf[..n]).into_owned()
    })
    .await
    .unwrap();
    assert!(reply.starts_with("HTTP/1.1 101"), "{reply}");
    let head = up.head_of("/ws").await.expect("upstream saw the upgrade");
    assert_eq!(header(&head, "authorization").as_deref(), Some(SECRET), "{head}");
    assert!(!head.contains("from-the-client"), "{head}");
    assert_value_never_shown(server.port).await;
    server.server.shutdown().await;
}

/// A webhook sent to the configured host carries the credential.
#[tokio::test(flavor = "multi_thread")]
async fn a_webhook_carries_the_credential() {
    let up = Upstream::plain();
    let p = up.port;
    let entry = format!("http://localhost:{p}=Authorization:FCH_TOKEN");
    let server = common::start_with(config(), &[("forwardCredentialHeadersByHost", &entry)]).await;
    let hook = json!({"httpRequest": {"method": "POST", "path": "/hook", "headers": {"Host": [format!("localhost:{p}")]}, "socketAddress": {"host": "localhost", "port": p, "scheme": "HTTP"}}});
    common::expect(server.port, &json!({"httpRequest": {"path": "/trigger"}, "httpResponse": {"body": "done"}, "afterActions": [hook]})).await;
    assert_eq!(common::send(server.port, "GET", "/trigger", "").await.body, "done");
    let head = up.head_of("/hook").await.expect("the webhook reached the upstream");
    assert_eq!(header(&head, "authorization").as_deref(), Some(SECRET), "{head}");
    assert_value_never_shown(server.port).await;
    server.server.shutdown().await;
}

/// A value with characters from U+0080 to U+00FF reaches the upstream as ISO-8859-1, one byte per character, on a
/// forward, a webhook and a relayed WebSocket upgrade; what Java's `strip` keeps (U+00A0, U+0085) is kept.
#[tokio::test(flavor = "multi_thread")]
async fn a_latin_1_value_is_written_as_latin_1_bytes() {
    // "zqx" holds no hex digit, so no UUID or hex id in the log can contain it
    let value = "\u{a0}zqx\u{e9} \u{ff}\u{80}\u{85}";
    let expected: &[u8] = b" \xa0zqx\xe9 \xff\x80\x85";
    let up = Upstream::plain();
    let p = up.port;
    let entry = format!("http://localhost:{p}=X-Latin:FCH_LATIN");
    let server = common::start_with(config().with_env("FCH_LATIN", value), &[("forwardCredentialHeadersByHost", &entry)]).await;
    common::expect(server.port, &forward("/fwd", p, &format!("localhost:{p}"), false, |_| {})).await;
    let hook = json!({"httpRequest": {"method": "POST", "path": "/hook", "headers": {"Host": [format!("localhost:{p}")]}, "socketAddress": {"host": "localhost", "port": p, "scheme": "HTTP"}}});
    common::expect(server.port, &json!({"httpRequest": {"path": "/trigger"}, "httpResponse": {"body": "done"}, "afterActions": [hook]})).await;
    assert_eq!(common::send(server.port, "GET", "/fwd", "").await.status, 200);
    assert_eq!(common::send(server.port, "GET", "/trigger", "").await.body, "done");
    let port = server.port;
    let reply = tokio::task::spawn_blocking(move || {
        let mut s = std::net::TcpStream::connect(("127.0.0.1", port)).unwrap();
        s.set_read_timeout(Some(Duration::from_secs(10))).unwrap();
        write!(s, "GET /ws HTTP/1.1\r\nHost: localhost:{p}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n").unwrap();
        let mut buf = [0u8; 1024];
        let n = s.read(&mut buf).unwrap_or(0);
        String::from_utf8_lossy(&buf[..n]).into_owned()
    })
    .await
    .unwrap();
    assert!(reply.starts_with("HTTP/1.1 101"), "{reply}");
    for path in ["/up/fwd", "/hook", "/ws"] {
        up.head_of(path).await.unwrap_or_else(|| panic!("upstream saw {path}"));
    }
    let raw = up.raw.lock().unwrap().clone();
    let needle = [b"\r\nx-latin:".as_slice(), expected].concat();
    let lines = raw.windows(needle.len()).filter(|w| w.eq_ignore_ascii_case(&needle)).count();
    // one line per request, each ending right after the value
    let exact = raw.windows(needle.len() + 2).filter(|w| w[..needle.len()].eq_ignore_ascii_case(&needle) && &w[needle.len()..] == b"\r\n").count();
    assert_eq!((lines, exact), (3, 3), "raw bytes: {raw:?}");
    assert_eq!(up.raw_header("x-latin").as_deref(), Some(expected));
    let logs = common::logs(server.port).await;
    assert!(!logs.contains("zqx"), "{logs}");
    server.server.shutdown().await;
}
