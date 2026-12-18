//! `ProxyProtocolTrustedSources` (9.3.0): the connection sources (`proxyProtocolTrustedSources`) a PROXY protocol
//! header is accepted from, IP addresses and CIDR blocks, IPv4 or IPv6, comma-separated. A source is the TCP peer of
//! the connection, never an address the header names. An IPv4-mapped IPv6 peer is matched as the IPv4 address it carries.
//!
//! Entries are stricter than an expectation's `clientIp`, because a mistake here widens trust silently: a block with
//! bits set after its prefix, a block covering every address or every IPv4 address, a zone ID, a leading-zero IPv4
//! part, the IPv4-compatible spelling `::a.b.c.d`, negation and host names are all refused. Each entry is checked on
//! its own, so entries that together cover every address (`0.0.0.0/1, 128.0.0.0/1`) are accepted.

use std::net::{IpAddr, SocketAddr};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::Instant;

use serde_json::Value;

use crate::matcher::client_ip::{ClientIpMatcher, ip_bytes};

pub const PROPERTY_NAME: &str = "proxyProtocolTrustedSources";

const IPV4_MAPPED_PREFIX: [u8; 12] = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0xFF, 0xFF];

/// The parsed list: at least one range.
pub struct TrustedSources {
    ranges: Vec<ClientIpMatcher>,
    description: String,
}

/// `ProxyProtocolTrustedSources.parse`: `Ok(None)` for a blank value (a header is accepted from any source), the
/// sources listed, or the message of the `IllegalArgumentException` naming the entry that is not usable.
pub fn parse(sources: Option<&str>) -> Result<Option<TrustedSources>, String> {
    let Some(sources) = sources.filter(|s| !s.trim().is_empty()) else { return Ok(None) };
    let mut ranges = Vec::new();
    let mut entries: Vec<&str> = Vec::new();
    for entry in sources.split(',').map(str::trim).filter(|e| !e.is_empty()) {
        ranges.push(range(entry)?);
        entries.push(entry);
    }
    if ranges.is_empty() {
        return Err(format!("{PROPERTY_NAME} \"{sources}\" lists no IP address or CIDR block; leave it empty to accept a PROXY protocol header from any source"));
    }
    Ok(Some(TrustedSources { ranges, description: entries.join(", ") }))
}

fn refused(entry: &str, reason: &str) -> String {
    format!("{PROPERTY_NAME} entry \"{entry}\" {reason}")
}

fn not_an_address(entry: &str) -> String {
    refused(entry, "is not an IP address or CIDR block")
}

fn range(entry: &str) -> Result<ClientIpMatcher, String> {
    if entry.contains('%') {
        return Err(refused(entry, "has a zone ID"));
    }
    let slash = entry.find('/');
    let mut address = slash.map_or(entry, |i| &entry[..i]);
    if address.len() > 2 && address.starts_with('[') && address.ends_with(']') {
        address = &address[1..address.len() - 1];
    }
    let mut bytes = ip_bytes(address).ok_or_else(|| not_an_address(entry))?;
    if has_leading_zero_ipv4_part(address) {
        return Err(refused(entry, "has an IPv4 part with a leading zero, which some readers take as octal"));
    }
    if is_ipv4_compatible_spelling(address) {
        return Err(refused(entry, "is an IPv4-compatible IPv6 address (::a.b.c.d), a deprecated spelling; write the IPv4 address"));
    }
    let width = bytes.len() * 8;
    let mut prefix = match slash {
        None => width,
        Some(i) => prefix_length(entry, &entry[i + 1..], width)?,
    };
    if prefix == 0 {
        return Err(refused(entry, "covers every address"));
    }
    if bytes.len() == 16 && starts_with(&bytes, &IPV4_MAPPED_PREFIX, 96) {
        if prefix <= 96 {
            return Err(refused(entry, "covers every IPv4 address"));
        }
        bytes = bytes[12..].to_vec();
        prefix -= 96;
    } else if bytes.len() == 16 && prefix < 96 && starts_with(&IPV4_MAPPED_PREFIX, &bytes, prefix) {
        // an IPv4 peer is matched as ::ffff:a.b.c.d, which this block contains
        return Err(refused(entry, "covers every IPv4 address"));
    }
    if (prefix..bytes.len() * 8).any(|bit| bytes[bit >> 3] & (0x80 >> (bit & 7)) != 0) {
        return Err(refused(entry, "has bits set after its prefix length, so it is wider than it looks"));
    }
    ClientIpMatcher::compile(&Value::String(entry.to_string())).map_err(|_| not_an_address(entry))
}

fn prefix_length(entry: &str, text: &str, maximum: usize) -> Result<usize, String> {
    if text.is_empty() || text.len() > 3 || !text.bytes().all(|b| b.is_ascii_digit()) {
        return Err(not_an_address(entry));
    }
    let prefix: usize = text.parse().map_err(|_| not_an_address(entry))?;
    if prefix > maximum { Err(not_an_address(entry)) } else { Ok(prefix) }
}

/// Whether the first `bits` bits of `address` and `prefix` are the same.
fn starts_with(address: &[u8], prefix: &[u8], bits: usize) -> bool {
    (0..bits).all(|bit| {
        let mask = 0x80 >> (bit & 7);
        address[bit >> 3] & mask == prefix[bit >> 3] & mask
    })
}

/// Netty reads `::a.b.c.d` as the IPv4-mapped `::ffff:a.b.c.d`, so it would be trusted as that IPv4 address.
fn is_ipv4_compatible_spelling(address: &str) -> bool {
    match address.rfind(':') {
        Some(colon) => address[colon..].contains('.') && address[..colon].bytes().all(|c| c == b':' || c == b'0'),
        None => false,
    }
}

fn has_leading_zero_ipv4_part(address: &str) -> bool {
    address.contains('.') && address[address.rfind(':').map_or(0, |i| i + 1)..].split('.').any(|part| part.len() > 1 && part.starts_with('0'))
}

impl TrustedSources {
    /// Whether a connection from this peer may send a PROXY protocol header.
    pub fn trusts(&self, peer: SocketAddr) -> bool {
        let bytes: Vec<u8> = match peer.ip() {
            IpAddr::V4(v4) => v4.octets().to_vec(),
            // `ClientIpMatcher.normalise`: an IPv4-mapped address as the IPv4 one
            IpAddr::V6(v6) => v6.to_ipv4_mapped().map_or_else(|| v6.octets().to_vec(), |v4| v4.octets().to_vec()),
        };
        self.ranges.iter().any(|range| range.matches_address(&bytes))
    }

    /// The entries in force, as listed.
    pub fn description(&self) -> &str {
        &self.description
    }
}

/// `ProxyProtocolOriginalDestinationHandler.RefusalWarnings`: one refusal WARN a minute per server, so a client that
/// keeps sending PROXY headers cannot fill the event log; the refusals in between are logged at DEBUG and counted in
/// the next warning.
pub struct RefusalWarnings {
    origin: Instant,
    next_warning_nanos: AtomicU64,
    suppressed: AtomicU64,
}

const INTERVAL_NANOS: u64 = 60_000_000_000;

impl Default for RefusalWarnings {
    fn default() -> Self {
        RefusalWarnings { origin: Instant::now(), next_warning_nanos: AtomicU64::new(0), suppressed: AtomicU64::new(0) }
    }
}

impl RefusalWarnings {
    /// The refusals not warned of since the last warning when this one may be, otherwise `None`.
    pub fn claim(&self) -> Option<u64> {
        self.claim_at(self.origin.elapsed().as_nanos() as u64)
    }

    fn claim_at(&self, now: u64) -> Option<u64> {
        let next = self.next_warning_nanos.load(Ordering::Acquire);
        if now >= next && self.next_warning_nanos.compare_exchange(next, now + INTERVAL_NANOS, Ordering::AcqRel, Ordering::Acquire).is_ok() {
            return Some(self.suppressed.swap(0, Ordering::AcqRel));
        }
        self.suppressed.fetch_add(1, Ordering::AcqRel);
        None
    }
}

/// What a server holds of the property: the sources, `None` to trust any, and the refusal WARN rate limit.
#[derive(Default)]
pub struct Trust {
    pub sources: Option<TrustedSources>,
    pub warnings: RefusalWarnings,
}

impl Trust {
    /// A list that cannot be parsed trusts any source here: `Server::start` has refused it before this is built.
    pub fn from_config(config: &crate::config::Config) -> Trust {
        Trust { sources: parse(config.property(PROPERTY_NAME).as_deref()).ok().flatten(), warnings: RefusalWarnings::default() }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn trusts(list: &str, peer: &str) -> bool {
        parse(Some(list)).unwrap().unwrap().trusts(SocketAddr::new(peer.parse().unwrap(), 5000))
    }

    fn error(list: &str) -> String {
        parse(Some(list)).err().expect("refused")
    }

    #[test]
    fn a_blank_list_trusts_any_source() {
        for blank in [None, Some(""), Some("  ")] {
            assert!(parse(blank).unwrap().is_none());
        }
    }

    #[test]
    fn a_value_with_no_entry_is_refused_and_entries_are_described() {
        assert!(error(" , ,").contains("lists no IP address or CIDR block"));
        assert_eq!(parse(Some(" 10.0.1.0/24 ,, fd00:1::/64")).unwrap().unwrap().description(), "10.0.1.0/24, fd00:1::/64");
    }

    #[test]
    fn only_listed_addresses_are_trusted() {
        assert!(trusts("10.0.0.0/8, 192.168.1.5", "10.1.2.3"));
        assert!(trusts("10.0.0.0/8, 192.168.1.5", "192.168.1.5"));
        assert!(!trusts("10.0.0.0/8, 192.168.1.5", "192.168.1.6"));
        assert!(!trusts("10.0.0.0/8, 192.168.1.5", "::1"));
        assert!(trusts("fd00::/8,[::1]", "fd12:3456::5"));
        assert!(trusts("fd00::/8,[::1]", "::1"));
        assert!(!trusts("fd00::/8,[::1]", "fe80::1"));
        assert!(!trusts("fd00::/8,[::1]", "10.1.2.3"));
        assert!(trusts("10.0.0.0/8", "::ffff:10.1.2.3"));
        assert!(trusts("0.0.0.0/1, 128.0.0.0/1", "203.0.113.9"));
    }

    #[test]
    fn an_entry_wider_than_it_looks_is_refused() {
        for (entry, reason) in [
            ("0.0.0.0/0", "covers every address"),
            ("::/0", "covers every address"),
            ("::/64", "covers every IPv4 address"),
            ("::ffff:10.0.0.1/64", "covers every IPv4 address"),
            ("::ffff:0:0/96", "covers every IPv4 address"),
            ("::ffff:0.0.0.0/96", "covers every IPv4 address"),
            ("::0.0.0.0/96", "IPv4-compatible"),
            ("::10.0.1.17", "IPv4-compatible"),
            ("10.1.2.3/8", "has bits set after its prefix length"),
            ("fd00::1/8", "has bits set after its prefix length"),
            ("fe80::1%eth0", "has a zone ID"),
            ("010.0.1.17", "has an IPv4 part with a leading zero"),
        ] {
            let message = error(&format!("10.0.1.0/24,{entry}"));
            assert!(message.starts_with(&format!("proxyProtocolTrustedSources entry \"{entry}\" ")), "{message}");
            assert!(message.contains(reason), "{entry}: {message}");
        }
    }

    #[test]
    fn an_ipv4_mapped_entry_is_the_ipv4_block_it_carries() {
        assert!(trusts("::ffff:10.0.1.0/120", "10.0.1.200"));
        assert!(!trusts("::ffff:10.0.1.0/120", "10.0.2.1"));
        let narrowest = "::ffff:0:0/97, 0:0:0:0:0:FFFF:10.0.1.17";
        assert!(trusts(narrowest, "1.2.3.4") && trusts(narrowest, "10.0.1.17") && !trusts(narrowest, "200.0.0.1"));
    }

    #[test]
    fn an_entry_that_is_not_an_address_is_refused() {
        for invalid in ["lb.example.com", "!10.0.0.0/8", "?10.0.0.1", "10.0.0.0/33", "fd00::/129", "10.0.0.1:80", "10.0.0.0/", "*"] {
            assert!(error(&format!("10.0.0.0/8,{invalid}")).contains(&format!("proxyProtocolTrustedSources entry \"{invalid}\" is not an IP address or CIDR block")), "{invalid}");
        }
    }

    #[test]
    fn refusal_warnings_come_once_a_minute() {
        let warnings = RefusalWarnings::default();
        assert_eq!(warnings.claim_at(5), Some(0));
        assert_eq!(warnings.claim_at(6), None);
        assert_eq!(warnings.claim_at(INTERVAL_NANOS + 4), None);
        assert_eq!(warnings.claim_at(INTERVAL_NANOS + 5), Some(2));
        assert_eq!(warnings.claim_at(INTERVAL_NANOS + 6), None);
    }
}
