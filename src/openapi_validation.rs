//! OpenAPI contract validation of traffic (`OpenAPIRequestValidator`, `OpenAPIResponseValidator`,
//! `OpenApiTrafficValidator`): a request against the operation its method and path select, a response against
//! that operation's declared responses, each failure a human-readable line.

use std::sync::{Arc, LazyLock};

use parking_lot::Mutex;
use rustc_hash::FxHashMap;
use serde_json::{Value, json};

use crate::matcher::json_schema_report;
use crate::request::{self, HttpRequest, MultiMap};

/// A parsed spec with what every validated message reads from it derived once: its path templates split for
/// matching, and its operations by id.
struct Spec {
    openapi: Value,
    /// `paths`' templates in declaration order.
    templates: Box<[Template]>,
    /// Operation id to `(section, template or webhook name, method)`, the first declared winning (`paths` before
    /// `webhooks`, methods in `mapOperations`' order).
    operations: FxHashMap<Box<str>, (&'static str, Box<str>, &'static str)>,
}

/// The methods an operation may sit under, in `mapOperations`' order, and the same in upper case.
const METHODS: [&str; 8] = ["get", "put", "post", "patch", "delete", "head", "options", "trace"];
const VERBS: [&str; 8] = ["GET", "PUT", "POST", "PATCH", "DELETE", "HEAD", "OPTIONS", "TRACE"];

impl Spec {
    fn new(openapi: Value) -> Self {
        let templates = openapi.get("paths").and_then(Value::as_object).into_iter().flatten().map(|(t, _)| Template::new(t)).collect();
        let mut operations = FxHashMap::default();
        for section in ["paths", "webhooks"] {
            for (name, item) in openapi.get(section).and_then(Value::as_object).into_iter().flatten() {
                for m in METHODS {
                    if let Some(id) = item.get(m).filter(|o| o.is_object()).and_then(|o| o.get("operationId")).and_then(Value::as_str) {
                        operations.entry(Box::from(id)).or_insert_with(|| (section, Box::from(name.as_str()), m));
                    }
                }
            }
        }
        Spec { openapi, templates, operations }
    }

    /// The operation whose id is `operation_id`.
    fn operation(&self, operation_id: &str) -> Option<&Value> {
        let (section, name, method) = self.operations.get(operation_id)?;
        self.openapi.get(*section)?.get(&**name)?.get(*method)
    }
}

/// A path template as `OpenApiTrafficValidator.pathMatches` reads it: the literal text around its placeholders,
/// each a `{`, one or more characters other than `}`, and a `}` (Java's `\{[^}]+}`).
struct Template {
    key: Box<str>,
    /// One more literal than there are placeholders; a placeholder sits between each two.
    literals: Box<[Box<str>]>,
}

impl Template {
    fn new(template: &str) -> Self {
        #[cfg(test)]
        tests::TEMPLATES_DERIVED.with(|n| n.set(n.get() + 1));
        let bytes = template.as_bytes();
        let mut literals = Vec::new();
        let (mut literal_start, mut at) = (0, 0);
        while let Some(open) = bytes[at..].iter().position(|b| *b == b'{').map(|i| at + i) {
            match bytes[open + 1..].iter().position(|b| *b == b'}') {
                // no `}` after it: no placeholder further on either
                None => break,
                // `{}` is none; the search resumes after its `{`
                Some(0) => at = open + 1,
                Some(n) => {
                    literals.push(Box::from(&template[literal_start..open]));
                    literal_start = open + n + 2;
                    at = literal_start;
                }
            }
        }
        literals.push(Box::from(&template[literal_start..]));
        Template { key: template.into(), literals: literals.into() }
    }

    fn placeholders(&self) -> usize {
        self.literals.len() - 1
    }

    /// Whether the whole of `path` matches, each placeholder standing for one or more characters other than `/`.
    fn matches(&self, path: &str) -> bool {
        let (first, rest) = self.literals.split_first().expect("one literal at least");
        path.as_bytes().strip_prefix(first.as_bytes()).is_some_and(|tail| placeholders_match(rest, tail))
    }
}

/// Whether `tail` is a placeholder, `literals[0]`, a placeholder, `literals[1]`… ending with the last literal; the
/// empty `tail` when `literals` is empty.
fn placeholders_match(literals: &[Box<str>], tail: &[u8]) -> bool {
    let Some((literal, rest)) = literals.split_first() else { return tail.is_empty() };
    let run = tail.iter().position(|b| *b == b'/').unwrap_or(tail.len());
    (1..=run).any(|taken| tail[taken..].strip_prefix(literal.as_bytes()).is_some_and(|after| placeholders_match(rest, after)))
}

/// Parsed specs by their text (`OpenAPIParser`'s cache).
fn spec(spec_url_or_payload: &str) -> Result<Arc<Spec>, String> {
    type Parsed = (Box<str>, Arc<Spec>);
    static CACHE: LazyLock<Mutex<Vec<Parsed>>> = LazyLock::new(Default::default);
    if let Some((_, v)) = CACHE.lock().iter().find(|(k, _)| **k == *spec_url_or_payload) {
        return Ok(v.clone());
    }
    let mut openapi = crate::openapi::load(spec_url_or_payload)?;
    crate::openapi::add_missing_operation_ids(&mut openapi);
    let parsed = Arc::new(Spec::new(openapi));
    let mut cache = CACHE.lock();
    if cache.len() >= 16 {
        cache.remove(0);
    }
    cache.push((spec_url_or_payload.into(), parsed.clone()));
    Ok(parsed)
}

/// How [`find_operation`] picks among the path templates a path matches.
#[derive(Clone, Copy, PartialEq, Eq)]
enum Precedence {
    /// The one with fewest placeholders, ties in declaration order (`OpenAPIRequestValidator.findMatchingOperation`).
    MostSpecific,
    /// The first declared (`HttpForwardValidateActionHandler.findOperationId`).
    Declared,
}

/// The operation `method` and `path` select: among the path templates that match `path` and declare `method`, the
/// one `precedence` picks. `(template, METHOD, operation)`.
fn find_operation<'a>(spec: &'a Spec, path: &str, method: &str, precedence: Precedence) -> Option<(&'a str, &'static str, &'a Value)> {
    let paths = spec.openapi.get("paths")?.as_object()?;
    let index = METHODS.iter().position(|m| m.eq_ignore_ascii_case(method))?;
    let mut best: Option<(&Template, &Value)> = None;
    for template in &spec.templates {
        // a later template wins only with fewer placeholders
        if best.is_some_and(|(b, _)| b.placeholders() <= template.placeholders()) || !template.matches(path) {
            continue;
        }
        let Some(operation) = paths.get(&*template.key).and_then(|item| item.get(METHODS[index])).filter(|o| o.is_object()) else { continue };
        best = Some((template, operation));
        if precedence == Precedence::Declared {
            break;
        }
    }
    best.map(|(template, operation)| (&*template.key, VERBS[index], operation))
}

fn schema_of(v: &Value) -> Option<Value> {
    v.get("schema").filter(|s| s.is_object()).map(crate::openapi::json_schema)
}

/// The media type entry a message's `Content-Type` selects: its base type, else JSON, else `*/*`, else the first.
fn media<'a>(content: &'a Value, content_type: Option<&str>) -> Option<&'a Value> {
    let content = content.as_object()?;
    let base = content_type.map(|c| c.split(';').next().unwrap_or_default().trim().to_string());
    base.and_then(|b| content.get(&b)).or_else(|| content.get("application/json")).or_else(|| content.get("*/*")).or_else(|| content.values().next())
}

fn primary_type(schema: &Value) -> Option<String> {
    match schema.get("type") {
        Some(Value::String(t)) => Some(t.clone()),
        Some(Value::Array(types)) => types.iter().filter_map(Value::as_str).find(|t| *t != "null").map(str::to_string),
        _ => None,
    }
}

/// `validate(spec, request)`: every way `request` breaks the operation it selects.
pub fn validate_request(spec_url_or_payload: &str, request: &HttpRequest, matched_template: Option<&str>) -> Vec<String> {
    let spec = match spec(spec_url_or_payload) {
        Ok(o) => o,
        Err(e) => return vec![format!("OpenAPI request validation failed: {e}")],
    };
    let path = if request.path.is_empty() { "/" } else { &request.path };
    let method = if request.method.is_empty() { "get" } else { &request.method };
    let Some((template, _, operation)) = find_operation(&spec, path, method, Precedence::MostSpecific) else {
        return vec![format!("no operation found matching {} {path} in OpenAPI spec", method.to_ascii_uppercase())];
    };
    operation_errors(operation, request, matched_template.unwrap_or(template))
}

/// [`validate_request`] once the operation is found: its parameters, path ones read through `template`, and its
/// request body.
fn operation_errors(operation: &Value, request: &HttpRequest, template: &str) -> Vec<String> {
    let mut errors = Vec::new();
    validate_parameters(operation, request, template, &mut errors);
    validate_request_body(operation, request, &mut errors);
    errors
}

fn path_values(template: &str, path: &str) -> Vec<(String, String)> {
    let (t, p): (Vec<&str>, Vec<&str>) = (template.split('/').collect(), path.split('/').collect());
    if t.len() != p.len() {
        return Vec::new();
    }
    t.iter()
        .zip(p)
        .filter(|(t, v)| t.len() > 2 && t.starts_with('{') && t.ends_with('}') && !v.trim().is_empty())
        .map(|(t, v)| (t[1..t.len() - 1].to_string(), v.to_string()))
        .collect()
}

fn validate_parameters(operation: &Value, request: &HttpRequest, template: &str, errors: &mut Vec<String>) {
    let Some(parameters) = operation.get("parameters").and_then(Value::as_array) else { return };
    let path_values = path_values(template, &request.path);
    for parameter in parameters {
        let (Some(name), Some(location)) = (parameter.get("name").and_then(Value::as_str), parameter.get("in").and_then(Value::as_str)) else { continue };
        let required = location == "path" || parameter.get("required").and_then(Value::as_bool) == Some(true);
        let value: Option<String> = match location {
            "query" => request.query.iter().find(|(k, _)| k == name).map(|(_, vs)| vs.first().cloned().unwrap_or_default()),
            "header" => request.first_header(name).map(str::to_string),
            "cookie" => request.cookies.iter().find(|(k, _)| k == name).map(|(_, v)| v.clone()),
            "path" => path_values.iter().find(|(k, _)| k == name).map(|(_, v)| v.clone()),
            _ => None,
        };
        let schema = parameter.get("schema").filter(|s| s.is_object());
        // Style-serialised arrays and objects are rebuilt into JSON (`OpenApiStyleParameterDeserializer`); a value
        // that cannot be rebuilt soundly is only checked for presence (fail-open).
        if let Some(schema) = schema.filter(|s| matches!(primary_type(s).as_deref(), Some("array" | "object"))) {
            let (present, rebuilt) = style::deserialize(parameter, location, name, schema, request, &path_values);
            if !present && value.is_none() {
                if required {
                    errors.push(format!("required {location} parameter '{name}' is missing"));
                }
                continue;
            }
            if let Some(rebuilt) = rebuilt {
                let report = json_schema_report(&crate::openapi::json_schema(schema), &rebuilt);
                if !report.trim().is_empty() {
                    errors.push(format!("{location} parameter '{name}' validation error: {report}"));
                }
            }
            continue;
        }
        let Some(value) = value else {
            if required {
                errors.push(format!("required {location} parameter '{name}' is missing"));
            }
            continue;
        };
        let Some(schema) = schema else { continue };
        let json_schema = crate::openapi::json_schema(schema);
        let coerced = match primary_type(schema).as_deref() {
            Some("integer" | "number") if is_number(&value) => value.clone(),
            Some("boolean") if value == "true" || value == "false" => value.clone(),
            None => continue,
            _ => Value::String(value.clone()).to_string(),
        };
        let report = json_schema_report(&json_schema, &coerced);
        if !report.trim().is_empty() {
            errors.push(format!("{location} parameter '{name}' validation error: {report}"));
        }
    }
}

/// `OpenApiStyleParameterDeserializer`: an array or object parameter, serialised by its `style` and `explode`,
/// rebuilt into a JSON literal whose scalars are coerced by the item or property type.
mod style {
    use serde_json::Value;

    use super::{is_number, primary_type};
    use crate::request::HttpRequest;

    /// `(present, json)`: `json` is None when the value cannot be rebuilt soundly (the schema check is skipped).
    pub(super) fn deserialize(parameter: &Value, location: &str, name: &str, schema: &Value, request: &HttpRequest, path_values: &[(String, String)]) -> (bool, Option<String>) {
        let style = parameter.get("style").and_then(Value::as_str).map(str::to_string).unwrap_or_else(|| {
            if matches!(location, "path" | "header") { "simple" } else { "form" }.to_string()
        });
        let explode = parameter.get("explode").and_then(Value::as_bool).unwrap_or(style == "form");
        let path_value = path_values.iter().find(|(k, _)| k == name).map(|(_, v)| v.as_str());
        if primary_type(schema).as_deref() == Some("array") {
            array(location, name, schema, &style, explode, request, path_value)
        } else {
            object(location, name, schema, &style, explode, request, path_value)
        }
    }

    fn primitive(t: Option<&str>) -> bool {
        matches!(t, Some("string" | "integer" | "number" | "boolean"))
    }

    /// `coerceScalarToken`.
    fn coerce(t: Option<&str>, token: &str) -> String {
        match t {
            Some("integer" | "number") if is_number(token) => token.to_string(),
            Some("boolean") if token == "true" || token == "false" => token.to_string(),
            _ => Value::String(token.to_string()).to_string(),
        }
    }

    /// `String.split(regex, -1)`.
    fn split(value: &str, pattern: &str) -> Vec<String> {
        regex::Regex::new(pattern).map(|r| r.split(value).map(str::to_string).collect()).unwrap_or_else(|_| vec![value.to_string()])
    }

    fn query_values<'a>(request: &'a HttpRequest, name: &str) -> Option<&'a Vec<String>> {
        request.query.iter().find(|(k, _)| k == name).map(|(_, vs)| vs)
    }

    fn first_query(request: &HttpRequest, name: &str) -> Option<String> {
        query_values(request, name).map(|vs| vs.first().cloned().unwrap_or_default())
    }

    fn cookie<'a>(request: &'a HttpRequest, name: &str) -> Option<&'a str> {
        request.cookies.iter().find(|(k, _)| k == name).map(|(_, v)| v.as_str())
    }

    fn array(location: &str, name: &str, schema: &Value, style: &str, explode: bool, request: &HttpRequest, path_value: Option<&str>) -> (bool, Option<String>) {
        let tokens: Option<Vec<String>> = match location {
            "query" if style == "deepObject" => None,
            "query" if explode => {
                Some(request.query.iter().filter(|(k, _)| k == name).flat_map(|(_, vs)| vs.iter().cloned()).collect())
            }
            "query" => first_query(request, name).map(|raw| {
                split(&raw, match style {
                    "spaceDelimited" => r"\s+",
                    "pipeDelimited" => r"\|",
                    _ => ",",
                })
            }),
            "path" => path_value.and_then(|raw| match style {
                "label" => Some(split(raw.strip_prefix('.').unwrap_or(raw), if explode { r"\." } else { "," })),
                "matrix" => {
                    let prefix = format!(";{name}=");
                    if !raw.starts_with(';') {
                        return None;
                    }
                    let content = raw.strip_prefix(prefix.as_str()).unwrap_or(&raw[1..]);
                    Some(split(content, &if explode { format!(";{}=", regex::escape(name)) } else { ",".into() }))
                }
                _ => Some(split(raw, ",")),
            }),
            "header" => request.first_header(name).map(|raw| split(raw, ",")),
            "cookie" => cookie(request, name).map(|raw| split(raw, ",")),
            _ => None,
        };
        let Some(tokens) = tokens.filter(|t| !t.is_empty()) else { return (false, None) };
        let items = schema.get("items").filter(|i| i.is_object());
        let item_type = items.and_then(primary_type);
        if items.is_none() || !primitive(item_type.as_deref()) {
            return (true, None);
        }
        let elements: Vec<String> = tokens.iter().map(|t| coerce(item_type.as_deref(), t)).collect();
        (true, Some(format!("[{}]", elements.join(","))))
    }

    fn object(location: &str, name: &str, schema: &Value, style: &str, explode: bool, request: &HttpRequest, path_value: Option<&str>) -> (bool, Option<String>) {
        let properties = schema.get("properties").and_then(Value::as_object);
        let pairs: Option<Vec<(String, String)>> = match location {
            "query" if style == "deepObject" => {
                let pattern = regex::Regex::new(&format!(r"^{}\[([^\]]+)]$", regex::escape(name))).expect("valid");
                let mut pairs: Vec<(String, String)> = Vec::new();
                for (k, vs) in &request.query {
                    if let (Some(m), Some(v)) = (pattern.captures(k), vs.first()) {
                        put(&mut pairs, m[1].to_string(), v.clone());
                    }
                }
                Some(pairs)
            }
            "query" if style == "form" && explode => properties.map(|p| {
                p.keys().filter_map(|k| first_query(request, k).map(|v| (k.clone(), v))).collect()
            }),
            "query" if style == "form" => first_query(request, name).and_then(|raw| alternating(split(&raw, ","))),
            "query" => None,
            "path" => path_value.and_then(|raw| match style {
                "label" => {
                    let content = raw.strip_prefix('.').unwrap_or(raw);
                    if explode { exploded(split(content, r"\.")) } else { alternating(split(content, ",")) }
                }
                "matrix" => {
                    let prefix = format!(";{name}=");
                    let content = raw.strip_prefix(prefix.as_str()).or_else(|| raw.strip_prefix(';')).unwrap_or(raw);
                    if explode { None } else { alternating(split(content, ",")) }
                }
                _ => if explode { exploded(split(raw, ",")) } else { alternating(split(raw, ",")) },
            }),
            "header" => request.first_header(name).and_then(|raw| if explode { exploded(split(raw, ",")) } else { alternating(split(raw, ",")) }),
            _ => None,
        };
        let Some(pairs) = pairs.filter(|p| !p.is_empty()) else { return (false, None) };
        let mut members = Vec::new();
        for (key, value) in &pairs {
            let property = properties.and_then(|p| p.get(key));
            let property_type = property.and_then(primary_type);
            if property.is_some() && !primitive(property_type.as_deref()) {
                return (true, None);
            }
            members.push(format!("{}:{}", Value::String(key.clone()), coerce(property_type.as_deref(), value)));
        }
        (true, Some(format!("{{{}}}", members.join(","))))
    }

    /// A `LinkedHashMap.put`: a repeated key keeps its first position and takes the last value.
    fn put(pairs: &mut Vec<(String, String)>, key: String, value: String) {
        match pairs.iter_mut().find(|(k, _)| *k == key) {
            Some(entry) => entry.1 = value,
            None => pairs.push((key, value)),
        }
    }

    fn alternating(tokens: Vec<String>) -> Option<Vec<(String, String)>> {
        if tokens.is_empty() || !tokens.len().is_multiple_of(2) {
            return None;
        }
        let mut pairs = Vec::new();
        for chunk in tokens.chunks(2) {
            put(&mut pairs, chunk[0].clone(), chunk[1].clone());
        }
        Some(pairs)
    }

    fn exploded(tokens: Vec<String>) -> Option<Vec<(String, String)>> {
        if tokens.is_empty() {
            return None;
        }
        let mut pairs = Vec::new();
        for token in tokens {
            let index = token.find('=').filter(|i| *i > 0)?;
            put(&mut pairs, token[..index].to_string(), token[index + 1..].to_string());
        }
        Some(pairs)
    }
}

fn is_number(value: &str) -> bool {
    static NUMBER: LazyLock<regex::Regex> = LazyLock::new(|| regex::Regex::new(r"^[-+]?\d+(\.\d+)?([eE][-+]?\d+)?$").expect("valid"));
    NUMBER.is_match(value)
}

fn validate_request_body(operation: &Value, request: &HttpRequest, errors: &mut Vec<String>) {
    let Some(body) = operation.get("requestBody").filter(|b| b.is_object()) else { return };
    let text = request.body_str();
    if text.trim().is_empty() {
        if body.get("required").and_then(Value::as_bool) == Some(true) {
            errors.push("request body is required but was empty".into());
        }
        return;
    }
    let Some(content) = body.get("content").filter(|c| c.as_object().is_some_and(|o| !o.is_empty())) else { return };
    let Some(schema) = media(content, request.first_header("content-type")).and_then(schema_of) else { return };
    let report = json_schema_report(&schema, &text);
    if !report.trim().is_empty() {
        errors.push(format!("request body validation error: {report}"));
    }
}

/// A response as the validators read it.
pub struct Response<'a> {
    pub status: u32,
    pub headers: &'a MultiMap,
    pub body: &'a str,
}

/// `OpenAPIResponseValidator.validate`: how `response` breaks what operation `operation_id` declares for its status.
pub fn validate_response(spec_url_or_payload: &str, operation_id: &str, response: &Response) -> Vec<String> {
    match spec(spec_url_or_payload) {
        Ok(spec) => response_errors(&spec, operation_id, response),
        Err(e) => vec![format!("OpenAPI response validation for operation {operation_id} failed: {e}")],
    }
}

/// [`validate_response`] against a parsed spec.
fn response_errors(spec: &Spec, operation_id: &str, response: &Response) -> Vec<String> {
    let Some(operation) = spec.operation(operation_id) else { return vec![format!("operation {operation_id} not found in OpenAPI spec")] };
    let status = response.status.to_string();
    let responses = operation.get("responses").and_then(Value::as_object);
    let bucket = format!("{}XX", &status[..1]);
    let declared = responses.and_then(|r| {
        r.get(&status).or_else(|| r.iter().find(|(k, _)| k.eq_ignore_ascii_case(&bucket)).map(|(_, v)| v)).or_else(|| r.get("default"))
    });
    let Some(declared) = declared else {
        let available = responses.filter(|r| !r.is_empty()).map(|r| r.keys().cloned().collect::<Vec<_>>().join(", ")).unwrap_or_else(|| "none".into());
        return vec![format!("response status code {status} not defined in OpenAPI spec for operation {operation_id} - defined response status codes are {available}")];
    };
    let mut errors = Vec::new();
    if let Some(content) = declared.get("content").filter(|c| c.as_object().is_some_and(|o| !o.is_empty())) && !response.body.trim().is_empty() && let Some(schema) = media(content, request::first(response.headers, "content-type")).and_then(schema_of) {
        let report = json_schema_report(&schema, response.body);
        if !report.trim().is_empty() {
            errors.push(format!("response body validation error: {report}"));
        }
    }
    for (name, definition) in declared.get("headers").and_then(Value::as_object).into_iter().flatten() {
        let value = request::first(response.headers, name).filter(|v| !v.trim().is_empty());
        let Some(value) = value else {
            if definition.get("required").and_then(Value::as_bool) == Some(true) {
                errors.push(format!("required response header {name} not found in response"));
            }
            continue;
        };
        let Some(schema) = definition.get("schema").filter(|s| s.is_object()) else { continue };
        let text = match primary_type(schema).as_deref() {
            Some("integer" | "number" | "boolean") => value.to_string(),
            _ => Value::String(value.to_string()).to_string(),
        };
        let report = json_schema_report(&crate::openapi::json_schema(schema), &text);
        if !report.trim().is_empty() {
            errors.push(format!("response header {name} validation error: {report}"));
        }
    }
    errors
}

/// `resolveOperationId`: the operation id a request selects, if any.
pub fn operation_id(spec_url_or_payload: &str, request: &HttpRequest) -> Option<String> {
    let spec = spec(spec_url_or_payload).ok()?;
    let method = if request.method.is_empty() { "get" } else { &request.method };
    let (_, _, operation) = find_operation(&spec, &request.path, method, Precedence::MostSpecific)?;
    operation.get("operationId").and_then(Value::as_str).map(str::to_string)
}

/// `handleTrafficValidate`'s SSRF check: a spec URL (`OpenAPIParser.isSpecUrl`, a `.json`/`.yaml`/`.yml` suffix)
/// with an `http`/`https` scheme has its host checked by `InetAddressValidator` before anything is fetched.
pub fn spec_fetch_blocked(state: &crate::state::State, spec: &str) -> Option<String> {
    if ![".json", ".yaml", ".yml"].iter().any(|suffix| spec.ends_with(suffix)) {
        return None;
    }
    let uri = crate::java_uri::parse(spec.trim()).ok()?;
    let scheme = uri.scheme.as_deref()?;
    if !scheme.eq_ignore_ascii_case("http") && !scheme.eq_ignore_ascii_case("https") {
        return None;
    }
    let host = uri.host.filter(|h| !h.trim().is_empty())?;
    crate::ws_relay::blocked_blocking(state, &host)
}

/// `OpenApiTrafficValidator.validate` as the `trafficValidate` report: one result per request-response pair.
pub fn traffic_report(spec_url_or_payload: &str, pairs: &[(HttpRequest, Response)]) -> Result<Value, String> {
    let spec = spec(spec_url_or_payload)?;
    let mut results = Vec::with_capacity(pairs.len());
    for (request, response) in pairs {
        let path = if request.path.is_empty() { "/".to_string() } else { request.path.clone() };
        let method = if request.method.is_empty() { "GET".to_string() } else { request.method.to_ascii_uppercase() };
        let result = match find_operation(&spec, &path, &method, Precedence::MostSpecific) {
            None => json!({
                "method": method, "path": path, "matchedOperation": null, "passed": false,
                "requestErrors": [format!("no matching operation found for {method} {path}")], "responseErrors": [],
            }),
            Some((template, verb, operation)) => {
                // the request is checked against the operation just found, as `validate` would find it again
                let operation_id = operation.get("operationId").and_then(Value::as_str).unwrap_or_default();
                let request_errors = operation_errors(operation, request, template);
                let response_errors = response_errors(&spec, operation_id, response);
                let passed = request_errors.is_empty() && response_errors.is_empty();
                json!({
                    "method": method, "path": path, "matchedOperation": format!("{verb} {template}"), "passed": passed,
                    "requestErrors": request_errors, "responseErrors": response_errors,
                })
            }
        };
        results.push(result);
    }
    let passed = results.iter().filter(|r| r["passed"] == Value::Bool(true)).count();
    Ok(json!({
        "totalRequests": results.len(),
        "passed": passed,
        "failed": results.len() - passed,
        "allPassed": passed == results.len(),
        "results": results,
    }))
}

/// `HttpForwardValidateActionHandler.findOperationId`: the operation id of the first declared operation whose path
/// template matches the request's path and whose method is the request's; `unknown` when there is none.
pub fn forward_operation_id(spec_url_or_payload: &str, request: &HttpRequest) -> String {
    let Ok(spec) = spec(spec_url_or_payload) else { return "unknown".into() };
    let path = if request.path.is_empty() { "/" } else { &request.path };
    let method = if request.method.is_empty() { "get" } else { &request.method };
    find_operation(&spec, path, method, Precedence::Declared)
        .and_then(|(_, _, o)| o.get("operationId").and_then(Value::as_str).map(str::to_string))
        .unwrap_or_else(|| "unknown".into())
}

#[cfg(test)]
mod tests {
    use std::cell::Cell;

    use super::*;

    thread_local! {
        /// [`Template::new`] calls on this thread.
        pub(super) static TEMPLATES_DERIVED: Cell<usize> = const { Cell::new(0) };
    }

    /// `OpenApiTrafficValidator.pathMatches`: the template as a regex, literals quoted, each `\{[^}]+}` a `[^/]+`.
    fn java_regex(template: &str) -> regex::Regex {
        let placeholder = regex::Regex::new(r"\{[^}]+\}").expect("valid");
        let mut pattern = String::from("^(?s:");
        let mut last = 0;
        for m in placeholder.find_iter(template) {
            pattern.push_str(&regex::escape(&template[last..m.start()]));
            pattern.push_str("[^/]+");
            last = m.end();
        }
        pattern.push_str(&regex::escape(&template[last..]));
        pattern.push_str(")$");
        regex::Regex::new(&pattern).expect("valid")
    }

    #[test]
    fn templates_match_as_java_reads_them() {
        let templates = ["/", "/pets", "/pets/{id}", "/pets/{id}/toys/{toy}", "/files/{name}.{ext}", "/a{x}b", "/odd/{}", "/odd/{}/{id}", "/open/{id", "/nest/{a{b}", "/{a}{b}"];
        let paths = ["/", "/pets", "/pets/", "/pets/1", "/pets/1/2", "/pets/1/toys/ball", "/pets//toys/ball", "/files/a.b.c", "/files/.c", "/files/a.", "/a1b", "/ab", "/odd/{}", "/odd/x", "/odd/{}/7", "/open/{id", "/nest/x", "/xy", "/x", "/pets/é", "/pets/a\nb"];
        let placeholder = regex::Regex::new(r"\{[^}]+\}").expect("valid");
        for template in templates {
            let ours = Template::new(template);
            let java = java_regex(template);
            assert_eq!(ours.placeholders(), placeholder.find_iter(template).count(), "{template}");
            for path in paths {
                assert_eq!(ours.matches(path), java.is_match(path), "{template} against {path:?}");
            }
        }
    }

    fn spec_text(resources: usize, title: &str) -> String {
        let mut paths = serde_json::Map::new();
        for i in 0..resources {
            paths.insert(format!("/resource{i}"), json!({"get": {"operationId": format!("list{i}"), "responses": {"200": {"description": "ok"}}}}));
            paths.insert(format!("/resource{i}/{{id}}"), json!({"get": {"operationId": format!("get{i}"),
                "parameters": [{"name": "id", "in": "path", "required": true, "schema": {"type": "string"}}],
                "responses": {"200": {"description": "ok", "content": {"application/json": {"schema": {
                    "type": "object", "required": ["id"], "properties": {"id": {"type": "string"}}}}}}}}}));
        }
        paths.insert("/resource0/me".into(), json!({"get": {"operationId": "me", "responses": {"200": {"description": "ok"}}}}));
        json!({"openapi": "3.0.0", "info": {"title": title, "version": "1"}, "paths": paths}).to_string()
    }

    fn get(path: &str) -> HttpRequest {
        HttpRequest { method: "GET".into(), path: path.into(), ..HttpRequest::default() }
    }

    /// The most specific template wins, ties going to the first declared; the declared precedence takes the first.
    #[test]
    fn operations_found_by_precedence() {
        let spec = spec(&spec_text(3, "precedence")).expect("spec");
        let found = |path: &str, precedence| find_operation(&spec, path, "get", precedence).map(|(t, v, _)| format!("{v} {t}"));
        assert_eq!(found("/resource0/me", Precedence::MostSpecific).as_deref(), Some("GET /resource0/me"));
        assert_eq!(found("/resource0/me", Precedence::Declared).as_deref(), Some("GET /resource0/{id}"));
        assert_eq!(found("/resource2/7", Precedence::MostSpecific).as_deref(), Some("GET /resource2/{id}"));
        assert_eq!(found("/resource9/7", Precedence::MostSpecific), None);
        assert_eq!(find_operation(&spec, "/resource2", "post", Precedence::MostSpecific).map(|(t, ..)| t), None);
        assert!(spec.operation("get2").is_some_and(|o| o["operationId"] == "get2"));
    }

    /// A traffic report over many exchanges derives the spec's templates once, and builds no `jsonschema` validator
    /// for schemas networknt evaluates alone: the work per exchange no longer grows with the spec.
    #[test]
    fn traffic_report_derives_the_spec_once() {
        let text = spec_text(40, "derive-once");
        let headers: MultiMap = vec![("Content-Type".into(), vec!["application/json".into()])];
        let requests: Vec<HttpRequest> = (0..200).map(|i| get(&format!("/resource{}/{i}", i % 50))).collect();
        let pairs: Vec<(HttpRequest, Response)> = requests.iter().map(|r| (r.clone(), Response { status: 200, headers: &headers, body: r#"{"id":"x"}"# })).collect();
        TEMPLATES_DERIVED.with(|n| n.set(0));
        crate::matcher::string::VALIDATORS_BUILT.with(|n| n.set(0));
        let report = traffic_report(&text, &pairs).expect("report");
        assert_eq!(TEMPLATES_DERIVED.with(Cell::get), 81, "each template once");
        assert_eq!(crate::matcher::string::VALIDATORS_BUILT.with(Cell::get), 0);
        assert_eq!(report["totalRequests"], 200);
        assert_eq!(report["passed"], 160, "{report:#}");
        assert_eq!(report["results"][45]["requestErrors"][0], "no matching operation found for GET /resource45/45");
        assert_eq!(report["results"][3]["matchedOperation"], "GET /resource3/{id}");
        traffic_report(&text, &pairs).expect("report");
        assert_eq!(TEMPLATES_DERIVED.with(Cell::get), 81, "a second report reuses the parsed spec");
    }
}
