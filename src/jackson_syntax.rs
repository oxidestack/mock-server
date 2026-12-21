//! Jackson's wording for JSON that `ObjectMapperFactory`'s mapper cannot read.
//!
//! [`syntax_error`] / [`map_failure`] are `ObjectMapper.readValue(bytes, Map.class)`, as
//! `ConfigurationProperties.readJsonPropertyFile` reads a JSON property file: a port of the byte parser
//! (`utf8`), with Jackson's class, message and `[Source: REDACTED ..; line: L, column: C]` location.
//! Text Jackson reads from a `String` (`readTree(String)`, `ReaderBasedJsonParser`) is worded by the ported parser
//! (`crate::jnode::syntax_failure`). The mapper accepts comments, single quotes, unquoted names, trailing commas,
//! leading zeros and anything after the root value (`crate::json::parse_lenient`). A line break counts as a line
//! wherever the parser reads it except inside a property name; columns count bytes.

mod utf8;

/// Why a property name's bytes are no UTF-8 as Jackson 2.23 and 3.3 read it (`JsonParserBase._decodeUTF8Name`).
pub(crate) enum NameFault {
    /// `_reportInvalidInitial`: a byte that starts no sequence.
    Initial(u8),
    /// `_reportInvalidOther`: a continuation byte that is none.
    Other(u8),
    /// The name ends inside a sequence.
    Incomplete,
    /// `_reportInvalidUTF8Overlong`: the byte count and the code point.
    Overlong(u32, u32),
    /// `_reportInvalidUTF8Surrogate`.
    Surrogate(u32),
    /// A code point above U+10FFFF.
    Beyond(u32),
}

/// `_padLastQuad` then `_decodeUTF8Name`: the first fault of a name's raw bytes, if any. The pad bytes are 0xFF, so a
/// last quad that starts with one could match a shorter name in the symbol table and is refused first.
pub(crate) fn check_name_utf8(bytes: &[u8]) -> Result<(), NameFault> {
    let Some(last) = bytes.len().checked_sub(1) else { return Ok(()) };
    if bytes[last & !3] == 0xFF {
        return Err(NameFault::Initial(0xFF));
    }
    let mut ix = 0;
    while ix < bytes.len() {
        let lead = bytes[ix];
        ix += 1;
        if lead < 0x80 {
            continue;
        }
        let needed = match lead {
            _ if lead & 0xE0 == 0xC0 => 1,
            _ if lead & 0xF0 == 0xE0 => 2,
            _ if lead & 0xF8 == 0xF0 => 3,
            _ => return Err(NameFault::Initial(lead)),
        };
        if ix + needed > bytes.len() {
            return Err(NameFault::Incomplete);
        }
        let mut cp = u32::from(lead) & (0x3F >> needed);
        for &d in &bytes[ix..ix + needed] {
            if d & 0xC0 != 0x80 {
                return Err(NameFault::Other(d));
            }
            cp = (cp << 6) | u32::from(d & 0x3f);
        }
        ix += needed;
        match needed {
            1 if cp < 0x80 => return Err(NameFault::Overlong(2, cp)),
            2 if cp < 0x800 => return Err(NameFault::Overlong(3, cp)),
            2 if cp & 0xF800 == 0xD800 => return Err(NameFault::Surrogate(cp)),
            3 if cp < 0x10000 => return Err(NameFault::Overlong(4, cp)),
            3 if cp > 0x10FFFF => return Err(NameFault::Beyond(cp)),
            _ => {}
        }
    }
    Ok(())
}

impl NameFault {
    /// The exception message, the same in both Jackson versions but for the word the incomplete one uses for a name.
    pub(crate) fn message(&self, name_word: &str) -> String {
        match *self {
            NameFault::Initial(b) => format!("Invalid UTF-8 start byte 0x{b:x}"),
            NameFault::Other(b) => format!("Invalid UTF-8 middle byte 0x{b:x}"),
            NameFault::Incomplete => format!("Invalid UTF-8: incomplete multi-byte sequence in {name_word}"),
            NameFault::Overlong(n, cp) => format!("Invalid UTF-8: overlong {n}-byte encoding of 0x{cp:x}"),
            NameFault::Surrogate(cp) => format!("Invalid UTF-8: Illegal surrogate character 0x{cp:x}"),
            NameFault::Beyond(cp) => format!("Invalid UTF-8: code point 0x{cp:x} beyond U+10FFFF"),
        }
    }
}

/// The exception text `readValue(bytes, Map.class)` logs for `bytes` (`class: message`, a newline, then
/// ` at <location>`), or `None` when they read as a map or as a root `null`.
pub fn map_failure(bytes: &[u8]) -> Option<String> {
    utf8::map_failure(bytes).map(|f| f.render())
}

/// [`map_failure`] for text.
pub fn syntax_error(text: &str) -> Option<String> {
    map_failure(text.as_bytes())
}

#[cfg(test)]
mod tests {
    use super::syntax_error;

    #[test]
    fn names_the_recorded_failures() {
        let at = |l: usize, c: usize| format!("[Source: REDACTED (`StreamReadFeature.INCLUDE_SOURCE_IN_LOCATION` disabled); line: {l}, column: {c}]");
        assert_eq!(
            syntax_error("{\"a\": [1,2}\n").unwrap(),
            format!("shaded_package.com.fasterxml.jackson.core.JsonParseException: Unexpected close marker '}}': expected ']' (for Array starting at {})\n at {}", at(1, 7), at(1, 11))
        );
        assert_eq!(
            syntax_error("\n  {\"a\" 1}\n").unwrap(),
            format!("shaded_package.com.fasterxml.jackson.core.JsonParseException: Unexpected character ('1' (code 49)): was expecting a colon to separate field name and value\n at {}", at(2, 8))
        );
        assert_eq!(
            syntax_error("{\"a\": \"x\"\n").unwrap(),
            format!("shaded_package.com.fasterxml.jackson.core.io.JsonEOFException: Unexpected end-of-input: expected close marker for Object (start marker at {})\n at {}", at(1, 1), at(2, 1))
        );
        assert!(syntax_error("{\"a\": 1}").is_none());
    }

    #[test]
    fn names_the_shapes_the_oracle_recorded() {
        // each recorded on the oracle (tests/process_scenarios/propfile3_json_error_*.json)
        let message = |text: &str| syntax_error(text).unwrap();
        assert!(message("{").contains("JsonEOFException: Unexpected end-of-input: expected close marker for Object (start marker at [Source: REDACTED (`StreamReadFeature.INCLUDE_SOURCE_IN_LOCATION` disabled); line: 1, column: 1])\n at [Source: REDACTED (`StreamReadFeature.INCLUDE_SOURCE_IN_LOCATION` disabled); line: 1, column: 2]"));
        assert!(message("{\"a\": [").contains("close marker for Array") && message("{\"a\": [").ends_with("column: 8]"));
        assert!(message("{\"abc").contains("JsonEOFException: Unexpected end-of-input in field name") && message("{'abc").ends_with("column: 6]"));
        assert!(message("{\"a\": [1,}").contains("Unexpected close marker '}': expected ']' (for Array starting at") && message("{\"a\": [1,}").ends_with("column: 10]"));
        assert!(message("'x'").contains("String value ('x')"));
        for root in ["+Infinity", "-Infinity", "NaN", "Infinity"] {
            assert!(message(root).contains("from Floating-point value (token `JsonToken.VALUE_NUMBER_FLOAT`)"), "{root}");
        }
    }
}


/// The differential vectors recorded from the oracle image (`conformance/jackson-syntax/JacksonSyntaxVectors.java`): each input read as a JSON property file (`map`) and as a `mockserver import` file (`tree`).
#[cfg(test)]
mod vectors {
    /// A vector: its name, its input, and what each reader makes of it.
    type Vector = (String, Vec<u8>, Option<String>, Option<String>);

    fn vectors() -> Vec<Vector> {
        let dir = concat!(env!("CARGO_MANIFEST_DIR"), "/tests/files/jackson-syntax");
        let inputs = std::fs::read_to_string(format!("{dir}/inputs.txt")).unwrap();
        let recorded: Vec<serde_json::Value> = serde_json::from_str(&std::fs::read_to_string(format!("{dir}/vectors.json")).unwrap()).unwrap();
        let hex = |h: &str| (0..h.len() / 2).map(|i| u8::from_str_radix(&h[2 * i..2 * i + 2], 16).unwrap()).collect::<Vec<u8>>();
        let lines: Vec<&str> = inputs.lines().filter(|l| !l.trim().is_empty()).collect();
        assert_eq!(lines.len(), recorded.len(), "vectors.json is stale: re-record it from inputs.txt");
        lines
            .iter()
            .zip(recorded)
            .map(|(line, v)| {
                let (name, bytes) = line.split_once(' ').unwrap_or((line, ""));
                assert_eq!(v["name"], *name, "vectors.json is stale: re-record it from inputs.txt");
                (name.to_string(), hex(bytes), v["map"].as_str().map(str::to_string), v["tree"].as_str().map(str::to_string))
            })
            .collect()
    }

    #[test]
    fn a_json_property_file_fails_as_the_oracle_words_it() {
        let wrong: Vec<String> = vectors()
            .into_iter()
            .filter_map(|(name, bytes, map, _)| {
                let ours = crate::property_file::read_json(&bytes).err();
                (ours != map).then(|| format!("{name}:\n  oracle: {map:?}\n  ours:   {ours:?}"))
            })
            .collect();
        assert!(wrong.is_empty(), "{} of the vectors differ:\n{}", wrong.len(), wrong.join("\n"));
    }

    /// Vectors the `jackson` crate (jackson-rs 0.1.0, which words `mockserver import` text) still words differently from
    /// jackson-core 2.23: it counts no line break inside a string and reads a broken surrogate pair in a name. The fix
    /// belongs to that crate; drop a name from here when the crate follows.
    const IMPORT_READER_BEHIND: [&str; 5] = [
        "a48_obj_string_newline",
        "b15_obj_dq_newline_value_eof",
        "d01_name_escape_surrogate_broken",
        "d02_name_escape_low_surrogate",
        "d03_name_escape_pair_bad_low",
    ];

    #[test]
    fn an_import_file_fails_as_the_oracle_words_it() {
        let wrong: Vec<String> = vectors()
            .into_iter()
            .filter(|(name, ..)| !IMPORT_READER_BEHIND.contains(&name.as_str()))
            .filter_map(|(name, bytes, _, tree)| {
                let ours = crate::cli::import_syntax_error(&String::from_utf8_lossy(&bytes));
                (ours != tree).then(|| format!("{name}:\n  oracle: {tree:?}\n  ours:   {ours:?}"))
            })
            .collect();
        assert!(wrong.is_empty(), "{} of the vectors differ:\n{}", wrong.len(), wrong.join("\n"));
    }
}

/// The invalid UTF-8 vectors recorded from the 9.4.0 image (jackson-core 2.23.0 and jackson-databind 3.3.0) by
/// `conformance/jackson-syntax/JacksonUtf8Vectors.java`: 182 sequence-in-context cases and the extras after them.
#[cfg(test)]
pub(crate) mod utf8_vectors {
    /// A vector: its name, its input, what Jackson 2's `Map` reader makes of it, what Jackson 3's `readTree` makes of it.
    pub(crate) type Vector = (String, Vec<u8>, Option<String>, Option<String>);

    pub(crate) fn vectors() -> Vec<Vector> {
        let dir = concat!(env!("CARGO_MANIFEST_DIR"), "/tests/files/jackson-syntax");
        let inputs = std::fs::read_to_string(format!("{dir}/utf8-inputs.txt")).unwrap();
        let recorded: Vec<serde_json::Value> = serde_json::from_str(&std::fs::read_to_string(format!("{dir}/utf8-vectors.json")).unwrap()).unwrap();
        let hex = |h: &str| (0..h.len() / 2).map(|i| u8::from_str_radix(&h[2 * i..2 * i + 2], 16).unwrap()).collect::<Vec<u8>>();
        let lines: Vec<&str> = inputs.lines().filter(|l| !l.trim().is_empty()).collect();
        assert_eq!(lines.len(), recorded.len(), "utf8-vectors.json is stale: re-record it from utf8-inputs.txt");
        lines
            .iter()
            .zip(recorded)
            .map(|(line, v)| {
                let (name, bytes) = line.split_once(' ').unwrap_or((line, ""));
                assert_eq!(v["name"], *name, "utf8-vectors.json is stale: re-record it from utf8-inputs.txt");
                (name.to_string(), hex(bytes), v["map"].as_str().map(str::to_string), v["tree"].as_str().map(str::to_string))
            })
            .collect()
    }

    #[test]
    fn the_table_holds_the_182_byte_cases() {
        assert_eq!(vectors().iter().filter(|(name, ..)| name.starts_with("u_")).count(), 182);
    }

    #[test]
    fn invalid_utf8_in_a_json_property_file_fails_as_jackson_2_23_words_it() {
        let wrong: Vec<String> = vectors()
            .into_iter()
            .filter_map(|(name, bytes, map, _)| {
                let ours = super::map_failure(&bytes);
                (ours != map).then(|| format!("{name}:\n  oracle: {map:?}\n  ours:   {ours:?}"))
            })
            .collect();
        assert!(wrong.is_empty(), "{} of the vectors differ:\n{}", wrong.len(), wrong.join("\n"));
    }
}
