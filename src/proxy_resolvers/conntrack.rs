//! `ConntrackOriginalDestinationResolver` → `SoOriginalDstHelper.lookupConntrack` / `parseConntrackLine` /
//! `normalizeIp`: the original destination of a redirected connection, read from the kernel's connection-tracking
//! table (`/proc/net/nf_conntrack`, else the legacy `/proc/net/ip_conntrack`).
//!
//! The parser is a pure function over bytes, so it is compiled and tested on every OS; only the file read is Linux's
//! (`proxy_resolvers::resolve` calls [`lookup`] under `cfg(target_os = "linux")`, as upstream throws
//! `UnsupportedOperationException` elsewhere and the chain goes on).
//!
//! Matching is upstream's, field for field: a line must contain `tcp` and `ESTABLISHED` anywhere; the first
//! `src=`/`dst=`/`sport=`/`dport=` tokens are the original tuple, the second `src=`/`sport=` the reply tuple; the
//! line matches when the original `src`+`sport` equal the client and the reply `src`+`sport` equal the accepted
//! socket's local address; the answer is the original `dst`+`dport`. Addresses are compared as *strings* after
//! upstream's `normalizeIp` (leading zeros of IPv4 octets stripped, IPv6 lowercased), and the connection's own
//! address is the string Java's `InetAddress.getHostAddress` gives: an IPv6 address uncompressed (`0:0:0:0:0:0:0:1`),
//! never zero-compressed as the kernel prints it (`::1`), so, as upstream, an IPv6 connection matches only where the
//! kernel's compressed form has no run of zero groups to compress. An IPv4-mapped peer is its IPv4 address, as
//! Java's. A token whose port is not a number is skipped without counting, as upstream's `NumberFormatException` catch.

use std::fmt::Write as _;
use std::net::{IpAddr, SocketAddr};

/// `SoOriginalDstHelper.lookupConntrack`'s `MAX_CONNTRACK_LINES`: a longer table is not scanned.
const MAX_LINES: usize = 200_000;

/// One side of the connection as upstream compares it: `InetAddress.getHostAddress()` normalised, and the port.
pub struct Endpoint {
    ip: String,
    port: i32,
}

impl Endpoint {
    pub fn new(addr: SocketAddr) -> Endpoint {
        let mut ip = String::with_capacity(40);
        match canonical(addr.ip()) {
            IpAddr::V4(v4) => {
                let _ = write!(ip, "{v4}");
            }
            IpAddr::V6(v6) => {
                for (i, group) in v6.segments().iter().enumerate() {
                    if i > 0 {
                        ip.push(':');
                    }
                    let _ = write!(ip, "{group:x}");
                }
                // `Inet6Address.getHostAddress` appends `%scope`, which the kernel never prints
                if let SocketAddr::V6(v6) = addr
                    && v6.scope_id() != 0
                {
                    let _ = write!(ip, "%{}", v6.scope_id());
                }
            }
        }
        Endpoint { ip, port: i32::from(addr.port()) }
    }
}

/// Java hands a dual-stack socket's IPv4-mapped peer over as an `Inet4Address`.
fn canonical(ip: IpAddr) -> IpAddr {
    match ip {
        IpAddr::V6(v6) => v6.to_ipv4_mapped().map_or(IpAddr::V6(v6), IpAddr::V4),
        v4 => v4,
    }
}

/// `lookupConntrack`: `nf_conntrack`, else `ip_conntrack` when the first cannot be opened, scanned line by line; the
/// first matching line answers. An unreadable table, a read error or a table over [`MAX_LINES`] lines gives `None`.
#[cfg(target_os = "linux")]
pub fn lookup(client: SocketAddr, local: SocketAddr) -> Option<SocketAddr> {
    use std::fs::File;
    let file = File::open("/proc/net/nf_conntrack").or_else(|_| File::open("/proc/net/ip_conntrack")).ok()?;
    scan(file, &Endpoint::new(client), &Endpoint::new(local))
}

/// The scan of [`lookup`] over any reader; one reusable line buffer, no allocation per line.
pub fn scan(source: impl std::io::Read, client: &Endpoint, local: &Endpoint) -> Option<SocketAddr> {
    use std::io::BufRead;
    let mut reader = std::io::BufReader::with_capacity(64 * 1024, source);
    let mut line = Vec::with_capacity(512);
    let mut lines = 0usize;
    loop {
        line.clear();
        match reader.read_until(b'\n', &mut line) {
            Ok(0) | Err(_) => return None,
            Ok(_) => {}
        }
        lines += 1;
        if lines > MAX_LINES {
            return None;
        }
        if let Some(found) = parse_line(&line, client, local) {
            return Some(found);
        }
    }
}

fn is_space(b: u8) -> bool {
    matches!(b, b' ' | b'\t' | b'\n' | 0x0B | 0x0C | b'\r')
}

/// `Integer.parseInt`: an optional sign, then decimal digits, within `i32`.
fn parse_int(token: &[u8]) -> Option<i32> {
    std::str::from_utf8(token).ok()?.parse().ok()
}

/// Is `token`, normalised as upstream's `normalizeIp`, equal to `expected` (an already-normalised string)?
fn ip_eq(token: &[u8], expected: &str) -> bool {
    if token.contains(&b':') {
        return token.eq_ignore_ascii_case(expected.as_bytes());
    }
    normalize_v4(token).as_deref().map_or_else(|| token == expected.as_bytes(), |n| n == expected)
}

/// `normalizeIp`'s IPv4 branch: four dot-separated parts (Java's `split` drops trailing empty parts), each an integer
/// printed without leading zeros, or kept as it is when it is not one. `None`: the token is kept whole.
fn normalize_v4(token: &[u8]) -> Option<String> {
    let mut parts: Vec<&[u8]> = token.split(|&b| b == b'.').collect();
    while parts.last().is_some_and(|p| p.is_empty()) {
        parts.pop();
    }
    if parts.len() != 4 {
        return None;
    }
    let mut out = String::with_capacity(token.len());
    for (i, part) in parts.iter().enumerate() {
        if i > 0 {
            out.push('.');
        }
        match parse_int(part) {
            Some(n) => {
                let _ = write!(out, "{n}");
            }
            None => out.push_str(&String::from_utf8_lossy(part)),
        }
    }
    Some(out)
}

/// `parseConntrackLine`: the original destination when `line` is the entry of the connection `client` → `local`.
pub fn parse_line(line: &[u8], client: &Endpoint, local: &Endpoint) -> Option<SocketAddr> {
    if memchr::memmem::find(line, b"tcp").is_none() || memchr::memmem::find(line, b"ESTABLISHED").is_none() {
        return None;
    }
    let (mut src, mut dst): (Option<&[u8]>, Option<&[u8]>) = (None, None);
    let mut reply_src: Option<&[u8]> = None;
    let (mut sport, mut dport, mut reply_sport) = (None, None, None);
    let (mut src_n, mut dst_n, mut sport_n, mut dport_n) = (0, 0, 0, 0);
    for token in line.split(|&b| is_space(b)) {
        if let Some(v) = token.strip_prefix(b"src=") {
            src_n += 1;
            match src_n {
                1 => src = Some(v),
                2 => reply_src = Some(v),
                _ => {}
            }
        } else if let Some(v) = token.strip_prefix(b"dst=") {
            dst_n += 1;
            if dst_n == 1 {
                dst = Some(v);
            }
        } else if let Some(v) = token.strip_prefix(b"sport=")
            && let Some(n) = parse_int(v)
        {
            sport_n += 1;
            match sport_n {
                1 => sport = Some(n),
                2 => reply_sport = Some(n),
                _ => {}
            }
        } else if let Some(v) = token.strip_prefix(b"dport=")
            && let Some(n) = parse_int(v)
        {
            dport_n += 1;
            if dport_n == 1 {
                dport = Some(n);
            }
        }
    }
    let (src, dst, sport, dport, reply_src, reply_sport) = (src?, dst?, sport?, dport?, reply_src?, reply_sport?);
    if sport < 0 || dport < 0 || reply_sport < 0 {
        return None;
    }
    if !(ip_eq(src, &client.ip) && sport == client.port && ip_eq(reply_src, &local.ip) && reply_sport == local.port) {
        return None;
    }
    // `new InetSocketAddress(origDst, origDport)`: a port outside 0..=65535 is an `IllegalArgumentException` → null
    let port = u16::try_from(dport).ok()?;
    let dst = std::str::from_utf8(dst).ok()?;
    let ip: IpAddr = if dst.contains(':') {
        dst.to_ascii_lowercase().parse().ok()?
    } else {
        normalize_v4(dst.as_bytes())?.parse().ok()?
    };
    Some(SocketAddr::new(ip, port))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ep(s: &str) -> Endpoint {
        Endpoint::new(s.parse().unwrap())
    }

    fn parse(line: &str, client: &str, local: &str) -> Option<SocketAddr> {
        parse_line(line.as_bytes(), &ep(client), &ep(local))
    }

    // the vectors of upstream's `SoOriginalDstHelperTest`

    const REDIRECT: &str = "ipv4     2 tcp      6 431999 ESTABLISHED src=10.0.0.2 dst=93.184.216.34 sport=45678 dport=80 \
                            src=127.0.0.1 dst=10.0.0.2 sport=1080 dport=45678 [ASSURED] mark=0 use=2";

    #[test]
    fn matches_a_redirected_connection() {
        assert_eq!(parse(REDIRECT, "10.0.0.2:45678", "127.0.0.1:1080"), Some("93.184.216.34:80".parse().unwrap()));
    }

    #[test]
    fn matches_a_https_port() {
        let line = REDIRECT.replace("dport=80", "dport=443");
        assert_eq!(parse(&line, "10.0.0.2:45678", "127.0.0.1:1080"), Some("93.184.216.34:443".parse().unwrap()));
    }

    #[test]
    fn rejects_a_non_matching_line() {
        let line = "ipv4     2 tcp      6 431999 ESTABLISHED src=10.0.0.5 dst=8.8.8.8 sport=12345 dport=53 \
                    src=8.8.8.8 dst=10.0.0.5 sport=53 dport=12345 [ASSURED] mark=0 use=2";
        assert_eq!(parse(line, "10.0.0.2:45678", "127.0.0.1:1080"), None);
    }

    #[test]
    fn rejects_a_non_tcp_line() {
        let line = "ipv4     2 udp      17 30 src=10.0.0.2 dst=8.8.8.8 sport=45678 dport=53 \
                    src=8.8.8.8 dst=10.0.0.2 sport=53 dport=45678 [ASSURED] mark=0 use=2";
        assert_eq!(parse(line, "10.0.0.2:45678", "127.0.0.1:1080"), None);
    }

    #[test]
    fn normalize_strips_leading_zeros_and_lowercases() {
        assert!(ip_eq(b"010.000.000.001", "10.0.0.1"));
        assert!(ip_eq(b"192.168.001.010", "192.168.1.10"));
        assert!(ip_eq(b"10.0.0.2", "10.0.0.2"));
        assert!(ip_eq(b"FE80::1", "fe80::1"));
        assert!(ip_eq(b"::1", "::1"));
        assert!(!ip_eq(b"10.0.0.2", "10.0.0.3"));
    }

    const TABLE: &str = "ipv4     2 tcp      6 300 ESTABLISHED src=10.0.0.5 dst=8.8.8.8 sport=11111 dport=53 src=8.8.8.8 dst=10.0.0.5 sport=53 dport=11111 [ASSURED] mark=0 use=2\n\
                         ipv4     2 tcp      6 431999 ESTABLISHED src=10.0.0.2 dst=93.184.216.34 sport=45678 dport=80 src=127.0.0.1 dst=10.0.0.2 sport=1080 dport=45678 [ASSURED] mark=0 use=2\n";

    #[test]
    fn scan_finds_the_matching_line() {
        let found = scan(TABLE.as_bytes(), &ep("10.0.0.2:45678"), &ep("127.0.0.1:1080"));
        assert_eq!(found, Some("93.184.216.34:80".parse().unwrap()));
    }

    #[test]
    fn scan_finds_the_legacy_layout_without_a_family_column() {
        let table = "tcp      6 431999 ESTABLISHED src=10.0.0.2 dst=93.184.216.34 sport=45678 dport=80 src=127.0.0.1 dst=10.0.0.2 sport=1080 dport=45678 [ASSURED] mark=0 use=2\n";
        assert_eq!(scan(table.as_bytes(), &ep("10.0.0.2:45678"), &ep("127.0.0.1:1080")), Some("93.184.216.34:80".parse().unwrap()));
    }

    #[test]
    fn scan_gives_none_without_a_match_or_for_an_empty_table() {
        let one = TABLE.lines().next().unwrap();
        assert_eq!(scan(one.as_bytes(), &ep("10.0.0.2:45678"), &ep("127.0.0.1:1080")), None);
        assert_eq!(scan(&b""[..], &ep("10.0.0.2:45678"), &ep("127.0.0.1:1080")), None);
    }

    #[test]
    fn scan_gives_up_after_200_000_lines() {
        let filler = "ipv4     2 tcp      6 300 ESTABLISHED src=10.0.0.5 dst=8.8.8.8 sport=1 dport=53 src=8.8.8.8 dst=10.0.0.5 sport=53 dport=1\n";
        let mut table = filler.repeat(MAX_LINES);
        table.push_str(REDIRECT);
        assert_eq!(scan(table.as_bytes(), &ep("10.0.0.2:45678"), &ep("127.0.0.1:1080")), None);
        // the match on the last line the scan still reads is found
        let mut table = filler.repeat(MAX_LINES - 1);
        table.push_str(REDIRECT);
        assert!(scan(table.as_bytes(), &ep("10.0.0.2:45678"), &ep("127.0.0.1:1080")).is_some());
    }

    // lines as the kernel prints them

    #[test]
    fn matches_an_ipv4_line_with_zero_padded_octets() {
        let line = "ipv4     2 tcp      6 431999 ESTABLISHED src=010.000.000.002 dst=93.184.216.34 sport=45678 dport=80 \
                    src=127.000.000.001 dst=10.0.0.2 sport=1080 dport=45678 [ASSURED] mark=0 use=2";
        assert!(parse(line, "10.0.0.2:45678", "127.0.0.1:1080").is_some());
    }

    #[test]
    fn matches_an_ipv6_line_without_zero_runs() {
        let line = "ipv6     10 tcp      6 431999 ESTABLISHED src=2001:db8:1:2:3:4:5:6 dst=2001:db8:ffff:1:2:3:4:5 sport=45678 dport=443 \
                    src=fd00:1:2:3:4:5:6:7 dst=2001:db8:1:2:3:4:5:6 sport=15001 dport=45678 [ASSURED] mark=0 secctx=null use=2";
        let found = parse(line, "[2001:db8:1:2:3:4:5:6]:45678", "[fd00:1:2:3:4:5:6:7]:15001");
        assert_eq!(found, Some("[2001:db8:ffff:1:2:3:4:5]:443".parse().unwrap()));
        // upper case in the table is lowercased
        let upper = line.replace("2001:db8:1:2:3:4:5:6", "2001:DB8:1:2:3:4:5:6");
        assert!(parse(&upper, "[2001:db8:1:2:3:4:5:6]:45678", "[fd00:1:2:3:4:5:6:7]:15001").is_some());
    }

    #[test]
    fn an_ipv6_address_with_a_zero_run_never_matches_as_upstream() {
        // Java compares `getHostAddress()` (`0:0:0:0:0:0:0:1`) with the kernel's compressed `::1`
        let line = "ipv6     10 tcp      6 431999 ESTABLISHED src=::1 dst=2001:db8::10 sport=45678 dport=443 \
                    src=::1 dst=::1 sport=15001 dport=45678 [ASSURED] mark=0 use=2";
        assert_eq!(parse(line, "[::1]:45678", "[::1]:15001"), None);
    }

    #[test]
    fn an_ipv4_mapped_peer_is_its_ipv4_address() {
        assert!(parse(REDIRECT, "[::ffff:10.0.0.2]:45678", "[::ffff:127.0.0.1]:1080").is_some());
    }

    #[test]
    fn a_state_other_than_established_does_not_match() {
        let line = REDIRECT.replace("ESTABLISHED", "TIME_WAIT");
        assert_eq!(parse(&line, "10.0.0.2:45678", "127.0.0.1:1080"), None);
    }

    #[test]
    fn the_reply_tuple_must_be_the_local_address() {
        assert_eq!(parse(REDIRECT, "10.0.0.2:45678", "127.0.0.1:1081"), None);
        assert_eq!(parse(REDIRECT, "10.0.0.2:45679", "127.0.0.1:1080"), None);
        assert_eq!(parse(REDIRECT, "10.0.0.3:45678", "127.0.0.1:1080"), None);
        assert_eq!(parse(REDIRECT, "10.0.0.2:45678", "127.0.0.2:1080"), None);
    }

    #[test]
    fn a_line_missing_a_field_or_with_a_bad_port_does_not_match() {
        let short = "ipv4 2 tcp 6 431999 ESTABLISHED src=10.0.0.2 dst=93.184.216.34 sport=45678 dport=80";
        assert_eq!(parse(short, "10.0.0.2:45678", "127.0.0.1:1080"), None);
        // an unparsable `sport=` is skipped, not counted: the reply's becomes the second
        let skipped = REDIRECT.replacen("sport=45678", "sport=x", 1);
        assert_eq!(parse(&skipped, "10.0.0.2:45678", "127.0.0.1:1080"), None);
        // a destination port over 65535 is no socket address
        let big = REDIRECT.replace("dport=80", "dport=70000");
        assert_eq!(parse(&big, "10.0.0.2:45678", "127.0.0.1:1080"), None);
    }

    #[test]
    fn parse_int_is_javas() {
        assert_eq!(parse_int(b"+80"), Some(80));
        assert_eq!(parse_int(b"-1"), Some(-1));
        assert_eq!(parse_int(b"007"), Some(7));
        assert_eq!(parse_int(b""), None);
        assert_eq!(parse_int(b"-"), None);
        assert_eq!(parse_int(b"2147483648"), None);
        assert_eq!(parse_int(b"1x"), None);
    }
}
