//! Jackson 3's `ObjectMapper.readTree(InputStream)` failures for a remote document: the
//! `UTF8StreamJsonParser` (jackson-core 3.3) with no read features enabled, and `DeserializationFeature.FAIL_ON_TRAILING_TOKENS` (on by
//! default in Jackson 3). Each failure is `<exception class> - <message>` and the byte offset its parser reports:
//! the offending byte for most, the start of the token for unrecognised and trailing tokens, the byte after the
//! one read for `+`, a leading zero's digit and invalid UTF-8, the end of the token for `NaN`/`Infinity`, the end of
//! the input for end-of-input. The wordings and offsets are the oracle's (scenario `json_schema_remote_ref_syntax`).

/// What `readTree` makes of a document.
pub enum Read {
    /// Nothing but white space: a `MissingNode`.
    Missing,
    /// One JSON value.
    Value,
    /// The exception text: class and message, a newline, then ` at <location>`.
    Failed(String),
}

const VALUE_LIST: &str = "(JSON String, Number, Array, Object or token 'null', 'true' or 'false')";

pub fn read(bytes: &[u8]) -> Read {
    let start = if bytes.starts_with(&[0xEF, 0xBB, 0xBF]) { 3 } else { 0 };
    let mut p = Parser { s: bytes, i: start, stack: Vec::new(), cur: "null" };
    match p.document() {
        Ok(true) => Read::Value,
        Ok(false) => Read::Missing,
        Err(e) => Read::Failed(format!(
            "{} - {}\n at [Source: REDACTED (`StreamReadFeature.INCLUDE_SOURCE_IN_LOCATION` disabled); byte offset: #{}]",
            e.class, e.message, e.offset
        )),
    }
}

struct Failure {
    class: &'static str,
    message: String,
    offset: usize,
}

type Step<T> = Result<T, Failure>;

#[derive(Clone, Copy, PartialEq)]
enum Ctx {
    Object,
    Array,
}

impl Ctx {
    fn desc(self) -> &'static str {
        match self {
            Ctx::Object => "Object",
            Ctx::Array => "Array",
        }
    }
}

/// The token a trailing value starts with (`JsonToken`'s name).
enum Token {
    StartObject,
    StartArray,
    String,
    Int,
    Float,
    True,
    False,
    Null,
}

impl Token {
    fn name(&self) -> &'static str {
        match self {
            Token::StartObject => "START_OBJECT",
            Token::StartArray => "START_ARRAY",
            Token::String => "VALUE_STRING",
            Token::Int => "VALUE_NUMBER_INT",
            Token::Float => "VALUE_NUMBER_FLOAT",
            Token::True => "VALUE_TRUE",
            Token::False => "VALUE_FALSE",
            Token::Null => "VALUE_NULL",
        }
    }
}

struct Parser<'a> {
    s: &'a [u8],
    i: usize,
    stack: Vec<Ctx>,
    /// The last token the parser returned (`_currToken`), which a read past the end of the input names.
    cur: &'static str,
}

/// `_getCharDesc`: the character shows when the code is a valid code point, else its low 16 bits do. A lone surrogate
/// is shown as `?`, as the oracle's UTF-8 console writes it.
fn char_desc(code: u32) -> String {
    if code < 0x20 || (0x7f..=0x9f).contains(&code) {
        return format!("(CTRL-CHAR, code {code})");
    }
    let c = char::from_u32(code).or_else(|| (code <= 0x10FFFF).then_some('?')).unwrap_or_else(|| char::from_u32(code & 0xFFFF).unwrap_or('?'));
    if code > 255 {
        format!("'{c}' (code {code} / 0x{code:x})")
    } else {
        format!("'{c}' (code {code})")
    }
}

fn identifier_start(code: u32) -> bool {
    jackson::json::is_java_identifier_start(code as i32)
}

fn identifier_part(code: u32) -> bool {
    match u16::try_from(code) {
        Ok(unit) => jackson::json::is_java_identifier_part(unit),
        Err(_) => char::from_u32(code).is_some_and(char::is_alphanumeric),
    }
}

fn fail<T>(class: &'static str, message: impl Into<String>, offset: usize) -> Step<T> {
    Err(Failure { class, message: message.into(), offset })
}

const STREAM: &str = "StreamReadException";
const EOF: &str = "UnexpectedEndOfInputException";

impl Parser<'_> {
    fn peek(&self) -> Option<u8> {
        self.s.get(self.i).copied()
    }

    /// `_reportUnexpectedChar` of the raw byte at `at`: the Latin-1 character it would be.
    fn unexpected<T>(&self, at: usize, comment: &str) -> Step<T> {
        fail(STREAM, format!("Unexpected character ({}): {comment}", char_desc(u32::from(self.s[at]))), at)
    }

    /// The end of the input inside a character, which `nextByte()` reports against the last token returned.
    fn eof_in_char<T>(&self) -> Step<T> {
        fail(EOF, format!("Unexpected end-of-input in {}", self.cur), self.i)
    }

    /// `nextByte()`.
    fn next_byte(&mut self) -> Step<u8> {
        let Some(b) = self.peek() else { return self.eof_in_char() };
        self.i += 1;
        Ok(b)
    }

    /// `_reportInvalidInitial`, the lead byte just consumed.
    fn invalid_initial<T>(&self, lead: u8) -> Step<T> {
        fail(STREAM, format!("Invalid UTF-8 start byte 0x{lead:x}"), self.i)
    }

    /// `_reportInvalidOther`, the byte just consumed.
    fn invalid_other<T>(&self, byte: u8) -> Step<T> {
        fail(STREAM, format!("Invalid UTF-8 middle byte 0x{byte:x}"), self.i)
    }

    /// A continuation byte: consumed, and reported when it is none.
    fn continuation(&mut self) -> Step<u32> {
        let d = self.next_byte()?;
        if d & 0xC0 != 0x80 {
            return self.invalid_other(d);
        }
        Ok(u32::from(d & 0x3f))
    }

    /// `_verifyUtf8_4Range`: a 4-byte sequence's lead byte (3 bits) and first continuation byte (6 bits) must be within
    /// 0x010..=0x10F, below is an overlong encoding and above is beyond U+10FFFF.
    fn verify_4_range(&self, c: u32) -> Step<()> {
        if (0x010..=0x10F).contains(&c) {
            return Ok(());
        }
        let why = if c < 0x010 { "overlong encoding" } else { "code point exceeds U+10FFFF" };
        fail(STREAM, format!("Invalid UTF-8 4-byte sequence (0x{:02X} 0x{:02X} ...): {why}", 0xF0 | (c >> 6), 0x80 | (c & 0x3F)), self.i)
    }

    /// `_decodeCharForError`, the lead byte just consumed: the character it starts, its continuation bytes consumed.
    fn decode_char(&mut self, lead: u8) -> Step<u32> {
        let mut c = u32::from(lead);
        if lead < 0x80 {
            return Ok(c);
        }
        let needed = if lead & 0xE0 == 0xC0 {
            c &= 0x1F;
            1
        } else if lead & 0xF0 == 0xE0 {
            c &= 0x0F;
            2
        } else if lead & 0xF8 == 0xF0 {
            c &= 0x07;
            3
        } else {
            return self.invalid_initial(lead);
        };
        c = (c << 6) | self.continuation()?;
        if needed > 2 {
            self.verify_4_range(c)?;
        }
        for _ in 1..needed {
            c = (c << 6) | self.continuation()?;
        }
        Ok(c)
    }

    /// `_verifyUTF8CodePoint3`, the code point of a 3-byte sequence just read.
    fn verify_3(&self, cp: u32) -> Step<()> {
        if cp < 0x800 {
            return fail(STREAM, format!("Invalid UTF-8: overlong 3-byte encoding of 0x{cp:x}"), self.i);
        }
        if cp & 0xF800 == 0xD800 {
            return fail(STREAM, format!("Invalid UTF-8: Illegal surrogate character 0x{cp:x}"), self.i);
        }
        Ok(())
    }

    /// `_skipWSOrEnd`: the next byte that is not white space, or `None` at the end.
    fn skip_ws_or_end(&mut self) -> Step<Option<u8>> {
        while let Some(b) = self.peek() {
            match b {
                b' ' | b'\t' | b'\r' | b'\n' => self.i += 1,
                b'/' => {
                    return fail(
                        STREAM,
                        "Unexpected character ('/' (code 47)): maybe a (non-standard) comment? (not recognized as one since Feature 'ALLOW_COMMENTS' not enabled for parser)",
                        self.i,
                    );
                }
                0..0x20 => {
                    return fail(
                        STREAM,
                        format!("Illegal character ({}): only regular white space (\\r, \\n, \\t) is allowed between tokens", char_desc(u32::from(b))),
                        self.i,
                    );
                }
                _ => return Ok(Some(b)),
            }
        }
        Ok(None)
    }

    /// `_skipWS` after a comma: the end of the input there is reported as such.
    fn skip_ws_after_comma(&mut self) -> Step<u8> {
        match self.skip_ws_or_end()? {
            Some(b) => Ok(b),
            None => fail(STREAM, format!("Unexpected end-of-input within/between {} entries", self.ctx().desc()), self.i),
        }
    }

    fn ctx(&self) -> Ctx {
        *self.stack.last().unwrap_or(&Ctx::Object)
    }

    fn eof_in_scope<T>(&self) -> Step<T> {
        let desc = self.ctx().desc();
        fail(
            EOF,
            format!(
                "Unexpected end-of-input: expected close marker for {desc} (start marker at [Source: REDACTED (`StreamReadFeature.INCLUDE_SOURCE_IN_LOCATION` disabled); byte offset: #UNKNOWN])"
            ),
            self.i,
        )
    }

    /// `_closeScope` for a `}` or `]` met where a value, a name or a comma would be.
    fn close_scope(&mut self, b: u8) -> Step<()> {
        let want = if b == b'}' { Ctx::Object } else { Ctx::Array };
        match self.stack.last() {
            Some(ctx) if *ctx == want => {
                self.stack.pop();
                self.i += 1;
                Ok(())
            }
            Some(ctx) => {
                let expected = if *ctx == Ctx::Object { '}' } else { ']' };
                fail(
                    STREAM,
                    format!(
                        "Unexpected close marker '{}': expected '{expected}' (for {} starting at [Source: REDACTED (`StreamReadFeature.INCLUDE_SOURCE_IN_LOCATION` disabled); byte offset: #UNKNOWN])",
                        char::from(b),
                        ctx.desc()
                    ),
                    self.i,
                )
            }
            None => fail(STREAM, format!("Unexpected close marker '{}': no open {} to close", char::from(b), want.desc()), self.i),
        }
    }

    /// The root value, then `FAIL_ON_TRAILING_TOKENS`; `false` for a document with no value.
    fn document(&mut self) -> Step<bool> {
        let Some(b) = self.skip_ws_or_end()? else { return Ok(false) };
        let root = self.scalar_or_start(b)?;
        if matches!(root, Token::Int | Token::Float) {
            self.verify_root_space()?;
        }
        self.rest()?;
        let Some(b) = self.skip_ws_or_end()? else { return Ok(true) };
        let start = self.i;
        // one more `nextToken`: a container is only opened and a string's text is left unread
        let token = match b {
            b'}' | b']' => return self.close_scope(b).map(|_| true),
            b'{' => Token::StartObject,
            b'[' => Token::StartArray,
            b'"' => Token::String,
            _ => self.scalar_or_start(b)?,
        };
        fail(
            "MismatchedInputException",
            format!(
                "Trailing token (`JsonToken.{}`) found after value (bound as `shaded_package.tools.jackson.databind.JsonNode`): not allowed as per `DeserializationFeature.FAIL_ON_TRAILING_TOKENS`",
                token.name()
            ),
            start,
        )
    }

    /// `_verifyRootSpace`: a root-level number ends at the end of the input or at white space; any other byte is
    /// decoded for the message, as `_reportUnexpectedChar` shows it.
    fn verify_root_space(&mut self) -> Step<()> {
        match self.peek() {
            None | Some(b' ' | b'\t' | b'\r' | b'\n') => Ok(()),
            Some(b) => {
                self.i += 1;
                let c = self.decode_char(b)?;
                fail(STREAM, format!("Unexpected character ({}): Expected space separating root-level values", char_desc(c)), self.i - 1)
            }
        }
    }

    /// Reads one value starting at `b`; containers are only opened, [`Parser::rest`] reads what follows.
    fn value(&mut self, b: u8) -> Step<()> {
        self.scalar_or_start(b).map(|_| ())
    }

    fn scalar_or_start(&mut self, b: u8) -> Step<Token> {
        match b {
            b'{' => {
                self.i += 1;
                self.stack.push(Ctx::Object);
                self.cur = "START_OBJECT";
                self.after_object_start()?;
                Ok(Token::StartObject)
            }
            b'[' => {
                self.i += 1;
                self.stack.push(Ctx::Array);
                self.cur = "START_ARRAY";
                match self.skip_ws_or_end()? {
                    None => self.eof_in_scope(),
                    Some(b @ (b']' | b'}')) => self.close_scope(b),
                    Some(b) => self.value(b),
                }?;
                Ok(Token::StartArray)
            }
            b'"' => {
                self.i += 1;
                self.cur = "VALUE_STRING";
                self.string("in VALUE_STRING", "string value")?;
                Ok(Token::String)
            }
            b'-' | b'0'..=b'9' => {
                let token = self.number()?;
                self.cur = token.name();
                Ok(token)
            }
            b't' => self.literal("true", Token::True),
            b'f' => self.literal("false", Token::False),
            b'n' => self.literal("null", Token::Null),
            _ => self.unexpected_value(),
        }
    }

    /// After `{`: a name, the `}` that closes it, or the end of the input.
    fn after_object_start(&mut self) -> Step<()> {
        match self.skip_ws_or_end()? {
            None => self.eof_in_scope(),
            Some(b @ (b'}' | b']')) => self.close_scope(b),
            Some(_) => self.member(),
        }
    }

    /// A property name at the current byte, its colon and the start of its value.
    fn member(&mut self) -> Step<()> {
        let Some(first) = self.peek() else { return self.eof_in_char() };
        if first != b'"' {
            // `_handleOddName`: no unquoted or single-quoted names, but the character is decoded for the message
            self.i += 1;
            let c = self.decode_char(first)?;
            return fail(STREAM, format!("Unexpected character ({}): was expecting double-quote to start property name", char_desc(c)), self.i - 1);
        }
        self.i += 1;
        self.name()?;
        self.cur = "PROPERTY_NAME";
        match self.skip_ws_or_end()? {
            None => return fail(EOF, "Unexpected end-of-input within/between Object entries", self.i),
            Some(b':') => self.i += 1,
            Some(_) => return self.unexpected(self.i, "was expecting a colon to separate property name and value"),
        }
        match self.skip_ws_or_end()? {
            None => fail(EOF, "Unexpected end-of-input within/between Object entries", self.i),
            Some(b) => self.value(b),
        }
    }

    /// What follows a value inside containers, until the stack is empty again.
    fn rest(&mut self) -> Step<()> {
        while let Some(&ctx) = self.stack.last() {
            match self.skip_ws_or_end()? {
                None => return self.eof_in_scope(),
                Some(b @ (b'}' | b']')) => self.close_scope(b)?,
                Some(b',') => {
                    self.i += 1;
                    let b = self.skip_ws_after_comma()?;
                    match ctx {
                        Ctx::Object => self.member()?,
                        Ctx::Array => self.value(b)?,
                    }
                }
                Some(_) => {
                    return self.unexpected(self.i, &format!("was expecting comma to separate {} entries", ctx.desc()));
                }
            }
        }
        Ok(())
    }

    /// The rest of a string value after its opening quote.
    fn string(&mut self, eof: &str, kind: &str) -> Step<()> {
        loop {
            let Some(b) = self.peek() else {
                return fail(EOF, format!("Unexpected end-of-input {eof}"), self.i);
            };
            match b {
                b'"' => {
                    self.i += 1;
                    return Ok(());
                }
                b'\\' => {
                    self.i += 1;
                    self.escape()?;
                }
                0..0x20 => return self.unescaped_control(b, kind),
                0x80.. => self.utf8(b)?,
                _ => self.i += 1,
            }
        }
    }

    fn unescaped_control<T>(&self, b: u8, kind: &str) -> Step<T> {
        fail(
            STREAM,
            format!("Illegal unquoted character ({}): has to be escaped using backslash to be included in {kind}", char_desc(u32::from(b))),
            self.i,
        )
    }

    /// A property name after its opening quote: its bytes, an escaped character UTF-8 encoded into them, are decoded
    /// once the closing quote is read (`_decodeAndAddUTF8Name`), so a bad sequence is reported past the quote.
    fn name(&mut self) -> Step<()> {
        let start = self.i;
        // an escape forces a copy of the bytes before it
        let mut copy: Option<Vec<u8>> = None;
        loop {
            let Some(b) = self.peek() else {
                return fail(EOF, "Unexpected end-of-input in property name", self.i);
            };
            match b {
                b'"' => break,
                b'\\' => {
                    let bytes = copy.get_or_insert_with(|| self.s[start..self.i].to_vec());
                    self.i += 1;
                    let unit = self.escape_in_name()?;
                    let mut buf = [0u8; 4];
                    bytes.extend_from_slice(char::from_u32(unit).unwrap_or('\u{fffd}').encode_utf8(&mut buf).as_bytes());
                    continue;
                }
                0..0x20 => return self.unescaped_control(b, "name"),
                _ => {}
            }
            if let Some(bytes) = &mut copy {
                bytes.push(b);
            }
            self.i += 1;
        }
        let bytes = copy.as_deref().unwrap_or(&self.s[start..self.i]);
        self.i += 1;
        match crate::jackson_syntax::check_name_utf8(bytes) {
            Ok(()) => Ok(()),
            Err(fault) => fail(STREAM, fault.message("property name"), self.i),
        }
    }

    /// An escape in a property name, after the backslash: the code point, a surrogate pair joined (`_decodeSurrogate`).
    fn escape_in_name(&mut self) -> Step<u32> {
        let ch = self.escape()?;
        if (0xD800..=0xDBFF).contains(&ch) {
            let Some(next) = self.peek() else { return fail(EOF, "Unexpected end-of-input in property name", self.i) };
            if next != b'\\' {
                return fail(STREAM, format!("Broken surrogate pair in property name: expected '\\' to start low surrogate, got 0x{next:x}"), self.i);
            }
            self.i += 1;
            let lo = self.escape()?;
            if !(0xDC00..=0xDFFF).contains(&lo) {
                return fail(STREAM, format!("Broken surrogate pair in property name: expected low surrogate (DC00-DFFF), got {lo:04X}"), self.i);
            }
            return Ok(0x10000 + ((ch - 0xD800) << 10) + (lo - 0xDC00));
        }
        if (0xDC00..=0xDFFF).contains(&ch) {
            return fail(STREAM, format!("Unexpected low surrogate in property name ({ch:04X}) without preceding high surrogate"), self.i);
        }
        Ok(ch)
    }

    /// `_decodeEscaped`, after the backslash: the UTF-16 unit the escape stands for.
    fn escape(&mut self) -> Step<u32> {
        let eof = |at| fail(EOF, "Unexpected end-of-input in character escape sequence", at);
        let Some(b) = self.peek() else { return eof(self.i) };
        self.i += 1;
        match b {
            b'"' | b'\\' | b'/' => Ok(u32::from(b)),
            b'b' => Ok(0x08),
            b'f' => Ok(0x0c),
            b'n' => Ok(0x0a),
            b'r' => Ok(0x0d),
            b't' => Ok(0x09),
            b'u' => {
                let mut value = 0;
                for _ in 0..4 {
                    let Some(h) = self.peek() else { return eof(self.i) };
                    let Some(digit) = char::from(h).to_digit(16).filter(|_| h < 0x80) else {
                        let shown = self.utf8_for_error(self.i);
                        return fail(STREAM, format!("Unexpected character ({}): expected a hex-digit for character escape sequence", char_desc(shown)), self.i);
                    };
                    self.i += 1;
                    value = (value << 4) | digit;
                }
                Ok(value)
            }
            _ => self.escaped_raw_char(b),
        }
    }

    /// `_decodeEscapedRawChar`, the byte after the backslash just consumed: no raw character is a valid escape, but the
    /// complaint depends on what it is.
    fn escaped_raw_char(&mut self, lead: u8) -> Step<u32> {
        let cp = if lead < 0x80 {
            u32::from(lead)
        } else {
            let needed = match lead {
                0xC2..0xE0 => 1,
                0xE0..0xF0 => 2,
                0xF0..0xF5 => 3,
                _ => return self.invalid_initial(lead),
            };
            let d = self.next_byte()?;
            if d & 0xC0 != 0x80 {
                return self.invalid_other(d);
            }
            if matches!((lead, d), (0xE0, ..0xA0) | (0xF0, ..0x90)) {
                return fail(STREAM, format!("Invalid UTF-8: overlong encoding (lead byte 0x{lead:x}, second byte 0x{d:x})"), self.i);
            }
            let mut cp = (u32::from(lead) & (0x3F >> needed)) << 6 | u32::from(d & 0x3f);
            for _ in 1..needed {
                cp = (cp << 6) | self.continuation()?;
            }
            cp
        };
        fail(STREAM, format!("Unrecognized character escape {}", char_desc(cp)), self.i - 1)
    }

    /// `_decodeUTF8ForError`: the character the bytes at `at` encode, or the lead byte when they encode none.
    fn utf8_for_error(&self, at: usize) -> u32 {
        let lead = self.s[at];
        let needed = match lead {
            0xC2..0xE0 => 1,
            0xE0..0xF0 => 2,
            0xF0..0xF5 => 3,
            _ => return u32::from(lead),
        };
        let Some(rest) = self.s.get(at + 1..=at + needed) else { return u32::from(lead) };
        let mut cp = u32::from(lead) & (0x3F >> needed);
        for &d in rest {
            if d & 0xC0 != 0x80 {
                return u32::from(lead);
            }
            cp = (cp << 6) | u32::from(d & 0x3f);
        }
        let min = [0x80, 0x800, 0x10000][needed - 1];
        if cp < min || cp > 0x10FFFF || (0xD800..=0xDFFF).contains(&cp) { u32::from(lead) } else { cp }
    }

    /// A multi-byte UTF-8 character in a string value (`_decodeUtf8_2/3/4`).
    fn utf8(&mut self, lead: u8) -> Step<()> {
        let needed = match lead {
            0xC2..0xE0 => 1,
            0xE0..0xF0 => 2,
            0xF0..0xF5 => 3,
            _ => {
                self.i += 1;
                return self.invalid_initial(lead);
            }
        };
        self.i += 1;
        let mut cp = u32::from(lead) & (0x3F >> needed);
        for k in 0..needed {
            cp = (cp << 6) | self.continuation()?;
            if k == 0 && needed == 3 {
                self.verify_4_range(cp)?;
            }
        }
        if needed == 2 {
            self.verify_3(cp)?;
        }
        Ok(())
    }

    fn digits(&mut self) -> usize {
        let start = self.i;
        while matches!(self.peek(), Some(b'0'..=b'9')) {
            self.i += 1;
        }
        self.i - start
    }

    fn number_char<T>(&self, comment: &str) -> Step<T> {
        fail(STREAM, format!("Unexpected character ({}) in numeric value: {comment}", char_desc(u32::from(self.s[self.i]))), self.i)
    }

    fn number(&mut self) -> Step<Token> {
        let start = self.i;
        if self.peek() == Some(b'-') {
            self.i += 1;
            match self.peek() {
                Some(b'0'..=b'9') => {}
                Some(b'I') if self.s[self.i..].starts_with(b"Infinity") => {
                    self.i += "Infinity".len();
                    return self.non_standard(&self.s[start..self.i]);
                }
                Some(_) => return self.number_char("expected digit (0-9) to follow minus sign, for valid numeric value"),
                None => return fail(EOF, "Unexpected end-of-input in a Number value", self.i),
            }
        }
        if self.peek() == Some(b'0') && matches!(self.s.get(self.i + 1), Some(b'0'..=b'9')) {
            return fail(STREAM, "Invalid numeric value: Leading zeroes not allowed", self.i + 1);
        }
        self.digits();
        let mut float = false;
        if self.peek() == Some(b'.') {
            float = true;
            self.i += 1;
            if self.digits() == 0 {
                return match self.peek() {
                    Some(_) => self.number_char("Decimal point not followed by a digit"),
                    None => fail(EOF, "Unexpected end-of-input in a Number value", self.i),
                };
            }
            if self.peek() == Some(b'.') {
                return self.number_char("Cannot parse number with more than one decimal point");
            }
        }
        if matches!(self.peek(), Some(b'e' | b'E')) {
            float = true;
            self.i += 1;
            if matches!(self.peek(), Some(b'+' | b'-')) {
                self.i += 1;
            }
            if self.digits() == 0 {
                return match self.peek() {
                    Some(_) => self.number_char("Exponent indicator not followed by a digit"),
                    None => fail(EOF, "Unexpected end-of-input in a Number value", self.i),
                };
            }
        }
        Ok(if float { Token::Float } else { Token::Int })
    }

    fn non_standard<T>(&self, token: &[u8]) -> Step<T> {
        fail(
            STREAM,
            format!("Non-standard token '{}': enable `JsonReadFeature.ALLOW_NON_NUMERIC_NUMBERS` to allow", String::from_utf8_lossy(token)),
            self.i,
        )
    }

    /// `_matchToken`: the word, whose first byte is the current one, not followed by an identifier character.
    fn match_token(&mut self, word: &str) -> Step<()> {
        self.i += 1;
        for k in 1..word.len() {
            if self.peek() != Some(word.as_bytes()[k]) {
                return self.invalid_token(&word[..k]);
            }
            self.i += 1;
        }
        match self.peek() {
            Some(ch) if ch >= b'0' && ch != b']' && ch != b'}' => self.check_match_end(word, ch),
            _ => Ok(()),
        }
    }

    /// `_checkMatchEnd`: only an identifier character after the word is a problem; a multi-byte one is decoded to tell,
    /// and left unread when it is none.
    fn check_match_end(&mut self, word: &str, ch: u8) -> Step<()> {
        if ch < 0x80 {
            return if identifier_part(u32::from(ch)) { self.invalid_token(word) } else { Ok(()) };
        }
        let saved = self.i;
        self.i += 1;
        let c = self.decode_char(ch)?;
        if identifier_part(c) {
            let mut matched = word.to_string();
            matched.extend(char::from_u32(c));
            return self.invalid_token(&matched);
        }
        self.i = saved;
        Ok(())
    }

    fn literal(&mut self, word: &str, token: Token) -> Step<Token> {
        self.match_token(word)?;
        self.cur = token.name();
        Ok(token)
    }

    /// `_reportInvalidToken`, the pointer just past the part matched: the token runs on through every identifier
    /// character, and the location is that many UTF-16 units back from the pointer.
    fn invalid_token<T>(&mut self, matched: &str) -> Step<T> {
        let mut units = matched.encode_utf16().count();
        let offset = self.i.saturating_sub(units);
        let mut token = matched.to_string();
        while let Some(b) = self.peek() {
            self.i += 1;
            let c = self.decode_char(b)?;
            if !identifier_part(c) {
                break;
            }
            token.extend(char::from_u32(c));
            units += char::from_u32(c).map_or(1, char::len_utf16);
            if units >= 256 {
                token.push_str("...");
                break;
            }
        }
        fail(STREAM, format!("Unrecognized token '{token}': was expecting {VALUE_LIST}"), offset)
    }

    /// `_handleUnexpectedValue`.
    fn unexpected_value<T>(&mut self) -> Step<T> {
        let at = self.i;
        let b = self.s[at];
        match b {
            b']' if self.stack.last() == Some(&Ctx::Array) => return self.unexpected(at, "expected a value"),
            b',' | b'}' => return self.unexpected(at, "expected a value"),
            b'N' | b'I' => {
                let word = if b == b'N' { "NaN" } else { "Infinity" };
                self.match_token(word)?;
                return self.non_standard(word.as_bytes());
            }
            b'+' => {
                return fail(
                    STREAM,
                    "Unexpected character ('+' (code 43)) in numeric value: JSON spec does not allow numbers to have plus signs: enable `JsonReadFeature.ALLOW_LEADING_PLUS_SIGN_FOR_NUMBERS` to allow",
                    at + 1,
                );
            }
            _ => {}
        }
        // [core#77]: the most likely token, a multi-byte character decoded first
        self.i += 1;
        let c = self.decode_char(b)?;
        if identifier_start(c) {
            let matched = char::from_u32(c).map_or_else(String::new, String::from);
            return self.invalid_token(&matched);
        }
        fail(STREAM, format!("Unexpected character ({}): expected a valid value {VALUE_LIST}", char_desc(c)), self.i - 1)
    }
}

#[cfg(test)]
mod tests {
    use super::{Read, read};

    #[test]
    fn invalid_utf8_in_a_remote_schema_fails_as_jackson_3_3_words_it() {
        let wrong: Vec<String> = crate::jackson_syntax::utf8_vectors::vectors()
            .into_iter()
            .filter_map(|(name, bytes, _, tree)| {
                let ours = match read(&bytes) {
                    Read::Failed(text) => Some(text),
                    Read::Missing | Read::Value => None,
                };
                (ours != tree).then(|| format!("{name}:\n  oracle: {tree:?}\n  ours:   {ours:?}"))
            })
            .collect();
        assert!(wrong.is_empty(), "{} of the vectors differ:\n{}", wrong.len(), wrong.join("\n"));
    }
}
