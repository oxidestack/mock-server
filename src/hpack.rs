//! Netty's `HpackEncoder`, as MockServer's HTTP/2 server writes header blocks with it: a header found whole in the
//! dynamic or the static table is indexed; any other is a literal added to the dynamic table (incremental indexing),
//! its name taken from the static table (the first entry of that name) or else from the dynamic one. A header larger
//! than the table is a literal without indexing; with a table size of zero the static table alone is used. Strings
//! are Huffman-coded only from 512 octets on (`HUFF_CODE_THRESHOLD`), and then only when that is shorter.
//!
//! And [`Decoder`], for the header blocks a peer sends.

use std::collections::VecDeque;

/// `Http2CodecUtil.DEFAULT_HEADER_TABLE_SIZE`, also the most this encoder takes (`nameEntries.length * 64`).
const DEFAULT_TABLE_SIZE: usize = 4096;
/// `HpackEncoder.HUFF_CODE_THRESHOLD`.
const HUFF_CODE_THRESHOLD: usize = 512;

pub struct Encoder {
    /// Newest first: entry `i` has index `62 + i`.
    dynamic: VecDeque<Field>,
    size: usize,
    max_table_size: usize,
    /// `pendingHeaderTableSizeUpdate` / `pendingMinHeaderTableSize`.
    pending_update: bool,
    pending_min: usize,
}

impl Default for Encoder {
    fn default() -> Self {
        Encoder { dynamic: VecDeque::new(), size: 0, max_table_size: DEFAULT_TABLE_SIZE, pending_update: false, pending_min: usize::MAX }
    }
}

/// `HpackHeaderField.sizeOf`.
fn entry_size(name: &[u8], value: &[u8]) -> usize {
    name.len() + value.len() + 32
}

impl Encoder {
    pub fn new() -> Self {
        Self::default()
    }

    /// `setMaxHeaderTableSize`, from the peer's `SETTINGS_HEADER_TABLE_SIZE`: the next header block opens with the
    /// table size update(s) it calls for.
    pub fn set_max_table_size(&mut self, size: usize) {
        let size = size.min(DEFAULT_TABLE_SIZE);
        if size == self.max_table_size {
            return;
        }
        self.pending_update = true;
        self.pending_min = self.pending_min.min(size);
        self.max_table_size = size;
        self.ensure_capacity(0);
    }

    /// `encodeHeaders` (the header list size is the caller's concern).
    pub fn encode<'a>(&mut self, fields: impl IntoIterator<Item = (&'a [u8], &'a [u8])>) -> Vec<u8> {
        let mut out = Vec::new();
        if self.pending_update {
            self.pending_update = false;
            if self.pending_min < self.max_table_size {
                encode_integer(&mut out, 0x20, 5, self.pending_min);
            }
            self.pending_min = usize::MAX;
            encode_integer(&mut out, 0x20, 5, self.max_table_size);
        }
        for (name, value) in fields {
            self.encode_header(&mut out, name, value);
        }
        out
    }

    fn encode_header(&mut self, out: &mut Vec<u8>, name: &[u8], value: &[u8]) {
        let size = entry_size(name, value);
        if self.max_table_size == 0 {
            match static_index(name, value) {
                Some(index) => encode_integer(out, 0x80, 7, index),
                None => encode_literal(out, 0x00, 4, static_name_index(name), name, value),
            }
            return;
        }
        if size > self.max_table_size {
            let index = self.name_index(name);
            encode_literal(out, 0x00, 4, index, name, value);
            return;
        }
        if let Some(i) = self.dynamic.iter().position(|(n, v)| n == name && v == value) {
            encode_integer(out, 0x80, 7, 62 + i);
        } else if let Some(index) = static_index(name, value) {
            encode_integer(out, 0x80, 7, index);
        } else {
            self.ensure_capacity(size);
            let index = self.name_index(name);
            encode_literal(out, 0x40, 6, index, name, value);
            self.dynamic.push_front((name.to_vec(), value.to_vec()));
            self.size += size;
        }
    }

    /// `getNameIndex`: the static table's first entry of that name, else the newest dynamic one.
    fn name_index(&self, name: &[u8]) -> Option<usize> {
        static_name_index(name).or_else(|| self.dynamic.iter().position(|(n, _)| n == name).map(|i| 62 + i))
    }

    /// `ensureCapacity`: evicts the oldest entries until `size` more octets fit.
    fn ensure_capacity(&mut self, size: usize) {
        while self.max_table_size.saturating_sub(self.size) < size || self.size > self.max_table_size {
            let Some((name, value)) = self.dynamic.pop_back() else { break };
            self.size -= entry_size(&name, &value);
        }
    }
}

/// A field's name and value.
type Field = (Vec<u8>, Vec<u8>);

/// A header block that cannot be decoded, a `COMPRESSION_ERROR` of its connection, with `HpackDecoder`'s message.
#[derive(Debug, PartialEq)]
pub struct Malformed(pub &'static str);

const ILLEGAL_INDEX: Malformed = Malformed("HPACK - illegal index value");
/// The block ends where a representation goes on.
const INCOMPLETE: Malformed = Malformed("Incomplete header block fragment.");
/// The block ends inside a string. Netty names its buffer after this, which we have none of.
const CUT_STRING: Malformed = Malformed("Error decoding headers: decode only works with an entire header block!");

/// Decodes a peer's header blocks (RFC 7541) as `HpackDecoder` does. Huffman-coded strings go through two buffers it
/// keeps, so a field costs the heap only what its caller and the dynamic table keep of it.
pub struct Decoder {
    /// Newest first: entry `i` has index `62 + i`.
    dynamic: VecDeque<Field>,
    size: usize,
    max_size: usize,
    name: Vec<u8>,
    value: Vec<u8>,
}

impl Default for Decoder {
    fn default() -> Self {
        Decoder { dynamic: VecDeque::new(), size: 0, max_size: DEFAULT_TABLE_SIZE, name: Vec::new(), value: Vec::new() }
    }
}

impl Decoder {
    pub fn new() -> Self {
        Self::default()
    }

    /// Hands each field of `block` to `each`, in order.
    pub fn decode_with(&mut self, block: &[u8], mut each: impl FnMut(&[u8], &[u8])) -> Result<(), Malformed> {
        let mut rest = block;
        // `decodeDynamicTableSizeUpdates`: before the first field only, none above the size announced
        while let Some(first) = rest.first()
            && first & 0xe0 == 0x20
        {
            let size = match first & 0x1f {
                0x1f if rest.len() == 1 => return Err(DECOMPRESSION),
                _ => decode_long(&mut rest, 5)?,
            };
            if size > DEFAULT_TABLE_SIZE as u64 {
                return Err(Malformed("HPACK - invalid max dynamic table size"));
            }
            self.max_size = size as usize;
            self.evict();
        }
        while let Some(&first) = rest.first() {
            if first & 0x80 != 0 {
                let (name, value) = entry(&self.dynamic, decode_integer(&mut rest, 7)?)?;
                each(name, value);
                continue;
            }
            if first & 0xe0 == 0x20 {
                return Err(Malformed("Dynamic table size update must happen at the beginning of the header block"));
            }
            let indexed = first & 0x40 != 0;
            let name = match decode_integer(&mut rest, if indexed { 6 } else { 4 })? {
                0 => decode_string(&mut rest, &mut self.name)?,
                index => entry(&self.dynamic, index)?.0,
            };
            let value = decode_string(&mut rest, &mut self.value)?;
            each(name, value);
            if indexed {
                self.size += entry_size(name, value);
                let field = (name.to_vec(), value.to_vec());
                self.dynamic.push_front(field);
                self.evict();
            }
        }
        Ok(())
    }

    /// The fields of `block`.
    pub fn decode(&mut self, block: &[u8]) -> Result<Vec<Field>, Malformed> {
        let mut fields = Vec::new();
        self.decode_with(block, |name, value| fields.push((name.to_vec(), value.to_vec())))?;
        Ok(fields)
    }

    /// Drops the oldest entries until the table is within its size.
    fn evict(&mut self) {
        while self.size > self.max_size {
            let Some((name, value)) = self.dynamic.pop_back() else { break };
            self.size -= entry_size(&name, &value);
        }
    }
}

/// The field at `index` of the static table, then the dynamic one.
fn entry(dynamic: &VecDeque<Field>, index: usize) -> Result<(&[u8], &[u8]), Malformed> {
    let at = index.checked_sub(1).ok_or(ILLEGAL_INDEX)?;
    match STATIC_TABLE.get(at) {
        Some(field) => Ok(*field),
        None => dynamic.get(at - STATIC_TABLE.len()).map(|(name, value)| (&name[..], &value[..])).ok_or(ILLEGAL_INDEX),
    }
}

const DECOMPRESSION: Malformed = Malformed("HPACK - decompression failure");

/// An index or a length with a prefix of `prefix` bits, taken off `rest`: an `int` at most.
fn decode_integer(rest: &mut &[u8], prefix: u8) -> Result<usize, Malformed> {
    let value = decode_long(rest, prefix)?;
    if value > i32::MAX as u64 { Err(Malformed("HPACK - int overflow")) } else { Ok(value as usize) }
}

/// `decodeULE128`: an integer with a prefix of `prefix` bits, a `long` at most, taken off `rest`.
fn decode_long(rest: &mut &[u8], prefix: u8) -> Result<u64, Malformed> {
    let (&first, mut after) = rest.split_first().ok_or(INCOMPLETE)?;
    let mask = (1u64 << prefix) - 1;
    let mut value = u64::from(first) & mask;
    if value == mask {
        if after.is_empty() {
            return Err(INCOMPLETE);
        }
        let mut shift = 0;
        loop {
            let (&byte, next) = after.split_first().ok_or(DECOMPRESSION)?;
            after = next;
            if shift == 56 && byte >= 0x7f {
                return Err(Malformed("HPACK - long overflow"));
            }
            value += u64::from(byte & 0x7f) << shift;
            if byte & 0x80 == 0 {
                break;
            }
            shift += 7;
        }
    }
    *rest = after;
    Ok(value)
}

/// A string literal taken off `rest`, decoded into `buffer` where it is Huffman-coded.
fn decode_string<'a, 'b: 'a>(rest: &mut &'b [u8], buffer: &'a mut Vec<u8>) -> Result<&'a [u8], Malformed> {
    let huffman = rest.first().is_some_and(|first| first & 0x80 != 0);
    let length = decode_integer(rest, 7)?;
    let Some((string, after)) = rest.split_at_checked(length) else {
        return Err(if rest.is_empty() { INCOMPLETE } else { CUT_STRING });
    };
    *rest = after;
    if !huffman {
        return Ok(string);
    }
    buffer.clear();
    crate::huffman::decode(string, buffer).ok_or(Malformed("HPACK - Bad Encoding"))?;
    Ok(buffer)
}

fn static_index(name: &[u8], value: &[u8]) -> Option<usize> {
    STATIC_TABLE.iter().position(|(n, v)| *n == name && *v == value).map(|i| i + 1)
}

fn static_name_index(name: &[u8]) -> Option<usize> {
    STATIC_TABLE.iter().position(|(n, _)| *n == name).map(|i| i + 1)
}

/// `encodeLiteral`: the representation's prefix with the name's index (0: a literal name follows), then the value.
fn encode_literal(out: &mut Vec<u8>, mask: u8, prefix: u8, name_index: Option<usize>, name: &[u8], value: &[u8]) {
    encode_integer(out, mask, prefix, name_index.unwrap_or(0));
    if name_index.is_none() {
        encode_string(out, name);
    }
    encode_string(out, value);
}

/// RFC 7541 section 5.1.
pub fn encode_integer(out: &mut Vec<u8>, mask: u8, prefix: u8, value: usize) {
    let max = (1usize << prefix) - 1;
    if value < max {
        out.push(mask | value as u8);
        return;
    }
    out.push(mask | max as u8);
    let mut rest = value - max;
    while rest >= 0x80 {
        out.push((rest & 0x7f) as u8 | 0x80);
        rest >>= 7;
    }
    out.push(rest as u8);
}

/// `encodeStringLiteral`.
fn encode_string(out: &mut Vec<u8>, string: &[u8]) {
    if string.len() >= HUFF_CODE_THRESHOLD {
        let bits: usize = string.iter().map(|b| HUFFMAN_CODES[*b as usize].1 as usize).sum();
        let length = bits.div_ceil(8);
        if length < string.len() {
            encode_integer(out, 0x80, 7, length);
            huffman_encode(out, string);
            return;
        }
    }
    encode_integer(out, 0x00, 7, string.len());
    out.extend_from_slice(string);
}

/// `HpackHuffmanEncoder.encode`: the codes back to back, the last octet padded with ones (EOS's prefix).
fn huffman_encode(out: &mut Vec<u8>, string: &[u8]) {
    let (mut current, mut n) = (0u64, 0u32);
    for b in string {
        let (code, length) = HUFFMAN_CODES[*b as usize];
        current = (current << length) | code as u64;
        n += length as u32;
        while n >= 8 {
            n -= 8;
            out.push((current >> n) as u8);
        }
        current &= (1u64 << n) - 1;
    }
    if n > 0 {
        current = (current << (8 - n)) | (0xff >> n);
        out.push(current as u8);
    }
}

/// RFC 7541 Appendix A, the static table (index 1 first).
const STATIC_TABLE: [(&[u8], &[u8]); 61] = [
    (b":authority", b""), (b":method", b"GET"), (b":method", b"POST"), (b":path", b"/"),
    (b":path", b"/index.html"), (b":scheme", b"http"), (b":scheme", b"https"), (b":status", b"200"),
    (b":status", b"204"), (b":status", b"206"), (b":status", b"304"), (b":status", b"400"),
    (b":status", b"404"), (b":status", b"500"), (b"accept-charset", b""), (b"accept-encoding", b"gzip, deflate"),
    (b"accept-language", b""), (b"accept-ranges", b""), (b"accept", b""), (b"access-control-allow-origin", b""),
    (b"age", b""), (b"allow", b""), (b"authorization", b""), (b"cache-control", b""),
    (b"content-disposition", b""), (b"content-encoding", b""), (b"content-language", b""), (b"content-length", b""),
    (b"content-location", b""), (b"content-range", b""), (b"content-type", b""), (b"cookie", b""),
    (b"date", b""), (b"etag", b""), (b"expect", b""), (b"expires", b""),
    (b"from", b""), (b"host", b""), (b"if-match", b""), (b"if-modified-since", b""),
    (b"if-none-match", b""), (b"if-range", b""), (b"if-unmodified-since", b""), (b"last-modified", b""),
    (b"link", b""), (b"location", b""), (b"max-forwards", b""), (b"proxy-authenticate", b""),
    (b"proxy-authorization", b""), (b"range", b""), (b"referer", b""), (b"refresh", b""),
    (b"retry-after", b""), (b"server", b""), (b"set-cookie", b""), (b"strict-transport-security", b""),
    (b"transfer-encoding", b""), (b"user-agent", b""), (b"vary", b""), (b"via", b""),
    (b"www-authenticate", b""),
];

/// RFC 7541 Appendix B, the Huffman code of each octet and EOS: (code, length in bits).
pub(crate) const HUFFMAN_CODES: [(u32, u8); 257] = [
    (0x1ff8, 13), (0x7fffd8, 23), (0xfffffe2, 28), (0xfffffe3, 28), (0xfffffe4, 28), (0xfffffe5, 28), (0xfffffe6, 28), (0xfffffe7, 28),
    (0xfffffe8, 28), (0xffffea, 24), (0x3ffffffc, 30), (0xfffffe9, 28), (0xfffffea, 28), (0x3ffffffd, 30), (0xfffffeb, 28), (0xfffffec, 28),
    (0xfffffed, 28), (0xfffffee, 28), (0xfffffef, 28), (0xffffff0, 28), (0xffffff1, 28), (0xffffff2, 28), (0x3ffffffe, 30), (0xffffff3, 28),
    (0xffffff4, 28), (0xffffff5, 28), (0xffffff6, 28), (0xffffff7, 28), (0xffffff8, 28), (0xffffff9, 28), (0xffffffa, 28), (0xffffffb, 28),
    (0x14, 6), (0x3f8, 10), (0x3f9, 10), (0xffa, 12), (0x1ff9, 13), (0x15, 6), (0xf8, 8), (0x7fa, 11),
    (0x3fa, 10), (0x3fb, 10), (0xf9, 8), (0x7fb, 11), (0xfa, 8), (0x16, 6), (0x17, 6), (0x18, 6),
    (0x0, 5), (0x1, 5), (0x2, 5), (0x19, 6), (0x1a, 6), (0x1b, 6), (0x1c, 6), (0x1d, 6),
    (0x1e, 6), (0x1f, 6), (0x5c, 7), (0xfb, 8), (0x7ffc, 15), (0x20, 6), (0xffb, 12), (0x3fc, 10),
    (0x1ffa, 13), (0x21, 6), (0x5d, 7), (0x5e, 7), (0x5f, 7), (0x60, 7), (0x61, 7), (0x62, 7),
    (0x63, 7), (0x64, 7), (0x65, 7), (0x66, 7), (0x67, 7), (0x68, 7), (0x69, 7), (0x6a, 7),
    (0x6b, 7), (0x6c, 7), (0x6d, 7), (0x6e, 7), (0x6f, 7), (0x70, 7), (0x71, 7), (0x72, 7),
    (0xfc, 8), (0x73, 7), (0xfd, 8), (0x1ffb, 13), (0x7fff0, 19), (0x1ffc, 13), (0x3ffc, 14), (0x22, 6),
    (0x7ffd, 15), (0x3, 5), (0x23, 6), (0x4, 5), (0x24, 6), (0x5, 5), (0x25, 6), (0x26, 6),
    (0x27, 6), (0x6, 5), (0x74, 7), (0x75, 7), (0x28, 6), (0x29, 6), (0x2a, 6), (0x7, 5),
    (0x2b, 6), (0x76, 7), (0x2c, 6), (0x8, 5), (0x9, 5), (0x2d, 6), (0x77, 7), (0x78, 7),
    (0x79, 7), (0x7a, 7), (0x7b, 7), (0x7ffe, 15), (0x7fc, 11), (0x3ffd, 14), (0x1ffd, 13), (0xffffffc, 28),
    (0xfffe6, 20), (0x3fffd2, 22), (0xfffe7, 20), (0xfffe8, 20), (0x3fffd3, 22), (0x3fffd4, 22), (0x3fffd5, 22), (0x7fffd9, 23),
    (0x3fffd6, 22), (0x7fffda, 23), (0x7fffdb, 23), (0x7fffdc, 23), (0x7fffdd, 23), (0x7fffde, 23), (0xffffeb, 24), (0x7fffdf, 23),
    (0xffffec, 24), (0xffffed, 24), (0x3fffd7, 22), (0x7fffe0, 23), (0xffffee, 24), (0x7fffe1, 23), (0x7fffe2, 23), (0x7fffe3, 23),
    (0x7fffe4, 23), (0x1fffdc, 21), (0x3fffd8, 22), (0x7fffe5, 23), (0x3fffd9, 22), (0x7fffe6, 23), (0x7fffe7, 23), (0xffffef, 24),
    (0x3fffda, 22), (0x1fffdd, 21), (0xfffe9, 20), (0x3fffdb, 22), (0x3fffdc, 22), (0x7fffe8, 23), (0x7fffe9, 23), (0x1fffde, 21),
    (0x7fffea, 23), (0x3fffdd, 22), (0x3fffde, 22), (0xfffff0, 24), (0x1fffdf, 21), (0x3fffdf, 22), (0x7fffeb, 23), (0x7fffec, 23),
    (0x1fffe0, 21), (0x1fffe1, 21), (0x3fffe0, 22), (0x1fffe2, 21), (0x7fffed, 23), (0x3fffe1, 22), (0x7fffee, 23), (0x7fffef, 23),
    (0xfffea, 20), (0x3fffe2, 22), (0x3fffe3, 22), (0x3fffe4, 22), (0x7ffff0, 23), (0x3fffe5, 22), (0x3fffe6, 22), (0x7ffff1, 23),
    (0x3ffffe0, 26), (0x3ffffe1, 26), (0xfffeb, 20), (0x7fff1, 19), (0x3fffe7, 22), (0x7ffff2, 23), (0x3fffe8, 22), (0x1ffffec, 25),
    (0x3ffffe2, 26), (0x3ffffe3, 26), (0x3ffffe4, 26), (0x7ffffde, 27), (0x7ffffdf, 27), (0x3ffffe5, 26), (0xfffff1, 24), (0x1ffffed, 25),
    (0x7fff2, 19), (0x1fffe3, 21), (0x3ffffe6, 26), (0x7ffffe0, 27), (0x7ffffe1, 27), (0x3ffffe7, 26), (0x7ffffe2, 27), (0xfffff2, 24),
    (0x1fffe4, 21), (0x1fffe5, 21), (0x3ffffe8, 26), (0x3ffffe9, 26), (0xffffffd, 28), (0x7ffffe3, 27), (0x7ffffe4, 27), (0x7ffffe5, 27),
    (0xfffec, 20), (0xfffff3, 24), (0xfffed, 20), (0x1fffe6, 21), (0x3fffe9, 22), (0x1fffe7, 21), (0x1fffe8, 21), (0x7ffff3, 23),
    (0x3fffea, 22), (0x3fffeb, 22), (0x1ffffee, 25), (0x1ffffef, 25), (0xfffff4, 24), (0xfffff5, 24), (0x3ffffea, 26), (0x7ffff4, 23),
    (0x3ffffeb, 26), (0x7ffffe6, 27), (0x3ffffec, 26), (0x3ffffed, 26), (0x7ffffe7, 27), (0x7ffffe8, 27), (0x7ffffe9, 27), (0x7ffffea, 27),
    (0x7ffffeb, 27), (0xffffffe, 28), (0x7ffffec, 27), (0x7ffffed, 27), (0x7ffffee, 27), (0x7ffffef, 27), (0x7fffff0, 27), (0x3ffffee, 26),
    (0x3fffffff, 30),
];

#[cfg(test)]
mod tests {
    use super::*;

    fn decode(blocks: &[Vec<u8>]) -> Vec<Vec<(Vec<u8>, Vec<u8>)>> {
        let mut decoder = Decoder::new();
        blocks.iter().map(|b| decoder.decode(b).expect("decodes")).collect()
    }

    #[test]
    fn indexes_as_netty_does() {
        let mut encoder = Encoder::new();
        // a status whose name is static (the first `:status`, 8) but not its value: incremental indexing
        let first = encoder.encode([(&b":status"[..], &b"201"[..]), (b"content-length", b"5")]);
        assert_eq!(first, b"\x48\x03201\x5c\x015".to_vec());
        // the same headers again come from the dynamic table, newest first; a static pair is indexed
        let second = encoder.encode([(&b":status"[..], &b"201"[..]), (b"content-length", b"5"), (b":status", b"200")]);
        assert_eq!(second, vec![0xbf, 0xbe, 0x88]);
        // a name in neither table is literal, then indexed by name from the dynamic table
        let third = encoder.encode([(&b"x-a"[..], &b"1"[..]), (b"x-a", b"2")]);
        assert_eq!(third, b"\x40\x03x-a\x011\x7e\x012".to_vec());
        assert_eq!(decode(&[first, second, third])[2], vec![(b"x-a".to_vec(), b"1".to_vec()), (b"x-a".to_vec(), b"2".to_vec())]);
    }

    #[test]
    fn a_zero_table_uses_the_static_table_alone_after_a_size_update() {
        let mut encoder = Encoder::new();
        encoder.set_max_table_size(0);
        assert_eq!(encoder.encode([(&b":status"[..], &b"201"[..]), (b":status", b"200")]), b"\x20\x08\x03201\x88".to_vec());
    }

    #[test]
    fn long_strings_are_huffman_coded_when_shorter() {
        let mut encoder = Encoder::new();
        let value = vec![b'a'; 600];
        let block = encoder.encode([(&b"x-long"[..], &value[..])]);
        // `a` is a 5-bit code: 600 of them take 375 octets
        assert_eq!(&block[..1], &[0x40]);
        assert!(block.len() < 400);
        assert_eq!(decode(&[block])[0], vec![(b"x-long".to_vec(), value)]);
    }

    /// Blocks made of valid and broken representations decode as loona-hpack decodes them, which also keeps the two
    /// dynamic tables in step from one block to the next.
    #[test]
    fn decodes_as_loona_hpack_does() {
        use loona_hpack::decoder::{DecoderError, IntegerDecodingError};
        let mut state = 88_172_645_463_325_252u64;
        let mut random = move |below: usize| {
            state ^= state << 13;
            state ^= state >> 7;
            state ^= state << 17;
            (state >> 11) as usize % below
        };
        let (mut decoded, mut refused) = (0, 0);
        for _ in 0..3_000 {
            let (mut ours, mut theirs) = (Decoder::new(), loona_hpack::Decoder::new());
            for _ in 0..12 {
                let mut block = Vec::new();
                for _ in 0..random(7) {
                    let string = |out: &mut Vec<u8>, random: &mut dyn FnMut(usize) -> usize| {
                        let long = if random(40) == 0 { 2_500 } else { 24 };
                        let text: Vec<u8> = (0..random(long)).map(|_| if random(9) == 0 { random(256) } else { 32 + random(95) } as u8).collect();
                        if random(3) == 0 {
                            encode_integer(out, 0, 7, text.len());
                            out.extend_from_slice(&text);
                        } else {
                            let mut coded = Vec::new();
                            huffman_encode(&mut coded, &text);
                            encode_integer(out, 0x80, 7, coded.len());
                            out.extend_from_slice(&coded);
                        }
                    };
                    let index = if random(3) == 0 { 60 + random(20) } else { random(64) };
                    match random(12) {
                        0..4 => encode_integer(&mut block, 0x80, 7, index),
                        4 if random(4) == 0 => encode_integer(&mut block, 0x20, 5, random(5_000)),
                        kind => {
                            let (mask, prefix) = [(0x40, 6), (0x00, 4), (0x10, 4)][kind % 3];
                            let named = random(2) == 0;
                            encode_integer(&mut block, mask, prefix, if named { index } else { 0 });
                            if !named || index == 0 {
                                string(&mut block, &mut random);
                            }
                            string(&mut block, &mut random);
                        }
                    }
                }
                if !block.is_empty() && random(12) == 0 {
                    let at = random(block.len());
                    block[at] ^= 1 << random(8);
                }
                if random(25) == 0 {
                    block.truncate(random(block.len() + 1));
                }
                let (a, b) = (ours.decode(&block), theirs.decode(&block));
                // where Netty has rules of its own
                let size_update = matches!(a, Err(Malformed(m)) if m.contains("dynamic table size") || m.starts_with("Dynamic table size"));
                if size_update || matches!(b, Err(DecoderError::SizeUpdateAtEnd | DecoderError::IntegerDecodingError(IntegerDecodingError::TooManyOctets))) {
                    break;
                }
                let (a, b) = (a.ok(), b.ok());
                assert_eq!(a, b, "{block:02x?}");
                if a.is_none() {
                    // the connection ends there
                    refused += 1;
                    break;
                }
                decoded += 1;
            }
        }
        assert!(decoded > 3_000 && refused > 500, "{decoded} decoded, {refused} refused");
    }
}
