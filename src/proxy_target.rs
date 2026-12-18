//! `HttpProxyRequestTarget`: the destination a forwarded request names, read strictly so that the host the
//! forward-target checks see is the host an upstream proxy reads, whether in a request line, a `CONNECT` or SOCKS
//! request, or a binary relay's tunnel.
//!
//! A host is accepted only as ASCII letters, digits, `.`, `-` and `_` with no empty label, or as an IPv6 literal
//! without a zone (whose dotted IPv4 tail, if any, follows the IPv4 rule below). A host whose last label is all digits
//! or starts with `0x` is an IPv4 address, accepted only as four decimal octets without leading zeros, as resolvers
//! read other numeric forms (octal, hex, fewer parts) differently.

use std::borrow::Cow;

/// The prefix of every refusal of a destination that is not exactly one host: `MalformedForwardTargetException`
/// (which names no policy), as against a `ForwardTargetBlockedException`.
const MALFORMED: &str = "Forward target refused: ";

/// Whether `reason` refuses a destination that cannot be read as one host (a `MalformedForwardTargetException`), which
/// the forward-action, webhook and proxied-request warnings word as "refused" rather than "blocked by SSRF policy".
pub fn is_malformed(reason: &str) -> bool {
    reason.starts_with(MALFORMED)
}

/// `refused` or `blocked by SSRF policy`, the words after a warning's label for `reason`.
pub fn refusal_wording(reason: &str) -> &'static str {
    if is_malformed(reason) { "refused" } else { "blocked by SSRF policy" }
}

/// A request line's authority, `host` or `host:port` (an IPv6 literal in brackets), and the host in it, an IPv6 literal
/// without brackets, as the forward-target checks are given it.
#[derive(Debug, PartialEq, Eq)]
pub struct Authority<'a> {
    pub authority: &'a str,
    pub host: &'a str,
}

/// `HttpProxyRequestTarget.of`: the authority of a plain request to be sent through `forwardHttpProxy`, from its `Host`
/// headers (`hosts`), else `remote_address`; `None` when it has neither.
pub fn of<'a>(hosts: &[&'a str], remote_address: Option<&'a str>) -> Result<Option<Authority<'a>>, String> {
    if hosts.len() > 1 {
        return Err(format!("{MALFORMED}the request has {} Host headers, so the destination to send forwardHttpProxy is not one host", hosts.len()));
    }
    let from_host_header = hosts.first().is_some_and(|h| !h.trim().is_empty());
    let source = match (hosts.first(), remote_address) {
        (Some(host), _) if from_host_header => host,
        (_, Some(address)) if !address.trim().is_empty() => address,
        _ => return Ok(None),
    };
    parse(source).map(Some).ok_or_else(|| not_one_host(if from_host_header { "Host" } else { "remote address" }))
}

/// `HttpProxyRequestTarget.destinationHost`'s Host header branch: the host a tunnel through an upstream proxy is opened
/// to, from the first `Host` header; `None` when it names none.
pub fn host_header_destination(host_header: Option<&str>) -> Result<Option<String>, String> {
    let Some(header) = host_header.filter(|h| !h.trim().is_empty()) else { return Ok(None) };
    parse(header).map(|a| Some(a.host.to_string())).ok_or_else(|| not_one_host("Host"))
}

/// `requireHost`: `host`, a socket or remote address's, when it is exactly one host.
pub fn require_host<'a>(host: &'a str, source: &str) -> Result<&'a str, String> {
    if is_host(host) { Ok(host) } else { Err(not_one_host(source)) }
}

/// `requireTunnelDestination`: a binary connection's tunnel destination, which the upstream proxy is sent by name,
/// must be exactly one host.
pub fn require_tunnel_destination(host: &str) -> Result<(), String> {
    if is_host(host) {
        Ok(())
    } else {
        Err(format!("{MALFORMED}the connection's destination is not exactly one host, so no tunnel is opened to it through the upstream proxy {HOST_RULE}"))
    }
}

const HOST_RULE: &str = "(a host is letters, digits, '.', '-' and '_' with no empty label, an IPv4 address as four decimal octets without leading zeros, or an IPv6 address without a zone)";

fn not_one_host(source: &str) -> String {
    format!(
        "{MALFORMED}the request's {source} is not exactly one host or host:port, so it is not sent (a host is letters, digits, '.', '-' and '_' with no empty label, an IPv4 address as four decimal octets without leading zeros, or an IPv6 address in brackets)"
    )
}

/// `rejectAmbiguousIpv4`: why a numeric IPv4 host that is not four decimal octets without leading zeros is refused
/// while a forward-target check is configured, as an upstream proxy may read it as another address.
pub fn ambiguous_ipv4_refusal(host: &str) -> Option<String> {
    is_ambiguous_ipv4(host).then(|| {
        format!("Forward target \"{host}\" refused: an IPv4 address is accepted only as four decimal octets without leading zeros, as an upstream proxy may read another form as a different address")
    })
}

/// `parse`: `value` as an authority, or `None` unless it is exactly a host or a bracketed IPv6 literal without a zone,
/// optionally followed by `:` and a port from 1 to 65535 without leading zeros: no user info, path, query, fragment,
/// whitespace or control characters.
pub fn parse(value: &str) -> Option<Authority<'_>> {
    let bytes = value.as_bytes();
    let (host_end, host) = if bytes.first() == Some(&b'[') {
        let end = value.find(']')? + 1;
        if end < 3 {
            return None;
        }
        let host = &value[1..end - 1];
        if !is_ipv6_literal(host) {
            return None;
        }
        (end, host)
    } else {
        let end = bytes.iter().position(|b| !is_host_byte(*b)).unwrap_or(bytes.len());
        if end == 0 {
            return None;
        }
        let host = &value[..end];
        if has_empty_label(host) || is_ambiguous_ipv4(host) {
            return None;
        }
        (end, host)
    };
    if host_end < bytes.len() && (bytes[host_end] != b':' || !is_port(&value[host_end + 1..])) {
        return None;
    }
    Some(Authority { authority: value, host })
}

/// `isHost`: whether `host` is a host, an IPv6 literal with or without brackets.
pub fn is_host(host: &str) -> bool {
    if host.is_empty() {
        return false;
    }
    if host.contains(':') {
        return match host.strip_prefix('[').and_then(|h| h.strip_suffix(']')) {
            Some(inner) if host.len() > 2 => is_ipv6_literal(inner),
            _ => is_ipv6_literal(host),
        };
    }
    host.bytes().all(is_host_byte) && !has_empty_label(host) && !is_ambiguous_ipv4(host)
}

/// One trailing `.` is the root, not an empty label.
fn has_empty_label(host: &str) -> bool {
    host.starts_with('.') || host.contains("..")
}

/// `isAmbiguousIpv4`: whether `host` is read as an IPv4 address (its last label, ignoring one trailing `.`, is all
/// digits or starts with `0x`) but is not four decimal octets from 0 to 255 without leading zeros.
pub fn is_ambiguous_ipv4(host: &str) -> bool {
    if host.contains(':') {
        return false;
    }
    let rooted = host.strip_suffix('.').unwrap_or(host);
    let last = rooted.rsplit('.').next().unwrap_or(rooted);
    if last.is_empty() {
        return false;
    }
    let numeric = (last.len() >= 2 && (last.starts_with("0x") || last.starts_with("0X"))) || last.bytes().all(|b| b.is_ascii_digit());
    numeric && !is_canonical_ipv4(host)
}

/// `isCanonicalIpv4` reads the host as given: a trailing `.` is an empty fifth octet.
fn is_canonical_ipv4(host: &str) -> bool {
    let mut octets = 0;
    for part in host.split('.') {
        let digits = part.as_bytes();
        if digits.is_empty() || digits.len() > 3 || (digits.len() > 1 && digits[0] == b'0') || !digits.iter().all(u8::is_ascii_digit) {
            return false;
        }
        octets += 1;
        if part.parse::<u16>().map_or(true, |n| n > 255) || octets > 4 {
            return false;
        }
    }
    octets == 4
}

/// `isIpv6Literal`: an IPv6 address without a zone, whose dotted IPv4 tail, if it has one, is four decimal octets
/// without leading zeros.
fn is_ipv6_literal(host: &str) -> bool {
    if host.contains('%') || host.parse::<std::net::Ipv6Addr>().is_err() {
        return false;
    }
    !host.contains('.') || host.rsplit(':').next().is_some_and(is_canonical_ipv4)
}

fn is_host_byte(b: u8) -> bool {
    b.is_ascii_alphanumeric() || matches!(b, b'.' | b'-' | b'_')
}

fn is_port(digits: &str) -> bool {
    let bytes = digits.as_bytes();
    if bytes.is_empty() || bytes.len() > 5 || (bytes.len() > 1 && bytes[0] == b'0') || !bytes.iter().all(u8::is_ascii_digit) {
        return false;
    }
    digits.parse::<u32>().is_ok_and(|p| (1..=65535).contains(&p))
}

/// The request target `forwardHttpProxy` is sent for a plain request: `http://` + `authority` + a path that starts with
/// `/` and has its spaces and controls encoded, so nothing in the path can change the authority the forward-target
/// checks vetted. `OPTIONS *` has the empty path of RFC 9112 3.2.4.
pub fn absolute_target(authority: &str, method: &str, target: &str) -> String {
    let path: Cow<str> = if target == "*" && method.eq_ignore_ascii_case("OPTIONS") {
        Cow::Borrowed("")
    } else if !target.is_empty() && !target.starts_with('/') {
        Cow::Owned(format!("/{target}"))
    } else {
        Cow::Borrowed(target)
    };
    let mut out = String::with_capacity(7 + authority.len() + path.len() + 8);
    out.push_str("http://");
    out.push_str(authority);
    push_encoded(&mut out, &path);
    out
}

/// `percentEncodeSpaceAndControlCharacters`: spaces and control characters, which a proxy may strip or split the
/// request target on, encoded: C0 and C1 controls, DEL, and Unicode space, line and paragraph separators (as their
/// UTF-8 bytes). CR and LF are left for the request writer to refuse, as for any request line.
fn push_encoded(out: &mut String, path: &str) {
    for c in path.chars() {
        let encode = c != '\r' && c != '\n' && (c <= ' ' || c >= '\u{7f}') && (c.is_control() || is_space_char(c));
        if encode {
            let mut utf8 = [0u8; 4];
            for b in c.encode_utf8(&mut utf8).bytes() {
                out.push_str(&format!("%{b:02X}"));
            }
        } else {
            out.push(c);
        }
    }
}

/// `Character.isSpaceChar`: the Unicode space, line and paragraph separators (Zs, Zl, Zp).
fn is_space_char(c: char) -> bool {
    matches!(c, ' ' | '\u{a0}' | '\u{1680}' | '\u{2000}'..='\u{200a}' | '\u{2028}' | '\u{2029}' | '\u{202f}' | '\u{205f}' | '\u{3000}')
}

#[cfg(test)]
mod tests {
    use super::*;

    fn host_of(value: &str) -> Option<&str> {
        parse(value).map(|a| a.host)
    }

    #[test]
    fn a_host_or_host_port_is_one_authority() {
        assert_eq!(host_of("example.com"), Some("example.com"));
        assert_eq!(host_of("example.com:8080"), Some("example.com"));
        assert_eq!(host_of("127.0.0.1:80"), Some("127.0.0.1"));
        assert_eq!(host_of("[::1]:80"), Some("::1"));
        assert_eq!(host_of("[::ffff:1.2.3.4]"), Some("::ffff:1.2.3.4"));
        assert_eq!(host_of("a_b-c.d."), Some("a_b-c.d."));
    }

    #[test]
    fn anything_but_one_host_is_refused() {
        for value in ["", "a@b", "a b", "a/b", "a?b", "a#b", "a:b", "a:", "a:0", "a:65536", "a:080", ".a", "a..b", "[::1", "[]", "[::1%eth0]", "[1.2.3]", "::1", "a\tb", "h\u{e9}"] {
            assert_eq!(host_of(value), None, "{value:?}");
        }
    }

    #[test]
    fn a_numeric_ipv4_host_is_four_decimal_octets_without_leading_zeros() {
        for value in ["127.1", "2130706433", "0x7f.0.0.1", "0177.0.0.1", "1.2.3", "1.2.3.4.5", "256.1.1.1", "1.2.3.04", "0x7f", "10.0.0.1.", "1.2.3.0x4"] {
            assert!(is_ambiguous_ipv4(value), "{value}");
            assert_eq!(host_of(value), None, "{value}");
        }
        for value in ["127.0.0.1", "0.0.0.0", "255.255.255.255", "a.b.c.1x", "1.2.3.4a", "example.123abc", "x0x"] {
            assert!(!is_ambiguous_ipv4(value), "{value}");
        }
    }

    #[test]
    fn an_ipv6_literal_has_no_zone_and_a_canonical_ipv4_tail() {
        assert!(is_host("::ffff:1.2.3.4") && is_host("[::1]") && is_host("::1"));
        assert!(!is_host("::ffff:1.2.3") && !is_host("::ffff:01.2.3.4") && !is_host("fe80::1%eth0") && !is_host("[]") && !is_host(""));
    }

    #[test]
    fn the_request_target_is_an_absolute_form_with_a_slash_path() {
        assert_eq!(absolute_target("h:80", "GET", "/a?b=c"), "http://h:80/a?b=c");
        assert_eq!(absolute_target("h", "GET", "a/b"), "http://h/a/b");
        assert_eq!(absolute_target("h", "GET", ""), "http://h");
        assert_eq!(absolute_target("h", "OPTIONS", "*"), "http://h");
        assert_eq!(absolute_target("h", "GET", "*"), "http://h/*");
    }

    #[test]
    fn spaces_and_controls_in_the_path_are_percent_encoded_but_not_cr_and_lf() {
        assert_eq!(absolute_target("h", "GET", "/a b\tc\u{7f}\u{85}d\u{a0}e\u{2028}f"), "http://h/a%20b%09c%7F%C2%85d%C2%A0e%E2%80%A8f");
        assert_eq!(absolute_target("h", "GET", "/a\r\nb"), "http://h/a\r\nb");
        assert_eq!(absolute_target("h", "GET", "/caf\u{e9}"), "http://h/caf\u{e9}");
    }

    #[test]
    fn the_destination_comes_from_one_host_header_or_the_remote_address() {
        assert_eq!(of(&["h:80"], None).unwrap().unwrap().host, "h");
        assert_eq!(of(&[], Some("r:81")).unwrap().unwrap().authority, "r:81");
        assert_eq!(of(&[" "], Some("r:81")).unwrap().unwrap().authority, "r:81");
        assert_eq!(of(&[], None), Ok(None));
        assert!(of(&["a", "b"], None).unwrap_err().contains("2 Host headers"));
        assert!(is_malformed(&of(&["a/b"], None).unwrap_err()));
        assert!(of(&[], Some("a@b")).unwrap_err().contains("remote address"));
    }

    #[test]
    fn a_tunnel_destination_is_one_host() {
        assert!(require_tunnel_destination("example.com").is_ok() && require_tunnel_destination("[::1]").is_ok());
        assert!(is_malformed(&require_tunnel_destination("a b").unwrap_err()));
        assert!(require_tunnel_destination("127.1").is_err());
    }

    #[test]
    fn refusals_are_worded_by_kind() {
        assert_eq!(refusal_wording(&not_one_host("Host")), "refused");
        assert_eq!(refusal_wording(&ambiguous_ipv4_refusal("127.1").unwrap()), "blocked by SSRF policy");
        assert_eq!(refusal_wording("Forward to loopback address blocked: x"), "blocked by SSRF policy");
    }
}
