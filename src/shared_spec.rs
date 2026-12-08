//! The spec an OpenAPI request definition names (`specUrlOrPayload`), held once for every expectation, matcher and log
//! entry that names it, as upstream's `OpenAPIDefinition`s share one `String`. `PUT /mockserver/openapi` makes an
//! expectation per operation, each naming the whole spec: held per expectation, with a tree of it many times its size
//! in each one's canonical form and log entry, a 220 KB spec of 350 operations outgrew a 4 GiB container.
//!
//! What holds a spec keeps its JSON with [`MARKER`] in the spec's place and an `Arc` of the [`SharedSpec`]; reading the
//! JSON puts the spec back ([`SharedSpec::splice_input`], [`SharedSpec::splice_canonical`]), for that read only.

use std::sync::{Arc, Mutex, OnceLock, Weak};

use serde_json::Value;

/// What stands in a held JSON for the spec it names. A client could send it (its NULs escaped), but a definition naming
/// it is never taken for a shared one ([`take_from_input`]), and a marker is put back only where a spec is held beside
/// the JSON; a text holding more markers than specs is written from the forms with their specs put back
/// ([`Written::new`]).
pub const MARKER: &str = "\u{0}shared-spec\u{0}";

/// One spec's text, and what is derived from it once for all who hold it.
pub struct SharedSpec {
    text: Box<str>,
    /// The canonical form's spec ([`canonical_value`]) written as `PUT /mockserver/openapi` and `retrieve` print it,
    /// two levels deep: inside an expectation of a list. Made when first written.
    listed: OnceLock<Listed>,
    /// `OpenAPIDefinition.getSpecUrlOrPayload().length()` as the heap estimate counts it (`store::heap_size`).
    weight: OnceLock<u64>,
}

/// [`SharedSpec::listed_text`] and its measure ([`SharedSpec::measure`]).
struct Listed {
    text: String,
    units: usize,
    wide: bool,
}

/// The specs held now, so that every holder of the same text shares one. Few at a time: the live ones are compared
/// by length, then by content.
static HELD: Mutex<Vec<Weak<SharedSpec>>> = Mutex::new(Vec::new());

impl SharedSpec {
    /// The held spec of this text, or a new one: an import's expectations and later ones naming the same spec share it.
    pub fn of(text: String) -> Arc<SharedSpec> {
        let mut held = HELD.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        held.retain(|w| w.strong_count() > 0);
        if let Some(found) = held.iter().filter_map(Weak::upgrade).find(|s| *s.text == *text) {
            return found;
        }
        let spec = Arc::new(SharedSpec { text: text.into_boxed_str(), listed: OnceLock::new(), weight: OnceLock::new() });
        held.push(Arc::downgrade(&spec));
        spec
    }

    pub fn text(&self) -> &str {
        &self.text
    }

    /// The spec as a canonical form holds it (`OpenAPIDefinitionDTOSerializer`): a JSON payload as an object, anything
    /// else as a string.
    pub fn canonical_value(&self) -> Value {
        #[cfg(test)]
        TREES.with(|t| t.set(t.get() + 1));
        if self.text.trim().starts_with('{') {
            crate::json::parse_lenient(self.text.as_bytes()).unwrap_or_else(|_| Value::String(self.text.to_string()))
        } else {
            Value::String(self.text.to_string())
        }
    }

    /// [`SharedSpec::canonical_value`] pretty-printed at the depth of an expectation's `httpRequest.specUrlOrPayload`
    /// in a list of expectations, made once.
    pub fn listed_text(&self) -> &str {
        &self.listed().text
    }

    fn listed(&self) -> &Listed {
        self.listed.get_or_init(|| {
            let mut text = String::new();
            crate::json::pretty_into_at(&mut text, &self.canonical_value(), 2);
            let (units, wide) = (utf16_units(&text), has_wide(&text));
            Listed { text, units, wide }
        })
    }

    /// `OpenAPIDefinition.getSpecUrlOrPayload().length()` of the canonical form's spec.
    pub fn weight(&self) -> u64 {
        *self.weight.get_or_init(|| match self.canonical_value() {
            Value::String(s) => s.encode_utf16().count() as u64,
            other => crate::json::pretty(&other).encode_utf16().count() as u64,
        })
    }

    /// The marker at `/httpRequest/specUrlOrPayload` of an expectation in input form replaced by the spec.
    pub fn splice_input(&self, expectation: &mut Value) {
        if let Some(slot) = Self::slot(expectation.get_mut("httpRequest")) {
            *slot = Value::String(self.text.to_string());
        }
    }

    /// The marker at `/httpRequest/specUrlOrPayload` of an expectation in canonical form replaced by the spec's
    /// canonical value.
    pub fn splice_canonical(&self, expectation: &mut Value) {
        self.splice_definition(expectation.get_mut("httpRequest"));
    }

    /// The marker at `specUrlOrPayload` of a canonical request definition replaced by the spec's canonical value.
    pub fn splice_definition(&self, definition: Option<&mut Value>) {
        if let Some(slot) = Self::slot(definition) {
            *slot = self.canonical_value();
        }
    }

    fn slot(definition: Option<&mut Value>) -> Option<&mut Value> {
        definition?.get_mut("specUrlOrPayload").filter(|v| v.as_str() == Some(MARKER))
    }
}

/// What stands for `spec` in a JSON value that leaves the place of the spec's holders (the dashboard's log entries): the
/// process's random tag and the spec's address, which whoever writes the value resolves from the specs it was given
/// with it ([`reference_address`]).
pub fn reference(spec: &Arc<SharedSpec>) -> Value {
    Value::String(format!("{}{}\u{0}", reference_prefix(), Arc::as_ptr(spec) as usize))
}

/// The start of every [`reference`].
pub fn reference_prefix() -> &'static str {
    static PREFIX: std::sync::LazyLock<String> = std::sync::LazyLock::new(|| format!("\u{0}spec-ref\u{0}{}\u{0}", uuid::Uuid::new_v4().simple()));
    &PREFIX
}

/// The address a [`reference`] names, `None` when `text` is not one.
pub fn reference_address(text: &str) -> Option<usize> {
    text.strip_prefix(reference_prefix())?.strip_suffix('\u{0}')?.parse().ok()
}

/// `"specUrlOrPayload" : "<MARKER>"` as the pretty printer writes a held definition's spec field.
fn written_marker() -> &'static str {
    static WRITTEN: std::sync::LazyLock<String> =
        std::sync::LazyLock::new(|| format!("\"specUrlOrPayload\" : {}", crate::json::pretty(&Value::String(MARKER.into()))));
    &WRITTEN
}

/// Where pretty-printed text holds [`written_marker`]: each one's start and its formatter depth (the indentation of
/// its line, two spaces a level).
fn written_markers(text: &str) -> Vec<(usize, usize)> {
    let marker = written_marker();
    let mut out = Vec::new();
    let mut from = 0;
    while let Some(at) = text[from..].find(marker) {
        let start = from + at;
        let line = text[..start].rfind('\n').map_or(0, |n| n + 1);
        let depth = text[line..start].bytes().take_while(|b| *b == b' ').count() / 2;
        out.push((start, depth));
        from = start + marker.len();
    }
    out
}

impl SharedSpec {
    /// [`SharedSpec::canonical_value`] pretty-printed at formatter depth `depth`.
    fn text_at(&self, depth: usize) -> std::borrow::Cow<'_, str> {
        if depth == 2 {
            return std::borrow::Cow::Borrowed(self.listed_text());
        }
        let mut out = String::new();
        crate::json::pretty_into_at(&mut out, &self.canonical_value(), depth);
        std::borrow::Cow::Owned(out)
    }
}

/// Pretty-printed JSON whose held definitions name their specs as [`MARKER`], ready to have them written in: the
/// `n`-th marker stands for `specs[n]` (the order the text holds the definitions in).
pub struct Written<'a> {
    text: &'a str,
    markers: Vec<(usize, usize)>,
    specs: &'a [Arc<SharedSpec>],
}

impl<'a> Written<'a> {
    /// `None` when the text does not hold one marker per spec: a definition naming the marker itself, which the caller
    /// writes from the spliced forms instead.
    pub fn new(text: &'a str, specs: &'a [Arc<SharedSpec>]) -> Option<Written<'a>> {
        let markers = written_markers(text);
        (markers.len() == specs.len()).then_some(Written { text, markers, specs })
    }

    /// What the text weighs once its specs are written in, as a Java `String` holds it: its UTF-16 length, times two when
    /// a character needs more than a byte (`COMPACT_STRINGS`' UTF-16 coder).
    pub fn java_bytes(&self) -> usize {
        let marker = written_marker();
        let mut units = utf16_units(self.text) - self.markers.len() * utf16_units(marker);
        let mut wide = has_wide(self.text);
        for ((_, depth), spec) in self.markers.iter().zip(self.specs) {
            let (spec_units, spec_wide) = spec.measure(*depth);
            units += utf16_units("\"specUrlOrPayload\" : ") + spec_units;
            wide |= spec_wide;
        }
        if wide { units * 2 } else { units }
    }

    /// The text with every spec written in.
    pub fn into_string(self) -> String {
        if self.markers.is_empty() {
            return self.text.to_string();
        }
        let marker = written_marker();
        let texts: Vec<_> = self.markers.iter().zip(self.specs).map(|((_, depth), spec)| spec.text_at(*depth)).collect();
        let mut out = String::with_capacity(self.text.len() + texts.iter().map(|t| t.len()).sum::<usize>());
        let mut from = 0;
        for ((start, _), text) in self.markers.iter().zip(&texts) {
            out.push_str(&self.text[from..*start]);
            out.push_str("\"specUrlOrPayload\" : ");
            out.push_str(text);
            from = start + marker.len();
        }
        out.push_str(&self.text[from..]);
        out
    }
}

/// What `text` weighs as a Java `String` (see [`Written::java_bytes`]).
pub fn java_bytes_of(text: &str) -> usize {
    if has_wide(text) { utf16_units(text) * 2 } else { utf16_units(text) }
}

fn utf16_units(s: &str) -> usize {
    // ASCII is one unit a byte; only the rest needs decoding
    if s.is_ascii() { s.len() } else { s.encode_utf16().count() }
}

fn has_wide(s: &str) -> bool {
    !s.is_ascii() && s.chars().any(|c| u32::from(c) > 0xFF)
}

impl SharedSpec {
    /// [`SharedSpec::text_at`]'s UTF-16 length and whether a character of it needs more than a byte.
    fn measure(&self, depth: usize) -> (usize, bool) {
        if depth == 2 {
            let listed = self.listed();
            return (listed.units, listed.wide);
        }
        let text = self.text_at(depth);
        (utf16_units(&text), has_wide(&text))
    }
}

#[cfg(test)]
thread_local! {
    /// How many trees of a spec or of its model this thread built: tests pin how often reads build one.
    pub(crate) static TREES: std::cell::Cell<usize> = const { std::cell::Cell::new(0) };
}

thread_local! {
    /// The spec of the definition whose matcher is being compiled on this thread ([`while_compiling`]).
    static COMPILING: std::cell::RefCell<Option<Arc<SharedSpec>>> = const { std::cell::RefCell::new(None) };
}

/// Runs `f`, a compilation of a definition holding [`MARKER`], with `spec` as what the marker stands for
/// ([`resolved_text`]).
pub fn while_compiling<R>(spec: Option<&Arc<SharedSpec>>, f: impl FnOnce() -> R) -> R {
    let previous = COMPILING.with(|c| c.replace(spec.cloned()));
    let result = f();
    COMPILING.with(|c| *c.borrow_mut() = previous);
    result
}

/// The spec text a definition's `specUrlOrPayload` names: the marker resolved to the spec being compiled, else
/// [`crate::openapi::spec_text`].
pub fn resolved_text(v: &Value) -> Option<String> {
    if v.as_str() == Some(MARKER)
        && let Some(spec) = COMPILING.with(|c| c.borrow().clone())
    {
        return Some(spec.text.to_string());
    }
    crate::openapi::spec_text(v)
}

/// The spec an expectation in input form names, taken out of it: [`MARKER`] in its place, and the spec shared. `None`,
/// and the expectation as it was, when it names none or names it otherwise than as a non-blank string.
pub fn take_from_input(expectation: &mut serde_json::Map<String, Value>) -> Option<Arc<SharedSpec>> {
    let slot = expectation.get_mut("httpRequest")?.as_object_mut()?.get_mut("specUrlOrPayload")?;
    if !slot.as_str().is_some_and(|s| !s.trim().is_empty() && s != MARKER) {
        return None;
    }
    let Value::String(text) = std::mem::replace(slot, Value::String(MARKER.to_string())) else { unreachable!("checked above") };
    Some(SharedSpec::of(text))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn the_same_text_is_held_once() {
        let a = SharedSpec::of("{\"openapi\":\"3.0.0\",\"x-test\":\"held once\"}".into());
        let b = SharedSpec::of("{\"openapi\":\"3.0.0\",\"x-test\":\"held once\"}".into());
        assert!(Arc::ptr_eq(&a, &b));
        let c = SharedSpec::of("{\"openapi\":\"3.0.0\",\"x-test\":\"another\"}".into());
        assert!(!Arc::ptr_eq(&a, &c));
    }

    #[test]
    fn a_taken_spec_splices_back_in_both_forms() {
        let text = "{\"openapi\": \"3.0.0\", \"paths\": {}}";
        let mut input = json!({"httpRequest": {"specUrlOrPayload": text, "operationId": "x"}});
        let spec = take_from_input(input.as_object_mut().unwrap()).unwrap();
        assert_eq!(input["httpRequest"]["specUrlOrPayload"], MARKER);
        let mut back = input.clone();
        spec.splice_input(&mut back);
        assert_eq!(back, json!({"httpRequest": {"specUrlOrPayload": text, "operationId": "x"}}));
        let mut canonical = input;
        spec.splice_canonical(&mut canonical);
        assert_eq!(canonical["httpRequest"]["specUrlOrPayload"], json!({"openapi": "3.0.0", "paths": {}}));
    }

    /// A list written with its specs written in reads as the list of the spliced forms written whole, at any depth.
    #[test]
    fn written_specs_read_as_the_spliced_forms_written() {
        let one = SharedSpec::of(r#"{"openapi": "3.0.0", "info": {"title": "Ünïcødé ✓", "x": []}, "paths": {}, "n": [1, 2.50, {"a": {}}]}"#.into());
        let two = SharedSpec::of("https://example.com/other.yaml".into());
        let marked = json!([
            {"id": "a", "httpRequest": {"specUrlOrPayload": MARKER, "operationId": "x"}, "httpResponse": {"statusCode": 200}},
            {"id": "b", "httpRequest": {"path": "/plain"}},
            {"id": "c", "httpRequest": {"specUrlOrPayload": MARKER}, "metadata": {"k": "v"}}
        ]);
        let specs = vec![one.clone(), two.clone()];
        let mut spliced = marked.clone();
        one.splice_canonical(&mut spliced[0]);
        two.splice_canonical(&mut spliced[2]);
        for wrap in [false, true] {
            let wrapped = |v: Value| if wrap { json!({"expectations": v, "loadProblems": []}) } else { v };
            let text = crate::json::pretty_expectations_owned(wrapped(marked.clone()));
            let written = Written::new(&text, &specs).unwrap();
            let expected = crate::json::pretty_expectations_owned(wrapped(spliced.clone()));
            assert_eq!(written.java_bytes(), expected.encode_utf16().count() * 2, "a character past Latin-1 makes every one two bytes");
            assert_eq!(written.into_string(), expected);
        }
        // one marker too many: the caller writes the spliced forms instead
        let text = crate::json::pretty_expectations_owned(marked);
        assert!(Written::new(&text, &specs[..1]).is_none());
    }

    #[test]
    fn a_url_stays_a_string() {
        let spec = SharedSpec::of("https://example.com/petstore.yaml".into());
        assert_eq!(spec.canonical_value(), json!("https://example.com/petstore.yaml"));
    }
}
