//! A JSON tree a body matcher keeps for its whole life: one boxed slice of 12-byte nodes and one string arena. A parsed
//! `serde_json::Value` holds each object as an index map (entries plus a hash table) and each key and string as its own
//! allocation, about 300 bytes for `{"order":{"id":"e1"}}`; this holds the same tree in about 70 and is read in place
//! through [`Node`], so matching builds nothing.

use serde_json::{Map, Value};

/// One node, 12 bytes and align 1. A string or number of up to `INLINE` bytes sits in `data` (the common key and value
/// is that short, and then needs no arena and no second cache line); a longer one holds its arena offset and length as
/// two little-endian u32 and has `len == IN_ARENA`. An array or object holds the index of its first child and its
/// child count (an object's entries, not nodes) the same way.
#[derive(Clone, Copy, Debug)]
struct Raw {
    tag: u8,
    len: u8,
    data: [u8; INLINE],
}

const INLINE: usize = 10;
const IN_ARENA: u8 = 255;

impl Raw {
    fn plain(tag: u8) -> Raw {
        Raw { tag, len: 0, data: [0; INLINE] }
    }

    fn pair(tag: u8, a: u32, b: u32) -> Raw {
        let mut data = [0; INLINE];
        data[..4].copy_from_slice(&a.to_le_bytes());
        data[4..8].copy_from_slice(&b.to_le_bytes());
        Raw { tag, len: IN_ARENA, data }
    }

    fn text(tag: u8, s: &str, arena: &mut String) -> Raw {
        if s.len() <= INLINE {
            let mut data = [0; INLINE];
            data[..s.len()].copy_from_slice(s.as_bytes());
            return Raw { tag, len: s.len() as u8, data };
        }
        // The unchecked read in `text_at` relies on offset and length fitting in u32 unchanged.
        let fits = |n: usize| u32::try_from(n).expect("an expected JSON body's text fits in 4 GiB");
        let (at, len) = (fits(arena.len()), fits(s.len()));
        fits(arena.len() + s.len());
        arena.push_str(s);
        Raw::pair(tag, at, len)
    }

    fn a(self) -> u32 {
        u32::from_le_bytes([self.data[0], self.data[1], self.data[2], self.data[3]])
    }

    fn b(self) -> u32 {
        u32::from_le_bytes([self.data[4], self.data[5], self.data[6], self.data[7]])
    }
}

const NULL: u8 = 0;
const FALSE: u8 = 1;
const TRUE: u8 = 2;
const STRING: u8 = 3;
const NUMBER: u8 = 4;
const ARRAY: u8 = 5;
/// An object's children are its entries' key (a `STRING` node) and value nodes, alternating.
const OBJECT: u8 = 6;

/// The tree: node 0 is the root.
#[derive(Debug)]
pub struct Compact {
    nodes: Box<[Raw]>,
    arena: Box<str>,
}

/// A position in a [`Compact`] tree, as `&Value` is in a parsed one.
#[derive(Clone, Copy)]
pub struct Node<'a> {
    tree: &'a Compact,
    at: u32,
}

/// What a node holds, as `serde_json::Value`'s variants do.
pub enum View<'a> {
    Null,
    Bool(bool),
    String(&'a str),
    Number(&'a str),
    Array(Items<'a>),
    Object(Entries<'a>),
}

#[derive(Clone, Copy)]
pub struct Items<'a> {
    tree: &'a Compact,
    first: u32,
    len: u32,
}

#[derive(Clone, Copy)]
pub struct Entries<'a> {
    tree: &'a Compact,
    first: u32,
    len: u32,
}

impl Compact {
    pub fn new(v: &Value) -> Compact {
        let mut nodes = vec![Raw::plain(NULL)];
        let mut arena = String::new();
        fill(v, 0, &mut nodes, &mut arena);
        Compact { nodes: nodes.into_boxed_slice(), arena: arena.into_boxed_str() }
    }

    pub fn root(&self) -> Node<'_> {
        Node { tree: self, at: 0 }
    }

    fn text_at(&self, at: u32) -> &str {
        let raw = &self.nodes[at as usize];
        if raw.len != IN_ARENA {
            // SAFETY: `Raw::text` copied these bytes from a `&str` and nothing writes them after.
            return unsafe { std::str::from_utf8_unchecked(&raw.data[..raw.len as usize]) };
        }
        let (start, len) = (raw.a() as usize, raw.b() as usize);
        // SAFETY: `Raw::text` pushed a whole `&str` at offset `start` and refused one whose offset, length or end
        // did not fit in u32, so `start..start + len` lies in the arena, on char boundaries, and the arena is
        // never written after the tree is built.
        unsafe { self.arena.get_unchecked(start..start + len) }
    }
}

fn fill(v: &Value, at: usize, nodes: &mut Vec<Raw>, arena: &mut String) {
    match v {
        Value::Null => nodes[at] = Raw::plain(NULL),
        Value::Bool(b) => nodes[at] = Raw::plain(if *b { TRUE } else { FALSE }),
        Value::String(s) => nodes[at] = Raw::text(STRING, s, arena),
        Value::Number(n) => nodes[at] = Raw::text(NUMBER, n.as_str(), arena),
        Value::Array(items) => {
            let first = nodes.len();
            nodes.resize(first + items.len(), Raw::plain(NULL));
            nodes[at] = Raw::pair(ARRAY, first as u32, items.len() as u32);
            for (i, item) in items.iter().enumerate() {
                fill(item, first + i, nodes, arena);
            }
        }
        Value::Object(o) => {
            let first = nodes.len();
            nodes.resize(first + 2 * o.len(), Raw::plain(NULL));
            nodes[at] = Raw::pair(OBJECT, first as u32, o.len() as u32);
            for (i, (k, item)) in o.iter().enumerate() {
                nodes[first + 2 * i] = Raw::text(STRING, k, arena);
                fill(item, first + 2 * i + 1, nodes, arena);
            }
        }
    }
}

impl<'a> Node<'a> {
    fn raw(self) -> Raw {
        self.tree.nodes[self.at as usize]
    }

    pub fn view(self) -> View<'a> {
        let raw = self.raw();
        match raw.tag {
            NULL => View::Null,
            FALSE => View::Bool(false),
            TRUE => View::Bool(true),
            STRING => View::String(self.tree.text_at(self.at)),
            NUMBER => View::Number(self.tree.text_at(self.at)),
            ARRAY => View::Array(Items { tree: self.tree, first: raw.a(), len: raw.b() }),
            _ => View::Object(Entries { tree: self.tree, first: raw.a(), len: raw.b() }),
        }
    }

    pub fn as_str(self) -> Option<&'a str> {
        match self.view() {
            View::String(s) => Some(s),
            _ => None,
        }
    }

    /// Whether this is or holds an array.
    pub fn holds_array(self) -> bool {
        match self.view() {
            View::Array(_) => true,
            View::Object(o) => o.iter().any(|(_, v)| v.holds_array()),
            _ => false,
        }
    }

    /// Whether `test` holds for a number anywhere in this.
    pub fn any_number(self, test: fn(&str) -> bool) -> bool {
        match self.view() {
            View::Number(n) => test(n),
            View::Array(items) => items.iter().any(|v| v.any_number(test)),
            View::Object(o) => o.iter().any(|(_, v)| v.any_number(test)),
            _ => false,
        }
    }

    /// The same tree as a `Value`, for what is printed or compared seldom.
    pub fn to_value(self) -> Value {
        match self.view() {
            View::Null => Value::Null,
            View::Bool(b) => Value::Bool(b),
            View::String(s) => Value::String(s.to_string()),
            View::Number(n) => crate::model::number(n),
            View::Array(items) => Value::Array(items.iter().map(Node::to_value).collect()),
            View::Object(o) => Value::Object(o.iter().map(|(k, v)| (k.to_string(), v.to_value())).collect::<Map<_, _>>()),
        }
    }
}

impl<'a> Items<'a> {
    pub fn len(self) -> usize {
        self.len as usize
    }

    pub fn get(self, i: usize) -> Node<'a> {
        Node { tree: self.tree, at: self.first + i as u32 }
    }

    pub fn iter(self) -> impl Iterator<Item = Node<'a>> {
        (0..self.len()).map(move |i| self.get(i))
    }
}

impl<'a> Entries<'a> {
    pub fn len(self) -> usize {
        self.len as usize
    }

    pub fn iter(self) -> impl Iterator<Item = (&'a str, Node<'a>)> {
        (0..self.len).map(move |i| {
            let at = self.first + 2 * i;
            (self.tree.text_at(at), Node { tree: self.tree, at: at + 1 })
        })
    }

    /// Whether `key` is one of the entries' keys: a scan, for the few keys an object holds.
    pub fn contains_key(self, key: &str) -> bool {
        self.iter().any(|(k, _)| k == key)
    }
}
