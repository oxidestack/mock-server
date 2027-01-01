//! The port's side of the differential fuzz against `java.util.regex` (`conformance/java-regex-fuzz/run.sh`): for
//! every case in the file `JAVA_REGEX_CASES` names, one line in `JAVA_REGEX_RESULTS`, as `RegexCases.java` writes it,
//! then what the timeout replay (`backtrack.rs`) and the lint's budgeted walk answer for the same case.

use super::super::backtrack::{Budget, Outcome, Program};
use super::{compile_with_flags, JavaRegex};
use std::io::Write;

fn unhex(hex: &str) -> Option<String> {
    let units: Vec<u16> = (0..hex.len() / 4).map(|i| u16::from_str_radix(&hex[4 * i..4 * i + 4], 16).expect("hex")).collect();
    String::from_utf16(&units).ok()
}

/// Every code point of one plane but the surrogates.
fn plane_of(n: u32) -> String {
    (n << 16..(n + 1) << 16).filter_map(char::from_u32).collect()
}

fn hex(text: &str) -> String {
    text.encode_utf16().map(|u| format!("{u:04x}")).collect()
}

thread_local!(static LAST: std::cell::Cell<(usize, usize)> = const { std::cell::Cell::new((0, 0)) });

/// Byte `at` of `input` as a UTF-16 index; byte 2 of a supplementary character is between its surrogates.
fn index(input: &str, at: usize) -> usize {
    // A large input's positions are many: count from the last one of the same case.
    if input.len() > 10_000 && input.is_char_boundary(at) {
        let (byte, utf16) = LAST.get();
        let (byte, utf16) = if byte <= at { (byte, utf16) } else { (0, 0) };
        let utf16 = utf16 + input[byte..at].encode_utf16().count();
        LAST.set((at, utf16));
        return utf16;
    }
    if input.is_char_boundary(at) {
        input[..at].encode_utf16().count()
    } else {
        input[..at - 2].encode_utf16().count() + 1
    }
}

fn failure(class: &str, message: &str) -> String {
    if class.ends_with("StackOverflowError") {
        return "T".into();
    }
    format!("X:{}:{}", class.rsplit('.').next().unwrap_or_default(), hex(message))
}

fn run(regex: &JavaRegex, input: &str, replacement: &str) -> String {
    let matches = u8::from(regex.matches(input));
    let finds = match regex.find_all(input) {
        Err(e) => failure(e.class, &e.message),
        Ok(found) => {
            let mut finds = String::new();
            for groups in &found {
                let spans: Vec<String> = (0..groups.len())
                    .map(|i| groups.get(i).map_or_else(|| "-".into(), |g| format!("{}:{}", index(input, g.start()), index(input, g.end()))))
                    .collect();
                finds.push_str(&spans.join(","));
                finds.push(';');
            }
            finds
        }
    };
    let replaced = match regex.replace_all(input, replacement) {
        Ok(out) => format!("={}", hex(&out)),
        Err(e) => failure(&e.class, e.message.as_deref().unwrap_or("null")),
    };
    // A plane replaced is a plane written back; the spans already say what matched.
    let replaced = if input.len() > 100_000 { "T".into() } else { replaced };
    format!("O\t{matches}\t{finds}\t{replaced}")
}

fn replay(pattern: &str, flags: u32, input: &str) -> String {
    let Some(program) = Program::compile(pattern, flags) else {
        return "-".into();
    };
    let verdict = |outcome| match outcome {
        Some(Outcome::Finished(m)) => u8::from(m).to_string(),
        Some(Outcome::TimedOut) | None => "T".to_string(),
    };
    format!("{}{}", verdict(program.run(input, Budget::millis(200))), verdict(program.run_find(input, Budget::millis(200))))
}

#[test]
#[ignore = "run by conformance/java-regex-fuzz/run.sh"]
fn cases() {
    let cases = std::fs::read_to_string(std::env::var("JAVA_REGEX_CASES").expect("JAVA_REGEX_CASES")).expect("cases");
    let results = std::env::var("JAVA_REGEX_RESULTS").expect("JAVA_REGEX_RESULTS");
    let mut out = std::io::BufWriter::new(std::fs::File::create(results).expect("results"));
    for line in cases.lines() {
        LAST.set((0, 0));
        let f: Vec<&str> = line.split('\t').collect();
        let id = f[0];
        let flags: u32 = f[1].parse().expect("flags");
        let input = match f[3].strip_prefix('@') {
            Some(plane) => Some(plane_of(plane.parse().expect("plane"))),
            None => unhex(f[3]),
        };
        let (Some(pattern), Some(input), Some(replacement)) = (unhex(f[2]), input, unhex(f[4])) else {
            writeln!(out, "{id}\tU").expect("write");
            continue;
        };
        // The case in hand, for a panic or a hang to name.
        if std::env::var_os("JAVA_REGEX_TRACE").is_some() {
            eprintln!("case {id}");
        }
        let answer = std::panic::catch_unwind(|| match compile_with_flags(&pattern, flags) {
            Err(e) => format!("E\t{}", hex(&e.to_string())),
            Ok(regex) => {
                let walked = match regex.matches_budgeted(&input, 1_000_000, 5_000).0 {
                    Some(m) => u8::from(m).to_string(),
                    None => "T".into(),
                };
                format!("{}\t{}\t{walked}", run(&regex, &input, &replacement), replay(&pattern, flags, &input))
            }
        });
        writeln!(out, "{id}\t{}", answer.unwrap_or_else(|_| "P".into())).expect("write");
    }
}
