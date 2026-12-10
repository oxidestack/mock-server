//! The dashboard's push channel (`org.mockserver.dashboard`): `GET /_mockserver_ui_websocket` upgrades to a
//! WebSocket that pushes one JSON frame (`logMessages`, `activeExpectations`, `recordedRequests`,
//! `proxiedRequests`) whenever the event log or the expectations change, and answers a client's request matcher
//! (a text frame) with the same frame filtered by it, or `{"error": …}`.
//!
//! The model half (this file's first part) mirrors upstream's classes so the Java tests port one to one:
//! [`DashEntry`] is `DashboardLogEntryDTO`, [`entry_value`] / [`group_value`] are its two serializers,
//! [`DescriptionProcessor`] is `DescriptionProcessor` with its three `Description` kinds, and [`build_frame`] is
//! `DashboardWebSocketHandler.sendUpdate`. The live half reads the event log and the store (`frame_for`) and runs the
//! connection (`serve`).

use std::cell::Cell;
use std::rc::Rc;
use std::sync::Arc;
use std::time::Duration;

use futures_util::{SinkExt, StreamExt};
use serde_json::{Map, Value, json};
use tokio::io::{AsyncRead, AsyncWrite, AsyncWriteExt};
use tokio_tungstenite::WebSocketStream;
use tokio_tungstenite::tungstenite::Message;
use tokio_tungstenite::tungstenite::handshake::derive_accept_key;
use tokio_tungstenite::tungstenite::protocol::Role;

use crate::request::HttpRequest;
use crate::state::State;

pub const PATH: &str = "/_mockserver_ui_websocket";

/// `UI_UPDATE_ITEM_LIMIT`: how many items each panel of a frame carries.
const ITEM_LIMIT: usize = 100;

/// `Description.MAX_LENGTH`
const MAX_DESCRIPTION_LENGTH: usize = 115;

// ---------------------------------------------------------------------------------------------------------------
// Java text helpers
// ---------------------------------------------------------------------------------------------------------------

/// `String.split(regex)` for a literal separator: trailing empty parts are dropped, and a string with no match
/// stays whole.
fn java_split(text: &str, separator: &str) -> Vec<String> {
    let mut parts: Vec<String> = text.split(separator).map(str::to_string).collect();
    if parts.len() == 1 {
        return parts;
    }
    while parts.last().is_some_and(String::is_empty) {
        parts.pop();
    }
    parts
}

/// `StringUtils.abbreviate(text, width)`.
fn abbreviate(text: &str, width: usize) -> String {
    let chars: Vec<char> = text.chars().collect();
    if chars.len() <= width {
        return text.to_string();
    }
    let keep = width.saturating_sub(3);
    format!("{}...", chars[..keep].iter().collect::<String>())
}

/// `StringUtils.repeat(" ", count)`: nothing for a count of zero or less.
fn spaces(count: isize) -> String {
    " ".repeat(count.max(0) as usize)
}

fn length(text: &str) -> usize {
    text.chars().count()
}

// ---------------------------------------------------------------------------------------------------------------
// Descriptions
// ---------------------------------------------------------------------------------------------------------------

/// `DescriptionProcessor`: remembers the longest description of each kind so every one is padded to line up with
/// the rest, whenever it is rendered (which is after all of them were created).
#[derive(Default)]
pub struct DescriptionProcessor {
    max_http_request: Cell<usize>,
    max_open_api: Cell<usize>,
    max_open_api_object: Cell<usize>,
    max_log_event: Cell<usize>,
}

/// What a description describes.
pub enum Described<'a> {
    /// A request definition as JSON (an `HttpRequest` or an `OpenAPIDefinition`).
    Definition(&'a Value),
    Log(&'a DashEntry),
}

/// `Description`: rendered by [`Description::to_value`] once the processor has seen every description.
pub enum Description {
    /// `RequestDefinitionDescription`: `first`, padding, `second`.
    Request { first: String, second: String, length: usize, open_api: bool, processor: Rc<DescriptionProcessor> },
    /// `RequestDefinitionObjectDescription`: an inline OpenAPI document and its operation.
    Object { first: String, object: Value, second: String, processor: Rc<DescriptionProcessor> },
    /// `LogMessageDescription`: the entry's time and type.
    Log { first: String, second: String, length: usize, processor: Rc<DescriptionProcessor> },
    /// `ReceivedRequestDescription`: a received request with no method or path (a DNS query or a binary message),
    /// its kind and a summary, which the dashboard lays out as an HTTP request's method and path (upstream #102).
    Received { kind: &'static str, summary: String },
}

impl Description {
    fn request(first: String, second: String, processor: &Rc<DescriptionProcessor>, open_api: bool) -> Description {
        let total = length(&first) + length(&second);
        let (shown_first, shown_second) = if total > MAX_DESCRIPTION_LENGTH {
            if length(&second) > length(&first) {
                let width = MAX_DESCRIPTION_LENGTH - length(&first);
                (first.clone(), abbreviate(&second, width))
            } else {
                let width = MAX_DESCRIPTION_LENGTH - length(&second);
                (abbreviate(&first, width), second.clone())
            }
        } else {
            (first.clone(), second.clone())
        };
        Description::Request { first: shown_first, second: shown_second, length: total, open_api, processor: processor.clone() }
    }

    /// `Description.length()`.
    pub fn length(&self) -> usize {
        match self {
            Description::Request { length, .. } | Description::Log { length, .. } => length + 1,
            Description::Object { first, second, .. } => self::length(first) + 8 + self::length(second) + 1,
            Description::Received { kind, summary } => self::length(kind) + self::length(summary) + 1,
        }
    }

    /// `Description.toObject()`: a string, or an object for an inline OpenAPI document.
    pub fn to_value(&self) -> Value {
        match self {
            Description::Request { first, second, length, open_api, processor } => {
                let max = if *open_api { processor.max_open_api.get() } else { processor.max_http_request.get() };
                Value::String(format!("{first}{}{second}", spaces(max as isize - *length as isize + 1)))
            }
            Description::Object { first, object, second, processor } => {
                let pad = spaces(processor.max_open_api_object.get() as isize - self.length() as isize + 1);
                json!({"json": true, "object": object, "first": first, "second": format!("{pad}{second}")})
            }
            Description::Log { first, second, length, processor } => {
                let pad = spaces(processor.max_log_event.get() as isize - *length as isize + 1);
                Value::String(format!("{first} {second}{pad} "))
            }
            Description::Received { kind, summary } => json!({"json": false, "first": kind, "second": summary}),
        }
    }
}

/// `NottableString.getValue()` of a JSON string or `{"not": …, "value": …}` field.
fn nottable_value(v: Option<&Value>) -> String {
    match v {
        Some(Value::String(s)) => s.strip_prefix('!').unwrap_or(s).to_string(),
        Some(Value::Object(o)) => o.get("value").and_then(Value::as_str).unwrap_or_default().to_string(),
        _ => String::new(),
    }
}

impl DescriptionProcessor {
    pub fn new() -> Rc<DescriptionProcessor> {
        Rc::new(DescriptionProcessor::default())
    }

    pub fn max_http_request_length(&self) -> usize {
        self.max_http_request.get()
    }

    pub fn max_open_api_length(&self) -> usize {
        self.max_open_api.get()
    }

    pub fn max_open_api_object_length(&self) -> usize {
        self.max_open_api_object.get()
    }

    pub fn max_log_event_length(&self) -> usize {
        self.max_log_event.get()
    }

    /// `description(object)`.
    pub fn description(self: &Rc<Self>, object: Described<'_>) -> Option<Description> {
        self.description_with_id(object, None)
    }

    /// `description(object, id)` of an OpenAPI definition naming `spec`: its file name when `spec` is a URL, else the
    /// spec's model as `model` gives it (`None`: the spec does not load).
    fn spec_description(self: &Rc<Self>, definition: &Value, id: Option<&str>, spec: &str, model: impl FnOnce(&str) -> Option<Value>) -> Option<Description> {
        let id_message = id.filter(|i| !i.trim().is_empty()).map(|i| format!("{i}: ")).unwrap_or_default();
        let operation_id = definition.get("operationId").and_then(Value::as_str).filter(|o| !o.trim().is_empty()).unwrap_or_default();
        let spec = spec.trim();
        if crate::openapi::is_spec_url(spec) {
            let name = spec.rsplit_once('/').map(|(_, n)| n).unwrap_or("");
            let description = Description::request(format!("{id_message}{name}"), operation_id.to_string(), self, true);
            self.max_open_api.set(self.max_open_api.get().max(description.length()));
            Some(description)
        } else {
            let object = model(spec)?;
            let description = Description::Object { first: format!("{id_message}spec "), object, second: operation_id.to_string(), processor: self.clone() };
            self.max_open_api_object.set(self.max_open_api_object.get().max(description.length()));
            Some(description)
        }
    }

    /// `description(object, id)`: `None` for anything that is neither a request, an OpenAPI definition nor a log
    /// entry.
    pub fn description_with_id(self: &Rc<Self>, object: Described<'_>, id: Option<&str>) -> Option<Description> {
        let id_message = id.filter(|i| !i.trim().is_empty()).map(|i| format!("{i}: ")).unwrap_or_default();
        match object {
            Described::Definition(definition) if definition.get("specUrlOrPayload").is_some() => {
                let spec = crate::shared_spec::resolved_text(&definition["specUrlOrPayload"]).unwrap_or_default();
                self.spec_description(definition, id, &spec, |spec| {
                    #[cfg(test)]
                    crate::shared_spec::TREES.with(|t| t.set(t.get() + 1));
                    Some(sort_model(crate::openapi::load(spec).ok()?, None))
                })
            }
            Described::Definition(definition) if is_plain_request(definition) => {
                let method = nottable_value(definition.get("method"));
                let path = nottable_value(definition.get("path"));
                let description = Description::request(format!("{id_message}{method}"), path, self, false);
                self.max_http_request.set(self.max_http_request.get().max(description.length()));
                Some(description)
            }
            Described::Definition(_) => None,
            Described::Log(entry) => {
                let timestamp = entry.timestamp.as_deref().unwrap_or_default();
                // `StringUtils.substringAfter(timestamp, "-")`: nothing when there is no dash.
                let after = timestamp.split_once('-').map(|(_, rest)| rest).unwrap_or("");
                let first = format!("{id_message}{after}");
                let second = entry.kind.clone().unwrap_or_default();
                let total = length(&first) + length(&second);
                let description = Description::Log { first, second, length: total, processor: self.clone() };
                self.max_log_event.set(self.max_log_event.get().max(description.length()));
                Some(description)
            }
        }
    }
}

/// `DescriptionProcessor.BINARY_PREVIEW_BYTES`
const BINARY_PREVIEW_BYTES: usize = 16;

impl DescriptionProcessor {
    /// `receivedRequestDescription(request, binaryLength)`: as [`DescriptionProcessor::description`], also describing
    /// a DNS query by its name and record type, and a binary message by its length and first bytes in hex, or `bytes
    /// redacted` under `redactSecretsInLog` (the message itself is masked then). Neither widens the HTTP padding.
    pub fn received_request_description(self: &Rc<Self>, request: &Value, binary_length: Option<usize>, redact_secrets_in_log: bool) -> Option<Description> {
        if crate::canonical::is_dns_request(request) {
            let name = request.get("dnsName").and_then(Value::as_str).unwrap_or_default();
            let summary = match request.get("dnsType").and_then(Value::as_str) {
                Some(kind) => format!("{name} {kind}"),
                None => name.to_string(),
            };
            return Some(Description::received("DNS", &summary));
        }
        if crate::canonical::is_binary_request(request) {
            let summary = if redact_secrets_in_log {
                "bytes redacted".to_string()
            } else {
                use base64::Engine;
                let text = request.get("binaryData").and_then(Value::as_str).unwrap_or_default();
                let bytes = base64::engine::general_purpose::STANDARD.decode(text).unwrap_or_default();
                // the length received (`binaryLength`), not the length the cut shows
                let length = binary_length.unwrap_or(bytes.len());
                let shown = length.min(BINARY_PREVIEW_BYTES);
                if shown == 0 {
                    format!("{length} bytes")
                } else {
                    let hex: String = bytes[..shown].iter().map(|b| format!("{b:02x}")).collect();
                    format!("{length} bytes {hex}{}", if length > shown { "..." } else { "" })
                }
            };
            return Some(Description::received("BINARY", &summary));
        }
        self.description(Described::Definition(request))
    }
}

impl Description {
    fn received(kind: &'static str, summary: &str) -> Description {
        Description::Received { kind, summary: abbreviate(summary, MAX_DESCRIPTION_LENGTH) }
    }
}

/// The OpenAPI model as MockServer's own mapper writes it (`SORT_PROPERTIES_ALPHABETICALLY`): every bean's properties
/// in alphabetical order, while the entries of a map (paths, responses, media types, schema properties, …) keep the
/// order they were read in.
fn sort_model(value: Value, parent: Option<&str>) -> Value {
    // Properties of the swagger model whose value is a map, not a bean.
    const MAPS: &[&str] = &[
        "paths", "callbacks", "responses", "content", "schemas", "properties", "headers", "examples", "links", "requestBodies",
        "securitySchemes", "pathItems", "variables", "encoding", "mapping", "scopes", "parameters_map",
    ];
    match value {
        Value::Object(map) => {
            let is_map = parent.is_some_and(|p| MAPS.contains(&p));
            let media_type = parent == Some("<media type>");
            let mut entries: Vec<(String, Value)> = map.into_iter().collect();
            if media_type && !entries.iter().any(|(k, _)| k == "exampleSetFlag") {
                // `MediaType.getExampleSetFlag` is a public getter, so MockServer's mapper writes it.
                entries.push(("exampleSetFlag".into(), Value::Bool(false)));
            }
            if !is_map {
                entries.sort_by(|a, b| a.0.cmp(&b.0));
            }
            // The children of a map are beans again; a bean's children are looked up by their own property name.
            let entries = entries.into_iter().map(|(k, v)| {
                // Enums are written by name (`SIMPLE`), not by their `@JsonValue`.
                if k == "style" && let Value::String(style) = &v {
                    return (k, Value::String(style.to_ascii_uppercase()));
                }
                let child = if is_map { (parent == Some("content")).then_some("<media type>") } else { Some(k.as_str()) };
                let v = sort_model(v, child);
                (k, v)
            });
            Value::Object(entries.collect())
        }
        Value::Array(items) => Value::Array(items.into_iter().map(|v| sort_model(v, parent)).collect()),
        other => other,
    }
}

/// An `HttpRequest` (as opposed to a DNS, conditional or other definition).
fn is_plain_request(definition: &Value) -> bool {
    definition.is_object()
        && !crate::canonical::is_dns_request(definition)
        && !crate::canonical::is_binary_request(definition)
        && !crate::canonical::is_conditional_request(definition)
}

// ---------------------------------------------------------------------------------------------------------------
// DashboardBodyCap
// ---------------------------------------------------------------------------------------------------------------

/// `DashboardBodyCap.MAX_BODY_CHARACTERS`: how many characters (UTF-16 units, as Java counts them) of a body an update
/// carries; the dashboard loads the rest through `GET /mockserver/logEntryBody`.
pub const MAX_BODY_CHARACTERS: usize = 64 * 1024;
/// `DashboardBodyCap.MESSAGE_OVERHEAD_CHARACTERS`: a message's headers, path and the like, which are not capped.
pub const MESSAGE_OVERHEAD_CHARACTERS: u64 = 1024;
/// `DashboardBodyCap.MAX_BINARY_BYTES`: a binary message is shown as base64, and this many bytes fill the cap.
pub const MAX_BINARY_BYTES: usize = MAX_BODY_CHARACTERS / 4 * 3;
/// `DashboardWebSocketHandler.MAX_UPDATE_CHARACTERS`: roughly how many characters of log rows one update may carry.
pub const MAX_UPDATE_CHARACTERS: u64 = 16 * 1024 * 1024;

/// A string's length in UTF-16 units (`String.length()`).
fn utf16_len(text: &str) -> usize {
    text.chars().map(char::len_utf16).sum()
}

/// `DashboardBodyCap.prefix`: the first `limit` UTF-16 units of `text`, never ending on the first half of a
/// surrogate pair (a character that would straddle the limit is left out whole).
fn utf16_prefix(text: &str, limit: usize) -> &str {
    let mut units = 0;
    for (index, c) in text.char_indices() {
        units += c.len_utf16();
        if units > limit {
            return &text[..index];
        }
    }
    text
}

/// `DashboardBodyCap.BodyText`: a body's text as the dashboard shows it, cut to the cap, and its full length.
struct BodyText {
    text: String,
    length: u64,
}

impl BodyText {
    fn of(text: &str) -> BodyText {
        BodyText { text: utf16_prefix(text, MAX_BODY_CHARACTERS).to_string(), length: utf16_len(text) as u64 }
    }

    fn truncated(&self) -> bool {
        self.length > utf16_len(&self.text) as u64
    }
}

/// `DashboardBodyCap.bodyText`: a rendered body (a string, or a JSON body's tree, measured as Jackson writes it
/// compactly) or, for a body object as an expectation writes it (`{"type": …}`), its `toString`.
fn body_text(body: &Value) -> BodyText {
    match body {
        Value::String(text) => BodyText::of(text),
        Value::Object(o) if o.get("type").is_some_and(Value::is_string) => {
            let field = ["json", "string", "xml", "regex", "base64Bytes", "jsonSchema", "jsonPath", "xpath", "graphQL", "schema"]
                .iter()
                .find_map(|key| o.get(*key));
            match field {
                Some(Value::String(text)) => BodyText::of(text),
                Some(other) => BodyText::of(&crate::json::compact(other)),
                None => BodyText::of(&crate::json::compact(body)),
            }
        }
        other => BodyText::of(&crate::json::compact(other)),
    }
}

/// `DashboardBodyCap.capText`: a text longer than the cap, cut and followed by how much was left out.
pub fn cap_text(text: &str) -> String {
    let length = utf16_len(text);
    if length <= MAX_BODY_CHARACTERS {
        return text.to_string();
    }
    let shown = utf16_prefix(text, MAX_BODY_CHARACTERS);
    format!("{shown}... ({} more characters not shown)", length - utf16_len(shown))
}

/// What capping one message found: `None` when it has no body to measure, else the characters it shows and, when
/// it was cut, its full length.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Capped {
    pub shown: Option<u64>,
    pub original: Option<u64>,
}

/// `base64Length`
fn base64_length(bytes: u64) -> u64 {
    bytes.div_ceil(3) * 4
}

/// `DashboardBodyCap.cap(RequestDefinition|HttpResponse)` on a message's JSON, in place: its body (a binary
/// message's `binaryData`) cut to the cap.
fn cap_message(message: &mut Value) -> Capped {
    use base64::Engine;
    let Some(o) = message.as_object_mut() else {
        return Capped::default();
    };
    if crate::canonical::is_binary_request(&Value::Object(o.clone())) {
        let Some(Value::String(data)) = o.get("binaryData") else {
            return Capped::default();
        };
        let bytes = base64::engine::general_purpose::STANDARD.decode(data).unwrap_or_default();
        let length = base64_length(bytes.len() as u64);
        if length <= MAX_BODY_CHARACTERS as u64 {
            return Capped { shown: Some(length), original: None };
        }
        let shown = base64::engine::general_purpose::STANDARD.encode(&bytes[..MAX_BINARY_BYTES]);
        o.insert("binaryData".into(), Value::String(shown));
        return Capped { shown: Some(base64_length(MAX_BINARY_BYTES as u64)), original: Some(length) };
    }
    let Some(body) = o.get("body").filter(|b| !b.is_null()) else {
        return Capped::default();
    };
    let text = body_text(body);
    if !text.truncated() {
        return Capped { shown: Some(text.length), original: None };
    }
    let shown = utf16_len(&text.text) as u64;
    o.insert("body".into(), Value::String(text.text));
    Capped { shown: Some(shown), original: Some(text.length) }
}

/// Which of upstream's message classes an argument's JSON is: an `Expectation` (it has an `httpRequest`), an
/// `HttpResponse` (a status code or reason phrase and no request line), or a `RequestDefinition` (a request line, a
/// body or a binary message); `None` for any other object. `own` is the entry's own part the argument is, if any.
fn message_kind(value: &Value, own: Option<&str>) -> Option<&'static str> {
    let o = value.as_object()?;
    match own {
        Some("request") => return Some("request"),
        Some("response") => return Some("response"),
        _ => {}
    }
    if o.contains_key("httpRequest") {
        return Some("expectation");
    }
    let request_line = ["method", "path", "binaryData", "dnsName", "keepAlive", "secure"].iter().any(|k| o.contains_key(*k));
    if !request_line && (o.contains_key("statusCode") || o.contains_key("reasonPhrase")) {
        return Some("response");
    }
    if request_line || o.contains_key("body") || o.contains_key("headers") {
        return Some("request");
    }
    None
}

/// `DashboardBodyCap.capArgument`, in place: the characters the argument adds to an update, and, when a body in it was
/// cut, the full length and the marker's part.
fn cap_argument(argument: &mut DashArg, own: Option<&str>) -> (u64, Option<(u64, &'static str)>) {
    match argument {
        DashArg::Text(text) => {
            let characters = utf16_len(text).min(MAX_BODY_CHARACTERS) as u64;
            *text = cap_text(text);
            (characters, None)
        }
        DashArg::Json(value) => match message_kind(value, own) {
            Some("expectation") => {
                let mut characters = MESSAGE_OVERHEAD_CHARACTERS;
                let mut longest = None;
                for key in ["httpRequest", "httpResponse"] {
                    if let Some(message) = value.get_mut(key) {
                        let capped = cap_message(message);
                        characters += capped.shown.unwrap_or(0);
                        longest = longest.max(capped.original);
                    }
                }
                (characters, longest.map(|l| (l, "expectation")))
            }
            Some(kind) => {
                let capped = cap_message(value);
                (MESSAGE_OVERHEAD_CHARACTERS + capped.shown.unwrap_or(0), capped.original.map(|l| (l, kind)))
            }
            None => (256, None),
        },
    }
}

/// `DashboardBodyCap.truncationMarker`
pub fn truncation_marker(log_entry_id: &str, part: &str, original_length: u64, loadable: bool) -> Value {
    json!({
        "logEntryId": log_entry_id,
        "part": part,
        "originalLength": original_length,
        "shownLength": MAX_BODY_CHARACTERS,
        "loadable": loadable && part != "expectation",
    })
}

/// `DashboardBodyCap.capExpectationTree`: cuts, in place, every `body` of an expectation's JSON longer than the cap
/// (a JSON or binary body measured and cut as its compact text) and every other string longer than the cap but a
/// binary message's `binaryData`; the longest original length cut, or 0.
pub fn cap_expectation_tree(node: &mut Value) -> u64 {
    let mut longest = 0;
    match node {
        Value::Object(object) => {
            for (name, child) in object.iter_mut() {
                // a binary message's bytes are a binary node in upstream's tree, not text, and never cut
                if name == "binaryData" {
                    continue;
                }
                if name == "body" && (child.is_object() || child.is_array()) {
                    let text = crate::json::compact(child);
                    let length = utf16_len(&text) as u64;
                    if length > MAX_BODY_CHARACTERS as u64 {
                        *child = Value::String(utf16_prefix(&text, MAX_BODY_CHARACTERS).to_string());
                        longest = longest.max(length);
                        continue;
                    }
                }
                longest = longest.max(cap_child(child));
            }
        }
        Value::Array(items) => {
            for item in items.iter_mut() {
                longest = longest.max(cap_child(item));
            }
        }
        _ => {}
    }
    longest
}

fn cap_child(child: &mut Value) -> u64 {
    if let Value::String(text) = child {
        let length = utf16_len(text);
        if length > MAX_BODY_CHARACTERS {
            *text = utf16_prefix(text, MAX_BODY_CHARACTERS).to_string();
            return length as u64;
        }
        return 0;
    }
    cap_expectation_tree(child)
}

/// `DashboardBodyCap.expectationTruncationMarker`
pub fn expectation_truncation_marker(expectation_id: &str, original_length: u64) -> Value {
    json!({"expectationId": expectation_id, "part": "expectation", "originalLength": original_length, "shownLength": MAX_BODY_CHARACTERS})
}

/// `DashboardWebSocketHandler.FrameBudget`: roughly how many characters an update may hold. Rows arrive newest
/// first, so once a log message or a request row would take the update past this, it and every older one of its kind
/// are left out and the update says so. Log messages may use only part of the update, so request rows keep a share.
#[derive(Debug)]
pub struct FrameBudget {
    max_characters: u64,
    max_log_message_characters: u64,
    used_characters: u64,
    log_message_characters: u64,
    row_characters: u64,
    log_messages_limit_reached: bool,
    rows_limit_reached: bool,
}

impl FrameBudget {
    pub fn new(max_characters: u64) -> FrameBudget {
        FrameBudget::with_log_share(max_characters, max_characters / 4 * 3)
    }

    pub fn with_log_share(max_characters: u64, max_log_message_characters: u64) -> FrameBudget {
        FrameBudget {
            max_characters,
            max_log_message_characters,
            used_characters: 0,
            log_message_characters: 0,
            row_characters: 0,
            log_messages_limit_reached: false,
            rows_limit_reached: false,
        }
    }

    pub fn admit_log_message(&mut self, characters: u64) -> bool {
        if self.log_messages_limit_reached {
            return false;
        }
        if self.log_message_characters > 0
            && (self.log_message_characters + characters > self.max_log_message_characters || self.used_characters + characters > self.max_characters)
        {
            self.log_messages_limit_reached = true;
            return false;
        }
        self.log_message_characters += characters;
        self.used_characters += characters;
        true
    }

    pub fn admit_row(&mut self, characters: u64) -> bool {
        if self.rows_limit_reached {
            return false;
        }
        if self.row_characters > 0 && self.used_characters + characters > self.max_characters {
            self.rows_limit_reached = true;
            return false;
        }
        self.row_characters += characters;
        self.used_characters += characters;
        true
    }

    pub fn log_messages_limit_reached(&self) -> bool {
        self.log_messages_limit_reached
    }

    pub fn rows_limit_reached(&self) -> bool {
        self.rows_limit_reached
    }
}

// ---------------------------------------------------------------------------------------------------------------
// DashboardLogEntryDTO and its serializers
// ---------------------------------------------------------------------------------------------------------------

/// One message argument: a `String` or `NottableString` (shown quoted, or line by line), or any other object (shown
/// as JSON).
#[derive(Clone, Debug, PartialEq)]
pub enum DashArg {
    Text(String),
    Json(Value),
}

impl DashArg {
    /// A logged argument's JSON: a string stays text (upstream's other string-like arguments, a socket address, are
    /// not told apart in the log's JSON).
    pub fn from_json(value: &Value) -> DashArg {
        match value {
            Value::String(text) => DashArg::Text(text.clone()),
            other => DashArg::Json(other.clone()),
        }
    }
}

/// `DashboardLogEntryDTO`.
#[derive(Default)]
pub struct DashEntry {
    pub id: String,
    pub correlation_id: Option<String>,
    /// `yyyy-MM-dd HH:mm:ss.SSS`
    pub timestamp: Option<String>,
    /// The `LogMessageType` name.
    pub kind: Option<String>,
    pub requests: Vec<Value>,
    pub response: Option<Value>,
    pub message_format: Option<String>,
    pub arguments: Option<Vec<DashArg>>,
    /// The stack trace's lines.
    pub throwable: Option<Vec<String>>,
    pub because: Option<String>,
    pub description: Option<Description>,
    /// `LogEntry.isDeleted()`: a cleared entry that has not been dropped yet; frames leave it out.
    pub deleted: bool,
    /// `argumentOwnMessageParts`: per argument, `request` or `response` when it is the entry's own (`None` when no
    /// argument is); only those load whole from the entry.
    pub own_parts: Option<Vec<Option<String>>>,
    /// What [`DashEntry::cap_bodies`] found, once it ran.
    pub caps: Option<EntryCaps>,
}

/// `DashboardLogEntryDTO`'s `messageSizes`, `argumentSizes` and `binaryLengths`: what capping one entry's bodies found.
#[derive(Clone, Debug, Default)]
pub struct EntryCaps {
    /// Per request of the entry.
    pub requests: Vec<Capped>,
    /// Per request: a binary message's length in bytes before the cut.
    pub binary_lengths: Vec<Option<usize>>,
    pub response: Capped,
    /// Per argument: the full body length of a request, response or expectation argument that was cut, and its part.
    pub arguments: Vec<Option<(u64, &'static str)>>,
    /// `argumentSizes.displayedCharacters()`
    pub argument_characters: u64,
}

impl DashEntry {
    pub fn new(id: impl Into<String>, correlation_id: Option<&str>, timestamp: Option<&str>, kind: Option<&str>) -> DashEntry {
        DashEntry {
            id: id.into(),
            correlation_id: correlation_id.map(str::to_string),
            timestamp: timestamp.map(str::to_string),
            kind: kind.map(str::to_string),
            ..Default::default()
        }
    }

    /// `getHttpRequest()`: the first request.
    pub fn request(&self) -> Option<&Value> {
        self.requests.first()
    }

    /// The constructor's half of `DashboardLogEntryDTO` that `DashboardBodyCap` does: every body of the entry's
    /// requests, response and request, response or expectation arguments cut to [`MAX_BODY_CHARACTERS`] (a binary
    /// message's to [`MAX_BINARY_BYTES`]), each text argument and `because` too, with what was cut recorded in
    /// [`DashEntry::caps`]. Runs once.
    pub fn cap_bodies(&mut self) {
        if self.caps.is_some() {
            return;
        }
        use base64::Engine;
        let mut caps = EntryCaps::default();
        for request in &mut self.requests {
            let binary = crate::canonical::is_binary_request(request).then(|| {
                let data = request.get("binaryData").and_then(Value::as_str).unwrap_or_default();
                base64::engine::general_purpose::STANDARD.decode(data).map(|b| b.len()).unwrap_or_default()
            });
            caps.binary_lengths.push(binary);
            caps.requests.push(cap_message(request));
        }
        if let Some(response) = &mut self.response {
            caps.response = cap_message(response);
        }
        if let Some(arguments) = &mut self.arguments {
            for (i, argument) in arguments.iter_mut().enumerate() {
                let own = self.own_parts.as_ref().and_then(|o| o.get(i).cloned().flatten());
                let (characters, cut) = cap_argument(argument, own.as_deref());
                caps.argument_characters += characters;
                caps.arguments.push(cut);
            }
        }
        if let Some(because) = &self.because {
            self.because = Some(cap_text(because));
        }
        self.caps = Some(caps);
    }

    /// `argumentLoadableFromEntry`
    fn argument_loadable(&self, index: usize) -> bool {
        self.own_parts.as_ref().and_then(|o| o.get(index)).is_some_and(Option::is_some)
    }

    /// `estimatedLogMessageCharacters`: roughly how many characters the entry adds to an update as a log message.
    pub fn estimated_log_message_characters(&self) -> u64 {
        MESSAGE_OVERHEAD_CHARACTERS
            + self.message_format.as_deref().map_or(0, |f| utf16_len(f) as u64)
            + self.caps.as_ref().map_or(0, |c| c.argument_characters)
            + self.throwable.as_ref().map_or(0, |t| t.len() as u64 * 100)
    }

    /// An entry from one element of `retrieve?format=LOG_ENTRIES` (`LogEntrySerializer`), which already carries the
    /// redaction `redactSecretsInLog` asks for on its request(s) and response.
    pub fn from_log_json(entry: &Value, id: String) -> DashEntry {
        let text = |key: &str| entry.get(key).and_then(Value::as_str).map(str::to_string);
        let requests = match (entry.get("httpRequest"), entry.get("httpRequests")) {
            (Some(one), _) => vec![one.clone()],
            (None, Some(Value::Array(many))) => many.clone(),
            _ => Vec::new(),
        };
        DashEntry {
            id,
            correlation_id: text("correlationId"),
            timestamp: text("timestamp"),
            kind: text("type"),
            requests,
            response: entry.get("httpResponse").cloned(),
            message_format: text("messageFormat"),
            arguments: entry.get("arguments").and_then(Value::as_array).map(|a| {
                let objects = entry.get("$objectArguments").and_then(Value::as_object);
                a.iter().enumerate().map(|(i, v)| match objects.and_then(|o| o.get(&i.to_string())) {
                    Some(shown) => DashArg::Json(shown.clone()),
                    None => DashArg::from_json(v),
                }).collect()
            }),
            throwable: entry.get("$throwable").and_then(Value::as_array).map(|lines| lines.iter().filter_map(|l| l.as_str().map(str::to_string)).collect()),
            because: text("because"),
            description: None,
            deleted: false,
            own_parts: entry
                .get("$ownParts")
                .and_then(Value::as_array)
                .map(|parts| parts.iter().map(|p| p.as_str().map(str::to_string)).collect()),
            caps: None,
        }
    }
}

/// `DashboardLogEntryDTOSerializer.logStyle`.
pub fn log_style(kind: &str) -> Value {
    // `style.whiteSpace` is put first as an empty placeholder: a kind that wants it gets `pre-wrap` in that slot,
    // the others drop it.
    let (color, pre_wrap): (Option<&str>, bool) = match kind {
        "RUNNABLE" => (None, false),
        "TRACE" => (Some("rgb(215, 216, 154)"), true),
        "DEBUG" => (Some("rgb(178,132,190)"), true),
        "INFO" => (Some("rgb(59,122,87)"), true),
        "WARN" => (Some("rgb(245, 95, 105)"), true),
        "ERROR" => (Some("rgb(179, 97, 122)"), true),
        "EXCEPTION" => (Some("rgb(211,33,45)"), true),
        "CLEARED" => (Some("rgb(139, 146, 52)"), false),
        "RETRIEVED" => (Some("rgb(222, 147, 95)"), false),
        "UPDATED_EXPECTATION" => (Some("rgb(176,191,26)"), false),
        "CREATED_EXPECTATION" => (Some("rgb(216,199,166)"), false),
        "REMOVED_EXPECTATION" => (Some("rgb(124,185,232)"), false),
        "RECEIVED_REQUEST" => (Some("rgb(114,160,193)"), false),
        "EXPECTATION_RESPONSE" => (Some("rgb(161,208,231)"), false),
        "NO_MATCH_RESPONSE" => (Some("rgb(196,98,16)"), false),
        "EXPECTATION_MATCHED" => (Some("rgb(117,185,186)"), false),
        "EXPECTATION_NOT_MATCHED" => (Some("rgb(204,165,163)"), false),
        "VERIFICATION" => (Some("rgb(178, 148, 187)"), false),
        "VERIFICATION_FAILED" => (Some("rgb(234, 67, 106)"), false),
        "FORWARDED_REQUEST" => (Some("rgb(152, 208, 255)"), false),
        "TEMPLATE_GENERATED" => (Some("rgb(241, 186, 27)"), false),
        "TEMPLATE_GENERATION_FAILED" => (Some("rgb(211,33,45)"), true),
        "SERVER_CONFIGURATION" => (Some("rgb(138, 175, 136)"), false),
        _ => (Some("rgb(201, 125, 240)"), false),
    };
    let mut style = Map::new();
    if pre_wrap {
        style.insert("style.whiteSpace".into(), "pre-wrap".into());
    }
    style.insert("paddingBottom".into(), "4px".into());
    style.insert("whiteSpace".into(), "nowrap".into());
    style.insert("overflow".into(), "auto".into());
    if let Some(color) = color {
        style.insert("color".into(), color.into());
    }
    style.insert("paddingTop".into(), "4px".into());
    Value::Object(style)
}

/// `DashboardLogEntryDTOSerializer.serialize`.
pub fn entry_value(entry: &DashEntry) -> Value {
    let mut value = Map::new();
    if let Some(timestamp) = &entry.timestamp {
        value.insert("timestamp".into(), timestamp.clone().into());
    }
    if let Some(description) = &entry.description {
        value.insert("description".into(), description.to_value());
    }
    if let Some(kind) = &entry.kind {
        value.insert("style".into(), log_style(kind));
    }
    if let Some(format) = &entry.message_format {
        let id = &entry.id;
        let format_parts = if format.trim().is_empty() { vec![String::new()] } else { java_split(format, "{}") };
        let mut parts: Vec<Value> = Vec::new();
        for (i, part) in format_parts.iter().enumerate() {
            parts.push(json!({"key": format!("{id}_{i}msg"), "value": part}));
            if let Some(argument) = entry.arguments.as_ref().and_then(|a| a.get(i)) {
                parts.push(argument_part(entry, i, argument));
            }
        }
        if let Some(throwable) = &entry.throwable {
            parts.push(json!({"key": format!("{id}_throwable_msg"), "value": "exception:"}));
            parts.push(json!({"key": format!("{id}_throwable_value"), "multiline": true, "argument": true, "value": throwable}));
        }
        value.insert("messageParts".into(), Value::Array(parts));
    }
    json!({"key": format!("{}_log", entry.id), "value": value})
}

fn argument_part(entry: &DashEntry, i: usize, argument: &DashArg) -> Value {
    let key = format!("{}_{i}arg", entry.id);
    match argument {
        DashArg::Text(text) => {
            let lines = {
                let split = java_split(text, "\n");
                if split.is_empty() { vec![String::new()] } else { split }
            };
            if entry.because.as_deref() == Some(text.as_str()) {
                json!({"key": key, "because": true, "argument": true, "value": lines})
            } else if lines.len() > 1 {
                json!({"key": key, "multiline": true, "argument": true, "value": lines})
            } else {
                json!({"key": key, "multiline": false, "argument": true, "value": format!("\"{}\"", lines[0])})
            }
        }
        DashArg::Json(Value::Null) => json!({"key": key, "json": true, "argument": true, "value": "\"\""}),
        DashArg::Json(other) => {
            let mut part = json!({"key": key, "json": true, "argument": true, "value": other});
            if let Some((original, kind)) = entry.caps.as_ref().and_then(|c| c.arguments.get(i).copied().flatten()) {
                part["truncatedBody"] = truncation_marker(&entry.id, kind, original, entry.argument_loadable(i));
            }
            part
        }
    }
}

/// `DashboardLogEntryDTOGroupSerializer.serialize`: a group of several entries rolls up under the first's header, a
/// group of one is that entry. `processor` is the group's own (`getDescriptionProcessor`).
pub fn group_value(entries: &[DashEntry], processor: &Rc<DescriptionProcessor>) -> Value {
    match entries {
        [] => Value::Null,
        [only] => entry_value(only),
        [first, ..] => {
            let mut header = DashEntry::new(first.id.clone(), first.correlation_id.as_deref(), first.timestamp.as_deref(), first.kind.as_deref());
            header.description = processor.description(Described::Log(first));
            let mut group = serde_json::Map::new();
            group.insert("key".into(), format!("{}_log_group", first.id).into());
            // every entry in a group shares this id; the dashboard needs it for `PUT /mockserver/explain` (9.1.0)
            if let Some(id) = first.correlation_id.as_deref() {
                group.insert("correlationId".into(), id.into());
            }
            group.insert("group".into(), entry_value(&header));
            group.insert("value".into(), Value::Array(entries.iter().map(entry_value).collect()));
            Value::Object(group)
        }
    }
}

// ---------------------------------------------------------------------------------------------------------------
// sendUpdate
// ---------------------------------------------------------------------------------------------------------------

/// An active expectation as the frame needs it: its id, its `httpRequest` and its JSON.
pub struct ActiveExpectation {
    pub id: String,
    /// With [`crate::shared_spec::MARKER`] for the spec it names, which `spec` holds.
    pub http_request: Value,
    pub spec: Option<std::sync::Arc<crate::shared_spec::SharedSpec>>,
    pub value: Value,
}

enum LogItem {
    Entry(Box<DashEntry>),
    Group(Vec<DashEntry>),
}

struct Item {
    description: Option<Description>,
    value: Value,
    key: String,
    /// The recorded and proxied panels write `description` before `value` and `key`; the expectations panel writes
    /// `key`, `description`, `value`.
    key_first: bool,
    /// The recorded and proxied rows end with their entry's `timestamp` and (when not blank) `correlationId`.
    timestamp: Option<String>,
    correlation_id: Option<String>,
    /// Written last: a row's `truncatedBodies`, an expectation's `truncatedExpectation`.
    marker: Option<(&'static str, Value)>,
}

impl Item {
    fn to_value(&self, fallback_description: Option<&str>) -> Value {
        let mut o = Map::new();
        if self.key_first {
            o.insert("key".into(), self.key.clone().into());
        }
        match (&self.description, fallback_description) {
            (Some(d), _) => {
                o.insert("description".into(), d.to_value());
            }
            (None, Some(f)) => {
                o.insert("description".into(), f.into());
            }
            _ => {}
        }
        o.insert("value".into(), self.value.clone());
        if !self.key_first {
            o.insert("key".into(), self.key.clone().into());
        }
        if let Some(timestamp) = &self.timestamp {
            o.insert("timestamp".into(), timestamp.clone().into());
        }
        if let Some(correlation_id) = self.correlation_id.as_deref().filter(|c| !c.trim().is_empty()) {
            o.insert("correlationId".into(), correlation_id.into());
        }
        if let Some((name, marker)) = &self.marker {
            o.insert((*name).into(), marker.clone());
        }
        Value::Object(o)
    }
}

fn is_blank(text: Option<&str>) -> bool {
    text.is_none_or(|t| t.trim().is_empty())
}

/// `RowMessage`: the request or response a recorded or proxied row shows (cut), what capping it found, and the id of
/// the log entry that holds it whole.
#[derive(Clone)]
struct RowMessage {
    message: Value,
    capped: Capped,
    source: String,
    part: &'static str,
}

impl RowMessage {
    /// `RowMessage.characters`
    fn characters(&self) -> u64 {
        MESSAGE_OVERHEAD_CHARACTERS
            + self.capped.shown.unwrap_or_else(|| match self.message.get("body") {
                None | Some(Value::Null) => 0,
                Some(Value::String(text)) => utf16_len(text) as u64,
                Some(_) => MAX_BODY_CHARACTERS as u64,
            })
    }
}

/// `markTruncated`: marks a row's message whose body was cut, with the log entry to load it from.
fn mark_truncated(markers: &mut Map<String, Value>, field: &str, message: Option<&RowMessage>, loadable: bool) {
    if let Some(message) = message && let Some(original) = message.capped.original {
        markers.insert(field.into(), truncation_marker(&message.source, message.part, original, loadable));
    }
}

/// `DashboardWebSocketHandler.sendUpdate`'s frame: `entries` newest first (deleted ones already gone) and the
/// active expectations in match order. A panel with nothing in it is left out, as Jackson's inclusion drops an empty
/// list.
pub fn build_frame(entries: Vec<DashEntry>, expectations: Vec<ActiveExpectation>) -> Value {
    build_frame_with(entries, expectations, false)
}

/// [`build_frame`] under `redactSecretsInLog` as `redact_secrets_in_log` says, which a binary Received Requests row
/// describes as `bytes redacted`.
pub fn build_frame_with(entries: Vec<DashEntry>, expectations: Vec<ActiveExpectation>, redact_secrets_in_log: bool) -> Value {
    build_frame_within(entries, expectations, redact_secrets_in_log, &mut FrameBudget::new(MAX_UPDATE_CHARACTERS))
}

/// [`build_frame_with`] whose log messages and rows `budget` bounds (`populateLogSections`); the frame says when it
/// left some out (`frameLimitReached`, `logMessagesLimitReached`).
pub fn build_frame_within(entries: Vec<DashEntry>, expectations: Vec<ActiveExpectation>, redact_secrets_in_log: bool, budget: &mut FrameBudget) -> Value {
    let active = Active { total: expectations.len(), include_llm: expectations.iter().any(|e| mocks_llm(&e.value)), shown: expectations, renders: Vec::new() };
    let frame = build_frame_from(entries, active, redact_secrets_in_log, budget);
    debug_assert!(frame.inserts.is_empty());
    frame.value
}

/// The expectations a frame's panel draws on: every one the filter retrieved is counted in `total` and asked for
/// `include_llm`, but only the first [`ITEM_LIMIT`] of `shown` are shown.
struct Active {
    shown: Vec<ActiveExpectation>,
    /// What the frame writes for the spec each of `shown` names, when it holds that spec once ([`frame_for`]); rows
    /// past its end have none.
    renders: Vec<Option<Arc<SpecRender>>>,
    total: usize,
    include_llm: bool,
}

/// Whether an expectation (as `retrieve` reports it) mocks an LLM.
fn mocks_llm(expectation: &Value) -> bool {
    expectation.get("httpLlmResponse").is_some_and(|v| !v.is_null())
}

/// A log entry a frame's walk may take: its type is known before it is made a row, so the walk passes over an entry
/// no section still takes without making it.
trait Pending {
    fn kind(&self) -> Option<&str>;
    fn row(self) -> DashEntry;
}

impl Pending for DashEntry {
    fn kind(&self) -> Option<&str> {
        self.kind.as_deref()
    }

    fn row(self) -> DashEntry {
        self
    }
}

/// An entry of the log made a row only when the walk takes it.
struct Lazy<F> {
    kind: &'static str,
    make: F,
}

impl<F: FnOnce() -> DashEntry> Pending for Lazy<F> {
    fn kind(&self) -> Option<&str> {
        Some(self.kind)
    }

    fn row(self) -> DashEntry {
        (self.make)()
    }
}

/// The log's sections of a frame, as its walk over the log left them.
struct Walked {
    log_items: Vec<LogItem>,
    log_processor: Rc<DescriptionProcessor>,
    recorded: Vec<Item>,
    proxied: Vec<Item>,
}

/// [`build_frame_within`] of `entries` (newest first) and `active`.
fn build_frame_from(entries: impl IntoIterator<Item = impl Pending>, active: Active, redact_secrets_in_log: bool, budget: &mut FrameBudget) -> Frame {
    let walked = walk(entries, redact_secrets_in_log, budget);
    assemble(walked, active, budget)
}

/// The frame of `walked` and `active`.
fn assemble(walked: Walked, active: Active, budget: &FrameBudget) -> Frame {
    let Walked { log_items, log_processor, recorded, proxied } = walked;
    // Over every expectation the filter retrieved, not the capped page.
    let Active { shown: expectations, renders, total: active_total, include_llm: active_include_llm } = active;
    let mut inserts: Vec<Insert> = Vec::new();
    let active_processor = DescriptionProcessor::new();

    let active: Vec<Item> = expectations
        .into_iter()
        .zip(renders.into_iter().map(Some).chain(std::iter::repeat(None)))
        .take(ITEM_LIMIT)
        .map(|(mut e, render)| {
            // `activeExpectationValue`: long bodies cut; the dashboard loads the whole expectation by id before editing it
            let mut longest = cap_expectation_tree(&mut e.value);
            let description = match (render.flatten(), e.spec.as_ref()) {
                // the spec and its model as held for the frame, written into its text once it is written
                (Some(render), Some(spec)) => {
                    if let Some(slot) = e.value.get_mut("httpRequest").and_then(|r| r.get_mut("specUrlOrPayload")).filter(|v| v.as_str() == Some(crate::shared_spec::MARKER)) {
                        *slot = Insert::placeholder(inserts.len());
                        inserts.push(Insert { render: render.clone(), part: Part::Value });
                        longest = longest.max(render.longest);
                    }
                    active_processor.spec_description(&e.http_request, Some(&e.id), spec.text(), |_| {
                        render.model.as_ref()?;
                        let placeholder = Insert::placeholder(inserts.len());
                        inserts.push(Insert { render: render.clone(), part: Part::Model });
                        Some(placeholder)
                    })
                }
                _ => crate::shared_spec::while_compiling(e.spec.as_ref(), || active_processor.description_with_id(Described::Definition(&e.http_request), Some(&e.id))),
            };
            Item {
                description,
                marker: (longest > 0).then(|| ("truncatedExpectation", expectation_truncation_marker(&e.id, longest))),
                value: e.value,
                key: e.id,
                key_first: true,
                timestamp: None,
                correlation_id: None,
            }
        })
        .collect();
    let active_ids: Vec<String> = active.iter().map(|i| i.key.clone()).collect();

    let mut frame = Map::new();
    let log_messages: Vec<Value> = log_items
        .iter()
        .map(|item| match item {
            LogItem::Entry(entry) => entry_value(entry),
            LogItem::Group(group) => group_value(group, &log_processor),
        })
        .collect();
    if !log_messages.is_empty() {
        frame.insert("logMessages".into(), Value::Array(log_messages));
    }
    let active_values: Vec<Value> = active.iter().zip(&active_ids).map(|(item, id)| item.to_value(Some(id))).collect();
    if !active_values.is_empty() {
        frame.insert("activeExpectations".into(), Value::Array(active_values));
    }
    frame.insert("activeExpectationsTotal".into(), active_total.into());
    frame.insert("activeExpectationsIncludeLlm".into(), active_include_llm.into());
    let recorded_values: Vec<Value> = recorded.iter().map(|i| i.to_value(None)).collect();
    if !recorded_values.is_empty() {
        frame.insert("recordedRequests".into(), Value::Array(recorded_values));
    }
    let proxied_values: Vec<Value> = proxied.iter().map(|i| i.to_value(None)).collect();
    if !proxied_values.is_empty() {
        frame.insert("proxiedRequests".into(), Value::Array(proxied_values));
    }
    // only when it applies, so an update under the ceiling is unchanged
    if budget.rows_limit_reached() {
        frame.insert("frameLimitReached".into(), true.into());
    }
    if budget.log_messages_limit_reached() {
        frame.insert("logMessagesLimitReached".into(), true.into());
    }
    Frame { value: Value::Object(frame), inserts, refs: Default::default() }
}

/// The walk of a frame over `entries` (newest first): the log messages, recorded and proxied rows it takes, under
/// `budget`. It stops once no section takes another entry, and passes over an entry only the proxied section could
/// take (a `FORWARDED_REQUEST`) without making it a row once the others are full: their frame is a full walk's.
fn walk(entries: impl IntoIterator<Item = impl Pending>, redact_secrets_in_log: bool, budget: &mut FrameBudget) -> Walked {
    let log_processor = DescriptionProcessor::new();
    let recorded_processor = DescriptionProcessor::new();
    let proxied_processor = DescriptionProcessor::new();
    let mut log_items: Vec<LogItem> = Vec::new();
    let mut group_index: std::collections::HashMap<String, usize> = std::collections::HashMap::new();
    let mut recorded: Vec<Item> = Vec::new();
    let mut proxied: Vec<Item> = Vec::new();
    // A response is stashed by correlation id when it is met, newest first, so the request that follows it can
    // be shown with its response.
    let mut responses: std::collections::HashMap<String, RowMessage> = std::collections::HashMap::new();
    for pending in entries {
        // the walk stops once no section can take another item (the frame is the same as a full walk's)
        let log_open = !budget.log_messages_limit_reached() && log_items.len() < ITEM_LIMIT;
        let rows_open = !budget.rows_limit_reached();
        if !(log_open || (rows_open && (recorded.len() < ITEM_LIMIT || proxied.len() < ITEM_LIMIT))) {
            break;
        }
        // Only the proxied section takes more: the budget refuses nothing more to the others, and a response stashed
        // for a recorded row has no row left to go to.
        if !log_open && !(rows_open && recorded.len() < ITEM_LIMIT) && pending.kind() != Some("FORWARDED_REQUEST") {
            continue;
        }
        let mut entry = pending.row();
        if entry.deleted {
            continue;
        }
        entry.cap_bodies();
        let caps = entry.caps.clone().unwrap_or_default();
        let kind = entry.kind.clone();
        let correlation = entry.correlation_id.clone();
        let response = entry.response.clone();
        let requests = entry.requests.clone();
        let id = entry.id.clone();
        let timestamp = entry.timestamp.clone();
        if log_items.len() < ITEM_LIMIT && budget.admit_log_message(entry.estimated_log_message_characters()) {
            entry.description = log_processor.description(Described::Log(&entry));
            if !is_blank(correlation.as_deref()) && kind.as_deref() != Some("TRACE") {
                let correlation = correlation.clone().unwrap();
                match group_index.get(&correlation) {
                    Some(index) => {
                        if let LogItem::Group(group) = &mut log_items[*index] {
                            group.push(entry);
                        }
                    }
                    None => {
                        group_index.insert(correlation, log_items.len());
                        log_items.push(LogItem::Group(vec![entry]));
                    }
                }
            } else {
                log_items.push(LogItem::Entry(Box::new(entry)));
            }
        }
        let response_message =
            response.as_ref().map(|r| RowMessage { message: r.clone(), capped: caps.response, source: id.clone(), part: "response" });
        if matches!(kind.as_deref(), Some("EXPECTATION_RESPONSE" | "NO_MATCH_RESPONSE")) && !is_blank(correlation.as_deref()) && let Some(message) = &response_message {
            responses.entry(correlation.clone().unwrap()).or_insert_with(|| message.clone());
        }
        if kind.as_deref() == Some("RECEIVED_REQUEST") && recorded.len() < ITEM_LIMIT {
            for (index, request) in requests.iter().enumerate().filter(|(_, r)| !r.is_null()) {
                let request_message = RowMessage {
                    message: request.clone(),
                    capped: caps.requests.get(index).copied().unwrap_or_default(),
                    source: id.clone(),
                    part: "request",
                };
                let response_message = correlation.as_deref().filter(|c| !c.trim().is_empty()).and_then(|c| responses.get(c));
                if !budget.admit_row(request_message.characters() + response_message.map_or(0, RowMessage::characters)) {
                    break;
                }
                let mut value = Map::new();
                value.insert("httpRequest".into(), request.clone());
                if let Some(response) = response_message {
                    value.insert("httpResponse".into(), response.message.clone());
                }
                let mut markers = Map::new();
                // the endpoint returns an entry's first request
                mark_truncated(&mut markers, "httpRequest", Some(&request_message), index == 0);
                mark_truncated(&mut markers, "httpResponse", response_message, true);
                let binary_length = caps.binary_lengths.get(index).copied().flatten();
                recorded.push(Item {
                    description: recorded_processor.received_request_description(request, binary_length, redact_secrets_in_log),
                    value: Value::Object(value),
                    key: format!("{id}_request"),
                    key_first: false,
                    timestamp: timestamp.clone(),
                    correlation_id: correlation.clone(),
                    marker: (!markers.is_empty()).then(|| ("truncatedBodies", Value::Object(markers))),
                });
            }
        }
        if kind.as_deref() == Some("FORWARDED_REQUEST") && proxied.len() < ITEM_LIMIT {
            let request_message = requests.first().map(|r| RowMessage {
                message: r.clone(),
                capped: caps.requests.first().copied().unwrap_or_default(),
                source: id.clone(),
                part: "request",
            });
            let mut value = Map::new();
            if let Some(request) = &request_message {
                value.insert("httpRequest".into(), request.message.clone());
            }
            if let Some(response) = &response_message {
                value.insert("httpResponse".into(), response.message.clone());
            }
            let description = requests.first().and_then(|r| proxied_processor.description(Described::Definition(r)));
            let characters = request_message.as_ref().map_or(0, RowMessage::characters) + response_message.as_ref().map_or(0, RowMessage::characters);
            if !value.is_empty() && budget.admit_row(characters) {
                let mut markers = Map::new();
                mark_truncated(&mut markers, "httpRequest", request_message.as_ref(), true);
                mark_truncated(&mut markers, "httpResponse", response_message.as_ref(), true);
                proxied.push(Item {
                    description,
                    value: Value::Object(value),
                    key: format!("{id}_proxied"),
                    key_first: false,
                    timestamp: timestamp.clone(),
                    correlation_id: correlation.clone(),
                    marker: (!markers.is_empty()).then(|| ("truncatedBodies", Value::Object(markers))),
                });
            }
        }
    }
    Walked { log_items, log_processor, recorded, proxied }
}

/// The frame as the text of a WebSocket message: compact, or pretty-printed as Jackson does.
pub fn frame_text(frame: &Value, pretty: bool) -> String {
    if pretty { crate::json::pretty(frame) } else { frame.to_string() }
}

// ---------------------------------------------------------------------------------------------------------------
// The live half
// ---------------------------------------------------------------------------------------------------------------

/// What tells an entry's message apart: the digest the dashboard's form carries (`$messageDigest`), else the message.
fn message_identity(entry: &Value) -> String {
    match entry.get("$messageDigest").and_then(Value::as_str) {
        Some(digest) => digest.to_string(),
        None => entry.get("message").map(Value::to_string).unwrap_or_default(),
    }
}

/// An id for a log entry that stays the same from one frame to the next (the event log's own ids are not kept): a
/// UUID derived from what identifies the entry, and how many identical ones precede it.
fn stable_id(entry: &Value, occurrence: usize) -> String {
    let basis = format!(
        "{}|{}|{}|{}|{}|{occurrence}",
        entry.get("epochTime").map(Value::to_string).unwrap_or_default(),
        entry.get("type").and_then(Value::as_str).unwrap_or_default(),
        entry.get("correlationId").and_then(Value::as_str).unwrap_or_default(),
        entry.get("messageFormat").and_then(Value::as_str).unwrap_or_default(),
        message_identity(entry),
    );
    uuid::Uuid::new_v5(&uuid::Uuid::NAMESPACE_OID, basis.as_bytes()).to_string()
}

/// `LogEntry.LogMessageTypeCategory.resolveEffectiveLevel` as `sendUpdate` applies it to the dashboard log: the
/// `logLevelOverrides` the server started with (a later `PUT /mockserver/configuration` does not reach the dashboard,
/// confirmed against the oracle), keyed by a type name or a category name, upper-cased; an unknown level is ignored.
struct LevelOverrides {
    overrides: std::collections::HashMap<String, i32>,
    global: i32,
}

impl LevelOverrides {
    fn of(state: &State) -> LevelOverrides {
        let mut overrides = std::collections::HashMap::new();
        if let Some(Ok(Value::Object(map))) = state.config.property_outside_file("logLevelOverrides").map(|text| serde_json::from_str::<Value>(&text)) {
            for (key, level) in map {
                if let Some(level) = level.as_str().and_then(Self::level) {
                    overrides.insert(key.to_ascii_uppercase(), level);
                }
            }
        }
        // A global `OFF` is no level (`Configuration.logLevel()` is null), so `isEnabled` shows nothing it governs.
        let global = if state.log_level().eq_ignore_ascii_case("OFF") { 50 } else { Self::level(state.log_level()).unwrap_or(20) };
        LevelOverrides { overrides, global }
    }

    /// `org.slf4j.event.Level.toInt`, through `VALID_LEVELS` (the SLF4J levels, so `OFF` and `WARNING` are none).
    fn level(name: &str) -> Option<i32> {
        match name.to_ascii_uppercase().as_str() {
            "TRACE" => Some(0),
            "DEBUG" => Some(10),
            "INFO" => Some(20),
            "WARN" => Some(30),
            "ERROR" => Some(40),
            _ => None,
        }
    }

    /// `LogMessageTypeCategory.categoryFor`.
    fn category(kind: &str) -> Option<&'static str> {
        Some(match kind {
            "EXPECTATION_MATCHED" | "EXPECTATION_NOT_MATCHED" | "NO_MATCH_RESPONSE" => "MATCHING",
            "RECEIVED_REQUEST" | "FORWARDED_REQUEST" | "EXPECTATION_RESPONSE" | "TEMPLATE_GENERATED" | "TEMPLATE_GENERATION_FAILED" => "REQUEST_LIFECYCLE",
            "CREATED_EXPECTATION" | "UPDATED_EXPECTATION" | "REMOVED_EXPECTATION" | "CLEARED" => "EXPECTATION_MANAGEMENT",
            "VERIFICATION" | "VERIFICATION_FAILED" | "VERIFICATION_PASSED" | "RETRIEVED" => "VERIFICATION",
            "SERVER_CONFIGURATION" | "AUTHENTICATION_FAILED" | "OPENAPI_REQUEST_VALIDATION_FAILED" | "OPENAPI_RESPONSE_VALIDATION_FAILED" => "SERVER",
            "TRACE" | "DEBUG" | "INFO" | "WARN" | "ERROR" | "EXCEPTION" => "GENERAL",
            _ => return None,
        })
    }

    /// The predicate of `sendUpdate`: `overrides.isEmpty() || isEnabled(entry level, effective level)`. Upstream also lets a
    /// `LogEntry.alwaysLog` entry through, but the only such entries (`ConfigurationProperties` loading the properties file)
    /// are logged before any event log exists, so no entry in it carries the flag and none is modelled here.
    fn shows(&self, entry: &Value) -> bool {
        if self.overrides.is_empty() {
            return true;
        }
        let kind = entry.get("type").and_then(Value::as_str).unwrap_or_default();
        let effective = self
            .overrides
            .get(kind)
            .or_else(|| Self::category(kind).and_then(|category| self.overrides.get(category)))
            .copied()
            .unwrap_or(self.global);
        let level = entry.get("logLevel").and_then(Value::as_str).and_then(Self::level).unwrap_or(20);
        level >= effective
    }
}

/// The entries `sendUpdate` shows of `raw` (the event log as `retrieve?format=LOG_ENTRIES` writes it, oldest first)
/// under the `logLevelOverrides`, each with how many shown before it have its signature: with the entry, that makes
/// its id ([`stable_id`]), which is what a row's key carries. The id itself is left to the rows a frame takes.
fn occurrences<'a>(state: &State, raw: &'a [Value]) -> Vec<(usize, &'a Value)> {
    let overrides = LevelOverrides::of(state);
    let mut seen: std::collections::HashMap<String, usize> = std::collections::HashMap::new();
    raw.iter()
        .filter(|entry| overrides.shows(entry))
        .map(|entry| {
            let count = seen.entry(signature(entry)).or_insert(0);
            let occurrence = *count;
            *count += 1;
            (occurrence, entry)
        })
        .collect()
}

/// What makes two log entries the same for [`stable_id`]: their time, type, correlation id and message.
fn signature(entry: &Value) -> String {
    format!("{}{}{}{}", entry["epochTime"], entry["type"], entry["correlationId"], message_identity(entry))
}

/// [`occurrences`] over a [`DashLog`], worked out for the entries a frame takes only: an entry's count is of the
/// earlier shown entries of its time and type (which every equal signature shares, read without rendering) whose
/// signature is its own, so only those are rendered.
struct LazyOccurrences<'a, 'l> {
    log: &'a crate::recorded::DashLog<'l>,
    /// The log's indices of the entries shown, oldest first.
    shown: Vec<u32>,
    /// By time and type, the positions in `shown` of the entries of that time and type, in order.
    groups: rustc_hash::FxHashMap<(i64, &'static str), Vec<u32>>,
    signatures: std::cell::RefCell<rustc_hash::FxHashMap<u32, String>>,
}

impl<'a, 'l> LazyOccurrences<'a, 'l> {
    fn new(state: &State, log: &'a crate::recorded::DashLog<'l>) -> Self {
        let overrides = LevelOverrides::of(state);
        // the overrides read each entry's level, which only its rendering gives
        let shown: Vec<u32> = (0..log.len()).filter(|&i| overrides.overrides.is_empty() || overrides.shows(log.json(i))).map(|i| i as u32).collect();
        let mut groups: rustc_hash::FxHashMap<(i64, &'static str), Vec<u32>> = rustc_hash::FxHashMap::default();
        for (position, &i) in shown.iter().enumerate() {
            groups.entry((log.epoch_millis(i as usize), log.kind(i as usize))).or_default().push(position as u32);
        }
        LazyOccurrences { log, shown, groups, signatures: Default::default() }
    }

    fn signature_at(&self, position: u32) -> String {
        if let Some(known) = self.signatures.borrow().get(&position) {
            return known.clone();
        }
        let made = signature(self.log.json(self.shown[position as usize] as usize));
        self.signatures.borrow_mut().insert(position, made.clone());
        made
    }

    /// How many shown before the entry at `position` have its signature.
    fn occurrence(&self, position: u32) -> usize {
        let i = self.shown[position as usize] as usize;
        let group = &self.groups[&(self.log.epoch_millis(i), self.log.kind(i))];
        let before = &group[..group.partition_point(|&p| p < position)];
        if before.is_empty() {
            return 0;
        }
        let own = self.signature_at(position);
        before.iter().filter(|&&p| self.signature_at(p) == own).count()
    }
}

/// `GET /mockserver/logEntryBody?id=<log entry id>&part=request|response` (`HttpState.handleLogEntryBodyGet`): the
/// entry's first request or its response, whole and as the dashboard shows it (redacted under `redactSecretsInLog`),
/// as `{"httpRequest": …}` or `{"httpResponse": …}`; a DNS query or binary message is its definition (upstream #102).
/// The id is a dashboard row's (an entry's [`stable_id`] in an unfiltered frame).
pub fn log_entry_body(state: &State, request: &HttpRequest) -> crate::reply::Reply {
    use crate::reply::Reply;
    let id = crate::request::first(&request.query, "id").filter(|i| !i.trim().is_empty());
    let part = crate::request::first(&request.query, "part");
    let (Some(id), Some(part @ ("request" | "response"))) = (id, part) else {
        return Reply::api_body(400, "application/json", r#"{"error":"id and part (request or response) are required"}"#);
    };
    let (raw, _) = state.log.dashboard_log_entries(|_| true, None::<fn(&Value) -> bool>, Some(state.first_port()), &state.config);
    let entry = occurrences(state, &raw).into_iter().find(|&(occurrence, entry)| stable_id(entry, occurrence) == id).map(|(_, entry)| entry);
    let message = entry.and_then(|entry| match part {
        "request" => entry.get("httpRequest").or_else(|| entry.get("httpRequests").and_then(|r| r.get(0))),
        _ => entry.get("httpResponse"),
    });
    match message.filter(|m| !m.is_null()) {
        Some(message) => {
            let key = if part == "request" { "httpRequest" } else { "httpResponse" };
            Reply::api_body(200, "application/json", crate::json::compact(&json!({key: message})))
        }
        None => {
            let error = format!("no {part} for this log entry; it may have been cleared or evicted");
            Reply::api_body(404, "application/json", crate::json::compact(&json!({"error": error})))
        }
    }
}

/// `sendUpdate` for `filter` (a request matcher, `None` for every request): the current frame.
pub fn frame_for(state: &State, filter: Option<&Value>) -> Frame {
    frame_for_sharing(state, filter, true)
}

/// [`frame_for`], with each spec held once for the frame (`share`), or put in each row that names it as a tree.
fn frame_for_sharing(state: &State, filter: Option<&Value>, share: bool) -> Frame {
    // `DescriptionProcessor.buildOpenAPI(…, configuration)`: the specs it describes are read through the server's
    // parse cache, and a spec it has to parse is parsed under the forward target checks.
    crate::openapi::logging_load_problems(state, || frame_for_unchecked(state, filter, share))
}

fn frame_for_unchecked(state: &State, filter: Option<&Value>, share: bool) -> Frame {
    let matcher = crate::matcher::string::with_remote_refs_policy(state.json_schema_allow_remote_refs(), || filter.map(crate::matcher::RequestMatcher::compile));
    let any = crate::matcher::RequestMatcher::any();
    let effective = matcher.as_ref().unwrap_or(&any);
    // `RequestMatchers.isUnfiltered`: the dashboard's `{}` is "show all", not a reverse match.
    let unfiltered = filter.is_none_or(crate::control::is_empty_filter);
    let mut budget = FrameBudget::new(MAX_UPDATE_CHARACTERS);
    let redact = state.config.redact_secrets_in_log();
    let (walked, log_specs) = state.log.with_dashboard_log(
        |r| effective.matches(r, crate::matcher::Mode::ControlPlane),
        (!unfiltered).then_some(|d: &Value| crate::control::definition_matches_filter(d, effective)),
        Some(state.first_port()),
        &state.config,
        |log| {
            #[cfg(test)]
            if EAGER.with(Cell::get) {
                let raw: Vec<Value> = (0..log.len()).map(|i| log.json(i).clone()).collect();
                let entries: Vec<DashEntry> = occurrences(state, &raw).into_iter().rev().map(|(o, entry)| DashEntry::from_log_json(entry, stable_id(entry, o))).collect();
                return (walk(entries, redact, &mut budget), log.specs().clone());
            }
            let occurrences = LazyOccurrences::new(state, log);
            // newest first, each rendered and made a row only when the frame's walk takes it
            let entries = (0..occurrences.shown.len() as u32).rev().map(|position| {
                let i = occurrences.shown[position as usize] as usize;
                let occurrences = &occurrences;
                Lazy {
                    kind: log.kind(i),
                    make: move || {
                        let entry = log.json(i);
                        DashEntry::from_log_json(entry, stable_id(entry, occurrences.occurrence(position)))
                    },
                }
            });
            let walked = walk(entries, redact, &mut budget);
            WALK_RENDERS.with(|n| n.set(n.get() + log.renders()));
            (walked, log.specs().clone())
        },
    );
    // the specs the log's expectations name, each written into the frame's text once it is written
    let mut refs: rustc_hash::FxHashMap<usize, Arc<SpecRender>> = rustc_hash::FxHashMap::default();
    for spec in &log_specs {
        refs.entry(Arc::as_ptr(spec) as usize).or_insert_with(|| state.dashboard_frames.spec_render(spec));
    }
    // A frame shows the first expectations only; the others are counted, and asked whether they mock an LLM.
    let mut active = Active { shown: Vec::with_capacity(ITEM_LIMIT), renders: Vec::with_capacity(ITEM_LIMIT), total: 0, include_llm: false };
    for e in crate::control::retrievable_logged(state).into_iter().filter(|e| unfiltered || crate::control::expectation_matches_filter(e, effective)) {
        active.total += 1;
        if active.shown.len() == ITEM_LIMIT {
            active.include_llm = active.include_llm || (e.has(crate::store::Rare::Llm) && mocks_llm(&e.current()));
            continue;
        }
        // a spec named by many rows is held once for the frame, not put into each row as a tree
        let render = e.shared_spec().filter(|_| share).map(|spec| state.dashboard_frames.spec_render(spec));
        let mut value = if render.is_some() { e.current_marked() } else { e.current() };
        // the spec as held, which the import parsed, not a copy of its tree printed again
        let http_request = e.marked_canonical()["httpRequest"].clone();
        if http_request.get("specUrlOrPayload").is_some()
            && let Some(matchers) = state.dashboard_frames.openapi_matchers(&e, &http_request)
            && let Some(Value::Object(request)) = value.get_mut("httpRequest")
        {
            request.insert("requestMatchers".into(), Value::Array(matchers.to_vec()));
        }
        active.include_llm = active.include_llm || mocks_llm(&value);
        active.shown.push(ActiveExpectation { id: e.id.clone(), http_request, spec: e.shared_spec().cloned(), value });
        active.renders.push(render);
    }
    let mut frame = assemble(walked, active, &budget);
    frame.refs = refs;
    frame
}

thread_local! {
    /// How many log entries the frames built on this thread rendered (a test reads it).
    static WALK_RENDERS: Cell<usize> = const { Cell::new(0) };
}

#[cfg(test)]
thread_local! {
    /// A frame's walk takes every entry of the log rendered, as it did before it rendered them lazily.
    static EAGER: Cell<bool> = const { Cell::new(false) };
}

/// A frame as [`frame_for`] builds it: its JSON, with a placeholder ([`Insert::placeholder`]) where each of `inserts`
/// goes. The specs its rows name are each held once, as text, however many rows name them.
pub struct Frame {
    value: Value,
    inserts: Vec<Insert>,
    /// The specs the log's entries name by [`crate::shared_spec::reference`], by address: written in whole.
    refs: rustc_hash::FxHashMap<usize, Arc<SpecRender>>,
}

/// A spec, or its model, that a frame writes into its text where its placeholder stands.
struct Insert {
    render: Arc<SpecRender>,
    part: Part,
}

#[derive(Clone, Copy)]
enum Part {
    /// The spec in a row's value.
    Value,
    /// The spec's model in a row's description.
    Model,
}

impl SpecRender {
    /// The spec whole, compact.
    fn whole(&self) -> &str {
        self.whole.as_deref().unwrap_or(&self.value)
    }
}

impl Insert {
    /// What stands in a frame for its `n`-th insert. The process's random tag keeps a client's text from being taken
    /// for one.
    fn placeholder(n: usize) -> Value {
        Value::String(format!("{}{n}\u{0}", placeholder_prefix()))
    }

    fn text(&self) -> &str {
        match self.part {
            Part::Value => &self.render.value,
            Part::Model => self.render.model.as_deref().unwrap_or("null"),
        }
    }
}

/// The start of every [`Insert::placeholder`].
fn placeholder_prefix() -> &'static str {
    static PREFIX: std::sync::LazyLock<String> = std::sync::LazyLock::new(|| format!("\u{0}frame-insert\u{0}{}\u{0}", uuid::Uuid::new_v4().simple()));
    &PREFIX
}

impl Frame {
    /// The frame as the text of a WebSocket message (compact), each insert written where its placeholder stands.
    pub fn text(&self) -> String {
        let text = self.inserted_text();
        if self.refs.is_empty() {
            return text;
        }
        // a reference as the compact writer writes it: `"\u0000spec-ref\u0000<tag>\u0000<address>\u0000"`
        let written = Value::String(crate::shared_spec::reference_prefix().to_string()).to_string();
        let prefix = &written[..written.len() - 1];
        const END: &str = "\\u0000\"";
        let mut out = String::with_capacity(text.len());
        let mut from = 0;
        while let Some(at) = text[from..].find(prefix) {
            let start = from + at;
            let digits = &text[start + prefix.len()..];
            let length = digits.bytes().take_while(u8::is_ascii_digit).count();
            let Some(render) = digits[..length].parse::<usize>().ok().filter(|_| digits[length..].starts_with(END)).and_then(|address| self.refs.get(&address)) else {
                return self.spliced_text();
            };
            out.push_str(&text[from..start]);
            out.push_str(render.whole());
            from = start + prefix.len() + length + END.len();
        }
        out.push_str(&text[from..]);
        out
    }

    /// The frame's text with each of its inserts written in.
    fn inserted_text(&self) -> String {
        let text = frame_text(&self.value, false);
        if self.inserts.is_empty() {
            return text;
        }
        // the placeholder as the compact writer writes it: `"\u0000frame-insert\u0000<tag>\u0000<n>\u0000"`
        let written = Value::String(placeholder_prefix().to_string()).to_string();
        let prefix = &written[..written.len() - 1];
        const END: &str = "\\u0000\"";
        let mut out = String::with_capacity(text.len() + self.inserts.iter().map(|i| i.text().len()).sum::<usize>());
        let mut seen = vec![false; self.inserts.len()];
        let mut from = 0;
        while let Some(at) = text[from..].find(prefix) {
            let start = from + at;
            let digits = &text[start + prefix.len()..];
            let length = digits.bytes().take_while(u8::is_ascii_digit).count();
            let Some(n) = digits[..length].parse::<usize>().ok().filter(|n| *n < seen.len() && !seen[*n] && digits[length..].starts_with(END)) else {
                return self.spliced_text();
            };
            seen[n] = true;
            out.push_str(&text[from..start]);
            out.push_str(self.inserts[n].text());
            from = start + prefix.len() + length + END.len();
        }
        if seen.contains(&false) {
            return self.spliced_text();
        }
        out.push_str(&text[from..]);
        out
    }

    /// [`Frame::text`] written from a tree with every insert put in its place: for a frame whose text does not hold
    /// each placeholder once.
    fn spliced_text(&self) -> String {
        fn splice(value: &mut Value, frame: &Frame) {
            match value {
                Value::String(text) => {
                    let insert = text
                        .strip_prefix(placeholder_prefix())
                        .and_then(|rest| rest.strip_suffix('\u{0}'))
                        .and_then(|n| n.parse::<usize>().ok())
                        .and_then(|n| frame.inserts.get(n))
                        .map(Insert::text)
                        .or_else(|| crate::shared_spec::reference_address(text).and_then(|address| frame.refs.get(&address)).map(|r| r.whole()));
                    if let Some(insert) = insert {
                        *value = serde_json::from_str(insert).unwrap_or(Value::Null);
                    }
                }
                Value::Array(items) => items.iter_mut().for_each(|v| splice(v, frame)),
                Value::Object(map) => map.values_mut().for_each(|v| splice(v, frame)),
                _ => {}
            }
        }
        let mut value = self.value.clone();
        splice(&mut value, self);
        frame_text(&value, false)
    }
}

/// What a frame writes for one spec its rows name, derived once while the spec is held ([`Frames::spec_render`]).
pub struct SpecRender {
    /// The spec as a row's value holds it, cut as [`cap_expectation_tree`] cuts it, compact.
    value: Box<str>,
    /// The longest text the cut found in it (0: none was cut).
    longest: u64,
    /// The spec whole, compact, when the cut changed it (else `value`): as a log entry's expectation holds it.
    whole: Option<Box<str>>,
    /// The spec's model as a row's description writes it, compact; `None` when the spec does not load or is a URL.
    model: Option<Box<str>>,
}

/// Is this the request `DashboardWebSocketHandler` takes over: exactly the push channel's URI (a query string makes it
/// another URI, which the proxy path then treats as any WebSocket upgrade).
pub fn is_channel(request: &HttpRequest) -> bool {
    request.path == PATH && request.raw_query.is_none() && request.query.is_empty()
}

/// How the upgrade request fares with Netty's handshaker factory.
enum Handshake {
    /// Version 7, 8 or 13.
    Accepted,
    /// `sendUnsupportedVersionResponse`.
    UnsupportedVersion,
    /// An exception: logged, then the channel closes without an answer.
    Rejected(String),
}

fn handshake(request: &HttpRequest) -> Handshake {
    let header = |name: &str| request.first_header(name).map(str::to_string);
    match header("sec-websocket-version").as_deref() {
        Some("13" | "8" | "7") => {}
        Some(_) => return Handshake::UnsupportedVersion,
        None => return Handshake::Rejected("WebSocketServerHandshakeException: not a WebSocket request: missing key".into()),
    }
    if !request.method.eq_ignore_ascii_case("GET") {
        return Handshake::Rejected(format!("WebSocketServerHandshakeException: Invalid WebSocket handshake method: {}", request.method));
    }
    let upgrade = header("upgrade").is_some_and(|u| u.eq_ignore_ascii_case("websocket"));
    let connection = request
        .headers
        .iter()
        .filter(|(name, _)| name.eq_ignore_ascii_case("connection"))
        .flat_map(|(_, values)| values)
        .any(|c| c.to_ascii_lowercase().contains("upgrade"));
    if !upgrade || !connection {
        return Handshake::Rejected("WebSocketServerHandshakeException: not a WebSocket handshake request: missing upgrade".into());
    }
    if header("sec-websocket-key").is_none() {
        return Handshake::Rejected("WebSocketServerHandshakeException: not a WebSocket request: missing key".into());
    }
    Handshake::Accepted
}

/// The first lines of a Jackson exception's stack trace: its (shaded) class and message.
fn jackson_trace(error: &jackson::JacksonError) -> String {
    format!("shaded_package.{}: {}", error.class, error.message)
}

/// `HttpRequestSerializer.deserialize` of a client's text frame: the request matcher it names, or the message of the
/// `IllegalArgumentException` upstream sends back as `{"error": …}`. `Ok(None)` is a frame upstream answers with
/// nothing at all (not JSON).
pub(crate) fn parse_filter(state: &State, text: &str) -> Result<Option<Value>, String> {
    const SPECIFICATION: &str = "OpenAPI Specification: https://oxidestack.github.io/mock-server/api/\nDocumentation: https://oxidestack.github.io/mock-server/creating-expectations/";
    if text.trim().is_empty() {
        return Err(format!("1 error:\n - a request is required but value was \"{text}\"\n\n{SPECIFICATION}"));
    }
    let mut body = text.to_string();
    if body.contains("\"httpRequest\"") {
        match crate::jnode::read_tree(&body) {
            Ok(tree) => {
                if let Some(inner) = tree.get("httpRequest") {
                    body = inner.to_string();
                }
            }
            Err(e) => {
                // `HttpRequestSerializer.deserialize` logs the Jackson exception (as an ERROR entry with it as the throwable).
                let entry = crate::recorded::LogEntry::at(crate::recorded::Level::Error, format!("exception while parsing{{}}for HttpRequest {}", e.message))
                    .args([body.as_str()])
                    .throwable(jackson_trace(&e));
                crate::log::error_event(state, entry);
                return Err(format!("exception while parsing [{body}] for HttpRequest"));
            }
        }
    }
    // `JsonSchemaValidator.isValid` reports a body that is not JSON as `<exception class> - <message>`.
    if let Err(e) = crate::jnode::read_tree(&body) {
        // `JsonSchemaValidator.isValid` logs what it throws.
        crate::log::error_event(state, crate::recorded::LogEntry::at(crate::recorded::Level::Error, "exception validating JSON").throwable(jackson_trace(&e)));
        let class = e.class.rsplit('.').next().unwrap_or_default();
        return Err(crate::schema::incorrect_request(&body, &format!("{class} - {}", e.message)));
    }
    let Ok(value) = crate::json::parse_lenient(body.as_bytes()) else {
        return Ok(None);
    };
    match crate::schema::validate_http_message(&value, false) {
        Ok(()) => Ok(Some(value)),
        Err(report) => Err(crate::schema::incorrect_request(&body, &report)),
    }
}

/// How long the pushes of one connection are held apart (upstream's semaphore hands out one permit a second), and how
/// often a connection looks again without having been told of a change, which only matters for the one change nobody
/// announces: an expectation reaching its time to live.
///
/// Deliberate differences from upstream, all of them its own timing races (observed against the oracle):
/// its first frame comes 0.1 to 1.4 s after the upgrade or never (the semaphore and a one-slot `DiscardOldest`
/// scheduler queue drop it), a reply to a client's message is dropped when it lands within a second of the previous
/// frame and its retries (200 ms, three times) miss the next permit. A client cannot depend on either, so this
/// server always sends the first frame (100 ms after the upgrade, `registerListeners`) and answers every message.
const THROTTLE: Duration = Duration::from_secs(1);
const FALLBACK: Duration = Duration::from_secs(1);

/// What a frame is built from, as counters: the event log's and the expectations' change signals, the runtime
/// configuration's generation, and how many expectations ran out of time or uses unannounced. A frame built after
/// reading a generation shows every change counted into it, so a later reader whose generation it is not
/// [`newer_than`](Generation::newer_than) may send it as it is.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Generation {
    log: u64,
    store: u64,
    config: u64,
    unretained: usize,
}

impl Generation {
    /// The state's generation now. The change signals count only while someone listens: a dashboard connection
    /// holds both receivers for as long as it reads a generation.
    pub fn now(state: &State) -> Generation {
        Generation {
            log: state.log.changes.version(),
            store: state.store.changes.version(),
            config: state.config.runtime_generation(),
            unretained: state.store.unretained(),
        }
    }

    /// Whether a frame built at `built` may be out of date at `self`.
    pub fn newer_than(&self, built: &Generation) -> bool {
        self.log > built.log || self.store > built.store || self.config > built.config || self.unretained != built.unretained
    }
}

/// A frame as connections share it.
pub struct SharedFrame {
    pub generation: Generation,
    pub text: tokio_tungstenite::tungstenite::Utf8Bytes,
    digest: u64,
}

/// The frames the open dashboards were last sent, one per filter: `DashboardWebSocketHandler` builds per connection,
/// on a change only; connections with equal filters here share one build.
#[derive(Default)]
pub struct Frames {
    slots: parking_lot::Mutex<Vec<std::sync::Weak<Slot>>>,
    builds: std::sync::atomic::AtomicU64,
    /// Each OpenAPI expectation's request matchers as a frame shows them, derived from its spec once while it is
    /// stored (keyed by the expectation's address, valid while the weak reference still reaches it).
    openapi: parking_lot::Mutex<rustc_hash::FxHashMap<usize, DerivedMatchers>>,
    /// What frames write for each spec their rows name, derived once while it is held (keyed by its address, valid
    /// while the weak reference still reaches it).
    specs: parking_lot::Mutex<rustc_hash::FxHashMap<usize, HeldRender>>,
}

/// A spec's [`SpecRender`] beside a weak reference to the spec: valid while it still reaches it.
type HeldRender = (std::sync::Weak<crate::shared_spec::SharedSpec>, Arc<SpecRender>);

/// An expectation, held weakly, and the request matchers a frame shows for its spec.
type DerivedMatchers = (std::sync::Weak<crate::store::Expectation>, Arc<[Value]>);

/// One filter's last frame; its connections hold it, and it goes with the last of them.
pub struct Slot {
    filter: Option<Value>,
    last: tokio::sync::Mutex<Option<Arc<SharedFrame>>>,
}

impl Frames {
    /// The slot of `filter` (`None`: every request), shared with the open connections that have an equal one.
    pub fn slot(&self, filter: Option<Value>) -> Arc<Slot> {
        let mut slots = self.slots.lock();
        slots.retain(|slot| slot.strong_count() > 0);
        if let Some(slot) = slots.iter().filter_map(std::sync::Weak::upgrade).find(|slot| slot.filter == filter) {
            return slot;
        }
        let slot = Arc::new(Slot { filter, last: tokio::sync::Mutex::new(None) });
        slots.push(Arc::downgrade(&slot));
        slot
    }

    /// How many frames were built.
    pub fn builds(&self) -> u64 {
        self.builds.load(std::sync::atomic::Ordering::Relaxed)
    }

    /// What a frame writes for `spec`: derived on first use and kept while the spec is held. A spec whose model does not
    /// load is derived again by the next frame, as the parse cache keeps no refusal.
    fn spec_render(&self, spec: &Arc<crate::shared_spec::SharedSpec>) -> Arc<SpecRender> {
        let key = Arc::as_ptr(spec) as usize;
        if let Some((owner, render)) = self.specs.lock().get(&key)
            && owner.upgrade().is_some_and(|owner| Arc::ptr_eq(&owner, spec))
        {
            return render.clone();
        }
        let mut value = spec.canonical_value();
        let whole = value.to_string();
        let longest = cap_child(&mut value);
        let (value, whole) = if longest > 0 { (value.to_string(), Some(whole.into_boxed_str())) } else { (whole, None) };
        let text = spec.text().trim();
        let url = crate::openapi::is_spec_url(text);
        let model = if url {
            None
        } else {
            #[cfg(test)]
            crate::shared_spec::TREES.with(|t| t.set(t.get() + 1));
            crate::openapi::load(text).ok().map(|model| sort_model(model, None).to_string().into_boxed_str())
        };
        let keep = url || model.is_some();
        let render = Arc::new(SpecRender { value: value.into_boxed_str(), longest, whole, model });
        if keep {
            self.specs.lock().insert(key, (Arc::downgrade(spec), render.clone()));
        }
        render
    }

    /// `DescriptionProcessor.buildOpenAPI`'s request matchers of `expectation`, whose canonical `httpRequest` is
    /// `http_request` (`None`: its spec does not load). An expectation never changes, so they are derived once.
    fn openapi_matchers(&self, expectation: &Arc<crate::store::Expectation>, http_request: &Value) -> Option<Arc<[Value]>> {
        let key = Arc::as_ptr(expectation) as usize;
        if let Some((owner, matchers)) = self.openapi.lock().get(&key)
            && owner.upgrade().is_some_and(|owner| Arc::ptr_eq(&owner, expectation))
        {
            return Some(matchers.clone());
        }
        let definition = http_request.as_object()?;
        let matchers: Arc<[Value]> = crate::shared_spec::while_compiling(expectation.shared_spec(), || crate::openapi::request_matchers(definition)).ok()?.into_iter().map(http_request_order).collect();
        // a dead entry at this address is replaced; the others go after the build ([`shared_frame`])
        self.openapi.lock().insert(key, (Arc::downgrade(expectation), matchers.clone()));
        Some(matchers)
    }
}

/// A request matcher in `HttpRequest`'s own property order, whatever order the operation's parameters came in.
fn http_request_order(matcher: Value) -> Value {
    const ORDER: &[&str] = &["not", "method", "path", "pathParameters", "queryStringParameters", "headers", "cookies", "keepAlive", "secure", "body"];
    match matcher {
        Value::Object(map) => {
            let mut entries: Vec<(String, Value)> = map.into_iter().collect();
            entries.sort_by_key(|(k, _)| ORDER.iter().position(|o| o == k).unwrap_or(ORDER.len()));
            Value::Object(entries.into_iter().collect())
        }
        other => other,
    }
}

/// The frame of `slot`'s filter that shows the state at least as of `wanted`: the last one built, unless the state
/// has moved on since. A connection that finds another one building waits for its frame instead of building its own.
pub async fn shared_frame(state: &State, slot: &Slot, wanted: Generation) -> Arc<SharedFrame> {
    let mut last = slot.last.lock().await;
    if let Some(frame) = last.as_ref().filter(|frame| !wanted.newer_than(&frame.generation)) {
        return frame.clone();
    }
    // read before the build: what changes during it is counted after, and built again
    let generation = Generation::now(state);
    let text = frame_for(state, slot.filter.as_ref()).text();
    state.dashboard_frames.builds.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    state.dashboard_frames.openapi.lock().retain(|_, (owner, _)| owner.strong_count() > 0);
    state.dashboard_frames.specs.lock().retain(|_, (owner, _)| owner.strong_count() > 0);
    let frame = Arc::new(SharedFrame { generation, digest: digest(&text), text: text.into() });
    *last = Some(frame.clone());
    frame
}

/// Takes over `stream` for a dashboard upgrade request (`DashboardWebSocketHandler.channelRead`). Returns when the
/// connection ends.
pub async fn serve<S>(state: Arc<State>, request: &HttpRequest, mut stream: S)
where
    S: AsyncRead + AsyncWrite + Unpin,
{
    // `ControlPlaneWebSocketUpgradeGate.originAllowed`, before authentication
    if !crate::cors_origin::upgrade_origin_allowed(&state, request, "dashboard UI", &mut stream).await {
        return;
    }
    if let Some((status, _)) = crate::auth::control_plane_rejection(&state, request) {
        if state.info_enabled() {
            let entry = crate::recorded::LogEntry::new(
                crate::recorded::Kind::AuthenticationFailed,
                "dashboard UI web socket upgrade rejected with status {} - control plane authentication required",
            )
            .args([status.to_string()]);
            state.log.message(entry);
        }
        let reason = if status == 403 { "Forbidden" } else { "Unauthorized" };
        let _ = stream.write_all(format!("HTTP/1.1 {status} {reason}\r\ncontent-length: 0\r\n\r\n").as_bytes()).await;
        let _ = stream.shutdown().await;
        return;
    }
    match handshake(request) {
        Handshake::UnsupportedVersion => {
            let _ = stream.write_all(b"HTTP/1.1 426 Upgrade Required\r\nsec-websocket-version: 13\r\ncontent-length: 0\r\n\r\n").await;
            // The connection stays open, as Netty leaves it.
            let mut sink = [0u8; 1024];
            while matches!(tokio::io::AsyncReadExt::read(&mut stream, &mut sink).await, Ok(n) if n > 0) {}
            return;
        }
        Handshake::Rejected(message) => {
            caught(&state, &message);
            let _ = stream.shutdown().await;
            return;
        }
        Handshake::Accepted => {}
    }
    let accept = derive_accept_key(request.first_header("sec-websocket-key").unwrap_or_default().as_bytes());
    let head = format!("HTTP/1.1 101 Switching Protocols\r\nupgrade: websocket\r\nconnection: upgrade\r\nsec-websocket-accept: {accept}\r\n\r\n");
    if stream.write_all(head.as_bytes()).await.is_err() {
        return;
    }
    let ws = WebSocketStream::from_raw_socket(stream, Role::Server, None).await;
    let (mut sink, mut source) = ws.split();
    let mut slot = state.dashboard_frames.slot(None);
    // the generation of the frame this connection last looked at, and the digest of the one it last sent
    let mut seen: Option<Generation> = None;
    let mut last_sent: Option<u64> = None;
    let mut last_push = tokio::time::Instant::now() - THROTTLE;
    // When the next frame is due, if a change is waiting to be pushed. The first one follows the upgrade by 100 ms
    // (`registerListeners`), unless the client has asked for one by then.
    let mut due: Option<tokio::time::Instant> = Some(tokio::time::Instant::now() + Duration::from_millis(100));
    let mut fallback = tokio::time::interval_at(tokio::time::Instant::now() + FALLBACK, FALLBACK);
    fallback.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
    let mut log_changes = state.log.changes.subscribe();
    let mut store_changes = state.store.changes.subscribe();
    let mut closing = state.closing.subscribe();
    // frames are read and written on the connection's event loop, which a runtime LLM call may block
    let worker = crate::server::current_worker();
    let connections = &state.connections;
    let loop_free = || async move {
        if let Some(event_loop) = worker {
            connections.loop_free(event_loop).await;
        }
    };
    loop {
        // A change is pushed at once, or as soon as the connection's one frame a second allows.
        macro_rules! schedule {
            () => {
                if due.is_none() {
                    due = Some((tokio::time::Instant::now()).max(last_push + THROTTLE));
                }
            };
        }
        tokio::select! {
            _ = tokio::time::sleep_until(due.unwrap_or_else(tokio::time::Instant::now)), if due.is_some() => {
                due = None;
                loop_free().await;
                let frame = shared_frame(&state, &slot, Generation::now(&state)).await;
                seen = Some(frame.generation);
                if last_sent != Some(frame.digest) {
                    if sink.send(Message::Text(frame.text.clone())).await.is_err() {
                        break;
                    }
                    last_sent = Some(frame.digest);
                    last_push = tokio::time::Instant::now();
                }
            }
            _ = log_changes.changed() => schedule!(),
            _ = store_changes.changed() => schedule!(),
            // only what nobody announces: an expectation running out of time, a configuration change
            _ = fallback.tick() => if seen.is_none_or(|seen| Generation::now(&state).newer_than(&seen)) {
                schedule!()
            },
            changed = closing.changed() => {
                if changed.is_err() || *closing.borrow() {
                    break;
                }
            }
            incoming = source.next() => {
                loop_free().await;
                match incoming {
                    Some(Ok(Message::Text(text))) => match parse_filter(&state, &text) {
                        Ok(Some(request)) => {
                            let filter = if request.as_object().is_some_and(|o| o.is_empty()) { None } else { Some(request) };
                            slot = state.dashboard_frames.slot(filter);
                            let frame = shared_frame(&state, &slot, Generation::now(&state)).await;
                            seen = Some(frame.generation);
                            last_sent = Some(frame.digest);
                            last_push = tokio::time::Instant::now();
                            if sink.send(Message::Text(frame.text.clone())).await.is_err() {
                                break;
                            }
                        }
                        Ok(None) => {}
                        Err(message) => {
                            // Upstream answers a bad matcher with the error alone; a frame follows only when the log changed
                            // (the entry `parse_filter` logs for an unreadable matcher).
                            if sink.send(Message::text(json!({"error": message}).to_string())).await.is_err() {
                                break;
                            }
                        }
                    },
                    Some(Ok(Message::Ping(payload))) => {
                        let _ = sink.send(Message::Pong(payload)).await;
                    }
                    Some(Ok(Message::Close(frame))) => {
                        let _ = sink.send(Message::Close(frame)).await;
                        break;
                    }
                    // A binary or pong frame is `UnsupportedOperationException`: logged, and the channel closes.
                    Some(Ok(Message::Binary(_) | Message::Pong(_) | Message::Frame(_))) => {
                        caught(&state, "UnsupportedOperationException: frame types not supported");
                        break;
                    }
                    Some(Err(_)) | None => break,
                }
            }
        }
    }
}

fn digest(text: &str) -> u64 {
    use std::hash::{Hash, Hasher};
    let mut hasher = std::collections::hash_map::DefaultHasher::new();
    text.hash(&mut hasher);
    hasher.finish()
}

/// `exceptionCaught`: an ERROR entry naming the exception (upstream's carries its Java stack trace too).
fn caught(state: &State, exception: &str) {
    let entry = crate::recorded::LogEntry::new(crate::recorded::Kind::Error, "web socket server caught exception").text("web socket server caught exception");
    let _ = exception;
    state.log.message(entry);
}

#[cfg(test)]
mod spec_cache_tests {
    use super::*;

    /// A frame describes each OpenAPI expectation from its parsed spec. It reads the server's parse cache, as
    /// `DescriptionProcessor.buildOpenAPI` reads `OpenAPIParser`'s: a frame after an import parses nothing again.
    /// Without it each frame parsed the spec once per expectation, and an import of a few hundred operations kept
    /// the server busy for good.
    #[test]
    fn frames_read_specs_from_the_parse_cache() {
        let state = State::new(crate::Config::for_tests(), Vec::new());
        let spec = std::fs::read_to_string("upstream/mockserver/examples/java/src/main/resources/org/mockserver/openapi/openapi_petstore_example.json").unwrap();
        let body = serde_json::json!({ "specUrlOrPayload": spec }).to_string();
        let import = crate::request::HttpRequest {
            method: "PUT".into(),
            path: "/mockserver/openapi".into(),
            body: bytes::Bytes::from(body),
            ..Default::default()
        };
        let reply = crate::control::route(&state, &import).expect("the control plane answers an import");
        assert_eq!(reply.status, 201);
        // the spec as given, which each expectation shares: once, whatever the operation count
        let parsed = state.openapi_parses.parses();
        assert_eq!(parsed, 1, "the import parses its spec once, not once per operation");
        let first = frame_for(&state, None);
        let derived: Vec<usize> = state.dashboard_frames.openapi.lock().values().map(|(_, m)| Arc::as_ptr(m) as *const () as usize).collect();
        assert!(!derived.is_empty());
        let second = frame_for(&state, None);
        assert_eq!(state.openapi_parses.parses(), parsed, "a frame parses no spec the import parsed");
        assert!(first.text().contains("listPets"));
        assert_eq!(first.text(), second.text());
        // each expectation's request matchers are derived from its spec once, not again for each frame
        let again: Vec<usize> = state.dashboard_frames.openapi.lock().values().map(|(_, m)| Arc::as_ptr(m) as *const () as usize).collect();
        assert_eq!(derived, again);
    }

    fn import(state: &Arc<State>, spec: &str) {
        let body = serde_json::json!({ "specUrlOrPayload": spec }).to_string();
        let import = crate::request::HttpRequest { method: "PUT".into(), path: "/mockserver/openapi".into(), body: bytes::Bytes::from(body), ..Default::default() };
        assert_eq!(crate::control::route(state, &import).expect("the control plane answers an import").status, 201);
    }

    /// A frame holds each spec its expectations name once, whatever the number of expectations naming it: the spec in
    /// each row's value and the spec model in each row's description are written into the frame's text from one tree
    /// each. A frame built one tree of the spec and one of its model per row, three copies of each, and a frame over an
    /// import of 350 operations ran a 4 GiB server out of memory.
    #[test]
    fn a_frame_builds_each_spec_tree_once() {
        let state = State::new(crate::Config::for_tests(), Vec::new());
        let mut spec: Value = serde_json::from_str(
            &std::fs::read_to_string("upstream/mockserver/examples/java/src/main/resources/org/mockserver/openapi/openapi_petstore_example.json").unwrap(),
        )
        .unwrap();
        // a text the frame cuts, in the spec as in the model
        spec["info"]["description"] = Value::String("x".repeat(MAX_BODY_CHARACTERS + 10));
        import(&state, &spec.to_string());
        let built = || crate::shared_spec::TREES.with(Cell::get);
        let before = built();
        let frame = frame_for(&state, None);
        let first = frame.text();
        assert_eq!(built() - before, 2, "one tree of the spec and one of its model, for four rows and four log entries");
        // written in as text, as a tree put in each place writes it
        assert_eq!(first, frame.spliced_text());
        assert!(!first.contains("spec-ref") && !first.contains("frame-insert"));
        let second = frame_for(&state, None).text();
        assert_eq!(built() - before, 2, "a later frame builds no spec tree again");
        assert_eq!(first, second);
        let kept = state.log.retained_spliced();
        assert_eq!(kept, 0, "no log entry keeps a tree of the spec it names");
        // the frame as one tree per row writes it
        let per_row = frame_for_sharing(&state, None, false).text();
        assert_eq!(first, per_row);
        assert!(first.contains("truncatedExpectation") && first.contains("listPets"));
    }

    /// Peak memory of a frame after importing the spec at `FRAME_MEMORY_SPEC` (a measurement, not a check; run alone).
    #[test]
    #[ignore = "a measurement: FRAME_MEMORY_SPEC=<spec> cargo test --lib frame_memory -- --ignored --nocapture"]
    fn frame_memory() {
        fn peak_mib() -> f64 {
            let mut usage = std::mem::MaybeUninit::<libc::rusage>::zeroed();
            // SAFETY: `usage` is a valid, writable rusage for getrusage to fill.
            unsafe { libc::getrusage(libc::RUSAGE_SELF, usage.as_mut_ptr()) };
            // SAFETY: zero-initialised and filled by getrusage above.
            let max = unsafe { usage.assume_init() }.ru_maxrss as f64;
            if cfg!(target_os = "macos") { max / 1048576.0 } else { max / 1024.0 }
        }
        let spec = std::fs::read_to_string(std::env::var("FRAME_MEMORY_SPEC").expect("FRAME_MEMORY_SPEC")).unwrap();
        let state = State::new(crate::Config::for_tests(), Vec::new());
        import(&state, &spec);
        eprintln!("after import: peak {:.0} MiB", peak_mib());
        let share = std::env::var_os("FRAME_MEMORY_PER_ROW").is_none();
        let text = frame_for_sharing(&state, None, share).text();
        eprintln!("after frame (share {share}): peak {:.0} MiB, frame {} bytes", peak_mib(), text.len());
    }
}

#[cfg(test)]
mod shared_frame_tests {
    use super::*;

    fn put_expectation(state: &Arc<State>, body: Value) {
        let request = crate::request::HttpRequest {
            method: "PUT".into(),
            path: "/mockserver/expectation".into(),
            body: bytes::Bytes::from(body.to_string()),
            ..Default::default()
        };
        assert_eq!(crate::control::route(state, &request).expect("the control plane answers").status, 201);
    }

    /// Open dashboards on an unchanged state cost nothing: a frame is built when the state moved on since the last
    /// one for that filter, and connections with equal filters share it. Each connection built its own on every
    /// change and on a one-second tick while idle, so N dashboards on a large state cost N full builds a second.
    #[tokio::test]
    async fn a_frame_is_built_once_per_state_and_filter() {
        let state = State::new(crate::Config::for_tests(), Vec::new());
        // what a connection holds while it is open
        let (_log, _store) = (state.log.changes.subscribe(), state.store.changes.subscribe());
        let (a, b) = (state.dashboard_frames.slot(None), state.dashboard_frames.slot(None));
        let first = shared_frame(&state, &a, Generation::now(&state)).await;
        let same = shared_frame(&state, &b, Generation::now(&state)).await;
        assert!(Arc::ptr_eq(&first, &same), "equal filters share one frame");
        assert_eq!(state.dashboard_frames.builds(), 1);
        assert!(!Generation::now(&state).newer_than(&first.generation), "an unchanged state needs no frame");

        put_expectation(&state, json!({"httpRequest": {"path": "/later"}, "httpResponse": {"body": "x"}}));
        assert!(Generation::now(&state).newer_than(&first.generation));
        let second = shared_frame(&state, &b, Generation::now(&state)).await;
        assert!(second.text.contains("/later"));
        shared_frame(&state, &a, Generation::now(&state)).await;
        assert_eq!(state.dashboard_frames.builds(), 2, "a change is built once for both");

        let other = state.dashboard_frames.slot(Some(json!({"path": "/other"})));
        shared_frame(&state, &other, Generation::now(&state)).await;
        assert_eq!(state.dashboard_frames.builds(), 3, "another filter has its own frame");
    }

    /// An expectation reaching its time to live is announced by nobody; the generation still moves, so an idle
    /// dashboard drops it as it did when it rebuilt every second.
    #[tokio::test]
    async fn an_expectation_running_out_of_time_moves_the_generation() {
        let state = State::new(crate::Config::for_tests(), Vec::new());
        let (_log, _store) = (state.log.changes.subscribe(), state.store.changes.subscribe());
        state.clock.freeze(None);
        put_expectation(&state, json!({"httpRequest": {"path": "/brief"}, "httpResponse": {}, "timeToLive": {"timeUnit": "SECONDS", "timeToLive": 5}}));
        let slot = state.dashboard_frames.slot(None);
        let frame = shared_frame(&state, &slot, Generation::now(&state)).await;
        assert!(frame.text.contains("/brief"));
        state.clock.advance(6_000).unwrap();
        assert!(Generation::now(&state).newer_than(&frame.generation));
        let expired = shared_frame(&state, &slot, Generation::now(&state)).await;
        assert!(!expired.text.contains("activeExpectations\""), "{}", expired.text);
    }

    async fn traffic(state: &Arc<State>, requests: usize) {
        let expectations: Vec<Value> = (0..20)
            .map(|i| json!({"httpRequest": {"method": "GET", "path": format!("/api/resource{i}")}, "httpResponse": {"statusCode": 200, "body": format!("{{\"id\":{i}}}")}}))
            .collect();
        put_expectation(state, Value::Array(expectations));
        // a fifth of them match nothing
        for i in 0..requests {
            let request = HttpRequest { method: "GET".into(), path: format!("/api/resource{}", i % 25), ..Default::default() };
            crate::handler::dispatch(state, Arc::new(request), &Default::default()).await;
        }
    }

    fn logged(state: &State) -> usize {
        state.log.with_dashboard_log(|_| true, None::<fn(&Value) -> bool>, Some(state.first_port()), &state.config, |log| log.len())
    }

    /// A frame renders the log entries it shows, not every entry of the log: its walk takes the newest few hundred
    /// and passes over the rest by their type, read without rendering. Every entry of a log of 65,000 was rendered as
    /// JSON for each frame, and the first frame over 5000 expectations and 20,000 requests took 0.87 s against Java's
    /// 0.54 s. The frame is the one rendering every entry gives.
    #[tokio::test]
    async fn a_frame_renders_only_the_entries_it_shows() {
        let state = State::new(crate::Config::for_tests(), Vec::new());
        traffic(&state, 1500).await;
        let logged = logged(&state);
        assert!(logged >= 3000, "{logged}");
        let before = WALK_RENDERS.with(Cell::get);
        let lazy = frame_for(&state, None).text();
        let rendered = WALK_RENDERS.with(Cell::get) - before;
        // the entries of the newest hundred requests (a request unmatched logs one line per expectation it missed)
        assert!(rendered * 10 < logged, "{rendered} of {logged} entries rendered");
        EAGER.with(|e| e.set(true));
        let eager = frame_for(&state, None).text();
        EAGER.with(|e| e.set(false));
        assert!(lazy.contains("recordedRequests") && lazy.contains("logMessages"));
        assert_eq!(lazy, eager);
        // a filter walks the same way
        let filter = json!({"path": "/api/resource3"});
        let lazy = frame_for(&state, Some(&filter)).text();
        EAGER.with(|e| e.set(true));
        let eager = frame_for(&state, Some(&filter)).text();
        EAGER.with(|e| e.set(false));
        assert_eq!(lazy, eager);
    }

    /// Each entry's count of equal entries before it is the one counting over the whole log gives, also where equal
    /// entries repeat.
    #[tokio::test]
    async fn lazy_occurrences_count_as_the_whole_log_does() {
        let state = State::new(crate::Config::for_tests(), Vec::new());
        traffic(&state, 200).await;
        // lines with no correlation id, logged within a millisecond of each other
        for _ in 0..50 {
            state.log.message(crate::log_entry::LogEntry::new(crate::log_entry::Kind::Info, "the same line"));
        }
        traffic(&state, 50).await;
        state.log.with_dashboard_log(|_| true, None::<fn(&Value) -> bool>, Some(state.first_port()), &state.config, |log| {
            let raw: Vec<Value> = (0..log.len()).map(|i| log.json(i).clone()).collect();
            let whole: Vec<usize> = occurrences(&state, &raw).into_iter().map(|(o, _)| o).collect();
            let lazy = LazyOccurrences::new(&state, log);
            let counted: Vec<usize> = (0..lazy.shown.len() as u32).map(|p| lazy.occurrence(p)).collect();
            assert!(whole.iter().any(|&o| o > 0), "some entries repeat");
            assert_eq!(counted, whole);
        });
    }

    /// A slot lives as long as a connection holds it.
    #[test]
    fn slots_of_closed_connections_are_forgotten() {
        let state = State::new(crate::Config::for_tests(), Vec::new());
        let slot = state.dashboard_frames.slot(Some(json!({"path": "/a"})));
        assert!(Arc::ptr_eq(&slot, &state.dashboard_frames.slot(Some(json!({"path": "/a"})))));
        drop(slot);
        let _kept = state.dashboard_frames.slot(None);
        assert_eq!(state.dashboard_frames.slots.lock().len(), 1);
    }
}
