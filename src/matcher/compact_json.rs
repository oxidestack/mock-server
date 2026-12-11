//! A JSON tree a body matcher keeps for its whole life: one boxed slice of 12-byte nodes and one string arena. A parsed
//! `serde_json::Value` holds each object as an index map (entries plus a hash table) and each key and string as its own
//! allocation, about 300 bytes for `{"order":{"id":"e1"}}`; this holds the same tree in about 70 and is read in place
//! through [`Node`], so matching builds nothing.

use serde_json::{Map, Value};

#[derive(Clone, Copy, Debug)]
struct Raw {
    tag: u8,
    /// String and number: the arena offset. Array and object: the index of the first child.
    a: u32,
    /// String and number: the byte length. Array and object: the child count (an object's entries, not nodes).
    b: u32,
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
        let mut nodes = vec![Raw { tag: NULL, a: 0, b: 0 }];
        let mut arena = String::new();
        fill(v, 0, &mut nodes, &mut arena);
        Compact { nodes: nodes.into_boxed_slice(), arena: arena.into_boxed_str() }
    }

    pub fn root(&self) -> Node<'_> {
        Node { tree: self, at: 0 }
    }

    fn text(&self, raw: Raw) -> &str {
        &self.arena[raw.a as usize..(raw.a + raw.b) as usize]
    }
}

fn push_text(s: &str, arena: &mut String) -> (u32, u32) {
    let a = arena.len() as u32;
    arena.push_str(s);
    (a, s.len() as u32)
}

fn fill(v: &Value, at: usize, nodes: &mut Vec<Raw>, arena: &mut String) {
    match v {
        Value::Null => nodes[at] = Raw { tag: NULL, a: 0, b: 0 },
        Value::Bool(b) => nodes[at] = Raw { tag: if *b { TRUE } else { FALSE }, a: 0, b: 0 },
        Value::String(s) => {
            let (a, b) = push_text(s, arena);
            nodes[at] = Raw { tag: STRING, a, b };
        }
        Value::Number(n) => {
            let (a, b) = push_text(n.as_str(), arena);
            nodes[at] = Raw { tag: NUMBER, a, b };
        }
        Value::Array(items) => {
            let first = nodes.len();
            nodes.resize(first + items.len(), Raw { tag: NULL, a: 0, b: 0 });
            nodes[at] = Raw { tag: ARRAY, a: first as u32, b: items.len() as u32 };
            for (i, item) in items.iter().enumerate() {
                fill(item, first + i, nodes, arena);
            }
        }
        Value::Object(o) => {
            let first = nodes.len();
            nodes.resize(first + 2 * o.len(), Raw { tag: NULL, a: 0, b: 0 });
            nodes[at] = Raw { tag: OBJECT, a: first as u32, b: o.len() as u32 };
            for (i, (k, item)) in o.iter().enumerate() {
                let (a, b) = push_text(k, arena);
                nodes[first + 2 * i] = Raw { tag: STRING, a, b };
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
            STRING => View::String(self.tree.text(raw)),
            NUMBER => View::Number(self.tree.text(raw)),
            ARRAY => View::Array(Items { tree: self.tree, first: raw.a, len: raw.b }),
            _ => View::Object(Entries { tree: self.tree, first: raw.a, len: raw.b }),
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
            (self.tree.text(self.tree.nodes[at as usize]), Node { tree: self.tree, at: at + 1 })
        })
    }

    /// Whether `key` is one of the entries' keys: a scan, for the few keys an object holds.
    pub fn contains_key(self, key: &str) -> bool {
        self.iter().any(|(k, _)| k == key)
    }
}
