//! What sits between quinn and h3 on the streams a client opens, reading their frames before h3 does.
//!
//! Field section limits: `Http3Server` advertises `maxHeaderSize` as `SETTINGS_MAX_FIELD_SECTION_SIZE`,
//! and Netty's `Http3FrameCodec` closes the whole connection with `H3_EXCESSIVE_LOAD` for a HEADERS frame longer than
//! that (before reading it), as `Http3HeadersSink` does for a field section whose size as RFC 9114 section 4.2.2
//! counts it (each field's name and value plus 32 bytes, pseudo-headers included) is over it; trailers alike. h3 alone
//! would answer `431` inside `ResolvedRequest::resolve`, before the caller sees anything. So every HEADERS frame is
//! checked here first; one over the limit is noted in [`Refusals`] under the stream's id and its request is not handed
//! on (h3 sees a stand-in request, [`REFUSED_SECTION`], or the end of the stream after its DATA), for `http3.rs` to
//! end the stream and close the connection as Netty does.
//!
//! The raw pseudo-headers of a CONNECT-UDP request. `Http3ConnectUdpHandler` reads Netty's `Http3Headers` as sent: it
//! compares `:protocol` with `connect-udp` case-insensitively and splits `:authority` itself (`parseAuthority`). The
//! `h3` crate parses `:protocol` into `h3::ext::Protocol`, which knows only lower-case `connect-udp`, and `:authority`
//! into `http::uri::Authority`, and resets the stream with `H3_MESSAGE_ERROR` on anything else. So in an extended
//! CONNECT whose `:protocol` is `connect-udp` in any case, the protocol is lower-cased, and an `:authority` h3 would
//! reject is swapped for [`PLACEHOLDER_AUTHORITY`] while the raw value waits in [`RawAuthorities`] under the stream's
//! id for `connect_udp`.
//!
//! What Netty hands on and h3 would not. Netty reads `:protocol` for CONNECT-UDP alone, so any other is taken out of
//! the section. It accepts `host` fields that agree with each other and with `:authority`, case aside, and hands all of
//! them on, where h3 takes one, spelled as `:authority` is; and it takes a field section of any length up to
//! `maxHeaderSize`, where h3 closes the connection for one over 1 MiB. Such fields are taken out of the section before
//! h3 reads it and wait in [`Asides`] under the stream's id, for `http3.rs` to put back into the request.
//!
//! Netty's codec ends a request it refuses with a FIN, h3 with a reset, so a pseudo-header or `host` field Netty
//! refuses is reported here, h3 handed a request `http3.rs` never serves.
//!
//! Frames of unknown types, on request streams and the control stream, are dropped here: Netty skips any number of
//! them, where h3 closes the connection with `H3_EXCESSIVE_LOAD` past 4096 or 16 MiB a second.
//!
//! A field section that refers to a QPACK dynamic table passes untouched.

use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use std::task::{Context, Poll, ready};

use bytes::{Buf, Bytes, BytesMut};
use h3::quic::{self, ConnectionErrorIncoming, StreamErrorIncoming, StreamId};

use crate::write_stall::{Http3Bidi, Http3Send, Http3Stalls};

/// Raw `:authority` values swapped out of CONNECT-UDP requests, by QUIC stream id.
pub(super) type RawAuthorities = Arc<Mutex<HashMap<u64, String>>>;

/// The fields taken out of a request's header section, by QUIC stream id.
pub(super) type Asides = Arc<Mutex<HashMap<u64, Aside>>>;

/// What [`adapt`] took out of a header section, for the request h3 resolves.
#[derive(Debug, Default, PartialEq)]
pub(super) struct Aside {
    /// Fields to append to the request's, in the order they were sent.
    pub(super) fields: Vec<FieldLine>,
    /// No `:authority` was sent: the authority h3 gives the request is its first `host` field, which is among the
    /// request's fields already.
    pub(super) host_only: bool,
    /// The `Http3HeadersValidationException` Netty refuses the section with: nothing is served.
    pub(super) refused: Option<String>,
}

/// Field sections refused for their size, by QUIC stream id.
pub(super) type Refusals = Arc<Mutex<HashMap<u64, Refusal>>>;

/// A request's header or trailer section over `maxHeaderSize`.
#[derive(Debug, Clone, PartialEq)]
pub(super) struct Refusal {
    /// A section after the request's headers: its trailers.
    pub(super) trailers: bool,
    /// Netty's message, the reason the connection is closed with.
    pub(super) reason: String,
}

/// What h3 sees in place of an `:authority` it would reject.
const PLACEHOLDER_AUTHORITY: &str = "raw-authority.invalid:1";

/// What h3 sees in place of a refused header section: `GET https://refused.invalid/` (static-table lines, then
/// `:authority` by name reference), which h3 resolves as a request and `http3.rs` never serves.
const REFUSED_SECTION: &[u8] = b"\x00\x00\xd1\xd7\xc1\x50\x0frefused.invalid";

/// The HEADERS frame type.
const HEADERS: u64 = 0x01;

/// The type of a control stream (RFC 9114 section 6.2.1).
const CONTROL_STREAM: u64 = 0x00;

/// The longest HEADERS frame h3 takes (`MAX_ENCODED_FIELD_FRAME`).
const H3_MAX_FIELD_FRAME: u64 = 1024 * 1024;

/// Reads of dropped frames in one poll before the task yields.
const READS_PER_POLL: u32 = 32;

/// The pseudo-headers of a request.
const PSEUDO_HEADERS: [&[u8]; 5] = [b":method", b":scheme", b":authority", b":path", b":protocol"];

/// What `Http3HeadersSink` refuses a section for, among what h3 would end differently or serve: a pseudo-header after
/// a regular field, repeated or unknown, `host` fields that differ, and an `:authority` that differs from them.
fn refusal(fields: &[(&[u8], &[u8])]) -> Option<String> {
    let (mut seen, mut regular, mut authority, mut host) = (0u8, false, None::<&[u8]>, None::<&[u8]>);
    for &(name, value) in fields {
        if name.first() == Some(&b':') {
            let name_text = String::from_utf8_lossy(name);
            if regular {
                return Some(format!("Pseudo-header field '{name_text}' found after regular header."));
            }
            let Some(bit) = PSEUDO_HEADERS.iter().position(|p| *p == name).map(|i| 1u8 << i) else {
                return Some("Not all mandatory pseudo-headers included.".into());
            };
            if seen & bit != 0 {
                return Some(format!("Pseudo-header field '{name_text}' exists already."));
            }
            seen |= bit;
            if name == b":authority" {
                authority = Some(value);
            }
        } else {
            regular = true;
            if name == b"host" {
                if host.is_some_and(|first| !first.eq_ignore_ascii_case(value)) {
                    return Some("Conflicting 'host' header fields.".into());
                }
                host = Some(value);
            }
        }
    }
    match (authority, host) {
        (Some(authority), Some(host)) if !authority.eq_ignore_ascii_case(host) => Some("Conflicting ':authority' pseudo-header and 'host' header field.".into()),
        _ => None,
    }
}

/// A frame type h3 has no reading for (RFC 9114 section 7.2), the reserved HTTP/2 types and WebTransport's aside.
fn unknown_frame(kind: u64) -> bool {
    !matches!(kind, 0x0..=0x9 | 0xd | 0x41)
}

/// What every request stream of a connection checks its field sections against, and where it notes what it finds.
#[derive(Clone)]
pub(super) struct Sections {
    /// `maxHeaderSize`.
    pub(super) limit: u64,
    /// `None` with CONNECT-UDP disabled: nothing is rewritten.
    pub(super) raw: Option<RawAuthorities>,
    pub(super) refusals: Refusals,
    pub(super) asides: Asides,
}

/// `h3_quinn::Connection` whose client-opened streams pass through [`Peeked`], their send sides watched for write stalls
/// (`write_stall::Http3Bidi`).
pub(super) struct Connection {
    inner: h3_quinn::Connection,
    sections: Sections,
    state: Arc<crate::state::State>,
    stalls: Http3Stalls,
}

impl Connection {
    pub(super) fn new(connection: quinn::Connection, sections: Sections, state: Arc<crate::state::State>) -> Self {
        // `Http3StreamWriteStallHandler` reads the grants from `peerTransportParameters()`
        let grants = super::peer_grants::of(&connection);
        let holder_bytes = grants.map_or(0, |g| crate::write_stall::http3_holder_bytes(g.initial_max_data, g.initial_max_stream_data_bidi_local));
        Connection { inner: h3_quinn::Connection::new(connection), sections, state, stalls: Http3Stalls::new(holder_bytes) }
    }
}

impl quic::Connection<Bytes> for Connection {
    type RecvStream = Peeked<h3_quinn::RecvStream>;
    type OpenStreams = Opener;

    fn poll_accept_recv(&mut self, cx: &mut Context<'_>) -> Poll<Result<Self::RecvStream, ConnectionErrorIncoming>> {
        let stream = ready!(quic::Connection::<Bytes>::poll_accept_recv(&mut self.inner, cx))?;
        let frames = Frames::new(self.sections.clone(), quic::RecvStream::recv_id(&stream), Role::UniUnread);
        Poll::Ready(Ok(Peeked { inner: stream, frames: Some(frames) }))
    }

    fn poll_accept_bidi(&mut self, cx: &mut Context<'_>) -> Poll<Result<Self::BidiStream, ConnectionErrorIncoming>> {
        let stream = ready!(quic::Connection::<Bytes>::poll_accept_bidi(&mut self.inner, cx))?;
        let frames = Frames::new(self.sections.clone(), quic::RecvStream::recv_id(&stream), Role::Request);
        let (state, stalls) = (&self.state, &self.stalls);
        Poll::Ready(Ok(Peeked { inner: Http3Bidi::new(stream, |id| stalls.stream(state, id)), frames: Some(frames) }))
    }

    fn opener(&self) -> Self::OpenStreams {
        Opener(quic::Connection::<Bytes>::opener(&self.inner))
    }
}

impl quic::OpenStreams<Bytes> for Connection {
    type BidiStream = Peeked<Http3Bidi>;
    type SendStream = h3_quinn::SendStream<Bytes>;

    fn poll_open_bidi(&mut self, cx: &mut Context<'_>) -> Poll<Result<Self::BidiStream, StreamErrorIncoming>> {
        let stream = ready!(quic::OpenStreams::<Bytes>::poll_open_bidi(&mut self.inner, cx))?;
        Poll::Ready(Ok(Peeked { inner: Http3Bidi::new(stream, |_| None), frames: None }))
    }

    fn poll_open_send(&mut self, cx: &mut Context<'_>) -> Poll<Result<Self::SendStream, StreamErrorIncoming>> {
        quic::OpenStreams::<Bytes>::poll_open_send(&mut self.inner, cx)
    }

    fn close(&mut self, code: h3::error::Code, reason: &[u8]) {
        quic::OpenStreams::<Bytes>::close(&mut self.inner, code, reason)
    }
}

/// The connection's stream opener; streams it opens are never read here.
pub(super) struct Opener(h3_quinn::OpenStreams);

impl quic::OpenStreams<Bytes> for Opener {
    type BidiStream = Peeked<Http3Bidi>;
    type SendStream = h3_quinn::SendStream<Bytes>;

    fn poll_open_bidi(&mut self, cx: &mut Context<'_>) -> Poll<Result<Self::BidiStream, StreamErrorIncoming>> {
        let stream = ready!(quic::OpenStreams::<Bytes>::poll_open_bidi(&mut self.0, cx))?;
        Poll::Ready(Ok(Peeked { inner: Http3Bidi::new(stream, |_| None), frames: None }))
    }

    fn poll_open_send(&mut self, cx: &mut Context<'_>) -> Poll<Result<Self::SendStream, StreamErrorIncoming>> {
        quic::OpenStreams::<Bytes>::poll_open_send(&mut self.0, cx)
    }

    fn close(&mut self, code: h3::error::Code, reason: &[u8]) {
        quic::OpenStreams::<Bytes>::close(&mut self.0, code, reason)
    }
}

/// A stream whose frames are read here before h3 sees them; `frames` is `None` on a stream the server opened.
pub(super) struct Peeked<S> {
    inner: S,
    frames: Option<Frames>,
}

/// What a stream the client opened is, as its frames are read.
#[derive(Clone, Copy, PartialEq)]
enum Role {
    Request,
    /// A unidirectional stream whose type has not arrived yet.
    UniUnread,
    Control,
}

/// A client's stream's frames as they pass: a request's HEADERS frames are collected whole and checked (the first maybe
/// rewritten), frames of unknown types are dropped, any other frame passes through as it arrives.
struct Frames {
    sections: Sections,
    role: Role,
    /// What is left of the unknown frame being dropped (its header included).
    skip: u64,
    /// [`Sections::asides`] holds an entry of this stream, which goes with the stream.
    aside: bool,
    /// The stream's id, read once: h3-quinn's stream has none to give while a read is in progress.
    id: StreamId,
    /// Bytes read from the stream and not yet handed on.
    buf: BytesMut,
    /// What is left of the frame passing through (its header included).
    pass: u64,
    /// The request's header section has been handed on: a later HEADERS frame is its trailers.
    headers_seen: bool,
    /// The stream has ended.
    ended: bool,
    /// A section was refused: nothing more is handed on.
    refused: bool,
}

impl Frames {
    fn new(sections: Sections, id: StreamId, role: Role) -> Self {
        Frames { sections, role, skip: 0, aside: false, id, buf: BytesMut::new(), pass: 0, headers_seen: false, ended: false, refused: false }
    }

    /// The next bytes to hand h3 (`None`: the end of the stream), or `Err` when more must be read first.
    fn next(&mut self) -> Result<Option<Bytes>, ()> {
        let id = self.id;
        loop {
            if self.refused {
                return Ok(None);
            }
            if self.skip > 0 && !self.buf.is_empty() {
                let n = self.buf.len().min(usize::try_from(self.skip).unwrap_or(usize::MAX));
                self.skip -= n as u64;
                self.buf.advance(n);
                continue;
            }
            if self.pass > 0 && !self.buf.is_empty() {
                let n = self.buf.len().min(usize::try_from(self.pass).unwrap_or(usize::MAX));
                self.pass -= n as u64;
                return Ok(Some(self.buf.split_to(n).freeze()));
            }
            if self.buf.is_empty() {
                return if self.ended { Ok(None) } else { Err(()) };
            }
            if self.role == Role::UniUnread {
                let Some((kind, at)) = varint(&self.buf, 0) else {
                    return if self.ended { Ok(Some(self.buf.split().freeze())) } else { Err(()) };
                };
                // any other stream (QPACK's, unknown ones) is not made of frames: it passes whole
                (self.role, self.pass) = if kind == CONTROL_STREAM { (Role::Control, at as u64) } else { (Role::Control, u64::MAX) };
                continue;
            }
            let header = varint(&self.buf, 0).and_then(|(kind, at)| varint(&self.buf, at).map(|(length, at)| (kind, length, at)));
            let Some((kind, length, at)) = header else {
                // a frame header cut short by the stream's end is h3's to refuse
                return if self.ended { Ok(Some(self.buf.split().freeze())) } else { Err(()) };
            };
            // Netty refuses a longer one with `H3_EXCESSIVE_LOAD`, as h3 does when it is left to it
            if unknown_frame(kind) && length <= i32::MAX as u64 {
                self.skip = at as u64 + length;
                continue;
            }
            if kind != HEADERS || self.role != Role::Request {
                self.pass = at as u64 + length;
                continue;
            }
            let limit = self.sections.limit;
            if length > limit {
                // `Http3FrameCodec.enforceMaxPayloadLength`, before the frame is read
                return Ok(self.refuse(id, format!("Received an invalid frame len {length} for frame of type 1.")));
            }
            let end = at + length as usize;
            if self.buf.len() < end {
                return if self.ended { Ok(Some(self.buf.split().freeze())) } else { Err(()) };
            }
            let frame = self.buf.split_to(end).freeze();
            let measure = measure(&frame[at..], limit);
            if measure.is_some_and(|m| m.size > limit) {
                // `Http3HeadersSink.finish`
                return Ok(self.refuse(id, format!("Header size exceeded max allowed size ({limit})")));
            }
            let first = !self.headers_seen;
            self.headers_seen = true;
            let long = length > H3_MAX_FIELD_FRAME;
            return Ok(Some(match measure {
                // trailers are not read; one h3 would refuse for its length goes on empty
                _ if !first => {
                    if long {
                        headers_frame(&[0, 0])
                    } else {
                        frame
                    }
                }
                Some(m) if m.host || m.protocol || m.misplaced || long => self.adapted(frame, at),
                _ => frame,
            }));
        }
    }

    /// A request's first HEADERS frame (its section starting at `at`) as h3 is to read it, what [`adapt`] took out of
    /// it noted for `http3.rs`.
    fn adapted(&mut self, frame: Bytes, at: usize) -> Bytes {
        let Some(adapted) = adapt(&frame[at..], self.sections.raw.is_some()) else { return frame };
        let id = self.id.into_inner();
        if let (Some(raw), Some(authority)) = (&self.sections.raw, adapted.authority) {
            raw.lock().unwrap().insert(id, authority);
        }
        if adapted.aside != Aside::default() {
            self.aside = true;
            self.sections.asides.lock().unwrap().insert(id, adapted.aside);
        }
        adapted.section.map_or(frame, |section| headers_frame(&section))
    }

    /// Notes the refusal, and what h3 is handed instead: a stand-in request for a header section, the stream's end
    /// for its trailers.
    fn refuse(&mut self, id: StreamId, reason: String) -> Option<Bytes> {
        self.refused = true;
        self.buf.clear();
        let trailers = self.headers_seen;
        self.sections.refusals.lock().unwrap().insert(id.into_inner(), Refusal { trailers, reason });
        if trailers {
            return None;
        }
        let mut out = BytesMut::new();
        put_varint(&mut out, HEADERS);
        put_varint(&mut out, REFUSED_SECTION.len() as u64);
        out.extend_from_slice(REFUSED_SECTION);
        Some(out.freeze())
    }
}

impl Drop for Frames {
    fn drop(&mut self) {
        // still there when h3 refused the request, which `http3.rs` then never sees
        if self.aside {
            self.sections.asides.lock().unwrap().remove(&self.id.into_inner());
        }
    }
}

impl<S: quic::RecvStream> quic::RecvStream for Peeked<S> {
    type Buf = Bytes;

    fn poll_data(&mut self, cx: &mut Context<'_>) -> Poll<Result<Option<Bytes>, StreamErrorIncoming>> {
        let Some(frames) = &mut self.frames else {
            let chunk = ready!(self.inner.poll_data(cx))?;
            return Poll::Ready(Ok(chunk.map(|mut c| c.copy_to_bytes(c.remaining()))));
        };
        let mut reads = 0;
        loop {
            if let Ok(out) = frames.next() {
                return Poll::Ready(Ok(out));
            }
            // nothing came of these reads: a flood of dropped frames must not keep the worker
            reads += 1;
            if reads > READS_PER_POLL {
                cx.waker().wake_by_ref();
                return Poll::Pending;
            }
            match ready!(self.inner.poll_data(cx))? {
                Some(mut chunk) => {
                    // the middle of a frame passing through goes on as it came
                    if frames.buf.is_empty() && chunk.remaining() as u64 <= frames.pass {
                        frames.pass -= chunk.remaining() as u64;
                        return Poll::Ready(Ok(Some(chunk.copy_to_bytes(chunk.remaining()))));
                    }
                    while chunk.has_remaining() {
                        let piece = chunk.chunk();
                        frames.buf.extend_from_slice(piece);
                        let n = piece.len();
                        chunk.advance(n);
                    }
                }
                None => frames.ended = true,
            }
        }
    }

    fn stop_sending(&mut self, error_code: u64) {
        self.inner.stop_sending(error_code)
    }

    fn recv_id(&self) -> StreamId {
        self.inner.recv_id()
    }
}

impl<S: quic::SendStream<Bytes>> quic::SendStream<Bytes> for Peeked<S> {
    fn poll_ready(&mut self, cx: &mut Context<'_>) -> Poll<Result<(), StreamErrorIncoming>> {
        self.inner.poll_ready(cx)
    }

    fn send_data<T: Into<h3::quic::WriteBuf<Bytes>>>(&mut self, data: T) -> Result<(), StreamErrorIncoming> {
        self.inner.send_data(data)
    }

    fn poll_finish(&mut self, cx: &mut Context<'_>) -> Poll<Result<(), StreamErrorIncoming>> {
        self.inner.poll_finish(cx)
    }

    fn reset(&mut self, reset_code: u64) {
        self.inner.reset(reset_code)
    }

    fn send_id(&self) -> StreamId {
        self.inner.send_id()
    }
}

impl<S: quic::SendStreamUnframed<Bytes>> quic::SendStreamUnframed<Bytes> for Peeked<S> {
    fn poll_send<D: Buf>(&mut self, cx: &mut Context<'_>, buf: &mut D) -> Poll<Result<usize, StreamErrorIncoming>> {
        self.inner.poll_send(cx, buf)
    }
}

impl quic::BidiStream<Bytes> for Peeked<Http3Bidi> {
    type SendStream = Http3Send<h3_quinn::SendStream<Bytes>>;
    type RecvStream = Peeked<h3_quinn::RecvStream>;

    fn split(self) -> (Self::SendStream, Self::RecvStream) {
        let (send, recv) = self.inner.split();
        (send, Peeked { inner: recv, frames: self.frames })
    }
}

/// A HEADERS frame around `section`.
fn headers_frame(section: &[u8]) -> Bytes {
    let mut out = BytesMut::new();
    put_varint(&mut out, HEADERS);
    put_varint(&mut out, section.len() as u64);
    out.extend_from_slice(section);
    out.freeze()
}

/// What a header section's fields ask of it.
#[derive(Clone, Copy)]
struct Measure {
    /// Its size as RFC 9114 section 4.2.2 counts it (`QpackHeaderField.sizeOf` summed), counted until it passes the
    /// limit.
    size: u64,
    /// It has a `host` field.
    host: bool,
    /// It has a `:protocol`.
    protocol: bool,
    /// It has a pseudo-header Netty may refuse where it is: repeated, after a regular field, or not a request's.
    misplaced: bool,
}

/// [`Measure`] of a field section; `None` for a section that refers to the dynamic table (never advertised, so h3's to
/// refuse) or is malformed.
fn measure(section: &[u8], limit: u64) -> Option<Measure> {
    let (required_insert_count, at) = integer(section, 0, 8)?;
    if required_insert_count != 0 {
        return None;
    }
    let (_delta_base, mut at) = integer(section, at, 7)?;
    let mut measure = Measure { size: 0, host: false, protocol: false, misplaced: false };
    let (mut seen, mut regular) = (0u8, false);
    while at < section.len() && measure.size <= limit {
        let (field, next) = field_line(section, at)?;
        let (name, value) = field?;
        measure.size += (name.len() + value.len()) as u64 + 32;
        measure.host |= name == b"host";
        measure.protocol |= name == b":protocol";
        if name.first() == Some(&b':') {
            let bit = PSEUDO_HEADERS.iter().position(|p| *p == name).map_or(0, |i| 1 << i);
            measure.misplaced |= regular || bit == 0 || seen & bit != 0;
            seen |= bit;
        } else {
            regular = true;
        }
        at = next;
    }
    Some(measure)
}

/// One field line of a field section: where it lies, and its name and value when this shim can tell them.
struct Line {
    span: std::ops::Range<usize>,
    field: Option<(Vec<u8>, Vec<u8>)>,
}

/// A header section as h3 is to read it (`None`: as sent), the raw `:authority` of a CONNECT-UDP request swapped out
/// of it, and what was taken out of it.
#[derive(Debug, Default)]
struct Adapted {
    section: Option<Vec<u8>>,
    authority: Option<String>,
    aside: Aside,
}

/// [`Adapted`] for a header section, CONNECT-UDP served or not; `None` for one to leave to h3 as it is, which cannot
/// be read here.
fn adapt(section: &[u8], connect_udp: bool) -> Option<Adapted> {
    let (start, lines) = lines(section)?;
    let fields: Vec<(&[u8], &[u8])> = lines.iter().map(|l| l.field.as_ref().map(|(n, v)| (n.as_slice(), v.as_slice()))).collect::<Option<_>>()?;
    if let Some(message) = refusal(&fields) {
        return Some(Adapted { section: Some(REFUSED_SECTION.to_vec()), authority: None, aside: Aside { refused: Some(message), ..Aside::default() } });
    }
    let regular = fields.iter().position(|(n, _)| n.first() != Some(&b':')).unwrap_or(fields.len());
    let find = |name: &[u8]| fields.iter().position(|(n, _)| *n == name);
    let mut out = Adapted::default();
    // lines left out of the section, and lines written anew
    let mut dropped = vec![false; fields.len()];
    let mut replaced = HashMap::new();

    let connect = find(b":method").is_some_and(|i| fields[i].1.eq_ignore_ascii_case(b"CONNECT"));
    let protocol = find(b":protocol");
    match protocol {
        Some(protocol) if connect_udp && connect && fields[protocol].1.eq_ignore_ascii_case(b"connect-udp") => {
            if fields[protocol].1 != b"connect-udp" {
                replaced.insert(protocol, (":protocol", "connect-udp"));
            }
            if let Some(authority) = find(b":authority") {
                let text = std::str::from_utf8(fields[authority].1).ok();
                if text.and_then(|t| t.parse::<http::uri::Authority>().ok()).is_none() {
                    out.authority = Some(String::from_utf8_lossy(fields[authority].1).into_owned());
                    replaced.insert(authority, (":authority", PLACEHOLDER_AUTHORITY));
                }
            }
        }
        Some(protocol) => dropped[protocol] = true,
        None => {}
    }

    let long = section.len() as u64 > H3_MAX_FIELD_FRAME;
    // a field h3 refuses stays, for it to refuse the request
    let taken = |n: &[u8], v: &[u8]| long && http::HeaderName::from_lowercase(n).is_ok() && http::HeaderValue::from_bytes(v).is_ok();
    let authority = find(b":authority").map(|i| fields[i].1);
    let first_host = find(b"host");
    out.aside.host_only = first_host.is_some() && authority.is_none();
    for (i, (name, value)) in fields.iter().enumerate().skip(regular) {
        let host = *name == b"host";
        // without `:authority`, h3 reads it from the first `host`, which stays
        if host && authority.is_none() && first_host == Some(i) {
            continue;
        }
        if host || taken(name, value) {
            dropped[i] = true;
            out.aside.fields.push((name.to_vec(), value.to_vec()));
        }
    }

    if !replaced.is_empty() || dropped.contains(&true) {
        let mut written = section[..start].to_vec();
        for (i, line) in lines.iter().enumerate() {
            match replaced.get(&i) {
                Some((name, value)) => literal(&mut written, name.as_bytes(), value.as_bytes()),
                None if dropped[i] => {}
                None => written.extend_from_slice(&section[line.span.clone()]),
            }
        }
        out.section = Some(written);
    }
    Some(out)
}

/// A field section's lines, and where the first one starts; `None` for one that refers to the dynamic table or is
/// malformed.
fn lines(section: &[u8]) -> Option<(usize, Vec<Line>)> {
    let (required_insert_count, at) = integer(section, 0, 8)?;
    if required_insert_count != 0 {
        return None;
    }
    let (_delta_base, mut at) = integer(section, at, 7)?;
    let start = at;
    let mut lines = Vec::new();
    while at < section.len() {
        let (field, next) = field_line(section, at)?;
        lines.push(Line { span: at..next, field });
        at = next;
    }
    Some((start, lines))
}

/// A field line's name and value.
pub(super) type FieldLine = (Vec<u8>, Vec<u8>);

/// One field line at `at` (RFC 9204 section 4.5): its name and value when it is static-table indexed or a literal
/// (`None` for an index past the static table), and where the next line starts. `None` for a reference to
/// the dynamic table or a malformed line.
fn field_line(section: &[u8], at: usize) -> Option<(Option<FieldLine>, usize)> {
    let first = *section.get(at)?;
    if first & 0x80 != 0 {
        // indexed field line; T must say static
        if first & 0x40 == 0 {
            return None;
        }
        let (index, next) = integer(section, at, 6)?;
        return Some((static_entry(index).map(|(n, v)| (n.to_vec(), v.to_vec())), next));
    }
    if first & 0xc0 == 0x40 {
        // literal field line with a name reference
        if first & 0x10 == 0 {
            return None;
        }
        let (index, next) = integer(section, at, 4)?;
        let (value, next) = string(section, next, 7)?;
        return Some((static_entry(index).map(|(n, _)| (n.to_vec(), value)), next));
    }
    if first & 0xe0 == 0x20 {
        // literal field line with a literal name
        let (name, next) = string(section, at, 3)?;
        let (value, next) = string(section, next, 7)?;
        return Some((Some((name, value)), next));
    }
    None
}

/// A static-table entry (RFC 9204 appendix A).
fn static_entry(index: u64) -> Option<(&'static [u8], &'static [u8])> {
    STATIC.get(usize::try_from(index).ok()?).map(|(n, v)| (n.as_bytes(), v.as_bytes()))
}

/// A string literal whose Huffman flag sits just above its `prefix`-bit length.
fn string(section: &[u8], at: usize, prefix: u8) -> Option<(Vec<u8>, usize)> {
    let huffman = section.get(at)? & (1 << prefix) != 0;
    let (length, at) = integer(section, at, prefix)?;
    let end = at.checked_add(usize::try_from(length).ok()?)?;
    let bytes = section.get(at..end)?;
    let value = if huffman { loona_hpack::huffman::HuffmanDecoder::new().decode(bytes).ok()? } else { bytes.to_vec() };
    Some((value, end))
}

/// A prefixed integer (RFC 7541 section 5.1) in the low `prefix` bits of the byte at `at`.
fn integer(buf: &[u8], at: usize, prefix: u8) -> Option<(u64, usize)> {
    let max = (1u64 << prefix) - 1;
    let mut value = u64::from(*buf.get(at)?) & max;
    let mut at = at + 1;
    if value < max {
        return Some((value, at));
    }
    let mut shift = 0;
    loop {
        let byte = *buf.get(at)?;
        at += 1;
        value = value.checked_add(u64::from(byte & 0x7f).checked_shl(shift)?)?;
        if byte & 0x80 == 0 {
            return Some((value, at));
        }
        shift += 7;
        if shift > 56 {
            return None;
        }
    }
}

fn put_integer(out: &mut Vec<u8>, flags: u8, prefix: u8, value: usize) {
    let max = (1usize << prefix) - 1;
    if value < max {
        out.push(flags | value as u8);
        return;
    }
    out.push(flags | max as u8);
    let mut rest = value - max;
    while rest >= 0x80 {
        out.push((rest as u8 & 0x7f) | 0x80);
        rest >>= 7;
    }
    out.push(rest as u8);
}

/// A literal field line with a literal name, neither Huffman-coded.
fn literal(out: &mut Vec<u8>, name: &[u8], value: &[u8]) {
    put_integer(out, 0x20, 3, name.len());
    out.extend_from_slice(name);
    put_integer(out, 0x00, 7, value.len());
    out.extend_from_slice(value);
}

/// A QUIC variable-length integer (RFC 9000 section 16).
fn varint(buf: &[u8], at: usize) -> Option<(u64, usize)> {
    let first = *buf.get(at)?;
    let size = 1usize << (first >> 6);
    let bytes = buf.get(at..at + size)?;
    let value = bytes[1..].iter().fold(u64::from(first & 0x3f), |v, b| (v << 8) | u64::from(*b));
    Some((value, at + size))
}

fn put_varint(out: &mut BytesMut, n: u64) {
    match n {
        0..0x40 => out.extend_from_slice(&[n as u8]),
        0x40..0x4000 => out.extend_from_slice(&((n as u16) | 0x4000).to_be_bytes()),
        0x4000..0x4000_0000 => out.extend_from_slice(&((n as u32) | 0x8000_0000).to_be_bytes()),
        _ => out.extend_from_slice(&(n | 0xc000_0000_0000_0000).to_be_bytes()),
    }
}

/// RFC 9204 Appendix A.
const STATIC: [(&str, &str); 99] = [
    (":authority", ""),
    (":path", "/"),
    ("age", "0"),
    ("content-disposition", ""),
    ("content-length", "0"),
    ("cookie", ""),
    ("date", ""),
    ("etag", ""),
    ("if-modified-since", ""),
    ("if-none-match", ""),
    ("last-modified", ""),
    ("link", ""),
    ("location", ""),
    ("referer", ""),
    ("set-cookie", ""),
    (":method", "CONNECT"),
    (":method", "DELETE"),
    (":method", "GET"),
    (":method", "HEAD"),
    (":method", "OPTIONS"),
    (":method", "POST"),
    (":method", "PUT"),
    (":scheme", "http"),
    (":scheme", "https"),
    (":status", "103"),
    (":status", "200"),
    (":status", "304"),
    (":status", "404"),
    (":status", "503"),
    ("accept", "*/*"),
    ("accept", "application/dns-message"),
    ("accept-encoding", "gzip, deflate, br"),
    ("accept-ranges", "bytes"),
    ("access-control-allow-headers", "cache-control"),
    ("access-control-allow-headers", "content-type"),
    ("access-control-allow-origin", "*"),
    ("cache-control", "max-age=0"),
    ("cache-control", "max-age=2592000"),
    ("cache-control", "max-age=604800"),
    ("cache-control", "no-cache"),
    ("cache-control", "no-store"),
    ("cache-control", "public, max-age=31536000"),
    ("content-encoding", "br"),
    ("content-encoding", "gzip"),
    ("content-type", "application/dns-message"),
    ("content-type", "application/javascript"),
    ("content-type", "application/json"),
    ("content-type", "application/x-www-form-urlencoded"),
    ("content-type", "image/gif"),
    ("content-type", "image/jpeg"),
    ("content-type", "image/png"),
    ("content-type", "text/css"),
    ("content-type", "text/html; charset=utf-8"),
    ("content-type", "text/plain"),
    ("content-type", "text/plain;charset=utf-8"),
    ("range", "bytes=0-"),
    ("strict-transport-security", "max-age=31536000"),
    ("strict-transport-security", "max-age=31536000; includesubdomains"),
    ("strict-transport-security", "max-age=31536000; includesubdomains; preload"),
    ("vary", "accept-encoding"),
    ("vary", "origin"),
    ("x-content-type-options", "nosniff"),
    ("x-xss-protection", "1; mode=block"),
    (":status", "100"),
    (":status", "204"),
    (":status", "206"),
    (":status", "302"),
    (":status", "400"),
    (":status", "403"),
    (":status", "421"),
    (":status", "425"),
    (":status", "500"),
    ("accept-language", ""),
    ("access-control-allow-credentials", "FALSE"),
    ("access-control-allow-credentials", "TRUE"),
    ("access-control-allow-headers", "*"),
    ("access-control-allow-methods", "get"),
    ("access-control-allow-methods", "get, post, options"),
    ("access-control-allow-methods", "options"),
    ("access-control-expose-headers", "content-length"),
    ("access-control-request-headers", "content-type"),
    ("access-control-request-method", "get"),
    ("access-control-request-method", "post"),
    ("alt-svc", "clear"),
    ("authorization", ""),
    ("content-security-policy", "script-src 'none'; object-src 'none'; base-uri 'none'"),
    ("early-data", "1"),
    ("expect-ct", ""),
    ("forwarded", ""),
    ("if-range", ""),
    ("origin", ""),
    ("purpose", "prefetch"),
    ("server", ""),
    ("timing-allow-origin", "*"),
    ("upgrade-insecure-requests", "1"),
    ("user-agent", ""),
    ("x-forwarded-for", ""),
    ("x-frame-options", "deny"),
    ("x-frame-options", "sameorigin"),
];

#[cfg(test)]
mod tests {
    use super::*;

    fn section(fields: &[(&str, &str)]) -> Vec<u8> {
        let mut out = vec![0, 0];
        for (name, value) in fields {
            literal(&mut out, name.as_bytes(), value.as_bytes());
        }
        out
    }

    fn fields(section: &[u8]) -> Vec<(String, String)> {
        let (_, at) = integer(section, 0, 8).unwrap();
        let (_, mut at) = integer(section, at, 7).unwrap();
        let mut out = Vec::new();
        while at < section.len() {
            let (field, next) = field_line(section, at).unwrap();
            let (n, v) = field.unwrap();
            out.push((String::from_utf8(n).unwrap(), String::from_utf8(v).unwrap()));
            at = next;
        }
        out
    }

    #[test]
    fn upper_case_protocol_is_lower_cased() {
        let s = section(&[(":method", "CONNECT"), (":scheme", "https"), (":authority", "h:53"), (":path", "/"), (":protocol", "CONNECT-UDP")]);
        let Adapted { section: Some(out), authority: raw, .. } = adapt(&s, true).unwrap() else { panic!() };
        assert_eq!(raw, None);
        assert_eq!(fields(&out)[4], (":protocol".into(), "connect-udp".into()));
        assert_eq!(fields(&out)[2], (":authority".into(), "h:53".into()));
    }

    #[test]
    fn an_authority_h3_rejects_is_swapped() {
        for authority in ["bad host:53", "host:80:90", "::1:53", ""] {
            let s = section(&[(":method", "CONNECT"), (":authority", authority), (":protocol", "connect-udp")]);
            let Adapted { section: Some(out), authority: raw, .. } = adapt(&s, true).unwrap() else { panic!() };
            assert_eq!(raw.as_deref(), Some(authority));
            assert_eq!(fields(&out)[1], (":authority".into(), PLACEHOLDER_AUTHORITY.into()));
        }
    }

    #[test]
    fn other_requests_pass_untouched() {
        let untouched = |fields: &[(&str, &str)]| {
            let adapted = adapt(&section(fields), true).unwrap();
            adapted.section.is_none() && adapted.authority.is_none() && adapted.aside == Aside::default()
        };
        assert!(untouched(&[(":method", "CONNECT"), (":authority", "h:53"), (":protocol", "connect-udp")]));
        assert!(untouched(&[(":method", "GET"), (":authority", "a b"), ("x", "y")]));
        // a static-table `:method CONNECT` and a Huffman-coded `:protocol` value (`connect-udp` upper-cased)
        let mut s = vec![0, 0, 0xc0 | 15];
        // `CONNECT-UDP` Huffman-coded (RFC 7541 appendix B)
        let encoded = [0xbd, 0xab, 0x4e, 0x9c, 0x17, 0xb7, 0xad, 0xc2, 0xfe, 0xbf];
        literal_name_huffman_value(&mut s, b":protocol", &encoded);
        let out = adapt(&s, true).unwrap().section.unwrap();
        assert_eq!(fields(&out), vec![(":method".into(), "CONNECT".into()), (":protocol".into(), "connect-udp".into())]);
    }

    #[test]
    fn a_protocol_netty_does_not_read_is_taken_out() {
        for (method, connect_udp) in [("CONNECT", false), ("GET", true)] {
            let s = section(&[(":method", method), (":protocol", "connect-udp")]);
            assert_eq!(fields(&adapt(&s, connect_udp).unwrap().section.unwrap()), [(":method".into(), method.into())]);
        }
    }

    #[test]
    fn host_fields_that_agree_are_taken_out() {
        let host = |v: &str| (b"host".to_vec(), v.as_bytes().to_vec());
        let s = section(&[(":authority", "a.test"), ("host", "A.test"), ("x", "y"), ("host", "a.test")]);
        let adapted = adapt(&s, false).unwrap();
        assert_eq!(adapted.aside, Aside { fields: vec![host("A.test"), host("a.test")], ..Aside::default() });
        assert_eq!(fields(&adapted.section.unwrap()), [(":authority".into(), "a.test".into()), ("x".into(), "y".into())]);
        // without `:authority` the first stays
        let s = section(&[(":method", "GET"), ("host", "a.test"), ("host", "A.test")]);
        let adapted = adapt(&s, false).unwrap();
        assert_eq!(adapted.aside, Aside { fields: vec![host("A.test")], host_only: true, refused: None });
        assert_eq!(fields(&adapted.section.unwrap()), [(":method".into(), "GET".into()), ("host".into(), "a.test".into())]);
    }

    #[test]
    fn what_netty_refuses_is_handed_to_h3_as_a_request_never_served() {
        for (fields, message) in [
            (&[(":authority", "a.test"), ("host", "b.test")][..], "Conflicting ':authority' pseudo-header and 'host' header field."),
            (&[("host", "a.test"), ("host", "b.test")], "Conflicting 'host' header fields."),
            (&[(":method", "GET"), (":method", "GET")], "Pseudo-header field ':method' exists already."),
            (&[("x", "1"), (":path", "/")], "Pseudo-header field ':path' found after regular header."),
            (&[(":status", "200")], "Not all mandatory pseudo-headers included."),
        ] {
            let adapted = adapt(&section(fields), false).unwrap();
            assert_eq!(adapted.section.as_deref(), Some(REFUSED_SECTION));
            assert_eq!(adapted.aside.refused.as_deref(), Some(message));
        }
    }

    #[test]
    fn a_section_too_long_for_h3_keeps_its_pseudo_headers() {
        let big = "a".repeat(H3_MAX_FIELD_FRAME as usize);
        let s = section(&[(":method", "GET"), ("x-big", &big)]);
        let adapted = adapt(&s, false).unwrap();
        assert_eq!(fields(&adapted.section.unwrap()), [(":method".into(), "GET".into())]);
        assert_eq!(adapted.aside.fields.len(), 1);
        // a name h3 refuses stays for it to refuse
        let adapted = adapt(&section(&[(":method", "GET"), ("X-Bad", "1"), ("x-big", &big)]), false).unwrap();
        assert_eq!(fields(&adapted.section.unwrap()), [(":method".into(), "GET".into()), ("X-Bad".into(), "1".into())]);
    }

    fn literal_name_huffman_value(out: &mut Vec<u8>, name: &[u8], encoded: &[u8]) {
        put_integer(out, 0x20, 3, name.len());
        out.extend_from_slice(name);
        put_integer(out, 0x80, 7, encoded.len());
        out.extend_from_slice(encoded);
    }
}
