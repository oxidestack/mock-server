//! `TunnelFirstBytes`: what the first bytes a client sends through a CONNECT or SOCKS tunnel are: a TLS record, the h2c
//! preface, an HTTP/1.x request line, or anything else, which is relayed as a binary connection. HTTP/1.x is told by the
//! grammar of its request line, not by a list of methods, so a request with any method (`PROPFIND`, a custom one) is still
//! HTTP, while a text protocol whose line does not end in an HTTP version (Redis, memcached, SMTP) is binary.

/// What a tunnel's client speaks.
#[derive(Debug, PartialEq, Eq, Clone, Copy)]
pub(crate) enum Tunnelled {
    Tls,
    /// The cleartext HTTP/2 prior-knowledge preface.
    H2c,
    Http1,
    /// Anything else: relayed to the tunnel's destination as a binary connection.
    Binary,
}

/// `TunnelFirstBytes.MAX_LOOK_AHEAD`: each read rescans what is held, so how far it looks is bounded.
pub(crate) const MAX_LOOK_AHEAD: usize = 8192;

const H2C_PREFACE: &[u8] = b"PRI * HTTP/2.0\r\n\r\nSM\r\n\r\n";
const HTTP_NAME: &[u8] = b"HTTP/";
const TLS_RECORD_HEADER_LENGTH: usize = 5;

/// The bytes are judged as they are once `no_more_to_come` (the client fell silent or closed): the start of a request
/// line already past its method is HTTP/1.x, anything else undecided is binary. `None` is `NEED_MORE`.
pub(crate) fn classify(buf: &[u8], http2: bool, assume_all_http: bool, max_initial_line: usize, no_more_to_come: bool) -> Option<Tunnelled> {
    let not_http = if assume_all_http { Tunnelled::Http1 } else { Tunnelled::Binary };
    let Some(&first) = buf.first() else { return no_more_to_come.then_some(not_http) };
    // the record content types `SslHandler.isEncrypted` accepts: change cipher spec (20) to heartbeat (24)
    if (20..=24).contains(&first) {
        if buf.len() < TLS_RECORD_HEADER_LENGTH {
            return no_more_to_come.then_some(not_http);
        }
        return Some(if buf[1] == 3 && u16::from_be_bytes([buf[3], buf[4]]) > 0 { Tunnelled::Tls } else { not_http });
    }
    let shared = buf.len().min(H2C_PREFACE.len());
    if http2 && buf[..shared] == H2C_PREFACE[..shared] {
        if buf.len() >= H2C_PREFACE.len() {
            return Some(Tunnelled::H2c);
        }
        if !no_more_to_come {
            return None;
        }
    }
    if assume_all_http {
        return Some(Tunnelled::Http1);
    }
    match request_line(buf, max_initial_line) {
        RequestLine::Complete => Some(Tunnelled::Http1),
        RequestLine::StartOfOnePastItsMethod => if no_more_to_come { Some(Tunnelled::Http1) } else { None },
        RequestLine::StartOfOne => if no_more_to_come { Some(Tunnelled::Binary) } else { None },
        RequestLine::NotOne => Some(Tunnelled::Binary),
    }
}

#[derive(Debug, PartialEq, Eq)]
enum RequestLine {
    Complete,
    NotOne,
    StartOfOne,
    StartOfOnePastItsMethod,
}

/// Reads `method SP request-target SP HTTP/d.d CRLF`, leniently as Netty's codec does: empty lines before it, runs of
/// spaces or tabs between its parts, a bare LF at its end. A line longer than the codec accepts, or than
/// [`MAX_LOOK_AHEAD`], once past its method, is taken for HTTP, so the codec answers it as it would on any connection;
/// a longer method is no method.
fn request_line(buf: &[u8], max_initial_line: usize) -> RequestLine {
    let limit = max_initial_line.min(MAX_LOOK_AHEAD);
    // one byte past the limit, to tell a line at it from one over it
    let end = buf.len().min(limit.saturating_add(1));
    let mut i = 0;
    while i < end && matches!(buf[i], b'\r' | b'\n') {
        i += 1;
    }
    let method_start = i;
    while i < end && is_token_char(buf[i]) {
        i += 1;
    }
    if i == end {
        // a method longer than any request line the codec accepts is no method
        return if i > limit { RequestLine::NotOne } else { RequestLine::StartOfOne };
    }
    if i == method_start || !is_space(buf[i]) {
        return RequestLine::NotOne;
    }
    while i < end && is_space(buf[i]) {
        i += 1;
    }
    let target_start = i;
    while i < end && is_target_char(buf[i]) {
        i += 1;
    }
    if i < end && (i == target_start || !is_space(buf[i])) {
        return RequestLine::NotOne;
    }
    while i < end && is_space(buf[i]) {
        i += 1;
    }
    for expected in HTTP_NAME {
        if i >= end {
            break;
        }
        if buf[i] != *expected {
            return RequestLine::NotOne;
        }
        i += 1;
    }
    let Some(after_major) = digits(buf, i, end) else { return RequestLine::NotOne };
    i = after_major;
    if i < end {
        if buf[i] != b'.' {
            return RequestLine::NotOne;
        }
        i += 1;
    }
    let Some(after_minor) = digits(buf, i, end) else { return RequestLine::NotOne };
    i = after_minor;
    while i < end && is_space(buf[i]) {
        i += 1;
    }
    if i < end && buf[i] == b'\r' {
        i += 1;
    }
    if i < end {
        return if buf[i] == b'\n' { RequestLine::Complete } else { RequestLine::NotOne };
    }
    // undecided: the line is not over yet
    if i > limit { RequestLine::Complete } else { RequestLine::StartOfOnePastItsMethod }
}

/// The index after one or more digits, the end if the bytes run out first, or `None` if no digit is there.
fn digits(buf: &[u8], mut i: usize, end: usize) -> Option<usize> {
    if i >= end {
        return Some(i);
    }
    let start = i;
    while i < end && buf[i].is_ascii_digit() {
        i += 1;
    }
    if i == start && i < end { None } else { Some(i) }
}

fn is_space(b: u8) -> bool {
    b == b' ' || b == b'\t'
}

/// RFC 9110 `tchar`: a visible ASCII character other than a delimiter.
fn is_token_char(b: u8) -> bool {
    b.is_ascii_alphanumeric() || matches!(b, b'!' | b'#' | b'$' | b'%' | b'&' | b'\'' | b'*' | b'+' | b'-' | b'.' | b'^' | b'_' | b'`' | b'|' | b'~')
}

/// Any visible character, or a byte of a UTF-8 sequence, which some clients send unencoded.
fn is_target_char(b: u8) -> bool {
    b > b' ' && b != 0x7F
}

#[cfg(test)]
mod tests {
    use super::Tunnelled::{self, Binary, H2c, Http1, Tls};
    use super::*;

    const MAX_LINE: usize = 64;
    const CLIENT_HELLO_START: &[u8] = &[22, 3, 1, 0, 0xc8, 1, 0, 0, 0xc4, 3, 3];
    const SSL_REQUEST: &[u8] = &[0, 0, 0, 8, 4, 0xd2, 0x16, 0x2f];

    fn bytes(bytes: &[u8], http2: bool, assume_all_http: bool, silent: bool) -> Option<Tunnelled> {
        classify(bytes, http2, assume_all_http, MAX_LINE, silent)
    }

    fn text(text: &str) -> Option<Tunnelled> {
        bytes(&latin1(text), true, false, false)
    }

    fn silent(text: &str) -> Option<Tunnelled> {
        bytes(&latin1(text), true, false, true)
    }

    /// `ISO_8859_1`, as the upstream test encodes its strings.
    fn latin1(text: &str) -> Vec<u8> {
        text.chars().map(|c| c as u32 as u8).collect()
    }

    #[test]
    fn should_tell_tls() {
        assert_eq!(bytes(CLIENT_HELLO_START, true, false, false), Some(Tls));
        assert_eq!(bytes(&[22, 3], true, false, false), None, "a record header not yet whole");
        assert_eq!(bytes(&[22, 9, 9, 9, 9], true, false, false), Some(Binary), "a record type with a header no TLS record has");
    }

    #[test]
    fn should_tell_the_h2c_preface_only_with_http2_enabled() {
        let preface = "PRI * HTTP/2.0\r\n\r\nSM\r\n\r\n";
        assert_eq!(text(preface), Some(H2c));
        assert_eq!(text("PRI * HTTP/2"), None);
        assert_eq!(bytes(preface.as_bytes(), false, false, false), Some(Http1), "a request line like any other with HTTP/2 off");
    }

    #[test]
    fn should_tell_http_by_its_request_line_whatever_its_method() {
        assert_eq!(text("GET / HTTP/1.1\r\n"), Some(Http1));
        assert_eq!(text("PROPFIND /dav HTTP/1.1\r\nDepth: 1\r\n"), Some(Http1));
        assert_eq!(text("purge /x HTTP/1.0\n"), Some(Http1));
        assert_eq!(text("GET http://example.com/a?b=c HTTP/1.1\r\n"), Some(Http1));
        assert_eq!(text("\r\nGET / HTTP/1.1\r\n"), Some(Http1), "an empty line before it");
        assert_eq!(text("GET /ws HTTP/1.1\r\nUpgrade: websocket\r\n"), Some(Http1), "a websocket upgrade");
        assert_eq!(bytes("GET /café HTTP/1.1\r\n".as_bytes(), true, false, false), Some(Http1), "a target in UTF-8");
    }

    #[test]
    fn should_wait_for_the_rest_of_a_request_line() {
        for partial in ["G", "GET", "GET /a", "GET /a HTTP/1.", "GET /a HTTP/1.1\r"] {
            assert_eq!(text(partial), None, "{partial}");
        }
    }

    #[test]
    fn should_wait_for_nothing_when_no_bytes_came() {
        assert_eq!(bytes(&[], true, false, false), None);
        assert_eq!(bytes(&[], true, false, true), Some(Binary));
    }

    #[test]
    fn should_take_an_unfinished_request_line_past_its_method_as_http_once_the_client_falls_silent() {
        assert_eq!(silent("PROPFIND /da"), Some(Http1));
        assert_eq!(silent("GET "), Some(Http1));
        assert_eq!(silent("GET"), Some(Binary), "no method yet");
    }

    #[test]
    fn should_take_an_over_long_request_line_as_http_for_the_codec_to_refuse() {
        assert_eq!(text(&format!("GET /{}", "a".repeat(MAX_LINE))), Some(Http1));
        assert_eq!(text(&"A".repeat(MAX_LINE + 1)), Some(Binary), "a method longer than any line");
    }

    #[test]
    fn should_look_no_further_than_its_look_ahead_whatever_the_line_limit() {
        let classify = |text: String| classify(text.as_bytes(), true, false, 65_536, false);
        assert_eq!(classify(format!("GET /{}", "a".repeat(MAX_LOOK_AHEAD))), Some(Http1), "a line past its method longer than the look-ahead");
        assert_eq!(classify("A".repeat(MAX_LOOK_AHEAD + 1)), Some(Binary), "a method longer than the look-ahead");
        assert_eq!(classify(format!("GET /{}", "a".repeat(MAX_LOOK_AHEAD - 10))), None, "a line within the look-ahead");
    }

    #[test]
    fn should_take_rare_forms_of_http_and_tls_as_binary() {
        assert_eq!(bytes(&[0x80, 0x2e, 1, 3, 1], true, false, false), Some(Binary), "an SSLv2-format ClientHello");
        assert_eq!(text(" GET / HTTP/1.1\r\n"), Some(Binary), "whitespace before the method");
        assert_eq!(text("GET / http/1.1\r\n"), Some(Binary), "a lower-case version");
    }

    #[test]
    fn should_tell_binary() {
        assert_eq!(bytes(SSL_REQUEST, true, false, false), Some(Binary), "a PostgreSQL SSLRequest");
        assert_eq!(text("*1\r\n$4\r\nPING\r\n"), Some(Binary), "a Redis array");
        assert_eq!(text("GET key\r\n"), Some(Binary), "a Redis inline command");
        assert_eq!(text("SET k v\r\n"), Some(Binary), "a Redis SET");
        assert_eq!(text("get k\r\n"), Some(Binary), "memcached");
        assert_eq!(text("hello\n"), Some(Binary), "a line with no version");
        assert_eq!(text("OPTIONS rtsp://a/b RTSP/1.0\r\n"), Some(Binary), "another protocol's version");
        assert_eq!(bytes(&[5, 1, 0], true, false, false), Some(Binary), "a nested SOCKS5 greeting");
        assert_eq!(bytes(&[4, 1, 0, 80, 127, 0, 0, 1, 0], true, false, false), Some(Binary), "a nested SOCKS4 request");
        assert_eq!(text("PROXIED_host:80"), Some(Binary), "a PROXIED_ preamble");
        assert_eq!(silent("ab"), Some(Binary), "a short message once the client falls silent");
        assert_eq!(bytes(&[22, 3], true, false, true), Some(Binary), "a short TLS-looking message once the client falls silent");
    }

    #[test]
    fn should_take_everything_but_tls_and_h2c_as_http_when_assume_all_requests_are_http() {
        assert_eq!(bytes(SSL_REQUEST, true, true, false), Some(Http1));
        assert_eq!(bytes(b"hello\n", true, true, false), Some(Http1));
        assert_eq!(bytes(CLIENT_HELLO_START, true, true, false), Some(Tls));
        assert_eq!(bytes(b"PRI * HTTP/2.0\r\n\r\nSM\r\n\r\n", true, true, false), Some(H2c));
    }
}
