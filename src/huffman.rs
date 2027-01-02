//! Decodes the Huffman-coded strings of HPACK and QPACK (RFC 7541 section 5.2), four bits at a time through a table made
//! at compile time.

use crate::hpack::HUFFMAN_CODES;

/// Where four more bits lead from a place inside a code.
#[derive(Clone, Copy)]
struct Step {
    /// The place they lead to, [`FAILED`] aside.
    next: u8,
    symbol: u8,
    flags: u8,
}

/// The step completes `symbol`.
const EMITS: u8 = 1;
/// The step completes EOS, which no string may hold.
const FAILED: u8 = 1 << 1;
/// The string may end after the step: what is left of it is at most seven bits, all ones.
const ENDS: u8 = 1 << 2;

/// The 257 codes make a binary tree of 256 inner nodes, which are the places; 0 is its root.
static STEPS: [[Step; 16]; 256] = steps();

const fn steps() -> [[Step; 16]; 256] {
    // a child is an inner node, or a symbol behind LEAF
    const LEAF: u16 = 1 << 15;
    let mut children = [[0u16; 2]; 256];
    let mut nodes = 1;
    let mut symbol = 0;
    while symbol < HUFFMAN_CODES.len() {
        let (code, bits) = HUFFMAN_CODES[symbol];
        let (mut node, mut left) = (0usize, bits);
        while left > 0 {
            left -= 1;
            let bit = (code >> left & 1) as usize;
            if left == 0 {
                children[node][bit] = LEAF | symbol as u16;
            } else {
                if children[node][bit] == 0 {
                    children[node][bit] = nodes;
                    nodes += 1;
                }
                node = children[node][bit] as usize;
            }
        }
        symbol += 1;
    }
    // the places an end is allowed in: the root, and up to seven ones from it
    let mut ends = [false; 256];
    let (mut node, mut ones) = (0usize, 0);
    while ones <= 7 {
        ends[node] = true;
        node = children[node][1] as usize;
        ones += 1;
    }
    let mut steps = [[Step { next: 0, symbol: 0, flags: 0 }; 16]; 256];
    let mut from = 0;
    while from < 256 {
        let mut nibble = 0;
        while nibble < 16 {
            let (mut node, mut left) = (from, 4);
            // no code is shorter than five bits, so four complete one at most
            while left > 0 {
                left -= 1;
                let child = children[node][nibble >> left & 1];
                if child & LEAF != 0 {
                    let symbol = child & !LEAF;
                    steps[from][nibble].flags |= if symbol == 256 { FAILED } else { EMITS };
                    steps[from][nibble].symbol = symbol as u8;
                    node = 0;
                } else {
                    node = child as usize;
                }
            }
            steps[from][nibble].next = node as u8;
            if ends[node] {
                steps[from][nibble].flags |= ENDS;
            }
            nibble += 1;
        }
        from += 1;
    }
    steps
}

/// Appends what `coded` stands for to `out`; `None` where it is no Huffman coding of a string (EOS in it, or padding
/// that is longer than seven bits or not all ones), what was decoded until then left in `out`.
pub(crate) fn decode(coded: &[u8], out: &mut Vec<u8>) -> Option<()> {
    // the shortest code has five bits
    out.reserve(coded.len() * 8 / 5);
    let (mut place, mut flags) = (0u8, ENDS);
    for &byte in coded {
        for nibble in [byte >> 4, byte & 0xf] {
            let step = STEPS[usize::from(place)][usize::from(nibble)];
            if step.flags & (EMITS | FAILED) != 0 {
                if step.flags & FAILED != 0 {
                    return None;
                }
                out.push(step.symbol);
            }
            (place, flags) = (step.next, step.flags);
        }
    }
    (flags & ENDS != 0).then_some(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn coded(text: &[u8]) -> Vec<u8> {
        let (mut bits, mut n, mut out) = (0u64, 0u32, Vec::new());
        for &b in text {
            let (code, length) = HUFFMAN_CODES[usize::from(b)];
            bits = bits << length | u64::from(code);
            n += u32::from(length);
            while n >= 8 {
                n -= 8;
                out.push((bits >> n) as u8);
            }
            bits &= (1 << n) - 1;
        }
        if n > 0 {
            out.push((bits << (8 - n)) as u8 | (0xff >> n));
        }
        out
    }

    /// Strings of every octet, whole, with a bit changed, padded too far or made up, decode or fail as loona-hpack has
    /// them.
    #[test]
    fn decodes_as_loona_hpack_does() {
        let mut state = 88_172_645_463_325_252u64;
        let mut random = move |below: u64| {
            state ^= state << 13;
            state ^= state >> 7;
            state ^= state << 17;
            (state >> 11) % below
        };
        let mut theirs = loona_hpack::huffman::HuffmanDecoder::new();
        let (mut decoded, mut refused) = (0, 0);
        for i in 0..60_000 {
            let text: Vec<u8> = (0..random(12)).map(|_| if i % 2 == 0 { 32 + random(95) } else { random(256) } as u8).collect();
            let mut bytes = if i % 3 == 0 { text } else { coded(&text) };
            if i % 5 == 0 && let Some(last) = bytes.last_mut() {
                *last ^= 1 << random(8);
            }
            if i % 7 == 0 {
                bytes.push(0xff);
            }
            let mut ours = Vec::new();
            let ours = decode(&bytes, &mut ours).map(|()| ours);
            assert_eq!(ours, theirs.decode(&bytes).ok(), "{bytes:02x?}");
            if ours.is_some() { decoded += 1 } else { refused += 1 }
        }
        assert!(decoded > 20_000 && refused > 10_000, "{decoded} decoded, {refused} refused");
    }

    #[test]
    fn eos_and_bad_padding_are_refused() {
        for (bytes, expected) in [(&b""[..], Some(&b""[..])), (b"\x1f", Some(b"a")), (b"\x1e", None), (b"\x1f\xff", None), (b"\xff\xff\xff\xff", None)] {
            let mut out = Vec::new();
            assert_eq!(decode(bytes, &mut out).map(|()| &out[..]), expected, "{bytes:02x?}");
        }
    }
}
