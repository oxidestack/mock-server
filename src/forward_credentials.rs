//! `forwardCredentialHeadersByHost` (upstream 731a97c3f, 3bf8b8ac3; `ForwardCredentialHeadersByHost` and
//! `ForwardCredentialHeaders`): `host[:port]=Header-Name:ENV_VAR[;...]` entries, separated by commas. A request
//! MockServer forwards or proxies to a configured host goes out as a private copy with the header added, so the value
//! never reaches a log, the event log, a recording, an export, the dashboard, a configuration endpoint or a template.
//! Each value is read from its environment variable once, when the server starts.
//!
//! The header is added only when the address the request is sent to, its one `Host` header and its request target all
//! fit an entry, never on `TRACE` or `CONNECT`; over TLS unless the entry is `http://host:port`. A TLS entry has its own
//! client trust ([`crate::client::CredentialTls`]) and its connection is never pooled.

use crate::client::{CredentialTls, Outbound};
use std::net::Ipv6Addr;
use std::sync::Arc;

/// The property.
pub(crate) const PROPERTY: &str = "forwardCredentialHeadersByHost";
const EXPECTED_FORMAT: &str = "host[:port]=Header-Name:ENV_VAR_NAME";

/// Headers a credential may not replace (`REFUSED_HEADER_NAMES`).
const REFUSED: &[&str] = &[
    "host", "content-length", "transfer-encoding", "connection", "keep-alive", "proxy-connection", "te", "trailer", "upgrade", "proxy-authorization", "proxy-authenticate", "cookie",
];

/// What startup logs: the message format (one `{}`) and its argument.
#[derive(Debug, PartialEq, Eq)]
pub(crate) enum Notice {
    Info(&'static str, String),
    Warn(&'static str, String),
}

#[derive(Clone, PartialEq, Eq, Debug)]
struct Destination {
    /// Lower-case host name without a trailing dot, or an IPv6 address in its compressed form.
    host: String,
    port: Option<u16>,
    /// `http://host:port`: sent over plain HTTP only; otherwise over TLS only.
    plaintext: bool,
}

impl Destination {
    fn matches(&self, host: &str, port: u16, secure: bool) -> bool {
        self.host == host && self.port.is_none_or(|p| p == port) && secure != self.plaintext
    }

    fn description(&self) -> String {
        let shown = if self.host.contains(':') { format!("[{}]", self.host) } else { self.host.clone() };
        let with_port = self.port.map_or(shown.clone(), |p| format!("{shown}:{p}"));
        if self.plaintext { format!("http://{with_port}") } else { with_port }
    }
}

/// One header for one destination, valued from `variable`; `position` (`entry 1 header 2`) is how a message names it.
struct Parsed {
    destination: Destination,
    name: String,
    variable: String,
    position: String,
}

struct Target {
    destination: Destination,
    headers: Vec<(String, String)>,
}

/// The parsed property. Holds the secrets, so it prints none.
#[derive(Default)]
pub(crate) struct ForwardCredentials {
    targets: Vec<Target>,
    /// Every word of the property that could name an environment variable (`possibleEnvironmentVariables`), lower-cased:
    /// templates never read them.
    possible_variables: Vec<String>,
    /// The variables of its valid headers, each with the position of the first header it values.
    variables: Vec<(String, String)>,
    tls: Option<Arc<CredentialTls>>,
    notices: Vec<Notice>,
    configured: bool,
    /// A valid entry is for TLS (`configuresTls`).
    tls_entries: bool,
}

impl std::fmt::Debug for ForwardCredentials {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "ForwardCredentials({} targets)", self.targets.len())
    }
}

/// A credential that applies to a request.
pub(crate) struct Applied<'a> {
    headers: Vec<&'a (String, String)>,
    /// The trust of the connection, for a TLS entry.
    pub(crate) tls: Option<&'a CredentialTls>,
}

impl Applied<'_> {
    /// The private copy of `request` that is sent: the credential headers replace those of the same name.
    pub(crate) fn sent(&self, request: &Outbound) -> Outbound {
        let mut copy = request.clone();
        copy.headers.retain(|(name, _)| !self.headers.iter().any(|(added, _)| added.eq_ignore_ascii_case(name)));
        copy.headers.extend(self.headers.iter().map(|h| (*h).clone()));
        copy
    }

    /// The headers to add to an upgrade request.
    pub(crate) fn headers(&self) -> Vec<(String, String)> {
        self.headers.iter().map(|h| (*h).clone()).collect()
    }
}

impl ForwardCredentials {
    /// Reads the property from the startup tiers and each named variable from the environment, once.
    pub(crate) fn read(config: &crate::config::Config) -> ForwardCredentials {
        let text = config.startup_property(PROPERTY).unwrap_or_default();
        if text.trim().is_empty() {
            return ForwardCredentials::default();
        }
        let mut read = ForwardCredentials { possible_variables: possible_variables(&text), configured: true, ..Default::default() };
        let (parsed, mut problems) = parse(&text);
        read.tls_entries = parsed.iter().any(|p| !p.destination.plaintext);
        let mut tls_applies = false;
        if parsed.iter().any(|p| !p.destination.plaintext) {
            let ignored = "forwardCredentialHeadersByHost ignores its TLS entries, and sends their headers nowhere, because{}";
            let trust = config.startup_property("forwardProxyTLSX509CertificatesTrustManagerType").unwrap_or_default().trim().to_ascii_uppercase();
            let verified = config.startup_property("forwardProxyTLSHostnameVerificationEnabled").is_none_or(|v| v.trim().eq_ignore_ascii_case("true"));
            if trust != "JVM" && trust != "CUSTOM" {
                read.notices.push(Notice::Warn(ignored, "forwardProxyTLSX509CertificatesTrustManagerType is ANY, so they would be sent to any server that answers for a configured host name, including one that intercepts the connection; set it to JVM, or to CUSTOM with forwardProxyTLSCustomTrustX509Certificates, and set forwardProxyTLSHostnameVerificationEnabled to true".into()));
            } else if !verified {
                read.notices.push(Notice::Warn(ignored, "forwardProxyTLSHostnameVerificationEnabled is false, so they would be sent to any server with a trusted certificate for another name that intercepts the connection to a configured host; set forwardProxyTLSHostnameVerificationEnabled to true".into()));
            } else {
                match CredentialTls::build(config) {
                    Ok((tls, warnings)) => {
                        read.notices.extend(warnings.into_iter().map(|w| Notice::Warn("{}", w)));
                        read.tls = Some(Arc::new(tls));
                        tls_applies = true;
                    }
                    Err(reason) => read.notices.push(Notice::Warn(ignored, format!("the TLS context for them could not be built from the JVM's trust store, tlsProtocols, forwardProxyTLSCustomTrustX509Certificates, forwardProxyPrivateKey, forwardProxyCertificateChain or forwardProxyClientCertificatesByHost: {reason}"))),
                }
            }
        }
        for entry in &parsed {
            if !read.variables.iter().any(|(v, _)| *v == entry.variable) {
                read.variables.push((entry.variable.clone(), entry.position.clone()));
            }
        }
        let mut by_destination: Vec<Target> = Vec::new();
        for entry in &parsed {
            if !entry.destination.plaintext && !tls_applies {
                // not even read, so the value is never held
                continue;
            }
            // never the variable's name, which may be a value pasted where the name belongs, nor the host
            let variable = format!("the environment variable for {}", entry.position);
            let Some(value) = config.env_var(&entry.variable) else {
                problems.push(format!("{variable} is not set, so the header is not sent"));
                continue;
            };
            let value = value.trim().to_string();
            if value.is_empty() {
                problems.push(format!("{variable} is empty, so the header is not sent"));
            } else if value.chars().any(|c| (c < ' ' && c != '\t') || c == '\u{7f}') {
                problems.push(format!("{variable} holds a line break or control character, which a header value cannot carry, so the header is not sent"));
            } else if value.chars().any(|c| c > '\u{ff}') {
                problems.push(format!("{variable} holds a character above U+00FF, which a header value cannot carry, so the header is not sent"));
            } else if !value.is_ascii() {
                // upstream writes a header value as ISO-8859-1; this client writes UTF-8 (docs/divergences.md)
                problems.push(format!("{variable} holds a character above U+007F, which this server cannot write in a header value, so the header is not sent"));
            } else {
                let target = match by_destination.iter().position(|t| t.destination == entry.destination) {
                    Some(i) => &mut by_destination[i],
                    None => {
                        by_destination.push(Target { destination: entry.destination.clone(), headers: Vec::new() });
                        by_destination.last_mut().expect("just pushed")
                    }
                };
                // a later entry for the same header replaces an earlier one, keeping its place
                match target.headers.iter_mut().find(|(n, _)| n.eq_ignore_ascii_case(&entry.name)) {
                    Some(held) => *held = (entry.name.clone(), value),
                    None => target.headers.push((entry.name.clone(), value)),
                }
            }
        }
        // an entry for a host and port is applied after one for the host alone, so its header wins
        by_destination.sort_by_key(|t| t.destination.port.is_some());
        for problem in problems {
            read.notices.push(Notice::Warn("forwardCredentialHeadersByHost:{}", problem));
        }
        if !by_destination.is_empty() {
            let described: Vec<String> = by_destination
                .iter()
                .map(|t| format!("{} [{}]", t.destination.description(), t.headers.iter().map(|(n, _)| n.as_str()).collect::<Vec<_>>().join(", ")))
                .collect();
            read.notices.push(Notice::Info("forwardCredentialHeadersByHost adds these headers, valued from environment variables read at startup, to every request forwarded or proxied to:{}", described.join(", ")));
        }
        read.targets = by_destination;
        read
    }

    /// Whether no request gets a credential.
    #[cfg(test)]
    pub(crate) fn is_empty(&self) -> bool {
        self.targets.is_empty()
    }

    /// Every word of the property that could name an environment variable, lower-cased: templates never read them.
    pub(crate) fn possible_variables(&self) -> &[String] {
        &self.possible_variables
    }

    /// Whether a valid entry is for TLS connections.
    pub(crate) fn configures_tls(&self) -> bool {
        self.tls_entries
    }

    /// Whether the property is set at all, valid or not (`isConfigured`).
    pub(crate) fn configured(&self) -> bool {
        self.configured
    }

    /// The positions of the headers whose variable `covers` accepts, which a message names in place of the variable.
    pub(crate) fn positions_of(&self, covers: impl Fn(&str) -> bool) -> Vec<&str> {
        self.variables.iter().filter(|(v, _)| covers(v)).map(|(_, p)| p.as_str()).collect()
    }

    /// What startup logs.
    pub(crate) fn notices(&self) -> &[Notice] {
        &self.notices
    }

    /// The credential for `request`, sent to `host:port` over TLS when `secure`.
    pub(crate) fn applies(&self, host: &str, port: u16, secure: bool, request: &Outbound) -> Option<Applied<'_>> {
        if self.targets.is_empty() {
            return None;
        }
        let host = normalise_host(host.trim_start_matches('[').trim_end_matches(']'))?;
        if !self.targets.iter().any(|t| t.destination.matches(&host, port, secure)) {
            return None;
        }
        // an upstream answers TRACE with the request it received, credential and all, and CONNECT opens a tunnel
        if request.method.eq_ignore_ascii_case("TRACE") || request.method.eq_ignore_ascii_case("CONNECT") {
            return None;
        }
        let mut hosts = request.headers.iter().filter(|(k, _)| k.eq_ignore_ascii_case("host"));
        let (_, header) = hosts.next()?;
        if hosts.next().is_some() {
            return None;
        }
        let (header_host, header_port) = parse_host_and_port(header)?;
        if header_host != host || header_port.unwrap_or(if secure { 443 } else { 80 }) != port {
            return None;
        }
        // anything but "/..." can name its own authority in the request line
        if !request.target.starts_with('/') {
            return None;
        }
        self.matching(&host, port, secure)
    }

    /// Like [`applies`](Self::applies) for a request that is not built yet (a WebSocket upgrade, whose `Host` is its
    /// target and whose method is `GET`).
    pub(crate) fn for_upgrade(&self, host: &str, port: u16, secure: bool) -> Option<Applied<'_>> {
        if self.targets.is_empty() {
            return None;
        }
        let host = normalise_host(host.trim_start_matches('[').trim_end_matches(']'))?;
        self.matching(&host, port, secure)
    }

    /// The headers of every matching target in order, a later one replacing an earlier one of the same name.
    fn matching(&self, host: &str, port: u16, secure: bool) -> Option<Applied<'_>> {
        let mut headers: Vec<&(String, String)> = Vec::new();
        for target in self.targets.iter().filter(|t| t.destination.matches(host, port, secure)) {
            for header in &target.headers {
                match headers.iter_mut().find(|h| h.0.eq_ignore_ascii_case(&header.0)) {
                    Some(held) => *held = header,
                    None => headers.push(header),
                }
            }
        }
        let tls = if secure { self.tls.as_deref() } else { None };
        (!headers.is_empty()).then_some(Applied { headers, tls })
    }
}

/// `split(regex)` as Java does: trailing empty strings dropped.
fn java_split(text: &str, separator: char) -> Vec<&str> {
    let mut parts: Vec<&str> = text.split(separator).collect();
    while parts.last().is_some_and(|p| p.is_empty()) {
        parts.pop();
    }
    parts
}

/// `ForwardCredentialHeadersByHost.parse`: the valid headers, and why each other entry or header is ignored.
fn parse(text: &str) -> (Vec<Parsed>, Vec<String>) {
    let mut entries = Vec::new();
    let mut problems = Vec::new();
    for (index, raw) in java_split(text, ',').into_iter().enumerate() {
        let mut raw = raw.trim();
        if raw.is_empty() {
            continue;
        }
        let position = format!("entry {}", index + 1);
        let mut plaintext = false;
        if raw.get(..7).is_some_and(|p| p.eq_ignore_ascii_case("http://")) {
            plaintext = true;
            raw = &raw[7..];
        } else if raw.get(..8).is_some_and(|p| p.eq_ignore_ascii_case("https://")) {
            raw = &raw[8..];
        }
        let equals = raw.find('=');
        let Some(equals) = equals.filter(|&e| e > 0 && e != raw.len() - 1) else {
            problems.push(format!("{position} is ignored because it is not {EXPECTED_FORMAT}"));
            continue;
        };
        let Some((host, port)) = parse_host_and_port(raw[..equals].trim()) else {
            problems.push(format!("{position} is ignored because its host is not an ASCII host name, IP address, or either with :port"));
            continue;
        };
        if plaintext && port.is_none() {
            problems.push(format!("{position} is ignored because a plain HTTP entry must name its port, as http://host:port"));
            continue;
        }
        let destination = Destination { host, port, plaintext };
        for (header_index, spec) in java_split(&raw[equals + 1..], ';').into_iter().enumerate() {
            let spec = spec.trim();
            let header_position = format!("{position} header {}", header_index + 1);
            let colon = spec.find(':').filter(|&c| c > 0);
            let name = colon.map_or("", |c| spec[..c].trim());
            let variable = colon.map_or("", |c| spec[c + 1..].trim());
            if !is_header_name(name) || !is_variable_name(variable) {
                problems.push(format!("{header_position} is ignored because it is not Header-Name:ENV_VAR_NAME, where the variable name has only letters, digits and _"));
            } else if REFUSED.contains(&name.to_ascii_lowercase().as_str()) {
                problems.push(format!("{header_position} is ignored because MockServer or the connection controls the {} header", name.to_ascii_lowercase()));
            } else if variable.get(..11).is_some_and(|p| p.eq_ignore_ascii_case("MOCKSERVER_")) {
                problems.push(format!("{header_position} is ignored because its environment variable starts with MOCKSERVER_, which MockServer reads as its own configuration and prints when it starts"));
            } else {
                entries.push(Parsed { destination: destination.clone(), name: name.to_string(), variable: variable.to_string(), position: header_position });
            }
        }
    }
    (entries, problems)
}

/// `possibleEnvironmentVariables`: every word that could name a variable, lower-cased.
fn possible_variables(text: &str) -> Vec<String> {
    let mut names: Vec<String> = Vec::new();
    for word in text.split(|c: char| !c.is_ascii_alphanumeric() && c != '_') {
        if is_variable_name(word) && !names.iter().any(|n| n.eq_ignore_ascii_case(word)) {
            names.push(word.to_ascii_lowercase());
        }
    }
    names
}

fn is_header_name(name: &str) -> bool {
    !name.is_empty() && name.bytes().all(|b| b.is_ascii_alphanumeric() || b"!#$%&'*+-.^_`|~".contains(&b))
}

fn is_variable_name(name: &str) -> bool {
    let mut bytes = name.bytes();
    bytes.next().is_some_and(|b| b.is_ascii_alphabetic() || b == b'_') && bytes.all(|b| b.is_ascii_alphanumeric() || b == b'_')
}

/// `parseHostAndPort`: the normalised host and the port, `None` unless exactly a host or host:port (an IPv6 literal
/// needs brackets to have a port).
fn parse_host_and_port(text: &str) -> Option<(String, Option<u16>)> {
    let (host, port) = if text.starts_with('[') {
        let close = text.find(']')?;
        let rest = &text[close + 1..];
        let port = if rest.is_empty() { None } else { Some(rest.strip_prefix(':')?) };
        (&text[..=close], port)
    } else {
        match text.find(':') {
            Some(colon) if text.rfind(':') == Some(colon) => (&text[..colon], Some(&text[colon + 1..])),
            _ => (text, None),
        }
    };
    let host = normalise_host(host)?;
    let port = match port {
        None => None,
        Some(p) if !p.is_empty() && p.len() <= 5 && p.bytes().all(|b| b.is_ascii_digit()) && p.parse::<u32>().is_ok_and(|n| (1..=65535).contains(&n)) => Some(p.parse().ok()?),
        Some(_) => return None,
    };
    Some((host, port))
}

/// `normaliseHost`: ASCII lower case without a trailing dot, an IPv6 literal unbracketed and compressed; `None` (which
/// matches nothing) for a non-ASCII, blank or padded name, brackets around anything but an IPv6 literal, or a zone.
fn normalise_host(host: &str) -> Option<String> {
    if host.is_empty() || host.chars().any(|c| c <= ' ' || c >= '\u{7f}' || c == '%') {
        return None;
    }
    let mut normalised = host.to_ascii_lowercase();
    let bracketed = normalised.starts_with('[') && normalised.ends_with(']');
    if bracketed {
        normalised = normalised[1..normalised.len() - 1].to_string();
    }
    if normalised.contains(':') || bracketed {
        return normalised.parse::<Ipv6Addr>().ok().map(|a| a.to_string());
    }
    while normalised.ends_with('.') {
        normalised.pop();
    }
    let label = |c: char| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-' || c == '_';
    let valid = !normalised.is_empty() && !normalised.starts_with('.') && normalised.chars().enumerate().all(|(i, c)| label(c) || (c == '.' && normalised.as_bytes()[i - 1] != b'.'));
    valid.then_some(normalised)
}

/// Startup, in the forward client's order: the property's notices (`ForwardCredentialHeaders.forConfiguration`).
pub(crate) fn log_startup(state: &crate::state::State) {
    use crate::recorded::{Level, LogEntry};
    for notice in state.config.forward_credentials().notices() {
        match notice {
            Notice::Info(format, arg) => crate::log::info_event(state, LogEntry::at(Level::Info, *format).args([arg.clone()])),
            Notice::Warn(format, arg) => crate::log::warn_event(state, LogEntry::at(Level::Warn, *format).args([arg.clone()])),
        }
    }
}

/// One warning when templates are given a Java class, through which a template may read the environment
/// (`warnIfTemplatesCanReadForwardCredentials`, right after `SystemValueTemplateHelper.logAllowList`).
pub(crate) fn log_template_class_warning(state: &crate::state::State) {
    use crate::recorded::{Level, LogEntry};
    let config = &state.config;
    if !config.forward_credentials().configured() {
        return;
    }
    let set = |name: &str| config.startup_property(name).is_some_and(|v| !v.trim().is_empty());
    let mut reasons: Vec<&str> = Vec::new();
    if set("javascriptAllowedClasses") {
        reasons.push("javascriptAllowedClasses is set");
    } else if set("javascriptDisallowedClasses") {
        reasons.push("javascriptDisallowedClasses is a deny-list");
    }
    if !config.startup_property("velocityDisallowClassLoading").is_none_or(|v| v.trim().eq_ignore_ascii_case("true")) {
        reasons.push("velocityDisallowClassLoading is false");
    }
    if !reasons.is_empty() {
        crate::log::warn_event(state, LogEntry::at(Level::Warn, "forwardCredentialHeadersByHost credentials are in environment variables, and {}, so a template may reach a Java class that reads them; anyone who can create an expectation could then return them in a response, so leave javascriptAllowedClasses and javascriptDisallowedClasses unset and velocityDisallowClassLoading true, or check that no class allowed reaches the environment").args([reasons.join(" and ")]));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn read(text: &str, env: &[(&str, &str)]) -> ForwardCredentials {
        let trust = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/files/tls/foreign-leaf-cert.pem").display().to_string();
        let mut config = crate::config::Config::for_tests()
            .with_property(PROPERTY, text)
            .with_property("forwardProxyTLSX509CertificatesTrustManagerType", "CUSTOM")
            .with_property("forwardProxyTLSCustomTrustX509Certificates", &trust);
        for (k, v) in env {
            config = config.with_env(k, v);
        }
        ForwardCredentials::read(&config)
    }

    fn request(method: &str, target: &str, hosts: &[&str]) -> Outbound {
        Outbound {
            method: method.into(),
            target: target.into(),
            headers: hosts.iter().map(|h| ("Host".to_string(), h.to_string())).collect(),
            body: Default::default(),
            http2: false,
            may_stream: false,
            decoded_body: None,
        }
    }

    fn sent(found: &ForwardCredentials, host: &str, port: u16, secure: bool, request: &Outbound) -> Option<Vec<(String, String)>> {
        found.applies(host, port, secure, request).map(|a| a.sent(request).headers)
    }

    fn warnings(found: &ForwardCredentials) -> Vec<String> {
        found.notices().iter().filter_map(|n| if let Notice::Warn(_, text) = n { Some(text.clone()) } else { None }).collect()
    }

    #[test]
    fn adds_the_header_when_target_host_and_path_agree() {
        let found = read("api.example.com:443=Authorization:TOKEN", &[("TOKEN", "Bearer x")]);
        let out = request("GET", "/v1?a=b", &["API.example.com"]);
        let headers = sent(&found, "api.example.com", 443, true, &out).expect("applies");
        assert!(headers.contains(&("Authorization".to_string(), "Bearer x".to_string())));
    }

    #[test]
    fn replaces_a_header_of_the_same_name() {
        let found = read("a.test=Authorization:T", &[("T", "secret")]);
        let mut out = request("GET", "/", &["a.test"]);
        out.headers.push(("authorization".into(), "client".into()));
        let headers = sent(&found, "a.test", 443, true, &out).expect("applies");
        assert_eq!(headers.iter().filter(|(k, _)| k.eq_ignore_ascii_case("authorization")).count(), 1);
        assert!(headers.contains(&("Authorization".to_string(), "secret".to_string())));
    }

    #[test]
    fn never_when_any_condition_fails() {
        let found = read("a.test:443=X-Key:K", &[("K", "v")]);
        let ok = request("GET", "/", &["a.test"]);
        assert!(found.applies("a.test", 443, true, &ok).is_some());
        assert!(found.applies("a.test", 8443, true, &ok).is_none());
        assert!(found.applies("b.test", 443, true, &ok).is_none());
        assert!(found.applies("a.test", 443, false, &ok).is_none());
        assert!(found.applies("a.test", 443, true, &request("GET", "/", &["b.test"])).is_none());
        assert!(found.applies("a.test", 443, true, &request("GET", "/", &["a.test:444"])).is_none());
        assert!(found.applies("a.test", 443, true, &request("GET", "/", &[])).is_none());
        assert!(found.applies("a.test", 443, true, &request("GET", "/", &["a.test", "a.test"])).is_none());
        assert!(found.applies("a.test", 443, true, &request("GET", "/", &[" a.test"])).is_none());
        assert!(found.applies("a.test", 443, true, &request("GET", "/", &["a.test\t"])).is_none());
        for (method, target) in [("TRACE", "/"), ("trace", "/"), ("CONNECT", "/"), ("GET", "http://a.test/x"), ("GET", ""), ("OPTIONS", "*")] {
            assert!(found.applies("a.test", 443, true, &request(method, target, &["a.test"])).is_none(), "{method} {target}");
        }
    }

    #[test]
    fn a_portless_entry_covers_every_tls_port_and_a_port_entry_replaces_its_headers() {
        let found = read("a.test=X-A:A;X-C:A,a.test:8443=X-A:B", &[("A", "1"), ("B", "2")]);
        let on = |port: u16| sent(&found, "a.test", port, true, &request("GET", "/", &[format!("a.test:{port}").as_str()])).expect("applies");
        assert!(on(9000).contains(&("X-A".to_string(), "1".to_string())));
        let on_8443 = on(8443);
        assert!(on_8443.contains(&("X-A".to_string(), "2".to_string())) && on_8443.contains(&("X-C".to_string(), "1".to_string())));
        assert_eq!(on_8443.iter().filter(|(k, _)| k == "X-A").count(), 1);
    }

    #[test]
    fn plain_http_needs_the_http_form_with_a_port() {
        let found = read("a.test=X-A:A,http://b.test:8080=X-B:B,http://c.test=X-C:C", &[("A", "1"), ("B", "2"), ("C", "3")]);
        assert!(found.applies("a.test", 80, false, &request("GET", "/", &["a.test"])).is_none());
        assert!(found.applies("b.test", 8080, false, &request("GET", "/", &["b.test:8080"])).is_some());
        assert!(found.applies("b.test", 8080, true, &request("GET", "/", &["b.test:8080"])).is_none());
        assert!(warnings(&found).iter().any(|w| w.starts_with("entry 3 is ignored because a plain HTTP entry must name its port")));
    }

    #[test]
    fn ip_literals_match_however_they_are_written_and_never_with_a_zone() {
        let found = read("[::1]:8443=X-A:A,10.0.0.1:443=X-B:B", &[("A", "1"), ("B", "2")]);
        assert!(found.applies("::1", 8443, true, &request("GET", "/", &["[0:0:0:0:0:0:0:1]:8443"])).is_some());
        assert!(found.applies("[::1]", 8443, true, &request("GET", "/", &["[::1]:8443"])).is_some());
        assert!(found.applies("10.0.0.1", 443, true, &request("GET", "/", &["10.0.0.1"])).is_some());
        assert!(found.applies("fe80::1%eth0", 443, true, &request("GET", "/", &["[fe80::1%eth0]"])).is_none());
        assert!(read("[fe80::1%eth0]=X-A:A", &[("A", "1")]).is_empty());
        assert!(found.applies("localhost", 443, true, &request("GET", "/", &["localhost"])).is_none());
    }

    #[test]
    fn ignored_entries_warn_by_position_and_never_by_content() {
        let found = read(
            "bad,a.test=Host:H,a.test=X-1:UNSET,a.test=X-2:MOCKSERVER_X,a.test=X-3:LINE,a.test=X-4:EURO,a.test=X-5:OK",
            &[("H", "v"), ("MOCKSERVER_X", "v"), ("LINE", "a\nb"), ("EURO", "\u{20ac}"), ("OK", "fine")],
        );
        let warnings = warnings(&found);
        assert_eq!(warnings.len(), 6, "{warnings:?}");
        assert_eq!(warnings[0], "entry 1 is ignored because it is not host[:port]=Header-Name:ENV_VAR_NAME");
        assert_eq!(warnings[1], "entry 2 header 1 is ignored because MockServer or the connection controls the host header");
        assert!(warnings[2].starts_with("entry 4 header 1 is ignored because its environment variable starts with MOCKSERVER_"));
        assert!(warnings[3].starts_with("the environment variable for entry 3 header 1 is not set"));
        assert!(warnings.iter().all(|w| !w.contains("a.test") && !w.contains("UNSET") && !w.contains("fine")));
        assert!(found.applies("a.test", 443, true, &request("GET", "/", &["a.test"])).is_some());
        // every word of the property is a name templates never read
        assert!(["h", "unset", "mockserver_x", "line", "euro", "ok", "a", "bad"].iter().all(|n| found.possible_variables().iter().any(|e| e == n)));
    }

    #[test]
    fn several_headers_for_one_host() {
        let found = read("a.test=Authorization:A;X-Tenant:T", &[("A", "tok"), ("T", "t1")]);
        let headers = sent(&found, "a.test", 443, true, &request("GET", "/", &["a.test"])).expect("applies");
        assert!(headers.contains(&("Authorization".to_string(), "tok".to_string())) && headers.contains(&("X-Tenant".to_string(), "t1".to_string())));
    }

    #[test]
    fn nothing_configured_costs_nothing() {
        let found = read("", &[]);
        assert!(found.is_empty() && !found.configured());
        assert!(found.applies("a.test", 443, true, &request("GET", "/", &["a.test"])).is_none());
    }
}
