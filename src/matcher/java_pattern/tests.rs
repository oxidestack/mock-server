//! Expectations recorded from `Pattern.compile` on the oracle's JDK 26 (through MCP `create_llm_conversation`).

use super::{check, compile, translate};

fn message(pattern: &str) -> String {
    check(pattern).err().map(|e| e.to_string()).unwrap_or_else(|| "OK".into())
}

#[test]
fn syntax_errors_are_worded_and_placed_as_pattern_does() {
    let cases = [
        ("a{2,1}", "Illegal repetition range near index 5\na{2,1}\n     ^"),
        ("a{2", "Unclosed counted closure near index 3\na{2"),
        ("a{", "Illegal repetition near index 2\na{"),
        ("{a}", "Illegal repetition near index 1\n{a}\n ^"),
        ("a{,3}", "Illegal repetition near index 2\na{,3}\n  ^"),
        ("a{99999999999}", "Illegal repetition range near index 11\na{99999999999}\n           ^"),
        ("\\y", "Illegal/unsupported escape sequence near index 1\n\\y\n ^"),
        ("a\\", "Unescaped trailing backslash near index 2\na\\"),
        ("(?y)", "Unknown inline modifier near index 2\n(?y)\n  ^"),
        ("(?<x", "named capturing group is missing trailing '>' near index 4\n(?<x"),
        ("(?<x>a)(?<x>b)", "Named capturing group <x> is already defined near index 11\n(?<x>a)(?<x>b)\n           ^"),
        ("\\k<y>", "named capturing group <y> does not exist near index 4\n\\k<y>\n    ^"),
        ("\\k", "\\k is not followed by '<' for named capturing group near index 2\n\\k"),
        ("(?<1x>a)", "capturing group name does not start with a Latin letter near index 3\n(?<1x>a)\n   ^"),
        ("\\p{L", "Unclosed character family near index 4\n\\p{L"),
        ("\\p{Foo}", "Unknown character property name {Foo} near index 6\n\\p{Foo}\n      ^"),
        ("\\p{IsFoo}", "Unknown character property name {IsFoo} near index 8\n\\p{IsFoo}\n        ^"),
        ("\\p{InFoo}", "Unknown character property name {InFoo} near index 8\n\\p{InFoo}\n        ^"),
        ("\\p{javaFoo}", "Unknown character property name {javaFoo} near index 10\n\\p{javaFoo}\n          ^"),
        ("\\p{gc=Foo}", "Unknown Unicode property {name=<gc>, value=<Foo>} near index 9\n\\p{gc=Foo}\n         ^"),
        ("\\p{block=Foo}", "Unknown Unicode property {name=<block>, value=<Foo>} near index 12\n\\p{block=Foo}\n            ^"),
        ("\\x{110000}", "Hexadecimal codepoint is too big near index 8\n\\x{110000}\n        ^"),
        ("\\x{12", "Unclosed hexadecimal escape sequence near index 5\n\\x{12"),
        ("\\xZ1", "Illegal hexadecimal escape sequence near index 2\n\\xZ1\n  ^"),
        ("\\0", "Illegal octal escape sequence near index 2\n\\0"),
        ("\\08", "Illegal octal escape sequence near index 2\n\\08\n  ^"),
        ("\\c", "Illegal control escape sequence near index 1\n\\c\n ^"),
        ("\\u12", "Illegal Unicode escape sequence near index 4\n\\u12"),
        ("\\N{FOO}", "Unknown character name [FOO] near index 6\n\\N{FOO}\n      ^"),
        ("[a-", "Illegal character range near index 3\n[a-"),
        ("[a-\\d]", "Illegal character range near index 4\n[a-\\d]\n    ^"),
        ("[z-a]", "Illegal character range near index 3\n[z-a]\n   ^"),
        ("x[b-a]y", "Illegal character range near index 4\nx[b-a]y\n    ^"),
        ("\u{e9}[z-a]", "Illegal character range near index 4\n\u{e9}[z-a]\n    ^"),
        ("(?", "Unknown inline modifier near index 2\n(?"),
        ("(?<", "capturing group name does not start with a Latin letter near index 3\n(?<"),
        ("(?P<x>a)", "Unknown inline modifier near index 2\n(?P<x>a)\n  ^"),
        ("(?i", "Unknown inline modifier near index 3\n(?i"),
        ("\\b{x}", "Illegal repetition near index 3\n\\b{x}\n   ^"),
        (")", "Unmatched closing ')'\n)"),
        ("a)b)", "Unmatched closing ')' near index 0\na)b)\n^"),
        ("?", "Dangling meta character '?' near index 0\n?\n^"),
        ("+a", "Dangling meta character '+' near index 0\n+a\n^"),
        ("*a", "Dangling meta character '*' near index 0\n*a\n^"),
        ("a**", "Dangling meta character '*' near index 2\na**\n  ^"),
        ("([", "Unclosed character class near index 1\n([\n ^"),
        ("(", "Unclosed group near index 1\n("),
        ("[a", "Unclosed character class near index 1\n[a\n ^"),
        ("[a-z&&[^e]", "Unclosed character class near index 9\n[a-z&&[^e]\n         ^"),
        ("[a&&", "Unclosed character class near index 3\n[a&&\n   ^"),
        ("(?<=a(b|c)*)", "Look-behind group does not have an obvious maximum length near index 10\n(?<=a(b|c)*)\n          ^"),
        ("a{1}{", "Illegal repetition near index 5\na{1}{"),
    ];
    for (pattern, expected) in cases {
        assert_eq!(message(pattern), expected, "{pattern}");
    }
}

#[test]
fn java_only_syntax_compiles() {
    for pattern in [
        "a*+", "a++b", "a?+", "a{2}+", "a{2,3}+", "\\p{javaLowerCase}", "\\p{javaUpperCase}+", "\\p{IsjavaLowerCase}", "\\p{javaWhitespace}",
        "\\p{javaMirrored}", "[a-z&&[^e]]", "[a-z&&[def]]", "[a-z&&]", "[&&a]", "[a&&&b]", "[[a-c][x-z]]", "[a-c[x-z]]", "(?<=a*)", "(?<=a+b)",
        "(?<=a{1,3})", "\\N{LATIN SMALL LETTER A}", "[]a]", "[^]a]", "(?i)a", "(?u)(?U)(?d)(?x)(?s)(?m)(?c)", "\\R\\h\\H\\v\\V",
        "a||b", "(a)\\2", "\\1", "x{1}{2}", "[\\Q]\\E]", "\\Qabc", "\\cA\\ca", "\\e\\a", "\\u0041", "\\uD83D\\uDE00", "[\\p{L}&&\\p{Lu}]",
        "\\p{Lu}\\p{IsLu}\\p{gc=Lu}\\p{general_category=Lu}\\p{IsLatin}\\p{script=Latin}\\p{InBasicLatin}\\p{block=BasicLatin}\\p{IsAlphabetic}\\p{Alpha}\\p{Punct}\\p{XDigit}\\p{L}\\P{L}\\pL",
        "\\p{IsEmoji}", "\\N{cjk unified ideographs 4E00}",
    ] {
        assert_eq!(message(pattern), "OK", "{pattern}");
        assert!(compile(pattern).is_ok_and(|r| r.regex.is_some()), "{pattern}: {:?}", translate(pattern));
    }
    // `\G` is `Matcher.oldLast` inside look-behinds and independent groups too: walked, not translated.
    assert!(compile("\\Ga").is_ok_and(|r| r.walk.is_some()));
}

#[test]
fn grapheme_clusters_and_boundaries_are_walked() {
    // JDK 26's `Grapheme`: GB9c joins a conjunct, and `\b{g}` reads the cluster after `Matcher.last`.
    assert_eq!(message("\\R\\X\\b{g}"), "OK");
    let r = compile("^\\X$").expect("compiles");
    assert!(r.walk.is_some() && r.regex.is_none());
    assert!(r.find("\u{915}\u{94D}\u{937}"));
    assert!(compile("ab\\b{g}\u{301}").expect("compiles").find("ab\u{301}"));
    assert!(!compile("x{1}a\\b{g}\u{301}").expect("compiles").find("xa\u{301}"));
}

#[test]
fn every_construct_translates_to_a_buildable_regex() {
    for pattern in [
        "(?<=\\ba)b", "(?<!\\Bx)y", "(\\b)*a", "(?:\\b)+a", "(?=a)*a", "(?>a|b)*+c", "(a|b){2,3}?\\1", "(?i)(a)\\1", "(?x)[a #b\n c]+ # x",
        "(?m)^a$", "(?d)^a$.", "(?md)^a$", "\\Z\\z\\A", "\\b{g}a\\b{g}", "[\\x{1F600}-\\x{1F64F}&&[^\\x{1F610}]]", "\\P{javaLetter}", "[\\v-\\x{D}]",
        "(?U)\\p{Lower}\\p{Upper}\\p{Punct}\\p{Print}\\p{Graph}\\p{Blank}\\p{XDigit}\\B", "(?iu)[\\x{100}-\\x{17F}]ſ", "\\N{LINE FEED (LF)}",
    ] {
        assert_eq!(message(pattern), "OK", "{pattern}");
        // A case-insensitive back reference is walked (`engine`), not translated.
        assert!(compile(pattern).is_ok_and(|r| r.regex.is_some() || r.walk.is_some()), "{pattern}: {:?}", translate(pattern));
    }
}

#[test]
fn matching_follows_pattern_semantics() {
    let cases: &[(&str, &str, bool)] = &[
        ("a*+a", "aaa", false),
        ("^a++b$", "aab", true),
        ("^a?+a$", "a", false),
        ("^a{2,3}+a$", "aaaa", true),
        ("^x{1}{2}$", "x", true),
        ("^x{1}{2}$", "xx", false),
        ("^\\p{javaLowerCase}+$", "aBc", false),
        ("\\p{javaWhitespace}", "a\u{a0}b", false),
        ("\\p{javaWhitespace}", "a\u{2028}b", true),
        ("^[a-z&&[^e]]+$", "abe", false),
        ("^[a-z&&[def]]$", "e", true),
        ("^[a-z&&]$", "a", true),
        ("^[&&a]$", "&", false),
        ("^[a-c[x-z]&&[^b]]+$", "acx", true),
        ("(?<=a{1,3})b", "aab", true),
        ("^\\N{LATIN SMALL LETTER A}$", "a", true),
        ("^(?<x>a)\\k<x>(?<y>b)\\2$", "aabb", true),
        ("(a)\\2", "aa", false),
        ("^[]a]+$", "]a", true),
        ("^\\Qa(b\\E+$", "a(bb", true),
        ("^\\w+$", "\u{e9}", false),
        ("(?U)^\\w+$", "\u{e9}", true),
        ("^\\d$", "\u{663}", false),
        ("^.$", "\u{85}", false),
        ("(?s)^.$", "\n", true),
        ("^ab$", "ab\n", true),
        ("^ab$", "ab\n\n", false),
        ("(?m)^b$", "a\r\nb", true),
        ("(?i)^\u{e9}$", "\u{c9}", false),
        ("(?iu)^\u{e9}$", "\u{c9}", true),
        ("(?i)^[a-c]\\p{Lu}\\p{Lower}K$", "Bab\u{212a}", false),
        ("(?iu)^[a-c]K$", "b\u{212a}", true),
        ("^\\R$", "\u{2028}", true),
        ("\\bb", "\u{e9}b", true),
        ("\\bb", "ab", false),
        ("^\\p{InGreek}\\p{IsGreek}\\p{block=Latin-1 Supplement}\\p{sc=Latn}\\p{IsAlphabetic}\\p{Lower}$", "\u{3b1}\u{3b2}\u{e9}\u{e9}\u{e9}a", true),
        ("(?<=\\b)\\X$", "e\u{301}", true),
        ("^\\x{1F600}\\u0041\\0101\\cA\\e$", "\u{1F600}AA\u{1}\u{1b}", true),
        ("(?x) a b # comment", "a b", false),
        ("^(?>a|ab)c$", "abc", false),
        ("^(?<!x)y\\Z", "y\n", true),
        ("\\Ga", "ba", false),
        ("a||b", "c", true),
        ("(?i)(a)\\1", "aA", true),
        ("(?<=\\ba)b", "ab", true),
        ("(?<=\\ba)b", "cab", false),
        ("(?m)^", "", false),
        ("^", "", true),
        ("(?x)[a #b\n c]+ # x", "c", true),
        ("(?x)[a #b\n c]+ # x", "b", false),
        ("^\\N{LINE FEED (LF)}$", "\n", true),
    ];
    for (pattern, input, expected) in cases {
        let regex = compile(pattern).unwrap_or_else(|e| panic!("{pattern}: {e}"));
        assert_eq!(regex.find(input), *expected, "{pattern} over {input:?}: {:?}", translate(pattern));
    }
}

/// `Pattern.compile(p, flags)` and `matcher(input).matches()` as the matcher sites call them.
#[test]
fn flags_and_whole_input_matching() {
    use super::{compile_with_flags, CASE_INSENSITIVE, DOTALL, UNICODE_CASE};
    let ci = DOTALL | CASE_INSENSITIVE | UNICODE_CASE;
    assert!(compile_with_flags("a|ab", 0).unwrap().matches("ab"));
    assert!(!compile_with_flags("a", 0).unwrap().matches("ab"));
    assert!(compile_with_flags("a", 0).unwrap().find("ab"));
    assert!(compile_with_flags("a.b", DOTALL).unwrap().matches("a\nb"));
    assert!(!compile_with_flags("a.b", 0).unwrap().matches("a\nb"));
    assert!(compile_with_flags("\u{e9}x", ci).unwrap().matches("\u{c9}X"));
    assert!(!compile_with_flags("\u{e9}x", DOTALL | CASE_INSENSITIVE).unwrap().matches("\u{c9}X"));
    assert!(compile_with_flags("a++b", 0).unwrap().matches("aab"));
    assert!(compile_with_flags("[a-z&&[^m]]+", 0).unwrap().matches("abc"));
    assert!(!compile_with_flags("[a-z&&[^m]]+", 0).unwrap().matches("am"));
    assert!(compile_with_flags("x$", 0).unwrap().find("x\n"));
    assert!(!compile_with_flags("x$", 0).unwrap().matches("x\n"));
    let named = compile_with_flags("(?<word>[a-z]+)-(\\d)", 0).unwrap();
    let caps = named.captures("ab-1").unwrap();
    assert_eq!((&*caps.name("word").unwrap().as_str(), &*caps.get(2).unwrap().as_str()), ("ab", "1"));
}

/// The oracle runs Temurin 27, whose `Pattern` folds `ß` with `ẞ` and closes class ranges over
/// `CaseFolding` (observed on 8.0.0 through body `REGEX` matchers).
#[test]
fn jdk26_case_folding() {
    use super::{compile_with_flags, CASE_INSENSITIVE, DOTALL, UNICODE_CASE};
    let ci = DOTALL | CASE_INSENSITIVE | UNICODE_CASE;
    for (pattern, input) in [("\u{df}", "\u{1e9e}"), ("[\u{df}]", "\u{1e9e}"), ("\u{df}.", "\u{1e9e}x"), ("\u{df}a", "\u{1e9e}a"), ("\u{130}", "i"), ("\u{131}", "I")] {
        assert!(compile_with_flags(pattern, ci).unwrap().matches(input), "{pattern} {input}");
    }
    assert!(!compile_with_flags("\u{df}.", DOTALL | CASE_INSENSITIVE).unwrap().matches("\u{1e9e}x"));
    assert!(compile_with_flags("[\u{131}-\u{131}]", ci).unwrap().matches("i"));
}
/// `Character.toUpperCase`/`toLowerCase` are UnicodeData's simple mappings, never a full one.
#[test]
fn simple_case_mappings() {
    use super::{java_lower, java_upper, tables};
    for table in [tables::SIMPLE_UPPERCASE, tables::SIMPLE_LOWERCASE] {
        assert!(table.windows(2).all(|w| w[0].0 < w[1].0));
    }
    for (c, upper) in [(0x61, 0x41), (0xDF, 0xDF), (0x149, 0x149), (0x1F80, 0x1F88), (0x1FB3, 0x1FBC), (0x1FB2, 0x1FB2), (0x17F, 0x53)] {
        assert_eq!(java_upper(c), upper, "{c:X}");
    }
    for (c, lower) in [(0x41, 0x61), (0x130, 0x69), (0x1E9E, 0xDF), (0x1F88, 0x1F80), (0x212A, 0x6B)] {
        assert_eq!(java_lower(c), lower, "{c:X}");
    }
}

/// `\G` holds where the previous match ended, and `find_all` walks matches as `Matcher.find()` does.
#[test]
fn last_match_and_find_loop() {
    let all = |pattern: &str, input: &str| -> Vec<(usize, usize)> {
        compile(pattern).unwrap().find_all(input).unwrap().iter().map(|c| (c.get(0).unwrap().start(), c.get(0).unwrap().end())).collect()
    };
    assert_eq!(all("\\Ga", "aab"), [(0, 1), (1, 2)]);
    assert_eq!(all("\\G|b", "ab"), [(0, 0), (1, 2), (2, 2)]);
    assert_eq!(all("x*", "xxa"), [(0, 2), (2, 2), (3, 3)]);
    assert!(!compile("\\Gab").unwrap().find("zab"));
}

/// A repetition count past `fancy_regex`'s size limit is matched through a translation sized to the input.
#[test]
fn repetitions_past_the_size_limit() {
    assert!(compile("a{2147483647}|a").unwrap().find("aaa"));
    assert!(!compile("a{2147483647}").unwrap().find("aaa"));
    assert!(compile("(?:a|b){0,99999}c").unwrap().matches("ababc"));
    let groups = compile("(a{0,100000})(b)").unwrap();
    let caps = groups.captures("aaab").unwrap();
    assert_eq!(caps.get(1).unwrap().as_str(), "aaa");
}

/// A case-insensitive back reference compares as `Pattern.CIBackRef` (observed on the oracle through
/// `$regex` helpers, scenario `w4_java_pattern_ci_backref`).
#[test]
fn case_insensitive_back_references_compare_as_ci_back_ref() {
    let find = |pattern: &str, input: &str| compile(pattern).unwrap().find(input);
    assert!(!find(r"(?i)(é)\1", "éÉ"));
    assert!(find(r"(?i)(Äa)\1", "ÄaÄA"));
    assert!(find(r"(?iu)(ß)\1", "ßẞ"));
    assert!(find(r"(?iu)(k)\1", "k\u{212A}"));
    assert!(!find(r"(?i)(k)\1", "k\u{212A}"));
    assert!(find(r"(?iu)(é)\1", "éÉ"));
    let groups = compile(r"(?i)(x)(y)\1\2").unwrap();
    assert_eq!(groups.captures("XyXYxy").unwrap().get(0).unwrap().as_str(), "XyXY");
    let all: Vec<String> =
        compile(r"(?i)(ab)\1").unwrap().find_all("xAbaBy abAB").unwrap().iter().map(|g| g.expand("[$1]").unwrap()).collect();
    assert_eq!(all, ["[Ab]", "[ab]"]);
    assert!(super::compile_with_flags(r"(é)\1", super::CASE_INSENSITIVE | super::UNICODE_CASE).unwrap().matches("éÉ"));
    assert!(!super::compile_with_flags(r"(é)\1", super::CASE_INSENSITIVE).unwrap().matches("éÉ"));
}

/// An inline `(?c)` makes classes and `\p`/`\P` `NFCCharProperty`s (observed on the oracle through
/// `$regex` helpers and body matchers, scenario `w4_java_pattern_canon_eq`); literals are left as they are.
#[test]
fn inline_canon_eq_normalises_the_grapheme_cluster_for_classes() {
    let find = |pattern: &str, input: &str| compile(pattern).unwrap().find(input);
    let replace = |pattern: &str, input: &str| -> String {
        let compiled = compile(pattern).unwrap();
        let (mut out, mut last) = (String::new(), 0);
        for caps in compiled.find_all(input).unwrap() {
            let m = caps.get(0).unwrap();
            out.push_str(&input[last..m.start()]);
            out.push_str(&format!("<{}>", m.as_str()));
            last = m.end();
        }
        out + &input[last..]
    };
    assert!(find("(?c)[\u{e1}]", "a\u{301}"));
    assert!(!find("(?c)\u{e1}", "a\u{301}"));
    assert!(find("(?c)\u{e1}", "\u{e1}"));
    assert!(!find("(?c)a\u{301}", "\u{e1}"));
    assert_eq!(replace("(?c)[a]", "a\u{301}"), "<a>\u{301}");
    assert_eq!(replace("(?c)\\p{L}+", "a\u{301}e\u{301}x"), "<a\u{301}e\u{301}x>");
    assert_eq!(replace("(?c)[\u{e1}]", "a\u{301}\u{302}"), "<a\u{301}>\u{302}");
    assert_eq!(replace("(?c)[\u{c5}]", "\u{212b}"), "\u{212b}");
    assert_eq!(replace("(?c)[\u{1f468}]", "\u{1f468}\u{200d}\u{1f469}"), "<\u{1f468}>\u{200d}\u{1f469}");
    assert_eq!(replace("(?c)(?-c)[\u{e1}]", "a\u{301}"), "a\u{301}");
    assert_eq!(replace("(?<=(?c)[\u{e1}])x", "a\u{301}x"), "a\u{301}x");
    assert!(!compile("(?c)^\u{e1}$").unwrap().matches("a\u{301}"));
    assert!(compile("(?c)[\u{e1}]+").unwrap().matches("a\u{301}a\u{301}"));
}

/// `replaceAll` over `find_all`, as the `$regex` template helper writes it (lone surrogate halves as `?`).
fn replace_all(input: &str, pattern: &str, replacement: &str) -> String {
    let mut out = String::new();
    let mut last = 0;
    for caps in compile(pattern).unwrap().find_all(input).unwrap() {
        let m = caps.get(0).unwrap();
        out.push_str(&super::slice(input, last, m.start()));
        out.push_str(&caps.expand(replacement).unwrap());
        last = m.end();
    }
    out.push_str(&super::slice(input, last, input.len()));
    out
}

/// After an empty match right before a supplementary character, the next search starts between its
/// surrogates, where the pattern reads a lone low surrogate (oracle answers, scenario `w4_java_pattern_utf16_positions`).
#[test]
fn searches_start_between_surrogates_after_an_empty_match() {
    let cases = [
        ("x\u{1F600}y", "", "-", "-x-?-?-y-"),
        ("\u{1F600}", "x*", "-", "-?-?-"),
        ("\u{1F600}", "(?=.)", "-", "-?-?"),
        ("a\u{1F600}", "(?<=a)|\\W", "-", "a-?-"),
        ("a\u{1F600}", "(?<=a)|\\w", "-", "--\u{1F600}"),
        ("a\u{1F600}", "(?<=a)|\\p{Cs}", "-", "a-?-"),
        ("a\u{1F600}", "(?<=a)|\\p{Co}", "-", "a-\u{1F600}"),
        ("a\u{1F600}", "(?<=a)|\\p{Graph}", "-", "--\u{1F600}"),
        ("a\u{1F600}", "(?<=a)|[\\x{DC00}-\\x{DFFF}]", "-", "a-?-"),
        ("a\u{1F600}", "(?<=a)|(?i)\\x{DE00}", "-", "a-?-"),
        ("a\u{1F600}\u{301}", "(?<=a)|\\X", "-", "--?--"),
        ("a\u{1F600}", "(?<=a)|(?<=\\x{D83D})", "-", "a-\u{1F600}"),
        ("a\u{1F600}", "(?<=a)|(?<!a)", "-", "-a-?-?-"),
        ("a\u{1F600}", "(?<=a)|\\B", "-", "a-?-?-"),
        ("a\u{1F600}", "(?<=a)|\\b{g}", "-", "-a-\u{1F600}-"),
        ("a\u{1F600}", "(?<=a)|(.)", "[$1]", "[a][]?[?]"),
        ("a\u{1F600}b", "(?<=a)|.b", "-", "a-?-"),
    ];
    for (input, pattern, replacement, expected) in cases {
        assert_eq!(replace_all(input, pattern, replacement), expected, "{pattern} over {input}");
    }
}

/// A pattern whose counts keep it past `fancy_regex`'s size limit even sized to the input is walked.
#[test]
fn repetitions_past_the_size_limit_after_sizing_are_walked() {
    let a = "a".repeat(100_000);
    assert!(compile("^a{100000}$").unwrap().find(&a));
    assert!(!compile("a{100000}").unwrap().find(&a[1..]));
    assert_eq!(replace_all(&"a".repeat(200_000), "a{100000}", "X"), "XX");
    assert_eq!(replace_all("ab", "(?:a?){100000}", "-"), "--b-");
    assert_eq!(replace_all("ab", "(a?){100000}", "[$1]"), "[][]b[]");
    assert!(compile("(?:a?){2147483647}b").unwrap().matches("b"));
    assert_eq!(replace_all("aab", "(?:a|b){100000}", "-"), "aab");
    // On a thread with as little stack as a runtime worker's.
    let ab = "ab".repeat(100_000);
    let deep = std::thread::Builder::new()
        .stack_size(2 << 20)
        .spawn(move || (compile("^(ab){100000}$").unwrap().try_find(&ab), compile("^(ab){30000}").unwrap().try_find(&ab)))
        .unwrap();
    // `GroupCurly` iterates: no depth limit is reached.
    assert_eq!(deep.join().unwrap(), (Some(true), Some(true)));
}

#[test]
fn grapheme_bound_after_a_look_ahead_to_the_end_throws_as_pattern_does() {
    // `Matcher.last` at the input end, `Grapheme.nextBoundary` reads the code point there.
    let re = compile("a(?=bc)\\b{g}b").expect("compiles");
    let thrown = re.find_or_throw("abc").unwrap_err();
    assert_eq!((thrown.class, thrown.message.as_str()), ("java.lang.StringIndexOutOfBoundsException", "Index 3 out of bounds for length 3"));
    assert!(re.captures_or_throw("abc").is_err());
    assert!(re.find_all("abc").is_err());
    assert_eq!(re.find_or_throw("abcd"), Ok(false));
}

/// A walked search makes no attempt where the pattern's first set, its run or its anchor rules one out, so a long
/// input neither exhausts the step budget nor is read once for each count (`Pattern` has no such budget and finds
/// each of these).
#[test]
fn a_walked_search_over_a_long_input_finds_what_pattern_does() {
    let counted = compile("a{2000}").unwrap();
    assert!(counted.find(&format!("{}{}", "b".repeat(4_000_000), "a".repeat(2000))));
    let near = format!("{}\u{e9}", "a".repeat(1999)).repeat(200);
    assert!(!counted.find(&near));
    assert!(counted.find(&format!("{near}{}", "a".repeat(2000))));
    // A set's members past ASCII count into a run as well.
    let runs = format!("{}c", "\u{e9}".repeat(1999)).repeat(100);
    assert!(compile("[\u{e9}a]{2000}b").unwrap().find(&format!("{runs}{}b", "\u{e9}".repeat(2000))));
    // `\G` holds only where the last match ended, and `^` only at 0.
    assert_eq!(compile("\\Ga").unwrap().replace_all(&format!("{}ba", "a".repeat(100_000)), "-").unwrap(), format!("{}ba", "-".repeat(100_000)));
    assert!(!compile("^.{0,2000}x").unwrap().find(&"q".repeat(4_000_000)));
    assert!(compile("(q){0}z").unwrap().find(&format!("{}z", "q".repeat(4_000_000))));
}

/// A walk is bounded by the bytes of stack it takes, on the caller's thread and on its large one: a
/// walk deeper than the stack allows ends as `Stop::Depth` (a `StackOverflowError`), never as a stack overflow.
#[test]
fn walk_depth_is_bounded_by_stack_bytes() {
    use super::engine::{Program, Stop};
    let re = compile("^(?:a|b){20000}$").unwrap();
    let (node, groups) = re.tree.as_ref().expect("a counted pattern keeps its tree");
    let program = Program::new(node, *groups);
    let input = "ab".repeat(10_000);
    // 20,000 counts take two levels each, at well over 1 KiB a level: 1 MiB is far too little.
    assert_eq!(program.matches_sized(64 << 10, 1 << 20, &input).err(), Some(Stop::Depth));
    // The same walk with room for it matches.
    assert!(program.matches_sized(64 << 10, 256 << 20, &input).unwrap().is_some());
}

/// `ExpectationLinter.RegexBudget` counts each `charAt` of a match (the oracle's 100,000 per match): `/a*`
/// over `/` and 99,999 `a` reads 100,000 characters and matches, one more `a` runs out (checked on the oracle).
#[test]
fn budgeted_match_counts_character_reads_as_the_linters_char_sequence_does() {
    use super::{compile_with_flags, DOTALL};
    let re = compile_with_flags("/a*", DOTALL).unwrap();
    assert_eq!(re.matches_budgeted(&format!("/{}", "a".repeat(99_999)), 100_000, usize::MAX), (Some(true), 100_000));
    // `charAt` counts before it throws, so the read that ran out is counted.
    assert_eq!(re.matches_budgeted(&format!("/{}", "a".repeat(100_000)), 100_000, usize::MAX), (None, 100_001));
    // A mismatch reads the character it stops at.
    assert_eq!(re.matches_budgeted("/aab", 100_000, usize::MAX), (Some(false), 4));
}

/// `java.util.regex` recurses once per repetition of a group, so `/(a|b)*` over a long input ends in
/// `StackOverflowError`, which the linter reads as "does not cover". The cold JVM of the oracle matches 3,993
/// characters and overflows on 3,995.
#[test]
fn budgeted_match_stops_where_the_jvm_stack_does() {
    use super::{compile_with_flags, DOTALL};
    let re = compile_with_flags("/(a|b)*", DOTALL).unwrap();
    let input = |n: usize| format!("/{}", "ab".repeat(n / 2 + 1))[..n].to_string();
    let levels = crate::lint::REGEX_STACK_LEVELS;
    assert_eq!(re.matches_budgeted(&input(3_993), 100_000, levels).0, Some(true));
    assert_eq!(re.matches_budgeted(&input(3_995), 100_000, levels).0, None);
    // 12,001 characters: the process scenario `cli_lint_deep_regex`.
    assert_eq!(re.matches_budgeted(&input(12_001), 100_000, levels).0, None);
}

type Outcome16 = Result<&'static str, (&'static str, &'static str)>;

/// `matches()`, every `find()` with its groups' UTF-16 spans, and `replaceAll`, each as the oracle's JVM (Temurin 27)
/// answers (`conformance/java-regex-fuzz` found these). The timeout replay's verdicts, where it gives one, agree.
#[test]
fn edge_cases_match_find_and_replace_as_pattern_does() {
    use super::compile_with_flags;
    use crate::matcher::backtrack::{Budget, Outcome, Program};
    for &(flags, pattern, input, replacement, matches, finds, ref replaced) in EDGE_CASES {
        let case = format!("{flags:#x} {pattern:?} over {input:?}");
        let regex = compile_with_flags(pattern, flags).unwrap();
        assert_eq!(regex.matches(input), matches, "matches(): {case}");
        // Between a supplementary character's surrogates the position is inside its UTF-8 bytes.
        let utf16 = |at: usize| match input.is_char_boundary(at) {
            true => input[..at].encode_utf16().count(),
            false => input[..at - 2].encode_utf16().count() + 1,
        };
        let found = match regex.find_all(input) {
            // A `find()` that throws is written as `!` and the exception.
            Err(e) => format!("!{}", e.class.rsplit('.').next().unwrap()),
            Ok(matches) => matches
                .iter()
                .map(|groups| {
                    let spans: Vec<String> = (0..groups.len()).map(|i| groups.get(i).map_or_else(|| "-".into(), |g| format!("{}:{}", utf16(g.start()), utf16(g.end())))).collect();
                    spans.join(",") + ";"
                })
                .collect(),
        };
        assert_eq!(found, finds, "find(): {case}");
        match (regex.replace_all(input, replacement), replaced) {
            (Ok(out), Ok(expected)) => assert_eq!(out, *expected, "replaceAll: {case}"),
            (Err(e), Err((class, message))) => {
                assert_eq!((e.class.rsplit('.').next().unwrap(), e.message.as_deref()), (*class, Some(*message)), "{case}")
            }
            (out, _) => panic!("replaceAll of {case}: {:?}", out.map_err(|e| e.class)),
        }
        if let Some(program) = Program::compile(pattern, flags) {
            if let Some(Outcome::Finished(verdict)) = program.run(input, Budget::millis(5_000)) {
                assert_eq!(verdict, matches, "replayed matches(): {case}");
            }
            if let Some(Outcome::Finished(verdict)) = program.run_find(input, Budget::millis(5_000))
                && !finds.starts_with('!')
            {
                assert_eq!(verdict, !finds.is_empty(), "replayed find(): {case}");
            }
        }
    }
}

/// Flags, pattern, input, replacement, `matches()`, the `find()`s, `replaceAll`.
#[rustfmt::skip]
const EDGE_CASES: &[(u32, &str, &str, &str, bool, &str, Outcome16)] = &[
    (0, "x", "x", "${a}", true, "0:1;", Err(("IllegalArgumentException", "No group with name {a}"))),
    (0, "x", "x", "${}", true, "0:1;", Err(("IllegalArgumentException", "named capturing group has 0 length name"))),
    (0, "x", "x", "${a", true, "0:1;", Err(("IllegalArgumentException", "named capturing group is missing trailing '}'"))),
    (0, "x", "x", "${1}", true, "0:1;", Err(("IllegalArgumentException", "capturing group name {1} starts with digit character"))),
    (0, "x", "x", "$", true, "0:1;", Err(("IllegalArgumentException", "Illegal group reference: group index is missing"))),
    (0, "x", "x", "$a", true, "0:1;", Err(("IllegalArgumentException", "Illegal group reference"))),
    (0, "x", "x", "\\", true, "0:1;", Err(("IllegalArgumentException", "character to be escaped is missing"))),
    (0, "(?<a>x)", "x", "${a}$1", true, "0:1,0:1;", Ok("xx")),
    (0, "\\G", "", "-", true, "0:0;", Ok("-")),
    (0, "\\Ga(?<=a)()\\b{g}", "a", "-", true, "0:1,1:1;", Ok("-")),
    (0, "\\G\\X", "a", "-", true, "0:1;", Ok("-")),
    (0, "a{0}", "\u{1f600}", "", false, "0:0;1:1;2:2;", Ok("\u{1f600}")),
    (0, "(?:)", "\u{1f600}", "-", false, "0:0;1:1;2:2;", Ok("-?-?-")),
    (0, "(?:)", "a\u{1f600}b", "", false, "0:0;1:1;2:2;3:3;4:4;", Ok("a\u{1f600}b")),
    (0, "()*", "a", "$1", false, "0:0,-;1:1,-;", Ok("a")),
    (0, "(){0}", "a", "$1", false, "0:0,-;1:1,-;", Ok("a")),
    (0, "(a*){0}b", "b", "<$1>", true, "0:1,-;", Ok("<>")),
    (0, "(a|b?)+", "a", "$1", true, "0:1,1:1;1:1,1:1;", Ok("")),
    (0, "(?<n>){0}", "a", "${n}", false, "0:0,-;1:1,-;", Ok("a")),
    (0, "(a*)*", "a", "$1", true, "0:1,1:1;1:1,1:1;", Ok("")),
    (0x42, "i", "\u{130}\u{131}Ii", "", false, "0:1;1:2;2:3;3:4;", Ok("")),
    (0x42, "\u{130}", "\u{130}\u{131}Ii", "", false, "0:1;1:2;2:3;3:4;", Ok("")),
    (0x42, "\u{131}", "\u{130}\u{131}Ii", "", false, "0:1;1:2;2:3;3:4;", Ok("")),
    (0x42, "[h-j]", "\u{130}\u{131}Ii", "", false, "0:1;1:2;2:3;3:4;", Ok("")),
    (0x42, "[\u{130}]", "\u{130}\u{131}Ii", "", false, "0:1;1:2;2:3;3:4;", Ok("")),
    (0, "[[b]&&]", "ab", "", false, "1:2;", Ok("a")),
    (0, "[a&&]", "ab", "", false, "0:1;", Ok("b")),
    (0, "\\R?\\n", "\r\n", "", false, "1:2;", Ok("\r")),
    (0, "\\R{1}\\n", "\r\n", "", false, "", Ok("\r\n")),
    (0, "\\R*+\\n", "\r\n", "", false, "", Ok("\r\n")),
    (0, "(?=\\r)*\\R\\n", "\r\n", "", true, "0:2;", Ok("")),
    (0, "\\R??\\n", "\r\n", "", false, "1:2;", Ok("\r")),
    (0, "\\R+\\n", "\r\n", "", false, "", Ok("\r\n")),
    (0, "\\R{2}", "\r\n", "", false, "", Ok("\r\n")),
    (0, "a\\b{g}{2}", "ab", "", false, "", Ok("ab")),
    (0, "a(?:\\b{g}){2}", "ab", "", false, "", Ok("ab")),
    (0, "\\X\u{323}", "\u{1f3fd}\u{323}", "", false, "1:3;", Ok("?")),
    (0, "\\X\\X", "\u{1f600}", "", false, "", Ok("\u{1f600}")),
    (0, "\\b", "\u{10428}\u{301}", "-", false, "", Ok("\u{10428}\u{301}")),
    (0, "\\b", "a\u{e0100}", "-", false, "0:0;", Ok("-a\u{e0100}")),
    (0, "\\b", "\u{e1}", "-", false, "", Ok("\u{e1}")),
    (0, "(?s).\\b.", "\u{10428}\u{301}", "-", false, "", Ok("\u{10428}\u{301}")),
    (0, "(a\\2|(b))+", "bab", "", true, "0:3,1:3,0:1;", Ok("")),
    (0, "(x|\\1+?-)*", "xx-", "<$1>", true, "0:2,1:2;2:2,-;3:3,-;", Ok("<x><>-<>")),
    (0, "((a)|b\\2)*", "aba", "<$1>", true, "0:3,1:3,0:1;3:3,-,-;", Ok("<ba><>")),
    (0, "\\b{g}{0}+x", "x", "", true, "0:1;", Ok("")),
    (0, "a?+a", "aa", "", true, "0:2;", Ok("")),
    (0, "(\\R)?+\\n", "\r\n", "<$1>", false, "", Ok("\r\n")),
    (0, "(a|ab){2}+c", "aababc", "<$1>", false, "", Ok("aababc")),
    (0, "(?:(a)b){2}+", "ababab", "<$1>", false, "0:4,2:3;", Ok("<a>ab")),
    (0, "(a+){1,2}+a", "aaa", "<$1>", false, "", Ok("aaa")),
    (0, "\u{1f1f8}?\\b{g}|\\1{0,2}+\u{c5}", "\u{1f1f8}\u{1f1f8}a", "-", false, "0:0;5:5;", Ok("-\u{1f1f8}\u{1f1f8}a-")),
    (0, "\\P{IsCommon}??\\ud835|\\b{g}", "\u{1d7ce}\u{1d7ce}a", "-", false, "!StringIndexOutOfBoundsException", Err(("StringIndexOutOfBoundsException", "Index 5 out of bounds for length 5"))),
    (0, "(?<=\\p{Nd}{0,2}\\d+)", "a\u{10428}aa1", "-", false, "6:6;", Ok("a\u{10428}aa1-")),
    (0, "(?<=.{0,2}a+)x", "aax\u{10428}", "-", false, "2:3;", Ok("aa-\u{10428}")),
    (0, "(?<=.{0,2}\\d*)", "\u{10428}a", "-", false, "1:1;2:2;3:3;", Ok("?-?-a-")),
    (0, "(?<!x{1}\\d*)", "\u{10428}a", "-", false, "0:0;1:1;2:2;3:3;", Ok("-?-?-a-")),
    (0, "(?<=a{0,2}\\d+)", "a1", "-", false, "2:2;", Ok("a1-")),
    (0, "()*\\1", "a", "-", false, "", Ok("a")),
    (0, "(){0,2}(x*?)\\1+$", "xx", "-", false, "", Ok("xx")),
    (0, "(?=\\u2029*())??\\1b*", "", "-", true, "0:0,0:0;", Ok("-")),
    (0x62, "\\1|(a*)++a", "\u{c5}", "-", false, "1:1,0:0;", Ok("\u{c5}-")),
    (0, "(?<!\\G1)", "1", "-", false, "0:0;", Ok("-1")),
    (0, "(?<!\\B0{0,})", "01", "-", false, "0:0;2:2;", Ok("-01-")),
    (0, "(?<=\\Gb)", "bb", "-", false, "1:1;2:2;", Ok("b-b-")),
    (0, "(?<!\\G\u{2028})", "\u{2028}", "-", false, "0:0;", Ok("-\u{2028}")),
    (0, "(?!(?<!\\X))\u{10428}", "\u{10428}\u{1d7ce}\u{1d7ce}\u{10428}", "-", false, "", Ok("\u{10428}\u{1d7ce}\u{1d7ce}\u{10428}")),
    (0x20, "(?<!}?(\u{1f600}{2,}))", "\u{1f600}\u{1f600}\u{1d538}\u{10428}", "-", false, "0:0,-;1:1,-;2:2,-;3:3,-;4:4,-;5:5,-;6:6,-;7:7,-;8:8,-;", Ok("-?-?-?-?-?-?-?-?-")),
    (0, "(?<!.{0,2}+)+b\\w", "b\u{10400}bb", "-", false, "3:5;", Ok("b\u{10400}-")),
    (0, "((\\X){2,}\\X)", "\u{1f1f8}\u{1f1f8}\u{1100}", "-", false, "1:5,1:5,2:4;", Ok("?-")),
    (0, "\\ude00 ", "\u{1f600} ", "-", false, "1:3;", Ok("?-")),
    (0x62, "\\x{dc28}\u{e9}", "\u{10428}\u{e9}", "-", false, "1:3;", Ok("?-")),
    (0x2, "(?:\\w+){2}+", "1b", "-", false, "", Ok("1b")),
    (0x62, "(?:\u{10400}\\S*){2}+", "\u{10400}\u{10400}", "-", false, "", Ok("\u{10400}\u{10400}")),
    (0, "(()){1,}a+|\\2+", "", "-", true, "0:0,-,0:0;", Ok("-")),
    // A possessive quantifier matches each iteration once (`Curly.match2`): a back reference in one does not read
    // what a second try of the same iteration would have set.
    (0, "(\\1.|\\d){0,2}+", "11.-1", "<$0>", false, "0:3,1:3;3:3,-;4:5,4:5;5:5,-;", Ok("<11.><>-<1><>")),
    (0x62, "\\p{javaLetter}(\\e\\N{latin capital letter a}|\\1_*\\X*?.|\\p{IsDigit}{0,1}+){0,2}+$*", "b B11.-1__ - _", "<$0>", false, "0:1,1:1;2:6,4:6;", Ok("<b> <B11.>-1__ - _")),
];

#[test]
fn class_intersections_are_refused_as_pattern_refuses_them() {
    for (pattern, expected) in [
        ("[[b]a&&]", "Bad intersection syntax near index 6\n[[b]a&&]\n      ^"),
        ("[a[b]c&&]", "Bad intersection syntax near index 7\n[a[b]c&&]\n       ^"),
        ("[^\\vBb&&]", "Bad intersection syntax near index 7\n[^\\vBb&&]\n       ^"),
    ] {
        assert_eq!(compile(pattern).unwrap_err().to_string(), expected, "{pattern}");
    }
}

/// A walk skips the starts where no match can begin, and a body without a literal every match takes: the spans and
/// groups stay those of a search that tries every start (the JVM's).
#[test]
fn a_walked_search_skips_starts_without_changing_what_it_finds() {
    let found = |pattern: &str, input: &str| {
        let replaced = compile(pattern).unwrap().replace_all(input, "<$0>").unwrap();
        (replaced, compile(pattern).unwrap().try_find(input))
    };
    assert_eq!(found("(x){0}foo", "a fo foo").0, "a fo <foo>");
    assert_eq!(found("(?=(foo))foo|(?=(ba))b", "xfobafoo").0, "xfo<b>a<foo>");
    assert_eq!(found("(a?)*x", "bb aax x").0, "bb <aax> <x>");
    // Its overflowed `maxLength` leaves `Behind` nothing to try this early in the input.
    assert_eq!(found(r"(?<=a+b+)x", "abx bx aabbx").0, "abx bx aabbx");
    assert_eq!(found(r"(?<=z)(x){0}\bfo{1,3}", "zfoo fo").0, "zfoo fo");
    assert_eq!(found(r"(?<!z)(x){0}\bfo{1,3}", "zfoo fooo").0, "zfoo <fooo>");
    assert_eq!(found("(x){0}foo", "fo"), ("fo".into(), Some(false)));
    // A negative look-ahead that sets a group where the search skips nothing: the group stays for later starts.
    let groups = compile(r"(?!(a)x)b|c").unwrap();
    assert_eq!(groups.replace_all("ax c", "[$1]").unwrap(), "ax [a]");
}

/// A body long enough that the search gives up without the answer the JVM has at once: a look-behind tried at every
/// start, and a translation past `fancy_regex`'s backtracking limit, which the walk takes over.
#[test]
fn long_bodies_are_searched_to_the_end() {
    let digits = "1".repeat(2 << 20);
    assert_eq!(compile(r"(?<=^a{0,3})\d{2}x").unwrap().try_find(&format!("{digits}x")), Some(false));
    let text = "the quick brown fox jumps over the lazy dog. ".repeat(40_000);
    let pattern = compile(r"(a)\1\1zzz").unwrap();
    assert_eq!(pattern.try_find(&text), Some(false));
    let found = format!("{text}aaazzz");
    assert_eq!(pattern.try_find(&found), Some(true));
    assert!(pattern.find(&found));
    assert_eq!(pattern.replace_all(&found, "!").unwrap(), format!("{text}!"));
    assert_eq!(pattern.captures(&found).unwrap().get(1).unwrap().as_str(), "a");
}

/// The cache is bounded by what its entries may keep, not by their number alone.
#[test]
fn the_cache_is_bounded_by_bytes() {
    let weigh = |pattern: &str| super::weight(&super::parse(pattern, 0).unwrap().0);
    assert!(weigh("/users/[0-9]+") < 4096);
    // Keeps 5 MB.
    assert!(weigh(r"[\p{L}\p{Nd}_]{100}") > 3 << 20);
    let mut cache = super::Cache::default();
    let put = |cache: &mut super::Cache, name: &str, bytes| cache.put((name.into(), 0), compile(name), bytes);
    put(&mut cache, "a", super::CACHE_BYTES / 2);
    put(&mut cache, "b", super::CACHE_BYTES / 2);
    assert_eq!(cache.compiled.len(), 2);
    put(&mut cache, "c", 1);
    assert_eq!((cache.compiled.len(), cache.bytes), (1, 1));
}

/// `X+ Y? X+` needs its second `X`, as `Pattern`'s does: `fancy_regex`'s optimiser folds it into `X+(?:Y X+)?`.
#[test]
fn an_optional_between_two_repeats_leaves_both_required() {
    for (pattern, no, yes) in [(r"\d+\.?\d+", "5", ["55", "5.5"]), (r"/v\d+/?\d+", "/v1", ["/v12", "/v1/2"]), (r"a+b?a+", "ab", ["aa", "aba"])] {
        let regex = compile(pattern).unwrap();
        assert!(!regex.matches(no), "{pattern} matches {no}");
        assert!(!regex.find(no), "{pattern} found in {no}");
        assert!(yes.iter().all(|input| regex.matches(input) && regex.find(input)), "{pattern} {yes:?}");
        // The sites that compile a user's regex without the translation.
        let unrewritten = super::unrewritten(&format!("^(?:{pattern})$")).unwrap();
        assert!(!unrewritten.is_match(no).unwrap(), "{pattern} matches {no}");
    }
}

/// `*` over a lazy group goes on repeating it: as `?` it would stop after the first, one character.
#[test]
fn a_star_over_a_lazy_group_repeats_it() {
    let regex = compile("(a+?)*").unwrap();
    assert_eq!(regex.replace_all("aa", "<$0>").unwrap(), "<aa><>");
    assert_eq!(regex.find_all("aa").unwrap().len(), 2);
    assert_eq!(compile(r"(\w+?)*b").unwrap().replace_all("aaab", "<$1>").unwrap(), "<a>");
    let captures = super::unrewritten("(a+?)*").unwrap();
    let whole = captures.captures("aa").unwrap().unwrap();
    assert_eq!(whole.get(0).map(|m| m.as_str()), Some("aa"));
}

/// A `+` over a run repeated again is translated as the run alone: left nested it is exponential to fail, and a walk
/// that gives up would pass a schema's `pattern`.
#[test]
fn a_repeated_run_is_translated_as_one() {
    for (pattern, translated) in [("(?:a+)+", "(?:a+)"), ("(a+)+", "(a+)"), ("((?:ab)+)*", "((?:ab)+)?")] {
        assert_eq!(translate(pattern).unwrap(), translated, "{pattern}");
    }
    // Kept as written: a back reference, a lazy run, a count the run may not fill, an empty iteration.
    for (pattern, repeated) in [(r"(a+)+\1", "(a+)+"), ("(a+?)+", "(a+?)+"), ("(a+){2,}", "(a+){2,}"), ("(a*)+", "(a*)+")] {
        assert!(translate(pattern).unwrap().starts_with(repeated), "{pattern}: {:?}", translate(pattern));
    }
    let input = format!("{}!", "a".repeat(40));
    for pattern in ["(a+)+$", "(?:a+)+(?=b)", "((a+)+)+b"] {
        assert_eq!(compile(pattern).unwrap().try_find(&input), Some(false), "{pattern}");
    }
}

/// Where the translation would cut a repetition otherwise than `Pattern`, the bounds and groups are the walk's.
#[test]
fn matches_and_groups_are_placed_as_pattern_places_them() {
    let cases = [
        (r"(?:\w??){2,}b", "xb_b", "<$0>", "<xb><_b>"),
        (r"^(?:a*?\.??a?)+", "a...axaa.b", "<$0>", "<a>...axaa.b"),
    ];
    for (pattern, input, replacement, replaced) in cases {
        assert_eq!(compile(pattern).unwrap().replace_all(input, replacement).unwrap(), replaced, "{pattern} over {input}");
    }
    // The inner group keeps what an earlier iteration set.
    let captures = compile(r"((a)+a(a)?){2,}").unwrap();
    assert_eq!(captures.captures("aaaaaxa").unwrap().get(2).unwrap().start(), 1);
}

/// `Pattern`'s `Loop` does not try its body again where it failed, so a group that a later start would have set over
/// keeps what the last try left (JDK 26).
#[test]
fn a_repetition_that_failed_at_a_position_is_not_tried_there_again() {
    let cases = [(r"((x)?(b)++)*b", "xbxb", 3, (1, 2)), (r"((a|)++.)*(b)", "ab", 2, (1, 1))];
    for (pattern, input, group, span) in cases {
        let found = compile(pattern).unwrap().captures(input).and_then(|c| c.get(group)).map(|g| (g.start(), g.end()));
        assert_eq!(found, Some(span), "{pattern} over {input}");
    }
    // A repetition under a quantifier forgets nothing, nor does a pattern with a back reference.
    for pattern in [r"(?:((x)?(b)++)*b){1}", r"((x)?(b)++)*b\4?()"] {
        let found = compile(pattern).unwrap().captures("xbxb").and_then(|c| c.get(3)).map(|g| (g.start(), g.end()));
        assert_eq!(found, Some((3, 4)), "{pattern}");
    }
}

/// A translation that ends in a look-ahead is found by one that runs in one pass, which answers as the pattern does.
#[test]
fn a_last_look_ahead_is_found_in_one_pass() {
    let regex = compile("(?:a+)+(?=b)").unwrap();
    for (input, found) in [("aab", true), ("ab", true), ("aa", false), ("b", false), ("ba", false), ("aacab", true)] {
        assert_eq!(regex.find(input), found, "{input}");
        assert_eq!(regex.captures(input).is_some(), found, "{input}");
    }
    // `matches()` and the match's bounds still stop before what the look-ahead takes.
    assert!(!regex.matches("aab"));
    assert_eq!(regex.replace_all("aab", "x").unwrap(), "xb");
    // 1 MB no start matches: minutes in all from every start, were the look-ahead tried there.
    let long = "a".repeat(1 << 20);
    assert!(!regex.find(&long) && regex.captures(&long).is_none() && regex.replace_all(&long, "x").unwrap() == long);
    // A back reference may read what the look-ahead set, so such a pattern is found as it is written.
    assert!(compile(r"(a)\1(?=b)").unwrap().find("aab"));
}

/// A walk that takes long is started again off the worker, and answers what it would have.
#[test]
fn a_long_walk_answers_as_a_short_one() {
    let runtime = tokio::runtime::Builder::new_multi_thread().worker_threads(1).build().unwrap();
    let regex = compile(r"^(a|a)*(c)?\2$|a+(!)").unwrap();
    let input = format!("{}!", "a".repeat(18));
    let found = runtime.block_on(async move { tokio::spawn(async move { regex.captures(&input).and_then(|c| c.get(3)).map(|g| g.start()) }).await.unwrap() });
    assert_eq!(found, Some(18));
}

/// A backtracking translation that does not answer within the backtracks it takes on the worker is answered off it,
/// the same, and one that does is answered by the first attempt.
#[test]
fn a_long_backtracking_match_over_a_short_input_leaves_the_worker() {
    use super::Attempt;
    let regex = compile(r"^(?:(?:a|a){0,12}(?=a*!#)|a+!)$").unwrap();
    let input = format!("{}!", "a".repeat(100));
    assert!(input.len() < regex.hand_over_at);
    assert_eq!(regex.inline_attempt(&input, Attempt::Matches), Some(Err(())));
    assert!(regex.matches(&input));
    assert_eq!(regex.inline_attempt("aaa!", Attempt::Matches), Some(Ok(true)));
    assert_eq!(regex.inline_attempt("b", Attempt::Matches), Some(Ok(false)));
    assert_eq!(compile("a+b").unwrap().inline_attempt("aab", Attempt::Find), None);
}
