//! What Netty's HTTP/3 codec makes of the frames h3 reads otherwise: the control stream's, and a request stream's
//! misplaced ones.

use bytes::{BufMut, Bytes, BytesMut};

use super::raw_headers::{put_varint, varint};

pub(super) const DATA: u64 = 0x0;
const HEADERS: u64 = 0x1;
const CANCEL_PUSH: u64 = 0x3;
const SETTINGS: u64 = 0x4;
pub(super) const PUSH_PROMISE: u64 = 0x5;
const GOAWAY: u64 = 0x7;
const MAX_PUSH_ID: u64 = 0xd;

pub(super) const FRAME_UNEXPECTED: u32 = 0x105;
pub(super) const FRAME_ERROR: u32 = 0x106;
const ID_ERROR: u32 = 0x108;
const SETTINGS_ERROR: u32 = 0x109;
const MISSING_SETTINGS: u32 = 0x10a;

/// A frame type of HTTP/2's that HTTP/3 reserves.
fn http2_type(kind: u64) -> bool {
    matches!(kind, 0x2 | 0x6 | 0x8 | 0x9)
}

/// Why the connection is closed, and the name the codec logs it under (its handlers log nothing).
#[derive(Debug, PartialEq)]
pub(super) struct Violation {
    pub(super) code: u32,
    pub(super) reason: String,
    pub(super) logged: Option<&'static str>,
}

fn violation(code: u32, reason: impl Into<String>, logged: Option<&'static str>) -> Violation {
    Violation { code, reason: reason.into(), logged }
}

fn unexpected(kind: u64) -> String {
    if http2_type(kind) { "Reserved type for HTTP/2 received.".into() } else { format!("Unexpected frame type '{kind}' received") }
}

pub(super) fn bad_length(kind: u64, length: usize) -> Violation {
    violation(FRAME_ERROR, format!("Received an invalid frame len {length} for frame of type {kind}."), Some("H3_FRAME_ERROR"))
}

/// Why a request stream does not take a frame of type `kind`, `headers_seen` or not; `None` for one it takes, or one
/// whose payload says (a `PUSH_PROMISE`, [`super::push_promise`]).
pub(super) fn misplaced(kind: u64, length: u64, headers_seen: bool) -> Option<(u32, String)> {
    match kind {
        PUSH_PROMISE if length == 0 => Some((FRAME_ERROR, bad_length(kind, 0).reason)),
        CANCEL_PUSH | SETTINGS | GOAWAY | MAX_PUSH_ID => Some((FRAME_UNEXPECTED, unexpected(kind))),
        _ if http2_type(kind) => Some((FRAME_UNEXPECTED, unexpected(kind))),
        DATA if !headers_seen => Some((FRAME_UNEXPECTED, "Frame type unexpected".into())),
        _ => None,
    }
}

/// Whether the control stream's frame type is one read here (unknown ones are dropped before).
pub(super) fn control_type(kind: u64) -> bool {
    matches!(kind, DATA | HEADERS | CANCEL_PUSH | SETTINGS | PUSH_PROMISE | GOAWAY | MAX_PUSH_ID) || http2_type(kind)
}

/// Why a control frame is not taken.
#[derive(Debug, PartialEq)]
pub(super) enum Untaken {
    /// The connection ends.
    Violation(Violation),
    /// `Http3Settings.put` throws on a value, `read` bytes of the payload consumed: the handler logs it, and the
    /// decoder keeps the frame's type and length, and decodes what comes next as its payload.
    Decoder { reason: String, read: usize },
}

impl From<Violation> for Untaken {
    fn from(violation: Violation) -> Self {
        Untaken::Violation(violation)
    }
}

/// What the control stream has said so far.
#[derive(Default)]
pub(super) struct Control {
    settings: bool,
    max_push: Option<u64>,
    goaway: Option<u64>,
}

impl Control {
    /// Why a frame of type `kind` ends the connection, which Netty's validator says from the type alone.
    pub(super) fn refused_type(&self, kind: u64) -> Option<Violation> {
        let invalid_type = matches!(kind, DATA | HEADERS | PUSH_PROMISE) || http2_type(kind);
        if !self.settings {
            return (kind != SETTINGS).then(|| violation(MISSING_SETTINGS, "Missing settings frame.", invalid_type.then_some("H3_MISSING_SETTINGS")));
        }
        if invalid_type {
            return Some(violation(FRAME_UNEXPECTED, unexpected(kind), Some("H3_FRAME_UNEXPECTED")));
        }
        (kind == SETTINGS).then(|| violation(FRAME_UNEXPECTED, "Second settings frame received.", None))
    }

    /// A control frame's payload: what h3 is handed of it (`None`: nothing; it serves no push and takes a GOAWAY as
    /// the end of new requests, which Netty's handler does not).
    pub(super) fn frame(&mut self, kind: u64, payload: &[u8]) -> Result<Option<Bytes>, Untaken> {
        if let Some(violation) = self.refused_type(kind) {
            return Err(violation.into());
        }
        if kind == SETTINGS {
            let handed = settings(payload)?;
            self.settings = true;
            return Ok(Some(handed));
        }
        let id = match varint(payload, 0) {
            Some((id, end)) if end == payload.len() => id,
            _ => return Err(bad_length(kind, payload.len()).into()),
        };
        let refuse = |reason| Err(violation(ID_ERROR, reason, None).into());
        match kind {
            CANCEL_PUSH if self.max_push.is_none_or(|max| id > max) => refuse("CANCEL_PUSH received with an ID greater than MAX_PUSH_ID."),
            MAX_PUSH_ID if self.max_push.is_some_and(|max| id < max) => refuse("MAX_PUSH_ID reduced limit."),
            GOAWAY if self.goaway.is_some_and(|last| id > last) => refuse("GOAWAY received with ID larger than previously received."),
            MAX_PUSH_ID => {
                self.max_push = Some(id);
                Ok(None)
            }
            GOAWAY => {
                self.goaway = Some(id);
                Ok(None)
            }
            _ => Ok(None),
        }
    }
}

/// A SETTINGS payload checked as `Http3FrameCodec.decodeSettings` does, and the SETTINGS frame h3 is handed: of the
/// settings it knows, those the server acts on. h3 refuses what Netty takes (identifier 0, a repeated unknown one) and
/// would hold the response to the client's `SETTINGS_MAX_FIELD_SECTION_SIZE`, which Netty does not.
fn settings(payload: &[u8]) -> Result<Bytes, Untaken> {
    const QPACK_MAX_TABLE_CAPACITY: u64 = 0x1;
    const MAX_FIELD_SECTION_SIZE: u64 = 0x6;
    const QPACK_BLOCKED_STREAMS: u64 = 0x7;
    const ENABLE_CONNECT_PROTOCOL: u64 = 0x8;
    const H3_DATAGRAM: u64 = 0x33;
    let short = |reason| violation(FRAME_ERROR, reason, Some("H3_FRAME_ERROR"));
    let length = || short("Received an invalid settings frame length.");
    let mut kept = Vec::new();
    let mut seen: Vec<u64> = Vec::new();
    let mut at = 0;
    while at < payload.len() {
        let (id, next) = varint(payload, at).ok_or_else(length)?;
        if next == payload.len() {
            return Err(short("Received a settings key without a value.").into());
        }
        let (value, next) = varint(payload, next).ok_or_else(length)?;
        match id {
            0x2..=0x5 => return Err(violation(SETTINGS_ERROR, "Received a settings key that is reserved for HTTP/2.", Some("H3_SETTINGS_ERROR")).into()),
            QPACK_MAX_TABLE_CAPACITY | MAX_FIELD_SECTION_SIZE | QPACK_BLOCKED_STREAMS | ENABLE_CONNECT_PROTOCOL | H3_DATAGRAM => {
                let flag = match id {
                    ENABLE_CONNECT_PROTOCOL => Some("HTTP3_SETTINGS_ENABLE_CONNECT_PROTOCOL"),
                    H3_DATAGRAM => Some("HTTP3_SETTINGS_H3_DATAGRAM"),
                    _ => None,
                };
                // checked before the key is looked for among those read
                if let Some(name) = flag.filter(|_| value > 1) {
                    return Err(Untaken::Decoder { reason: format!("java.lang.IllegalArgumentException: Invalid: {value}for {name} (expected 0 or 1)"), read: next });
                }
                if seen.contains(&id) {
                    return Err(violation(SETTINGS_ERROR, "Received a duplicate settings key.", Some("H3_SETTINGS_ERROR")).into());
                }
                seen.push(id);
                if id != MAX_FIELD_SECTION_SIZE {
                    kept.push((id, value));
                }
            }
            _ => {}
        }
        at = next;
    }
    let mut pairs = BytesMut::new();
    for (id, value) in kept {
        put_varint(&mut pairs, id);
        put_varint(&mut pairs, value);
    }
    let mut frame = BytesMut::new();
    put_varint(&mut frame, SETTINGS);
    put_varint(&mut frame, pairs.len() as u64);
    frame.put(pairs);
    Ok(frame.freeze())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_control_stream_is_checked_as_netty_checks_it() {
        let mut control = Control::default();
        let refused = |control: &mut Control, kind, payload: &[u8]| match control.frame(kind, payload) {
            Err(Untaken::Violation(violation)) => violation,
            other => panic!("{other:?}"),
        };
        assert_eq!(refused(&mut control, MAX_PUSH_ID, &[0]).reason, "Missing settings frame.");
        assert_eq!(control.frame(SETTINGS, &[8, 2, 6, 1]).unwrap_err(), Untaken::Decoder { reason: "java.lang.IllegalArgumentException: Invalid: 2for HTTP3_SETTINGS_ENABLE_CONNECT_PROTOCOL (expected 0 or 1)".into(), read: 2 });
        assert_eq!(control.frame(SETTINGS, &[0, 1, 6, 10, 0x21, 1, 0x21, 2, 8, 1]).unwrap().unwrap()[..], [4, 2, 8, 1]);
        assert_eq!(refused(&mut control, CANCEL_PUSH, &[0]).code, ID_ERROR);
        assert_eq!(control.frame(MAX_PUSH_ID, &[5]), Ok(None));
        assert_eq!(control.frame(CANCEL_PUSH, &[5]), Ok(None));
        assert_eq!(refused(&mut control, MAX_PUSH_ID, &[4]).reason, "MAX_PUSH_ID reduced limit.");
        assert_eq!(control.frame(GOAWAY, &[4]), Ok(None));
        assert_eq!(control.frame(GOAWAY, &[0]), Ok(None));
        assert_eq!(refused(&mut control, GOAWAY, &[1]).code, ID_ERROR);
        assert_eq!(refused(&mut control, GOAWAY, &[]), bad_length(GOAWAY, 0));
        assert_eq!(refused(&mut control, GOAWAY, &[1, 1]), bad_length(GOAWAY, 2));
        assert_eq!(refused(&mut control, SETTINGS, &[]).reason, "Second settings frame received.");
        for (payload, code) in [(&[6, 1, 6, 1][..], SETTINGS_ERROR), (&[2, 0], SETTINGS_ERROR), (&[6], FRAME_ERROR), (&[6, 0x40], FRAME_ERROR), (&[0x40], FRAME_ERROR)] {
            assert!(matches!(settings(payload), Err(Untaken::Violation(v)) if v.code == code), "{payload:?}");
        }
    }
}
