//! What Netty's HTTP/3 codec makes of a client's `PUSH_PROMISE` frame on a request stream (`Http3FrameCodec`,
//! `QpackDecoder`, `Http3HeadersSink`): the push id is read, then the field section. A frame that decodes is refused
//! by the request stream's validation; any other ends where its decoding fails.

use super::frame_rules::{FRAME_ERROR, bad_length};
use super::raw_headers::{FieldLine, field_line, integer, refusal, value_missing};

const EXCESSIVE_LOAD: u32 = 0x107;
const DECOMPRESSION_FAILED: u32 = 0x200;

/// How the codec's decoding of a `PUSH_PROMISE` payload ends.
#[derive(Debug, PartialEq)]
pub(super) enum Push {
    /// It decodes: `Frame type unexpected`, which the codec reads on past.
    Decoded,
    /// A Java exception the codec does not catch, with `read` bytes of the payload consumed: the decoder keeps the
    /// frame's type and length, and decodes what comes next as its payload.
    Raised { reason: String, read: usize },
    /// The codec gives the stream up, and with `close` the connection too.
    Refused { reason: String, close: Option<u32> },
}

fn refused(close: Option<u32>, reason: impl Into<String>) -> Push {
    Push::Refused { reason: reason.into(), close }
}

fn undecodable() -> Push {
    refused(Some(DECOMPRESSION_FAILED), "Decompression of header block failed.")
}

/// A frame length refused before the payload arrives: over `Integer.MAX_VALUE`, or over `maxHeaderSize` and 8.
pub(super) fn too_long(length: u64, limit: u64) -> Option<Push> {
    if length > i32::MAX as u64 {
        return Some(refused(Some(EXCESSIVE_LOAD), "Received an invalid frame len."));
    }
    (length > limit.saturating_add(8)).then(|| refused(Some(EXCESSIVE_LOAD), format!("Received an invalid frame len {length} for frame of type 5.")))
}

/// The outcome for a payload of `length` bytes (never 0), `buf` holding at least them; `buf` may go on past them, as
/// the codec's buffer does.
pub(super) fn decode(buf: &[u8], length: usize, limit: u64) -> Push {
    let id = 1usize << (buf[0] >> 6);
    if id > length {
        return refused(Some(FRAME_ERROR), bad_length(0x5, length).reason);
    }
    // the Required Insert Count, read from the buffer whether or not the frame has a byte left for it
    if buf.get(id) != Some(&0) {
        return undecodable();
    }
    let Some(section) = buf[..length].get(id + 1..) else {
        return Push::Raised { reason: "java.lang.IllegalArgumentException: minimumReadableBytes : -1 (expected: >= 0)".into(), read: id + 1 };
    };
    // a byte read just past the section
    let past_end = || {
        let end = section.len();
        Push::Raised { reason: format!("java.lang.IndexOutOfBoundsException: index: {end}, length: 1 (expected: range(0, {end}))"), read: length }
    };
    if section.is_empty() {
        return past_end();
    }
    let Some((_delta_base, mut at)) = integer(section, 0, 7) else { return undecodable() };
    let mut fields: Vec<FieldLine> = Vec::new();
    while at < section.len() {
        match field_line(section, at) {
            Some((Some(field), next)) => {
                fields.push(field);
                at = next;
            }
            None if value_missing(section, at) => return past_end(),
            _ => return undecodable(),
        }
    }
    if fields.iter().map(|(n, v)| (n.len() + v.len()) as u64 + 32).sum::<u64>() > limit {
        return refused(Some(EXCESSIVE_LOAD), format!("Header size exceeded max allowed size ({limit})"));
    }
    match invalid(&fields) {
        Some(reason) => refused(None, reason),
        None => Push::Decoded,
    }
}

/// What `Http3HeadersSink` refuses a promised request's fields for. Unlike a request's own section, `content-length`
/// is not looked at, and a section whose last pseudo-header is `:status` is taken as a response's.
fn invalid(fields: &[FieldLine]) -> Option<String> {
    let fields: Vec<(&[u8], &[u8])> = fields.iter().map(|(n, v)| (n.as_slice(), v.as_slice())).collect();
    let response = fields.iter().rev().find(|(n, _)| n.first() == Some(&b':')).is_some_and(|(n, _)| *n == b":status");
    let of_response = || fields.iter().any(|(n, _)| n.first() == Some(&b':') && *n != b":status").then(|| "Not all mandatory pseudo-headers included.".to_string());
    match refusal(&fields) {
        Some(m) if m.starts_with("te header") => Some("Illegal value specified for the 'TE' header (only 'trailers' is allowed).".into()),
        Some(m) if m.contains("Content-Length") => response.then(of_response).flatten(),
        Some(m) if response && (m.starts_with("Not all") || m.starts_with("Conflicting ':authority'")) => of_response(),
        Some(m) => Some(m),
        None => response.then(of_response).flatten(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn raised(payload: &[u8], length: usize) -> (String, usize) {
        match decode(payload, length, 1024) {
            Push::Raised { reason, read } => (reason, read),
            other => panic!("{other:?}"),
        }
    }

    #[test]
    fn a_push_promise_ends_where_netty_decoding_it_does() {
        // push id, Required Insert Count, Base, then `:method GET`, `:scheme https`, `:path /`, `:authority ""`
        assert_eq!(decode(&[0, 0, 0, 0xd1, 0xd7, 0xc1, 0xc0], 7, 1024), Push::Decoded);
        assert_eq!(decode(&[0, 0, 0, 0xd9], 4, 1024), Push::Decoded);
        assert_eq!(decode(&[0], 1, 1024), undecodable());
        assert_eq!(decode(&[0, 1], 2, 1024), undecodable());
        assert_eq!(decode(&[0x40], 1, 1024), refused(Some(FRAME_ERROR), "Received an invalid frame len 1 for frame of type 5."));
        assert_eq!(raised(&[0, 0], 2), ("java.lang.IndexOutOfBoundsException: index: 0, length: 1 (expected: range(0, 0))".into(), 2));
        assert_eq!(raised(&[0, 0, 0, 0x51], 4), ("java.lang.IndexOutOfBoundsException: index: 2, length: 1 (expected: range(0, 2))".into(), 4));
        assert_eq!(raised(&[0, 0], 1), ("java.lang.IllegalArgumentException: minimumReadableBytes : -1 (expected: >= 0)".into(), 2));
        for section in [&[0xff][..], &[0x51, 3, b'a'], &[0x27], &[0x80], &[0x10], &[0x00], &[0xff, 0x24]] {
            let payload = [&[0, 0, 0], section].concat();
            assert_eq!(decode(&payload, payload.len(), 1024), undecodable(), "{section:?}");
        }
        assert_eq!(decode(&[0, 0, 0], 3, 1024), refused(None, "Not all mandatory pseudo-headers included."));
        assert_eq!(decode(&[0, 0, 0, 0xd1], 4, 31), refused(Some(EXCESSIVE_LOAD), "Header size exceeded max allowed size (31)"));
        assert!(too_long(1032, 1024).is_none());
        assert!(too_long(1033, 1024).is_some());
    }
}
