//! `ProxiedDestination`: whether a proxy client sent a request through the server to another host, so its path,
//! however much it reads like a control-plane route (`/mockserver/clear`, `/status`), is matched and forwarded rather
//! than served by the server's own API; and whether another MockServer forwarded it as a proxy, which no control
//! plane serves either (it would grant the forward's identity to the proxy client).
//!
//! Only two kinds of request are proxied: one inside a `CONNECT` or SOCKS tunnel, whose destination is the tunnel's,
//! and one whose request line names a full URL, whose destination is its `Host`. Any other request, whatever its
//! `Host`, is addressed to the server. A destination is another host only on positive evidence: a port none of the
//! listeners is bound to (loopback excepted: `kubectl port-forward`, `ssh -L` and published ports relay to the
//! server), or an IP address at a listening port that no listener accepts. A name at a listening port may be one of
//! this host's, so it is the server.

use std::net::IpAddr;

use crate::request::HttpRequest;
use crate::state::State;

/// The `x-forwarded-by` value of a proxied request a control plane would serve: no MockServer it reaches serves it.
pub const MARKER: &str = "MockServer_proxied";
const HEADER: &str = "x-forwarded-by";
const PREFIX: &str = "MockServer_";

/// `HttpState.isForwardedByAMockServer`: one of the request's `x-forwarded-by` values names a MockServer.
pub fn forwarded_by_a_mockserver(request: &HttpRequest) -> bool {
    request.headers.iter().any(|(name, values)| name.eq_ignore_ascii_case(HEADER) && values.iter().any(|v| v.starts_with(PREFIX)))
}

/// What [`decide`] found.
pub enum Decision {
    /// Addressed to the server (or not a path the control plane serves): nothing changes.
    Unchanged,
    /// Never served by the control plane; with `marked` the request also gets [`MARKER`].
    AnotherHost { marked: bool },
}

/// Classifies a request. An origin-form request outside a tunnel with no `x-forwarded-by` header, the common case, is
/// left after two field reads and a length-first header scan; only the others look at the path.
#[inline]
pub fn decide(state: &State, request: &HttpRequest) -> Decision {
    let proxied = request.remote_target.is_some() || request.absolute_form;
    if !proxied && !request.headers.contains(HEADER) {
        return Decision::Unchanged;
    }
    decide_rare(state, request, proxied)
}

#[cold]
#[inline(never)]
fn decide_rare(state: &State, request: &HttpRequest, proxied: bool) -> Decision {
    if request.another_host || !may_be_served_by_a_control_plane(state, request) {
        return Decision::Unchanged;
    }
    if proxied {
        let another = match request.remote_target.as_deref() {
            Some((host, port)) => is_another_host(state, host, *port),
            None => absolute_form_to_another_host(state, request),
        };
        if another {
            return Decision::AnotherHost { marked: served_by_a_control_plane(state, request) };
        }
    }
    // a request a MockServer forwarded as a proxy: serving it would grant the forward's identity to the proxy client
    if forwarded_by_a_mockserver(request) {
        return Decision::AnotherHost { marked: false };
    }
    Decision::Unchanged
}

/// Applies [`decide`] to a request.
pub fn apply(decision: Decision, request: &mut HttpRequest) {
    if let Decision::AnotherHost { marked } = decision {
        request.another_host = true;
        if marked {
            request.headers.remove(HEADER);
            request.headers.push((HEADER.to_string(), vec![MARKER.to_string()]));
        }
    }
}

/// [`decide`] and [`apply`] on a request held as is.
pub fn classify(state: &State, request: &mut HttpRequest) {
    apply(decide(state, request), request);
}

/// [`classify`] on a shared request, copied only when it changes.
pub fn classify_shared(state: &State, request: &mut std::sync::Arc<HttpRequest>) {
    match decide(state, request) {
        Decision::Unchanged => {}
        decision => apply(decision, std::sync::Arc::make_mut(request)),
    }
}

/// `isControlPlanePathCandidate(path) || isControlPlaneRoute(null, path)`, or the configured liveness `GET` path.
fn may_be_served_by_a_control_plane(state: &State, request: &HttpRequest) -> bool {
    let path = request.path.as_str();
    crate::cors_origin::is_control_plane_path_candidate(path)
        || crate::cors_origin::is_control_plane_route(None, path)
        || request.method == "GET" && state.config.read_hot(crate::config::Hot::LivenessHttpGetPath, |l| l.is_some_and(|l| !l.trim().is_empty() && l == path))
}

/// By method too, so an ordinary request on a bare alias's path (`POST /graphql`) never carries the marker.
fn served_by_a_control_plane(state: &State, request: &HttpRequest) -> bool {
    crate::cors_origin::is_control_plane_route(Some(request.method.as_str()), &request.path)
        || request.method == "GET" && state.config.read_hot(crate::config::Hot::LivenessHttpGetPath, |l| l.is_some_and(|l| !l.trim().is_empty() && l == request.path))
}

/// A request line that names a full URL, with a `Host` that is another host.
fn absolute_form_to_another_host(state: &State, request: &HttpRequest) -> bool {
    let Some(host) = request.first_header("host").map(str::trim).filter(|h| !h.is_empty()) else { return false };
    let (name, port) = match split_host_port(host) {
        Some((name, Some(port))) => (name, port),
        Some((name, None)) => (name, if request.secure { 443 } else { 80 }),
        None => return false,
    };
    is_another_host(state, name, port)
}

/// `HttpRequest.splitHostPort`: a name or address, bracketed for IPv6, and an optional port in 1..=65535.
fn split_host_port(host: &str) -> Option<(&str, Option<u16>)> {
    let (name, port) = if let Some(rest) = host.strip_prefix('[') {
        let (name, after) = rest.split_once(']')?;
        (name, after.strip_prefix(':'))
    } else {
        match host.rsplit_once(':') {
            // a bare IPv6 literal has no port
            Some((name, _)) if name.contains(':') => (host, None),
            Some((name, port)) => (name, Some(port)),
            None => (host, None),
        }
    };
    if name.is_empty() {
        return None;
    }
    match port {
        Some(p) => p.parse::<u16>().ok().filter(|p| *p >= 1).map(|p| (name, Some(p))),
        None => Some((name, None)),
    }
}

/// Whether `host:port` is another host, on positive evidence only.
pub fn is_another_host(state: &State, host: &str, port: u16) -> bool {
    let ip = host.parse::<IpAddr>().ok().map(unmapped);
    let loopback = match ip {
        Some(ip) => ip.is_loopback() || ip.is_unspecified(),
        None => {
            let lower = host.to_ascii_lowercase();
            lower == "localhost" || lower.ends_with(".localhost")
        }
    };
    if loopback {
        return false;
    }
    if state.listens_on_port(port) {
        return ip.is_some_and(|ip| !state.is_listening_on(ip, port));
    }
    true
}

/// An IPv4-mapped IPv6 address as the IPv4 address.
fn unmapped(ip: IpAddr) -> IpAddr {
    match ip {
        IpAddr::V6(v6) => v6.to_ipv4_mapped().map_or(ip, IpAddr::V4),
        v4 => v4,
    }
}

/// `OwnListener.isAddressOfThisHost`: loopback, wildcard, or an address one of this host's interfaces holds (binding
/// to it succeeds).
pub fn is_address_of_this_host(ip: IpAddr) -> bool {
    if ip.is_loopback() || ip.is_unspecified() {
        return true;
    }
    // asked of the OS once per address: a bind is a system call, and a proxy sends many requests to the same address
    static KNOWN: std::sync::Mutex<Vec<(IpAddr, bool)>> = std::sync::Mutex::new(Vec::new());
    if let Some(&(_, own)) = KNOWN.lock().unwrap().iter().find(|(known, _)| *known == ip) {
        return own;
    }
    let own = std::net::UdpSocket::bind((ip, 0)).is_ok();
    let mut known = KNOWN.lock().unwrap();
    if known.len() < 256 {
        known.push((ip, own));
    }
    own
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn host_header_forms() {
        assert_eq!(split_host_port("example.com"), Some(("example.com", None)));
        assert_eq!(split_host_port("example.com:8080"), Some(("example.com", Some(8080))));
        assert_eq!(split_host_port("[::1]:9"), Some(("::1", Some(9))));
        assert_eq!(split_host_port("[::1]"), Some(("::1", None)));
        assert_eq!(split_host_port("::1"), Some(("::1", None)));
        assert_eq!(split_host_port("host:0"), None);
        assert_eq!(split_host_port("host:99999"), None);
        assert_eq!(split_host_port(":80"), None);
    }

    fn state(ports: Vec<u16>) -> std::sync::Arc<State> {
        State::new(crate::Config::for_tests(), ports)
    }

    #[test]
    fn another_host_needs_positive_evidence() {
        let state = state(vec![1080]);
        // a port no listener is bound to
        assert!(is_another_host(&state, "upstream.example", 9999));
        assert!(is_another_host(&state, "10.255.255.1", 9999));
        // loopback at any port, whatever is bound there
        assert!(!is_another_host(&state, "127.0.0.1", 9999));
        assert!(!is_another_host(&state, "::1", 9999));
        assert!(!is_another_host(&state, "localhost", 9999));
        // a name at a listening port may be one of this host's
        assert!(!is_another_host(&state, "upstream.example", 1080));
        // an address that is not this host's, at a listening port
        assert!(is_another_host(&state, "192.0.2.1", 1080));
        assert!(!is_another_host(&state, "127.0.0.1", 1080));
    }

    fn request(method: &str, path: &str, host: &str, absolute: bool) -> HttpRequest {
        let mut r = HttpRequest { method: method.into(), path: path.into(), absolute_form: absolute, ..HttpRequest::default() };
        r.headers.push(("host".to_string(), vec![host.to_string()]));
        r
    }

    #[test]
    fn absolute_form_to_another_host_is_marked() {
        let state = state(vec![1080]);
        let mut r = request("PUT", "/mockserver/clear", "other-host:9999", true);
        classify(&state, &mut r);
        assert!(r.another_host);
        assert_eq!(r.first_header(HEADER), Some(MARKER));
    }

    #[test]
    fn requests_to_the_server_are_served() {
        let state = state(vec![1080]);
        for (host, absolute) in [("other-host:9999", false), ("other-host:1080", true), ("127.0.0.1:9999", true), ("localhost:1080", true)] {
            let mut r = request("PUT", "/mockserver/clear", host, absolute);
            classify(&state, &mut r);
            assert!(!r.another_host, "{host} absolute={absolute}");
            assert_eq!(r.first_header(HEADER), None);
        }
    }

    #[test]
    fn tunnel_to_another_host_is_marked() {
        let state = state(vec![1080]);
        let mut r = request("PUT", "/clear", "other-host", false);
        r.remote_target = Some(Box::new(("other-host".to_string(), 8443)));
        classify(&state, &mut r);
        assert!(r.another_host);
        assert_eq!(r.first_header(HEADER), Some(MARKER));
        // a bare alias on a method the control plane does not serve there carries no marker
        let mut r = request("POST", "/clear", "other-host", false);
        r.remote_target = Some(Box::new(("other-host".to_string(), 8443)));
        classify(&state, &mut r);
        assert!(r.another_host);
        assert_eq!(r.first_header(HEADER), None);
    }

    #[test]
    fn requests_a_mockserver_forwarded_are_never_served() {
        let state = state(vec![1080]);
        let mut r = request("PUT", "/mockserver/clear", "localhost:1080", false);
        r.headers.push((HEADER.to_string(), vec!["MockServer_abc".to_string()]));
        classify(&state, &mut r);
        assert!(r.another_host);
        // the data plane's own path is left alone
        let mut r = request("GET", "/hello", "localhost:1080", false);
        r.headers.push((HEADER.to_string(), vec!["MockServer_abc".to_string()]));
        classify(&state, &mut r);
        assert!(!r.another_host);
    }
}
