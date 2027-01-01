//! A backtracking matcher over the parsed tree, for patterns `fancy_regex` cannot match as `Pattern` does: those
//! holding a case-insensitive back reference or an `NFCCharProperty` (an inline `(?c)`). `Pattern.CIBackRef` compares the group's text with the
//! input code point by code point (`toUpperCase` then `toLowerCase` with `UNICODE_CASE`, `ASCII.toLower` without)
//! over as many UTF-16 units as the group holds; `fancy_regex` folds Unicode without `u` and compares byte lengths
//! with it.
//!
//! The walk follows `Pattern`'s nodes: alternatives in order, a group's `Loop`/`LazyLoop` that stops iterating after
//! an iteration that took nothing (`i > locals[beginIndex]`), `Ques`, atomic groups, possessive quantifiers as
//! atomic greedy ones, look-aheads that keep their groups, look-behinds tried from the nearest start (`Behind`), and
//! groups set on the way out and restored on failure (`GroupTail`). `\X`, `\b{g}` and `NFCCharProperty` take clusters
//! from [`grapheme`], and the walk keeps `Matcher.last` for `GraphemeBound`. The other nodes match as
//! their translation does.
//!
//! A walk may run over an input's UTF-16 units ([`Units`]): every surrogate a stand-in character, so a
//! search may start between a pair's halves and a look-behind step back one unit (`Behind`) or one code point
//! (`BehindS`) at a time, reading a lone low surrogate or the pair as `Character.codePointAt` does.

use super::{grapheme, Assertion, Node, Qtype, MAX_REPS};
use crate::blocking::off_worker;
use regex_syntax::hir::ClassUnicode;
use std::sync::{Arc, OnceLock};
use unicode_normalization::UnicodeNormalization;

/// A node of the walk; groups carry their numbers.
#[derive(Debug)]
enum M {
    Empty,
    Set(Vec<(char, char)>),
    /// `NFCCharProperty`.
    Nfc(Vec<(char, char)>),
    Seq(Vec<M>),
    Alt(Vec<M>),
    Group { index: Option<usize>, node: Box<M> },
    Ahead { negative: bool, node: Box<M> },
    /// `min`/`max` are the fewest and most UTF-16 units the body takes (`TreeInfo.minLength`/`maxLength`);
    /// `by_code_point` for `BehindS`/`NotBehindS`, which count them as code points.
    /// A negative `max` is `TreeInfo.maxLength` overflowed (a greedy unbounded set after other characters): then
    /// `i - max` overflows too at every `i` past it, and the body is tried all the way back to the start.
    Behind { negative: bool, min: usize, max: i32, by_code_point: bool, node: Box<M> },
    Atomic(Box<M>),
    /// `Ques` over an operand taken at its first match: one try with it and one without (greedy), or the reverse
    /// (lazy), an empty match of the operand included.
    Ques {
        node: Box<M>,
        greedy: bool,
    },
    /// A possessive `Curly`/`Ques` over an operand taken at its first match (`Curly.match2`): each iteration is
    /// matched once, unlike the greedy walk, which matches one again where its length changes (and a back reference
    /// inside then reads what the first try set); none is given back.
    Possessive { node: Box<M>, min: usize, max: usize },
    /// `accept`: the operand ends at `Pattern.accept` (`Ques`, `Curly`, `GroupCurly`), which writes `Matcher.last`
    /// at the end of each iteration; not for `CharPropertyGreedy`, a group's `Branch` or `Loop`.
    /// `memo`: the repetition's place in [`Walk::failed`], for one of `Pattern`'s `topClosureNodes`.
    Repeat { node: Box<M>, min: usize, max: usize, kind: Qtype, accept: bool, memo: Option<u32> },
    /// `GroupCurly`: a greedy or lazy repetition of a group whose body `study` finds deterministic.
    /// `node` is the group's body, which ends at its `GroupTail` reached with no start to set (`Pattern.accept`).
    GroupCurly { index: Option<usize>, node: Box<M>, min: usize, max: usize, greedy: bool },
    Assert(Assertion),
    BackRef { group: usize, ci: Option<bool> },
    LineEnding,
    Grapheme,
}

/// A pattern compiled for the walk.
#[derive(Debug)]
pub(super) struct Program {
    root: M,
    groups: usize,
    /// The repetitions that remember where their body failed.
    memos: usize,
    /// The fewest UTF-16 units a match takes (`TreeInfo.minLength`): `Start` tries no index with fewer left.
    min_length: usize,
    /// Group names by number.
    pub(super) names: Arc<Vec<(String, usize)>>,
    /// `Start` rather than `StartS` over [`Units`]: a search goes on one UTF-16 unit at a time, between a
    /// supplementary character's surrogates too.
    unit_starts: bool,
    /// What every match begins with, so a search skips the starts that fail there.
    lead: Lead,
    /// A literal every match takes: an input without it holds no match, however long the walk would take to say so.
    literal: Option<Box<memchr::memmem::Finder<'static>>>,
}

/// What `root` must pass before anything else: an attempt that fails there leaves no trace (no group set, no
/// `Matcher.last` a later attempt would read), so a search need not make it. `Pattern` makes them all.
#[derive(Debug)]
enum Lead {
    Any,
    /// `^` without `MULTILINE`, `\A`.
    Begin,
    /// `\G`.
    LastMatch,
    /// At least `min` characters of a set; `ascii` is its ASCII members, a bit each, and `bytes` those members when
    /// the set holds one to three of them and nothing else (`memchr`'s case).
    Set { ranges: Vec<(char, char)>, ascii: u128, bytes: Option<([u8; 3], u8)>, min: usize },
}

fn set_lead(ranges: Vec<(char, char)>, min: usize) -> Lead {
    let ascii = ascii_mask(&ranges);
    let few = (1..=3).contains(&ascii.count_ones()) && ranges.last().is_some_and(|r| r.1.is_ascii());
    let bytes = few.then(|| {
        let (mut bytes, mut len) = ([0u8; 3], 0);
        for b in 0..128u8 {
            if in_mask(ascii, b) {
                bytes[usize::from(len)] = b;
                len += 1;
            }
        }
        (bytes, len)
    });
    Lead::Set { ranges, ascii, bytes, min }
}

fn lead(node: &M) -> Lead {
    let set = |ranges: &[(char, char)], min| set_lead(ranges.to_vec(), min);
    match node {
        M::Assert(Assertion::Begin) => Lead::Begin,
        M::Assert(Assertion::LastMatch) => Lead::LastMatch,
        M::Set(ranges) => set(ranges, 1),
        M::Seq(nodes) => nodes.iter().find(|n| !matches!(n, M::Empty)).map_or(Lead::Any, lead),
        M::Group { node, .. } | M::Atomic(node) => lead(node),
        M::Possessive { node, min: 1.., .. } => lead(node),
        M::Repeat { node, min: min @ 1.., .. } | M::GroupCurly { node, min: min @ 1.., .. } => match &**node {
            M::Set(ranges) => set(ranges, *min),
            body => lead(body),
        },
        _ => Lead::Any,
    }
}

/// Whether the node or one under it is `wanted`.
fn any_node(node: &M, wanted: &dyn Fn(&M) -> bool) -> bool {
    wanted(node)
        || match node {
            M::Seq(nodes) | M::Alt(nodes) => nodes.iter().any(|n| any_node(n, wanted)),
            M::Group { node, .. }
            | M::Ahead { node, .. }
            | M::Behind { node, .. }
            | M::Atomic(node)
            | M::Ques { node, .. }
            | M::Possessive { node, .. }
            | M::Repeat { node, .. }
            | M::GroupCurly { node, .. } => any_node(node, wanted),
            _ => false,
        }
}

fn holds_captures(node: &M) -> bool {
    any_node(node, &|n| matches!(n, M::Group { index: Some(_), .. } | M::GroupCurly { index: Some(_), .. }))
}

/// Adds to `set` the characters `node` can take first, and answers whether it can also go on without taking one; such
/// that an attempt at any other character fails and leaves no trace (no group a later start of the search would see).
/// `None` when that cannot be told. Not for a pattern with `\b{g}`, which reads the `Matcher.last` a passed node writes.
fn first(node: &M, set: &mut Vec<(char, char)>) -> Option<bool> {
    // A node whose groups stay set when the rest fails (`Pattern.accept`), and that can succeed taking nothing, leaves
    // them behind at any start.
    let leaks = |node: &M, nullable: bool| nullable && holds_captures(node);
    match node {
        M::Empty => Some(true),
        M::Set(ranges) => {
            set.extend_from_slice(ranges);
            Some(false)
        }
        M::LineEnding => {
            set.extend([('\n', '\r'), ('\u{85}', '\u{85}'), ('\u{2028}', '\u{2029}')]);
            Some(false)
        }
        M::Assert(a) => (*a != Assertion::GraphemeBound).then_some(true),
        M::Seq(nodes) => {
            for n in nodes {
                if !first(n, set)? {
                    return Some(false);
                }
            }
            Some(true)
        }
        M::Alt(alternatives) => alternatives.iter().try_fold(false, |nullable, a| Some(first(a, set)? | nullable)),
        M::Group { node, .. } => first(node, set),
        // A look-ahead that must take a character holds the start to it, whatever follows.
        M::Ahead { negative: false, node } => {
            let mark = set.len();
            if !first(node, set)? {
                return Some(false);
            }
            set.truncate(mark);
            (!holds_captures(node)).then_some(true)
        }
        M::Ahead { node, .. } | M::Behind { node, .. } => (!holds_captures(node)).then_some(true),
        M::Atomic(node) => {
            let nullable = first(node, set)?;
            (!leaks(node, nullable)).then_some(nullable)
        }
        M::Possessive { max: 0, .. } => Some(true),
        M::Possessive { node, min, .. } => {
            let nullable = first(node, set)?;
            (!leaks(node, nullable)).then_some(*min == 0 || nullable)
        }
        M::Ques { node, .. } => {
            let nullable = first(node, set)?;
            (!leaks(node, nullable)).then_some(true)
        }
        M::Repeat { max: 0, .. } | M::GroupCurly { max: 0, .. } => Some(true),
        M::Repeat { node, min, kind, .. } => {
            let nullable = first(node, set)?;
            (*kind != Qtype::Possessive || !leaks(node, nullable)).then_some(*min == 0 || nullable)
        }
        M::GroupCurly { node, min, .. } => {
            let nullable = first(node, set)?;
            (!leaks(node, nullable)).then_some(*min == 0 || nullable)
        }
        M::Nfc(_) | M::BackRef { .. } | M::Grapheme => None,
    }
}

/// [`lead`], or else the set of the characters any match starts with ([`first`]).
fn search_lead(root: &M) -> Lead {
    match lead(root) {
        Lead::Any => {
            let mut set = Vec::new();
            if first(root, &mut set) != Some(false) {
                return Lead::Any;
            }
            set.sort_unstable();
            let mut merged: Vec<(char, char)> = Vec::with_capacity(set.len());
            for (lo, hi) in set {
                match merged.last_mut() {
                    Some(last) if u32::from(lo) <= u32::from(last.1) + 1 => last.1 = last.1.max(hi),
                    _ => merged.push((lo, hi)),
                }
            }
            set_lead(merged, 1)
        }
        found => found,
    }
}

/// The most bytes a required literal is gathered to.
const LITERAL_BYTES: usize = 32;

/// Gathers the literals every match of `node` takes: `run` is the one being built, `best` the longest finished.
/// Only single characters of the basic plane count, which are the same in a walk's text over UTF-16 units.
fn literals(node: &M, run: &mut String, best: &mut String) {
    match node {
        M::Set(ranges) => match ranges[..] {
            [(lo, hi)] if lo == hi && lo.len_utf16() == 1 => {
                if run.len() < LITERAL_BYTES {
                    run.push(lo);
                } else {
                    flush(run, best);
                }
            }
            _ => flush(run, best),
        },
        M::Seq(nodes) => nodes.iter().for_each(|n| literals(n, run, best)),
        M::Group { node, .. } | M::Atomic(node) => literals(node, run, best),
        M::Repeat { node, min, max, .. } | M::GroupCurly { node, min, max, .. } | M::Possessive { node, min, max } => {
            for _ in 0..(*min).min(LITERAL_BYTES) {
                literals(node, run, best);
            }
            if min != max || *min > LITERAL_BYTES {
                flush(run, best);
            }
        }
        // Zero width: what a positive look-ahead takes lies at or after where it stands, on its own.
        M::Ahead { negative: false, node } => {
            let mut inner = String::new();
            literals(node, &mut inner, best);
            flush(&mut inner, best);
        }
        M::Empty | M::Assert(_) | M::Ahead { .. } | M::Behind { .. } => {}
        M::Alt(_) | M::Ques { .. } | M::Nfc(_) | M::BackRef { .. } | M::LineEnding | M::Grapheme => flush(run, best),
    }
}

fn flush(run: &mut String, best: &mut String) {
    if run.len() > best.len() {
        std::mem::swap(run, best);
    }
    run.clear();
}

/// The ASCII members of a set, a bit each.
fn ascii_mask(ranges: &[(char, char)]) -> u128 {
    ranges.iter().take_while(|r| r.0.is_ascii()).fold(0, |mask, &(lo, hi)| {
        let (lo, hi) = (u32::from(lo), u32::from(hi).min(127));
        mask | ((u128::MAX >> (127 - (hi - lo))) << lo)
    })
}

/// Whether the byte is ASCII and in `mask` ([`ascii_mask`]).
fn in_mask(mask: u128, byte: u8) -> bool {
    byte < 128 && (mask >> byte) & 1 != 0
}

/// The steps one search may take before it gives up, and those its input's length allows it besides: a walk that
/// fails at every start takes a few for each byte, more for a look-around or a look-behind it tries there.
/// `Pattern` has no such limit, so they are set past what it gets through in a second, short of a hang: together
/// [`step_limit`].
const STEP_LIMIT: u64 = 100_000_000;
const STEPS_PER_BYTE: u64 = 1024;
/// The steps a walk takes, and the characters it reads, on the caller's thread as it is, some milliseconds of it
/// ([`off_worker`]): a step over a repeated set reads a run of any length.
const HANDOVER_STEPS: u64 = 100_000;
const HANDOVER_READS: u64 = 1_000_000;
/// The most [`STEPS_PER_BYTE`] may add: some seconds of walking, as long as `regexMatchingTimeoutMillis` gives a
/// match by default.
const LONG_STEPS: u64 = 1_500_000_000;

fn step_limit(bytes: u64) -> u64 {
    // A search of any body takes one pass over it at least.
    STEP_LIMIT + (STEPS_PER_BYTE * bytes).min(LONG_STEPS).max(8 * bytes)
}
/// The stack a walk may take of the caller's thread (a test or tokio worker thread of 2 MiB, partly used already);
/// a deeper walk starts again on a thread with a large stack. It is counted in bytes, not levels: a level's frames
/// differ with the architecture and the build (measured on both).
const INLINE_STACK: usize = 256 << 10;
/// The recursion depth of a walk on its own thread; past it the walk stops as [`Stop::Depth`].
const MAX_DEPTH: usize = 200_000;
const THREAD_STACK: usize = 512 << 20;
/// The stack a walk may take of a thread of `stack` bytes: what is left for the frames below the walk and for the
/// frames past the last check (a level's frames and the leaf calls under it): 4 MiB of the 512 MiB, and never less
/// than 128 KiB, which a small thread needs on x86_64 debug (8 KiB of a 1 MiB thread overflowed there).
/// A build whose frames are too large for [`MAX_DEPTH`] levels stops at the stack, as at that depth.
const fn stack_use(stack: usize) -> usize {
    let margin = stack / 128;
    stack - if margin < 128 << 10 { 128 << 10 } else { margin }
}

/// Why a walk stopped without an answer.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Stop {
    Steps,
    Depth,
    /// A budgeted walk ([`Program::matches_budgeted`]) read more characters than its budget allows
    /// (`ExpectationLinter.BudgetExceeded`).
    Budget,
    /// A budgeted walk recursed past the depth that stands for the JVM thread's stack (`StackOverflowError`).
    JavaStack,
    /// `Character.codePointAt` threw `StringIndexOutOfBoundsException`: `GraphemeBound` inside the input with
    /// `Matcher.last` at its end, `Grapheme.nextBoundary` reading the code point there; the input's length in UTF-16
    /// units.
    Thrown(usize),
}

impl std::fmt::Display for Stop {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(match self {
            Stop::Steps => "Max limit for backtracking count exceeded",
            Stop::Depth | Stop::JavaStack => "Max stack depth exceeded",
            Stop::Budget => "Character read budget exceeded",
            Stop::Thrown(n) => return write!(f, "Index {n} out of bounds for length {n}"),
        })
    }
}

/// A match: group spans in bytes by number (0 is the whole match).
pub(super) type Spans = Vec<Option<(usize, usize)>>;

impl Program {
    pub(super) fn new(node: &Node, groups: usize) -> Program {
        let mut built = Converting { next: 1, names: Vec::new(), memos: 0, quantified: 0, back_refs: node.any(&|n| matches!(n, Node::BackRef { .. })) };
        let root = convert(node, &mut built);
        let (names, memos) = (built.names, built.memos);
        let mut info = super::TreeInfo::new();
        super::study_chain(&[node], &mut info);
        // `\b{g}` reads the `Matcher.last` the skipped attempts would write, and can throw at a start that holds none
        // of the literal.
        let (lead, literal) = if any_node(&root, &|n| matches!(n, M::Assert(Assertion::GraphemeBound))) {
            (lead(&root), None)
        } else {
            let (mut run, mut best) = (String::new(), String::new());
            literals(&root, &mut run, &mut best);
            flush(&mut run, &mut best);
            let literal = (!best.is_empty()).then(|| Box::new(memchr::memmem::Finder::new(&best).into_owned()));
            (search_lead(&root), literal)
        };
        Program { root, groups, memos: memos as usize, min_length: info.min.max(0) as usize, names: Arc::new(names), unit_starts: false, lead, literal }
    }

    /// Whether the input from `from` lacks the literal every match takes.
    fn lacks_literal(&self, input: &str, from: usize) -> bool {
        self.literal.as_ref().is_some_and(|literal| literal.find(&input.as_bytes()[from.min(input.len())..]).is_none())
    }

    /// This program rooted at `Start` (`yes`) or `StartS` over [`Units`].
    pub(super) fn unit_starts(mut self, yes: bool) -> Program {
        self.unit_starts = yes;
        self
    }

    /// `matcher(input).matches()`.
    pub(super) fn matches(&self, input: &str) -> Result<Option<Spans>, Stop> {
        if self.lacks_literal(input, 0) {
            return Ok(None);
        }
        self.run(input, None, |walk| {
            let len = walk.input.len();
            walk.reset();
            // `Matcher.match` from a reset matcher: `\G` holds at 0.
            walk.last_match = Some(0);
            Ok(walk.m(&self.root, 0, &mut |_, j| Ok(j == len))?.then(|| walk.spans(0, len)))
        })
    }

    /// `matcher(input).matches()` as `ExpectationLinter.RegexBudget` runs it: every character read counts against
    /// `reads` (a read past it is `BudgetExceeded`, which reads as "does not match"), and a recursion past `depth`
    /// levels stands for the `StackOverflowError` a long input makes `java.util.regex` throw. The answer is `None`
    /// when either stopped it, and the characters read are returned either way (one past the budget when it ran
    /// out, as `charAt` counts before it throws).
    pub(super) fn matches_budgeted(&self, input: &str, units: Option<&Units>, reads: u64, depth: usize) -> (Option<bool>, u64) {
        let used = std::sync::atomic::AtomicU64::new(0);
        let answer = self.run_limited(Limits { reads, depth }, INLINE_STACK, THREAD_STACK, input, units, |walk| {
            let len = walk.input.len();
            walk.reset();
            walk.last_match = Some(0);
            let found = walk.m(&self.root, 0, &mut |_, j| Ok(j == len));
            used.store(walk.reads.get(), std::sync::atomic::Ordering::Relaxed);
            let found = found?;
            walk.check_reads()?;
            Ok(found)
        });
        let used = used.load(std::sync::atomic::Ordering::Relaxed);
        match answer {
            Ok(found) => (Some(found), used),
            Err(Stop::Budget) => (None, reads.saturating_add(1)),
            Err(_) => (None, used),
        }
    }

    /// [`Program::matches`] on a large thread of `thread` bytes (a test's way to reach the thread's bound).
    #[cfg(test)]
    pub(super) fn matches_sized(&self, inline: usize, thread: usize, input: &str) -> Result<Option<Spans>, Stop> {
        self.run_sized(inline, thread, input, None, |walk| {
            let len = walk.input.len();
            walk.reset();
            // `Matcher.match` from a reset matcher: `\G` holds at 0.
            walk.last_match = Some(0);
            Ok(walk.m(&self.root, 0, &mut |_, j| Ok(j == len))?.then(|| walk.spans(0, len)))
        })
    }

    /// The first match a `find()` from `from` reports; `last_match` is where `\G` holds, if anywhere, and `last`
    /// where the previous match ended (`Matcher.last`, 0 after a reset).
    pub(super) fn find(&self, input: &str, from: usize, last_match: Option<usize>, last: usize) -> Result<Option<Spans>, Stop> {
        self.find_in(input, None, from, last_match, last)
    }

    /// [`Program::find`] over `units` (positions in its text), for a program parsed with its stand-ins
    /// ([`super::parse_units`]).
    pub(super) fn find_units(&self, units: &Units, from: usize, last_match: Option<usize>, last: usize) -> Result<Option<Spans>, Stop> {
        self.find_in(&units.text, Some(units), from, last_match, last)
    }

    /// [`Program::matches`] over `units`.
    pub(super) fn matches_units(&self, units: &Units) -> Result<Option<Spans>, Stop> {
        self.run(&units.text, Some(units), |walk| {
            let len = walk.input.len();
            walk.reset();
            // `Matcher.match` from a reset matcher: `\G` holds at 0.
            walk.last_match = Some(0);
            Ok(walk.m(&self.root, 0, &mut |_, j| Ok(j == len))?.then(|| walk.spans(0, len)))
        })
    }

    fn find_in(&self, input: &str, units: Option<&Units>, from: usize, last_match: Option<usize>, last: usize) -> Result<Option<Spans>, Stop> {
        if self.lacks_literal(input, from) {
            return Ok(None);
        }
        self.run(input, units, |walk| {
            walk.last_match = last_match;
            walk.last = last;
            let mut start = from;
            let Some(limit) = walk.last_start(self.min_length) else { return Ok(None) };
            // `Matcher.search` clears the groups once: what a `GroupCurly` that failed at one start left in the groups
            // inside it is still there at the next.
            walk.reset();
            loop {
                let Some(next) = self.candidate(walk, start) else { return Ok(None) };
                start = next;
                if start > limit {
                    return Ok(None);
                }
                let mut end = None;
                if walk.m(&self.root, start, &mut |_, j| {
                    end = Some(j);
                    Ok(true)
                })? {
                    let end = end.expect("end");
                    return Ok(Some(walk.spans(start, end)));
                }
                // `Start` over units: on by one unit, into a supplementary character's low surrogate too.
                if units.is_some() && self.unit_starts {
                    match walk.input[start..].chars().next() {
                        Some(c) => {
                            start += c.len_utf8();
                            continue;
                        }
                        None => return Ok(None),
                    }
                }
                // `StartS`: on by a code point, the pair from a high surrogate.
                match walk.read(start) {
                    Some((_, bytes, _)) => start += bytes,
                    None => return Ok(None),
                }
            }
        })
    }

    /// The first start at or after `start` that [`Program::lead`] does not rule out.
    fn candidate(&self, walk: &Walk, mut start: usize) -> Option<usize> {
        match &self.lead {
            Lead::Any => Some(start),
            Lead::Begin => (start == 0).then_some(0),
            // `\G` holds at one position, never past the start of the search.
            Lead::LastMatch => walk.last_match.filter(|&at| at == start),
            Lead::Set { ranges, ascii, bytes: few, min } => {
                let bytes = walk.input.as_bytes();
                loop {
                    if let Some((needles, len)) = *few {
                        // An ASCII set: no other byte is a member's, whatever character it is part of.
                        let rest = bytes.get(start..)?;
                        let [a, b, c] = needles;
                        start += match len {
                            1 => memchr::memchr(a, rest),
                            2 => memchr::memchr2(a, b, rest),
                            _ => memchr::memchr3(a, b, c, rest),
                        }?;
                    }
                    while bytes.get(start).is_some_and(|&b| b < 128 && !in_mask(*ascii, b)) {
                        start += 1;
                    }
                    let (c, len, _) = walk.read_unmetered(start)?;
                    if !in_set(ranges, c) {
                        // Not ASCII: one character on, as `Start` or `StartS` steps.
                        start += if self.unit_starts && walk.units.is_some() { walk.input[start..].chars().next()?.len_utf8() } else { len };
                        continue;
                    }
                    // A run of the set shorter than `min` is shorter from each of its later characters too.
                    let (mut end, mut count) = (start + len, 1);
                    while count < *min {
                        match bytes.get(end) {
                            Some(&b) if in_mask(*ascii, b) => end += 1,
                            Some(&b) if b >= 128 => match walk.read_unmetered(end) {
                                Some((c, len, _)) if in_set(ranges, c) => end += len,
                                _ => break,
                            },
                            _ => break,
                        }
                        count += 1;
                    }
                    if count >= *min {
                        return Some(start);
                    }
                    start = end;
                }
            }
        }
    }

    /// The match a search from `at` in `units` finds there and nowhere else, if any: from a low surrogate's stand-in,
    /// a search started between a supplementary character's surrogates (`JavaRegex::find_split`), `last` being where
    /// the previous (empty) match ended.
    /// Without a match, also where `Matcher.last` was left (a position in the text), for the search that goes on.
    pub(super) fn attempt_units(&self, units: &Units, at: usize, last_match: usize, last: usize) -> Result<Result<Spans, usize>, Stop> {
        self.run(&units.text, Some(units), |walk| {
            walk.last_match = Some(last_match);
            walk.last = last;
            if walk.last_start(self.min_length).is_none_or(|limit| at > limit) {
                return Ok(Err(last));
            }
            walk.reset();
            let mut end = None;
            let found = walk.m(&self.root, at, &mut |_, j| {
                end = Some(j);
                Ok(true)
            })?;
            Ok(if found { Ok(walk.spans(at, end.expect("end"))) } else { Err(walk.last) })
        })
    }

    /// Runs `body` on the caller's thread, and again on a thread with a large stack when it goes too deep there.
    fn run<T: Send>(&self, input: &str, units: Option<&Units>, body: impl Fn(&mut Walk) -> Result<T, Stop> + Sync) -> Result<T, Stop> {
        self.run_sized(INLINE_STACK, THREAD_STACK, input, units, body)
    }

    /// [`Program::run`] with the stack sizes (in bytes) of the caller's share and of the large thread.
    fn run_sized<T: Send>(&self, inline: usize, thread: usize, input: &str, units: Option<&Units>, body: impl Fn(&mut Walk) -> Result<T, Stop> + Sync) -> Result<T, Stop> {
        self.run_limited(Limits::NONE, inline, thread, input, units, body)
    }

    /// [`Program::run_sized`] under `limits`.
    #[allow(clippy::too_many_arguments)]
    fn run_limited<T: Send>(&self, limits: Limits, inline: usize, thread: usize, input: &str, units: Option<&Units>, body: impl Fn(&mut Walk) -> Result<T, Stop> + Sync) -> Result<T, Stop> {
        let max_steps = step_limit(input.len() as u64);
        let go = |max_stack, max_steps, limits| {
            let mut walk = Walk {
                input,
                caps: vec![None; self.groups + 1],
                failed: vec![Vec::new(); self.memos],
                last_match: None,
                last: 0,
                steps: 0,
                max_steps,
                depth: 0,
                stack_top: 0,
                max_stack,
                units,
                reads: std::cell::Cell::new(0),
                limits,
            };
            body(&mut walk)
        };
        let deep = || {
            std::thread::scope(|s| {
                std::thread::Builder::new()
                    .name("java-regex".into())
                    .stack_size(thread)
                    .spawn_scoped(s, || go(stack_use(thread), max_steps, limits))
                    .map_err(|_| Stop::Depth)?
                    .join()
                    .map_err(|_| Stop::Depth)?
            })
        };
        // A walk that turns out long is started again off the worker: what it did so far takes a few milliseconds. A
        // budgeted one is bounded by its budget.
        let handover = limits.reads == u64::MAX;
        let first = if handover { go(inline, max_steps.min(HANDOVER_STEPS), Limits { reads: HANDOVER_READS, ..limits }) } else { go(inline, max_steps, limits) };
        match first {
            Err(Stop::Steps | Stop::Budget) if handover => off_worker(|| match go(inline, max_steps, limits) {
                Err(Stop::Depth) => deep(),
                done => done,
            }),
            Err(Stop::Depth) => off_worker(deep),
            done => done,
        }
    }
}

/// What [`convert`] carries down the tree.
struct Converting {
    /// The next capturing group's number.
    next: usize,
    names: Vec<(String, usize)>,
    memos: u32,
    /// The quantified nodes and look-behinds around the node being converted: `Pattern` drops the `topClosureNodes`
    /// found inside them.
    quantified: usize,
    /// `hasGroupRef`: a pattern with a back reference remembers nothing.
    back_refs: bool,
}

fn convert(node: &Node, built: &mut Converting) -> M {
    let inner = |n: &Node, built: &mut Converting| Box::new(convert(n, built));
    // An operand of a quantifier, or a look-behind's body.
    let quantified = |n: &Node, built: &mut Converting| {
        built.quantified += 1;
        let m = convert(n, built);
        built.quantified -= 1;
        m
    };
    let count = |n: i32| if n == MAX_REPS { usize::MAX } else { n as usize };
    match node {
        Node::Empty => M::Empty,
        Node::Char(c) => M::Set(c.ranges().iter().map(|r| (r.start(), r.end())).collect()),
        Node::Nfc(c) => M::Nfc(c.ranges().iter().map(|r| (r.start(), r.end())).collect()),
        Node::Seq(nodes) => M::Seq(nodes.iter().map(|n| convert(n, built)).collect()),
        Node::Alt(nodes) => M::Alt(nodes.iter().map(|n| convert(n, built)).collect()),
        Node::Group { capture, name, node } => {
            let index = capture.then(|| {
                built.next += 1;
                built.next - 1
            });
            if let (Some(name), Some(index)) = (name, index) {
                built.names.push((name.clone(), index));
            }
            M::Group { index, node: inner(node, built) }
        }
        Node::Look { behind: false, negative, node, .. } => M::Ahead { negative: *negative, node: inner(node, built) },
        Node::Look { behind: true, negative, by_code_point, node } => {
            let mut info = super::TreeInfo::new();
            super::study_chain(&[&**node], &mut info);
            let (min, max) = (info.min.max(0) as usize, info.max);
            M::Behind { negative: *negative, min, max, by_code_point: *by_code_point, node: Box::new(quantified(node, built)) }
        }
        Node::Atomic(node) => M::Atomic(inner(node, built)),
        // `Ques`/`Curly` over anything but a character set take each iteration as the operand's first match, so they
        // walk as `GroupCurly` does, with no group of their own.
        Node::Ques { node: atom, kind, group } if first_match_operand(atom, *group, *kind) => {
            let node = Box::new(quantified(atom, built));
            match kind {
                Qtype::Greedy => M::Ques { node, greedy: true },
                Qtype::Lazy => M::Ques { node, greedy: false },
                Qtype::Possessive => M::Possessive { node, min: 0, max: 1 },
            }
        }
        Node::Repeat { node: atom, min, max, kind, group } if first_match_operand(atom, *group, *kind) => {
            curly(quantified(atom, built), count(*min), count(*max), *kind)
        }
        Node::Ques { node: atom, kind, group } => {
            let accept = !*group || *kind == Qtype::Possessive || super::self_terminal(atom);
            M::Repeat { node: Box::new(quantified(atom, built)), min: 0, max: 1, kind: *kind, accept, memo: None }
        }
        // `group0`: a repetition of a group, neither possessive nor of a look-around or independent group, whose body
        // is deterministic.
        Node::Repeat { node: atom, min, max, kind, group: true }
            if *kind != Qtype::Possessive
                && !super::self_terminal(atom)
                && super::study_chain(&[&**atom], &mut super::TreeInfo::new()) =>
        {
            match quantified(atom, built) {
                M::Group { index, node } => M::GroupCurly { index, node, min: count(*min), max: count(*max), greedy: *kind == Qtype::Greedy },
                other => M::Repeat { node: Box::new(other), min: count(*min), max: count(*max), kind: *kind, accept: true, memo: None },
            }
        }
        Node::Repeat { node: atom, min, max, kind, group } => {
            let accept = if !*group {
                !(*kind == Qtype::Greedy && *max == MAX_REPS && matches!(**atom, Node::Char(_)))
            } else {
                *kind == Qtype::Possessive || super::self_terminal(atom) || super::study_chain(&[&**atom], &mut super::TreeInfo::new())
            };
            // A greedy `Loop` with no maximum, not under another quantifier (`closure` adds it to `topClosureNodes`).
            let top = *group && *kind == Qtype::Greedy && *max == MAX_REPS && !super::self_terminal(atom) && built.quantified == 0 && !built.back_refs;
            let memo = top.then(|| {
                built.memos += 1;
                built.memos - 1
            });
            M::Repeat { node: Box::new(quantified(atom, built)), min: count(*min), max: count(*max), kind: *kind, accept, memo }
        }
        Node::Assert(a) => M::Assert(*a),
        Node::BackRef { group, ci, unicode } => M::BackRef { group: *group, ci: ci.then_some(*unicode) },
        Node::LineEnding => M::LineEnding,
        Node::Grapheme => M::Grapheme,
    }
}

/// Whether a quantifier over `atom` is a `Ques`/`Curly` whose iterations cannot be backtracked into: the operand is
/// no group (or a look-around or independent group, or the quantifier is possessive) and is no single character set.
pub(super) fn first_match_operand(atom: &Node, group: bool, kind: Qtype) -> bool {
    (!group || kind == Qtype::Possessive || super::self_terminal(atom)) && !matches!(atom, Node::Char(_))
}

fn curly(node: M, min: usize, max: usize, kind: Qtype) -> M {
    let node = Box::new(node);
    match kind {
        Qtype::Possessive => M::Possessive { node, min, max },
        _ => M::GroupCurly { index: None, node, min, max, greedy: kind == Qtype::Greedy },
    }
}

/// A repetition's bounds and how it backtracks, as [`M::Repeat`] holds them.
#[derive(Clone, Copy)]
struct Bounds {
    min: usize,
    max: usize,
    greedy: bool,
    accept: bool,
    memo: Option<u32>,
}

type Next<'k> = dyn FnMut(&mut Walk, usize) -> Result<bool, Stop> + 'k;

/// An input as `Pattern` reads it, one UTF-16 unit to a character: each supplementary character is replaced by the
/// stand-ins of its two surrogates (the block of [`super::SURROGATES`] code points from `base`, none of them in the
/// input), so a search or a look-behind may start between them. Reading at a high surrogate's stand-in takes the
/// pair (`Character.codePointAt`).
pub(super) struct Units<'a> {
    input: &'a str,
    text: String,
    base: u32,
    /// Where each supplementary character starts, in `text` and in `input`.
    pairs: Vec<(usize, usize)>,
}

impl<'a> Units<'a> {
    pub(super) fn new(input: &'a str, base: u32) -> Units<'a> {
        let mut text = String::with_capacity(input.len() + 16);
        let mut pairs = Vec::new();
        for (o, c) in input.char_indices() {
            if c.len_utf16() == 2 {
                pairs.push((text.len(), o));
                let mut halves = [0u16; 2];
                c.encode_utf16(&mut halves);
                for h in halves {
                    text.push(char::from_u32(base + u32::from(h) - 0xD800).expect("a stand-in"));
                }
            } else {
                text.push(c);
            }
        }
        Units { input, text, base, pairs }
    }

    pub(super) fn text(&self) -> &str {
        &self.text
    }

    /// `input`'s byte `o` in the text; byte 2 of a supplementary character (between its surrogates, see
    /// `java_pattern::slice`) is its low surrogate's stand-in.
    pub(super) fn forward(&self, o: usize) -> usize {
        let k = self.pairs.partition_point(|&(_, po)| po < o);
        match k.checked_sub(1).map(|k| self.pairs[k]) {
            Some((pt, po)) if o == po + 2 => pt + 4,
            _ => o + 4 * k,
        }
    }

    /// The text's byte `t` in `input`, the inverse of [`Units::forward`].
    pub(super) fn back(&self, t: usize) -> usize {
        let k = self.pairs.partition_point(|&(pt, _)| pt < t);
        match k.checked_sub(1).map(|k| self.pairs[k]) {
            Some((pt, po)) if t == pt + 4 => po + 2,
            _ => t - 4 * k,
        }
    }

    fn surrogate(&self, c: char) -> Option<u32> {
        let s = (c as u32).wrapping_sub(self.base);
        (s < super::SURROGATES).then_some(0xD800 + s)
    }
}

struct Walk<'a> {
    input: &'a str,
    /// For a walk over UTF-16 units, the input it stands for (`input` is its text).
    units: Option<&'a Units<'a>>,
    caps: Vec<Option<(usize, usize)>>,
    /// `Matcher.localsPos`: by repetition, a bit for each position its body failed at, empty until the first; kept
    /// from one start of a search to the next.
    failed: Vec<Vec<u64>>,
    last_match: Option<usize>,
    /// `Matcher.last`: where the previous match ended, then wherever `Pattern.accept` was last reached; read by
    /// `GraphemeBound`, never restored on backtracking.
    last: usize,
    steps: u64,
    /// [`step_limit`] of the input.
    max_steps: u64,
    depth: usize,
    /// The address of a local in the outermost recursion level (the stack grows down from it).
    stack_top: usize,
    /// The bytes of stack below `stack_top` the walk may take.
    max_stack: usize,
    /// The characters read so far, as `CharSequence.charAt` calls (see [`Walk::read`]).
    reads: std::cell::Cell<u64>,
    limits: Limits,
}

/// What a budgeted walk stops at ([`Program::matches_budgeted`]).
#[derive(Debug, Clone, Copy)]
struct Limits {
    /// The most characters it may read.
    reads: u64,
    /// The deepest recursion that stands for the JVM's stack.
    depth: usize,
}

impl Limits {
    const NONE: Limits = Limits { reads: u64::MAX, depth: usize::MAX };
}

impl Walk<'_> {
    /// Counts one recursion level in, or stops the walk when it is deeper than [`MAX_DEPTH`] or has taken more than
    /// `max_stack` bytes of stack.
    fn enter(&mut self) -> Result<(), Stop> {
        let here = 0u8;
        let at = std::ptr::addr_of!(here) as usize;
        if self.depth == 0 {
            self.stack_top = at;
        }
        self.depth += 1;
        if self.depth > self.limits.depth {
            return Err(Stop::JavaStack);
        }
        if self.depth > MAX_DEPTH || self.stack_top.saturating_sub(at) > self.max_stack {
            return Err(Stop::Depth);
        }
        Ok(())
    }

    /// Stops a budgeted walk that has read past its budget.
    fn check_reads(&self) -> Result<(), Stop> {
        if self.reads.get() > self.limits.reads {
            return Err(Stop::Budget);
        }
        Ok(())
    }

    fn reset(&mut self) {
        self.caps.iter_mut().for_each(|c| *c = None);
    }

    fn spans(&self, start: usize, end: usize) -> Spans {
        let mut spans = self.caps.clone();
        spans[0] = Some((start, end));
        spans
    }

    /// The last position with `min_length` UTF-16 units left after it (`Start`'s `guard`), if any has; only those
    /// units are read, so a search that goes on from match to match does not count the rest of the input each time.
    fn last_start(&self, min_length: usize) -> Option<usize> {
        let (mut at, mut need) = (self.input.len(), min_length);
        // A unit takes at least a byte.
        if need > at {
            return None;
        }
        let mut before = self.input.chars().rev();
        while need > 0 {
            let c = before.next()?;
            at -= c.len_utf8();
            need = need.saturating_sub(if self.units.is_some() { 1 } else { c.len_utf16() });
        }
        Some(at)
    }

    /// `Character.codePointAt` at `i`: the code point, and the bytes and UTF-16 units it takes. Over UTF-16 units, a
    /// high surrogate's stand-in reads the pair, a low one alone reads the lone surrogate's stand-in.
    fn read(&self, i: usize) -> Option<(char, usize, usize)> {
        let read = self.read_unmetered(i)?;
        self.reads.set(self.reads.get() + read.2 as u64);
        Some(read)
    }

    fn read_unmetered(&self, i: usize) -> Option<(char, usize, usize)> {
        let c = self.input[i..].chars().next()?;
        match self.units.and_then(|u| u.surrogate(c).map(|s| (u, s))) {
            Some((u, high)) if high < 0xDC00 => {
                let low = self.input[i + 4..].chars().next().and_then(|l| u.surrogate(l)).expect("a pair");
                Some((char::from_u32(0x10000 + ((high - 0xD800) << 10) + (low - 0xDC00)).expect("a pair"), 8, 2))
            }
            Some(_) => Some((c, 4, 1)),
            None => Some((c, c.len_utf8(), c.len_utf16())),
        }
    }

    /// `Character.codePointBefore` at `i`, as [`Walk::read`].
    fn read_before(&self, i: usize) -> Option<(char, usize, usize)> {
        let read = self.read_before_unmetered(i)?;
        self.reads.set(self.reads.get() + read.2 as u64);
        Some(read)
    }

    fn read_before_unmetered(&self, i: usize) -> Option<(char, usize, usize)> {
        let c = self.input[..i].chars().next_back()?;
        match self.units.and_then(|u| u.surrogate(c)) {
            Some(low) if low >= 0xDC00 => self.read_unmetered(i - 8),
            Some(_) => Some((c, 4, 1)),
            None => Some((c, c.len_utf8(), c.len_utf16())),
        }
    }

    /// One UTF-16 unit back from `i`: the bytes and units stepped (a whole supplementary character outside a walk
    /// over UTF-16 units).
    fn unit_before(&self, i: usize) -> Option<(usize, usize)> {
        let c = self.input[..i].chars().next_back()?;
        Some(if self.units.is_some_and(|u| u.surrogate(c).is_some()) { (4, 1) } else { (c.len_utf8(), c.len_utf16()) })
    }

    /// `Grapheme.nextBoundary` from `i`; over UTF-16 units, a lone low surrogate is a cluster of its own (a
    /// `Control`), and elsewhere clusters are the input's.
    fn boundary(&self, i: usize) -> usize {
        match self.units {
            Some(u) => {
                if self.input[i..].chars().next().and_then(|c| u.surrogate(c)).is_some_and(|s| s >= 0xDC00) {
                    return i + 4;
                }
                u.forward(grapheme::next_boundary(u.input, u.back(i), u.input.len()))
            }
            // `Matcher.last` between a pair's surrogates (an empty match there): the lone low one is a cluster.
            None if !self.input.is_char_boundary(i) => i + 2,
            None => grapheme::next_boundary(self.input, i, self.input.len()),
        }
    }

    /// Matches `node` at `i`, then `k` from where it ended; backtracks into `node` while `k` fails.
    fn m(&mut self, node: &M, i: usize, k: &mut Next) -> Result<bool, Stop> {
        self.steps += 1;
        if self.steps > self.max_steps {
            return Err(Stop::Steps);
        }
        self.enter()?;
        self.check_reads()?;
        let result = self.m_inner(node, i, k);
        self.depth -= 1;
        result
    }

    fn m_inner(&mut self, node: &M, i: usize, k: &mut Next) -> Result<bool, Stop> {
        match node {
            M::Empty => k(self, i),
            M::Set(ranges) => match self.read(i) {
                Some((c, bytes, _)) if in_set(ranges, c) => k(self, i + bytes),
                _ => Ok(false),
            },
            M::Nfc(ranges) => {
                // `NFCCharProperty.match`: a one-code-point grapheme cluster is taken as NFC already; a longer one is
                // normalised from its whole length down to its first code point, and matches where the result is one
                // code point in the set.
                let Some((first, bytes, _)) = self.read(i) else { return Ok(false) };
                let single = i + bytes;
                let mut j = self.boundary(i);
                if j == single {
                    return if in_set(ranges, first) { k(self, j) } else { Ok(false) };
                }
                while single <= j {
                    let cluster = match self.units {
                        Some(u) => &u.input[u.back(i)..u.back(j)],
                        None => &self.input[i..j],
                    };
                    let mut nfc = cluster.nfc();
                    if let (Some(c), None) = (nfc.next(), nfc.next()) && in_set(ranges, c) && k(self, j)? {
                        return Ok(true);
                    }
                    j -= self.read_before(j).map_or(1, |(_, bytes, _)| bytes);
                }
                Ok(false)
            }
            M::Seq(nodes) => self.seq(nodes, i, k),
            M::Alt(alternatives) => {
                for a in alternatives {
                    if self.m(a, i, k)? {
                        return Ok(true);
                    }
                }
                Ok(false)
            }
            M::Group { index: None, node } => self.m(node, i, k),
            M::Group { index: Some(n), node } => {
                let n = *n;
                self.m(node, i, &mut |w: &mut Walk, j| {
                    let prev = w.caps[n];
                    w.caps[n] = Some((i, j));
                    if k(w, j)? {
                        return Ok(true);
                    }
                    w.caps[n] = prev;
                    Ok(false)
                })
            }
            // `Pos`/`Neg`: the body ends at `Pattern.accept`, so the groups a body that matched set are kept when the
            // node fails or the next one does.
            M::Ahead { negative, node } => {
                let found = self.m(node, i, &mut |w, j| {
                    w.last = j;
                    Ok(true)
                })?;
                if found != *negative {
                    k(self, i)
                } else {
                    Ok(false)
                }
            }
            M::Behind { negative, min, max, by_code_point, node } => {
                // `Behind` tries the body from `i - rmin` back to `i - rmax` one UTF-16 unit at a time, so it may start
                // on a low surrogate; `BehindS` steps by code points (`countChars`), each bound stopping at 0. Like
                // `Pos`, it keeps the groups a body that matched set.
                // Steps back from `j`: the bytes, and the units (code points for `BehindS`) stepped.
                let back = |w: &Walk, j: usize| {
                    if *by_code_point { w.read_before(j).map(|(_, b, _)| (b, 1)) } else { w.unit_before(j) }
                };
                let wrapped = *max < 0;
                let max = match usize::try_from(*max) {
                    Ok(max) => max,
                    // `BehindS` counts `-rmax` code points, which for a negative `rmax` runs forward from `i`: the
                    // body is tried as many units back as that took.
                    Err(_) if *by_code_point => {
                        // `-Integer.MIN_VALUE` is itself, and counts nothing back.
                        let count = max.checked_neg().map_or(0, |n| n as usize);
                        let forward = self.input[i..].chars().count().min(count);
                        let end = self.input[i..].char_indices().nth(forward).map_or(self.input.len(), |(at, _)| i + at);
                        self.units(i, end)
                    }
                    // `i - rmax` in `int`: past `i32::MAX` it is negative, below every index; else above `i`.
                    // (`i` bytes are at least its units, so a short one is not counted.)
                    Err(_) if i as i64 - i64::from(*max) > i64::from(i32::MAX) && self.units(0, i) as i64 - i64::from(*max) > i64::from(i32::MAX) => usize::MAX,
                    Err(_) => return if *negative { k(self, i) } else { Ok(false) },
                };
                let (mut j, mut units) = (i, 0);
                let mut start = Some(i);
                while units < *min {
                    match back(self, j) {
                        Some((b, u)) => {
                            j -= b;
                            units += u;
                            start = Some(j);
                        }
                        // `BehindS` starts from 0, `Behind` from before it: nowhere.
                        None => {
                            start = by_code_point.then_some(j);
                            break;
                        }
                    }
                }
                // A wrapped `rmaxChars` is in UTF-16 units, the steps so far in code points.
                let in_units = *by_code_point && wrapped;
                if in_units && let Some(j) = start {
                    units = self.units(j, i);
                }
                // A farthest start nearer than the nearest one tries nothing.
                let mut found = false;
                if let Some(mut j) = start.filter(|_| units <= max) {
                    loop {
                        if self.m(node, j, &mut |_, end| Ok(end == i))? {
                            found = true;
                            break;
                        }
                        match back(self, j).map(|(b, u)| (b, if in_units { self.units(j - b, j) } else { u })) {
                            Some((b, u)) if units + u <= max => {
                                j -= b;
                                units += u;
                            }
                            _ => break,
                        }
                    }
                }
                if found != *negative {
                    k(self, i)
                } else {
                    Ok(false)
                }
            }
            M::Atomic(node) => self.atomic(node, i, k),
            M::Ques { node, greedy } => {
                if !*greedy && k(self, i)? {
                    return Ok(true);
                }
                if let Some(j) = self.atom(node, i)?
                    && k(self, j)?
                {
                    return Ok(true);
                }
                if *greedy {
                    k(self, i)
                } else {
                    Ok(false)
                }
            }
            M::Possessive { node, min, max } => {
                let mut i = i;
                for _ in 0..*min {
                    let Some(j) = self.atom(node, i)? else { return Ok(false) };
                    i = j;
                }
                for _ in *min..*max {
                    match self.atom(node, i)? {
                        Some(j) if j != i => i = j,
                        _ => break,
                    }
                }
                k(self, i)
            }
            // `Curly`/`Ques` `POSSESSIVE`: the operand ends at `Pattern.accept`, so the groups it set are kept when the
            // next node fails.
            M::Repeat { node, min, max, kind: Qtype::Possessive, accept, .. } => {
                let mut end = None;
                if self.repeat(node, Bounds { min: *min, max: *max, greedy: true, accept: *accept, memo: None }, i, &mut |_, j| {
                    end = Some(j);
                    Ok(true)
                })? {
                    return k(self, end.expect("end"));
                }
                Ok(false)
            }
            M::Repeat { node, min, max, kind, accept, memo } => self.repeat(node, Bounds { min: *min, max: *max, greedy: *kind == Qtype::Greedy, accept: *accept, memo: *memo }, i, k),
            M::GroupCurly { index, node, min, max, greedy } => self.group_curly(*index, node, *min, *max, *greedy, i, k),
            M::Assert(a) => {
                // Between a pair's surrogates (a walk over units) is no boundary, and reads nothing.
                if *a == Assertion::GraphemeBound && self.splits_pair(i) {
                    return Ok(false);
                }
                if *a == Assertion::GraphemeBound && i != 0 && i < self.input.len() && self.last >= self.input.len() {
                    return Err(Stop::Thrown(self.units(0, self.input.len())));
                }
                if self.assertion(*a, i) {
                    k(self, i)
                } else {
                    Ok(false)
                }
            }
            M::BackRef { group, ci } => {
                let Some(&Some((start, end))) = self.caps.get(*group).filter(|_| *group > 0) else { return Ok(false) };
                let text = &self.input[start..end];
                match ci {
                    None if self.input[i..].starts_with(text) => k(self, i + text.len()),
                    None => Ok(false),
                    Some(unicode) => match self.ci_back_ref(i, (start, end), *unicode) {
                        Some(j) => k(self, j),
                        None => Ok(false),
                    },
                }
            }
            M::LineEnding => {
                if self.input[i..].starts_with("\r\n") && k(self, i + 2)? {
                    return Ok(true);
                }
                match self.read(i) {
                    Some(('\n' | '\u{0B}' | '\u{0C}' | '\r' | '\u{85}' | '\u{2028}' | '\u{2029}', bytes, _)) => k(self, i + bytes),
                    _ => Ok(false),
                }
            }
            // `XGrapheme`.
            M::Grapheme if i < self.input.len() => k(self, self.boundary(i)),
            M::Grapheme => Ok(false),
        }
    }

    fn seq(&mut self, nodes: &[M], i: usize, k: &mut Next) -> Result<bool, Stop> {
        match nodes.split_first() {
            None => k(self, i),
            Some((first, rest)) => self.m(first, i, &mut |w: &mut Walk, j| w.seq(rest, j, k)),
        }
    }

    fn atomic(&mut self, node: &M, i: usize, k: &mut Next) -> Result<bool, Stop> {
        let mut end = None;
        // `Ques(INDEPENDENT)`: the body ends at `Pattern.accept`, so the groups it set are kept when the next node
        // fails.
        if self.m(node, i, &mut |w, j| {
            w.last = j;
            end = Some(j);
            Ok(true)
        })? {
            return k(self, end.expect("end"));
        }
        Ok(false)
    }

    /// `X{min,max}` from `i`: a single-character set as `Curly` (greedy takes all, then gives back one at a time),
    /// anything else as `Prolog`/`Loop` (`LazyLoop` when not greedy).
    /// `accept`: each iteration that matched writes `Matcher.last` where it ended.
    fn repeat(&mut self, node: &M, bounds: Bounds, i: usize, k: &mut Next) -> Result<bool, Stop> {
        let Bounds { min, max, greedy, accept, .. } = bounds;
        if let M::Set(ranges) = node {
            // Where each iteration ended: `i + n` for the first `ascii` of them, then `rest`.
            let limit = if greedy { max } else { min };
            let mask = ascii_mask(ranges);
            let ascii = self.input.as_bytes()[i..].iter().take(limit).take_while(|&&b| in_mask(mask, b)).count();
            self.reads.set(self.reads.get() + ascii as u64);
            let (mut rest, mut j, mut len) = (Vec::new(), i + ascii, ascii);
            while len < limit {
                match self.read(j) {
                    Some((c, bytes, _)) if in_set(ranges, c) => {
                        j += bytes;
                        len += 1;
                        rest.push(j);
                    }
                    _ => break,
                }
            }
            let end = |n: usize| if n <= ascii { i + n } else { rest[n - ascii - 1] };
            self.check_reads()?;
            if accept && len > 0 {
                self.last = j;
            }
            if len < min {
                return Ok(false);
            }
            if greedy {
                for n in (min..=len).rev() {
                    if k(self, end(n))? {
                        return Ok(true);
                    }
                }
                return Ok(false);
            }
            // Lazy: the fewest first, taking one more each time the rest fails.
            let mut j = end(min);
            let mut count = min;
            loop {
                if k(self, j)? {
                    return Ok(true);
                }
                if count >= max {
                    return Ok(false);
                }
                match self.read(j) {
                    Some((c, bytes, _)) if in_set(ranges, c) => {
                        j += bytes;
                        count += 1;
                        if accept {
                            self.last = j;
                        }
                    }
                    _ => return Ok(false),
                }
            }
        }
        // `Loop.matchInit` / `LazyLoop.matchInit`.
        if min > 0 {
            self.m(node, i, &mut |w: &mut Walk, j| w.iterate(node, bounds, 1, i, j, k))
        } else if greedy {
            if max > 0 && self.m(node, i, &mut |w: &mut Walk, j| w.iterate(node, bounds, 1, i, j, k))? {
                return Ok(true);
            }
            k(self, i)
        } else {
            if k(self, i)? {
                return Ok(true);
            }
            if max == 0 {
                return Ok(false);
            }
            self.m(node, i, &mut |w: &mut Walk, j| w.iterate(node, bounds, 1, i, j, k))
        }
    }

    /// `Loop.match` / `LazyLoop.match` after iteration `count` took `begin..i`.
    fn iterate(&mut self, node: &M, bounds: Bounds, count: usize, begin: usize, i: usize, k: &mut Next) -> Result<bool, Stop> {
        let Bounds { min, max, greedy, accept, memo } = bounds;
        if accept {
            self.last = i;
        }
        if i <= begin {
            // Avoid an infinite loop in the zero-length case.
            return k(self, i);
        }
        let again = |w: &mut Walk, k: &mut Next| w.m(node, i, &mut |w: &mut Walk, j| w.iterate(node, bounds, count + 1, i, j, k));
        if count < min {
            return again(self, k);
        }
        if greedy {
            // `Loop.match`: a body that failed here before is not tried again, so it sets no group over what the
            // tries since left.
            if count < max && !memo.is_some_and(|memo| self.has_failed(memo, i)) {
                if again(self, k)? {
                    return Ok(true);
                }
                if let Some(memo) = memo {
                    self.note_failed(memo, i);
                }
            }
            k(self, i)
        } else {
            if k(self, i)? {
                return Ok(true);
            }
            if count < max {
                return again(self, k);
            }
            Ok(false)
        }
    }

    fn has_failed(&self, memo: u32, i: usize) -> bool {
        self.failed[memo as usize].get(i / 64).is_some_and(|word| word & (1 << (i % 64)) != 0)
    }

    fn note_failed(&mut self, memo: u32, i: usize) {
        let words = self.input.len() / 64 + 1;
        let set = &mut self.failed[memo as usize];
        if set.is_empty() {
            set.resize(words, 0);
        }
        set[i / 64] |= 1 << (i % 64);
    }

    /// `GroupCurly.match`: `min` iterations, then `match0` (greedy) or `match1` (lazy); the group is restored when
    /// that fails, the groups inside it are not.
    #[allow(clippy::too_many_arguments)]
    fn group_curly(&mut self, index: Option<usize>, node: &M, min: usize, max: usize, greedy: bool, mut i: usize, k: &mut Next) -> Result<bool, Stop> {
        let saved = index.map(|n| self.caps[n]);
        let mut ret = true;
        for _ in 0..min {
            match self.atom(node, i)? {
                Some(j) => {
                    if let Some(n) = index {
                        self.caps[n] = Some((i, j));
                    }
                    i = j;
                }
                None => {
                    ret = false;
                    break;
                }
            }
        }
        if ret {
            ret = if greedy { self.match0(index, node, max, i, min, k)? } else { self.match1(index, node, max, i, min, k)? };
        }
        if let (false, Some(n), Some(saved)) = (ret, index, saved) {
            self.caps[n] = saved;
        }
        Ok(ret)
    }

    /// One iteration of a `GroupCurly`'s body from `i`: where its first match ends (the `GroupTail` there writes
    /// `Matcher.last`); the groups inside keep what that match set.
    fn atom(&mut self, node: &M, i: usize) -> Result<Option<usize>, Stop> {
        let mut end = None;
        self.m(node, i, &mut |w, j| {
            w.last = j;
            end = Some(j);
            Ok(true)
        })?;
        Ok(end)
    }

    /// Whether `i` is between a surrogate pair's halves.
    fn splits_pair(&self, i: usize) -> bool {
        let Some(units) = self.units else {
            return false;
        };
        let high = self.input[..i].chars().next_back().and_then(|c| units.surrogate(c)).is_some_and(|s| s < 0xDC00);
        high && self.input[i..].chars().next().and_then(|c| units.surrogate(c)).is_some_and(|s| s >= 0xDC00)
    }

    /// The UTF-16 units `a..b` holds; over UTF-16 units, one a character.
    fn units(&self, a: usize, b: usize) -> usize {
        match self.units {
            Some(_) => self.input[a..b].chars().count(),
            None => self.input[a..b].encode_utf16().count(),
        }
    }

    /// `GroupCurly.match0`, the greedy walk after iteration `j`: iterates while each iteration takes as many UTF-16
    /// units as the first, recursing from where one takes a different number, then backs off one iteration at a time
    /// (but not past `j`) while the rest fails.
    #[allow(clippy::too_many_arguments)]
    fn match0(&mut self, index: Option<usize>, node: &M, max: usize, i: usize, j: usize, k: &mut Next) -> Result<bool, Stop> {
        self.enter()?;
        let result = self.match0_inner(index, node, max, i, j, k);
        self.depth -= 1;
        result
    }

    #[allow(clippy::too_many_arguments)]
    fn match0_inner(&mut self, index: Option<usize>, node: &M, max: usize, mut i: usize, mut j: usize, k: &mut Next) -> Result<bool, Stop> {
        let min = j;
        let saved = index.map(|n| self.caps[n]);
        'once: {
            if j >= max {
                break 'once;
            }
            let Some(mut end) = self.atom(node, i)? else { break 'once };
            let units = self.units(i, end);
            if units == 0 {
                break 'once;
            }
            // Where each iteration of this walk starts, and where the last ends: `i - k` backs off to the one before.
            let mut starts = vec![i];
            loop {
                if let Some(n) = index {
                    self.caps[n] = Some((i, end));
                }
                i = end;
                starts.push(i);
                j += 1;
                if j >= max {
                    break;
                }
                match self.atom(node, i)? {
                    None => break,
                    Some(last) if self.units(i, last) != units => {
                        if self.match0(index, node, max, i, j, k)? {
                            return Ok(true);
                        }
                        break;
                    }
                    Some(last) => end = last,
                }
            }
            while j > min {
                if k(self, i)? {
                    if let Some(n) = index {
                        self.caps[n] = Some((starts[starts.len() - 2], i));
                    }
                    return Ok(true);
                }
                // Backing off.
                starts.pop();
                i = *starts.last().expect("the walk's start");
                j -= 1;
                if let (Some(n), true) = (index, j > min) {
                    self.caps[n] = Some((starts[starts.len() - 2], i));
                }
            }
        }
        if let (Some(n), Some(saved)) = (index, saved) {
            self.caps[n] = saved;
        }
        k(self, i)
    }

    /// `GroupCurly.match1`, the lazy walk after iteration `j`: the rest first, one more iteration each time it fails;
    /// stops at an iteration that takes nothing.
    #[allow(clippy::too_many_arguments)]
    fn match1(&mut self, index: Option<usize>, node: &M, max: usize, mut i: usize, mut j: usize, k: &mut Next) -> Result<bool, Stop> {
        loop {
            if k(self, i)? {
                return Ok(true);
            }
            if j >= max {
                return Ok(false);
            }
            let Some(last) = self.atom(node, i)? else { return Ok(false) };
            if last == i {
                return Ok(false);
            }
            if let Some(n) = index {
                self.caps[n] = Some((i, last));
            }
            i = last;
            j += 1;
        }
    }

    /// `CIBackRef.match` at byte `i` against the group set at `group..group_end`: where the reference ends, if it
    /// matches. The input must hold as many UTF-16 units as the group; the loop runs once per unit less one per
    /// supplementary input character, comparing the code points at both cursors.
    fn ci_back_ref(&self, i: usize, (group, group_end): (usize, usize), unicode: bool) -> Option<usize> {
        let size = self.units(group, group_end);
        // The byte offset `size` UTF-16 units on from `i`, which must not split a character outside a walk over units.
        let (mut end, mut units) = (i, 0);
        while units < size {
            let (_, bytes, u) = self.read(end)?;
            units += u;
            end += bytes;
        }
        if units != size {
            return None;
        }
        // `j` runs on from the group's start through the input, as `Character.codePointAt(seq, j)` reads it.
        let (mut x, mut y) = (i, group);
        let mut count = size;
        let mut index = 0;
        while index < count {
            let ((c1, b1, u1), (c2, b2, _)) = (self.read(x)?, self.read(y)?);
            if c1 != c2 {
                let same = if unicode {
                    let (u1, u2) = (super::java_upper(c1 as u32), super::java_upper(c2 as u32));
                    u1 == u2 || super::java_lower(u1) == super::java_lower(u2)
                } else {
                    ascii_lower(c1 as u32) == ascii_lower(c2 as u32)
                };
                if !same {
                    return None;
                }
            }
            if u1 == 2 {
                count -= 1;
            }
            x += b1;
            y += b2;
            index += 1;
        }
        Some(end)
    }

    fn assertion(&self, a: Assertion, i: usize) -> bool {
        let input = self.input;
        let rest = &input[i..];
        let prev = self.read_before(i).map(|(c, ..)| c);
        let next = self.read(i).map(|(c, ..)| c);
        let terminator = |c: char| matches!(c, '\r' | '\u{85}' | '\u{2028}' | '\u{2029}');
        match a {
            Assertion::Begin => i == 0,
            Assertion::LastMatch => self.last_match == Some(i),
            Assertion::End => rest.is_empty(),
            Assertion::Dollar { multiline: false, unix: true } => rest.is_empty() || rest == "\n",
            Assertion::Dollar { multiline: true, unix: true } => rest.is_empty() || rest.starts_with('\n'),
            Assertion::Dollar { multiline: false, unix: false } => {
                rest.is_empty()
                    || rest == "\r\n"
                    || (rest.chars().count() == 1 && terminator(next.expect("next")))
                    || (prev != Some('\r') && rest == "\n")
            }
            Assertion::Dollar { multiline: true, unix: false } => {
                rest.is_empty() || next.is_some_and(terminator) || (prev != Some('\r') && next == Some('\n'))
            }
            Assertion::Caret { unix: true } => !rest.is_empty() && (i == 0 || prev == Some('\n')),
            Assertion::Caret { unix: false } => {
                !rest.is_empty()
                    && (i == 0
                        || matches!(prev, Some('\n' | '\u{85}' | '\u{2028}' | '\u{2029}'))
                        || (prev == Some('\r') && next != Some('\n')))
            }
            Assertion::Bound { negated, unicode } => {
                let classes = bound_classes();
                let w = if unicode { &classes.word } else { &classes.ascii_word };
                let is = in_class;
                // The first character before `i` that is not a non-spacing mark, and how many marks precede `i`.
                let mut marks = 0;
                let mut base = None;
                for c in input[..i].chars().rev() {
                    // `hasBaseCharacter` steps back one UTF-16 unit at a time: a supplementary character is read at its
                    // low surrogate, which is neither.
                    if c.len_utf16() == 2 {
                        break;
                    }
                    if is(&classes.mn, c) {
                        marks += 1;
                    } else {
                        base = Some(c);
                        break;
                    }
                }
                let after_base = base.is_some_and(|c| is(&classes.base, c));
                // Over UTF-16 units, `codePointBefore` reads a pair, and a mark's base is looked for unit by unit, so a
                // low surrogate's stand-in ends the search.
                let left = prev.is_some_and(|c| is(w, c)) || (marks > 0 && after_base);
                let right = next.is_some_and(|c| is(w, c)) || (next.is_some_and(|c| is(&classes.mn, c)) && after_base);
                if negated {
                    left == right
                } else {
                    left != right
                }
            }
            // `GraphemeBound`: inside the input, a boundary unless the cluster from `Matcher.last` ends past `i`.
            Assertion::GraphemeBound => i == 0 || i >= input.len() || (self.last < input.len() && self.boundary(self.last) <= i),
        }
    }
}

/// [`Walk::assertion`] over characters, for the timeout replay (`backtrack.rs`); not `\G`, which it replays as `\A`,
/// or `\b{g}`, a node of its own there.
pub(super) fn assertion_at(a: Assertion, input: &[char], i: usize) -> bool {
    let rest = &input[i.min(input.len())..];
    let prev = i.checked_sub(1).and_then(|p| input.get(p)).copied();
    let next = rest.first().copied();
    let terminator = |c: char| matches!(c, '\r' | '\u{85}' | '\u{2028}' | '\u{2029}');
    match a {
        Assertion::Begin => i == 0,
        Assertion::LastMatch | Assertion::GraphemeBound => false,
        Assertion::End => rest.is_empty(),
        Assertion::Dollar { multiline: false, unix: true } => matches!(rest, [] | ['\n']),
        Assertion::Dollar { multiline: true, unix: true } => matches!(rest, [] | ['\n', ..]),
        Assertion::Dollar { multiline: false, unix: false } => {
            matches!(rest, [] | ['\r', '\n']) || (rest.len() == 1 && terminator(rest[0])) || (prev != Some('\r') && rest == ['\n'])
        }
        Assertion::Dollar { multiline: true, unix: false } => {
            rest.is_empty() || next.is_some_and(terminator) || (prev != Some('\r') && next == Some('\n'))
        }
        Assertion::Caret { unix: true } => !rest.is_empty() && (i == 0 || prev == Some('\n')),
        Assertion::Caret { unix: false } => {
            !rest.is_empty()
                && (i == 0 || matches!(prev, Some('\n' | '\u{85}' | '\u{2028}' | '\u{2029}')) || (prev == Some('\r') && next != Some('\n')))
        }
        Assertion::Bound { negated, unicode } => {
            let classes = bound_classes();
            let w = if unicode { &classes.word } else { &classes.ascii_word };
            let is = in_class;
            let mut marks = 0;
            let mut base = None;
            for &c in input[..i].iter().rev() {
                // `hasBaseCharacter` steps back one UTF-16 unit at a time: a supplementary character is read at its
                // low surrogate, which is neither.
                if c.len_utf16() == 2 {
                    break;
                }
                if is(&classes.mn, c) {
                    marks += 1;
                } else {
                    base = Some(c);
                    break;
                }
            }
            let after_base = base.is_some_and(|c| is(&classes.base, c));
            let left = prev.is_some_and(|c| is(w, c)) || (marks > 0 && after_base);
            let right = next.is_some_and(|c| is(w, c)) || (next.is_some_and(|c| is(&classes.mn, c)) && after_base);
            if negated { left == right } else { left != right }
        }
    }
}

struct BoundClasses {
    word: ClassUnicode,
    ascii_word: ClassUnicode,
    base: ClassUnicode,
    mn: ClassUnicode,
}

fn bound_classes() -> &'static BoundClasses {
    static CLASSES: OnceLock<BoundClasses> = OnceLock::new();
    CLASSES.get_or_init(|| BoundClasses {
        word: super::word(),
        ascii_word: super::ascii_word(),
        base: super::union(super::letter(), &super::ucd("gc=Nd")),
        mn: super::categories(&["Mn"]),
    })
}

/// Whether `set` (sorted, disjoint ranges) holds `c`: a binary search, as a scan of the Unicode sets made each `\b`
/// cost microseconds, which a regex-timeout replay meets at every step.
fn in_class(set: &ClassUnicode, c: char) -> bool {
    set.ranges()
        .binary_search_by(|r| {
            if r.end() < c {
                std::cmp::Ordering::Less
            } else if r.start() > c {
                std::cmp::Ordering::Greater
            } else {
                std::cmp::Ordering::Equal
            }
        })
        .is_ok()
}

fn in_set(ranges: &[(char, char)], c: char) -> bool {
    ranges
        .binary_search_by(|&(lo, hi)| {
            if hi < c {
                std::cmp::Ordering::Less
            } else if lo > c {
                std::cmp::Ordering::Greater
            } else {
                std::cmp::Ordering::Equal
            }
        })
        .is_ok()
}

/// `ASCII.toLower`.
fn ascii_lower(c: u32) -> u32 {
    if (0x41..=0x5A).contains(&c) {
        c + 0x20
    } else {
        c
    }
}
