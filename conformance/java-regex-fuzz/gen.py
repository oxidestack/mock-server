#!/usr/bin/env python3
"""Seeded cases for the differential fuzz of java_pattern against java.util.regex.

One line per case: id, flags, pattern, input, replacement (strings as UTF-16 hex), then the constructs the pattern
holds, tab separated. Usage: gen.py SEED COUNT (COUNT cases of the grammar and COUNT / 5 of the repeat shapes), or gen.py sweep SEED
"""
import os
import random
import re
import sys

DOTALL, CI, UC = 0x20, 0x02, 0x40

# Alphabets whose characters relate to each other, so that patterns over one often match inputs over it.
THEMES = {
    "ascii": ["a", "b", "A", "B", "_", "1", "0", " ", "-", "."],
    "case": ["a", "A", "s", "S", "\u017f", "k", "K", "\u212a", "\u00df", "\u1e9e", "i", "I", "\u0130", "\u0131",
             "\u00b5", "\u03bc", "\u039c", "\u03a3", "\u03c3", "\u03c2", "\u01c4", "\u01c5", "\u01c6", "\u00e9",
             "\u00c9", "\u0390", "\u1fd3", "\u00e5", "\u212b"],
    "lines": ["a", "b", "\r", "\n", "\u000b", "\f", "\u0085", "\u2028", "\u2029", " ", "\t", "1"],
    "graph": ["a", "e", "\u0301", "\u0323", "\u0307", "\u200d", "\U0001f468", "\U0001f469", "\u2764", "\ufe0f",
              "\U0001f1fa", "\U0001f1f8", "\U0001f3fd", "\u1100", "\u1161", "\u11a8", "\uac00", "\u0915", "\u094d",
              "\u0937", "\u093c", "\u093f", "\r", "\n", "\u0600", "\u00e9", "\u00c5", "\u212b", "\u1e69", "\u0344"],
    "supp": ["a", "\U0001f600", "\U0001d538", "\U00010428", "\U00010400", "b", "1", " ", "\u00e9", "\u0301",
             "\U000e0041", "\U0001d7ce"],
}

PROPERTIES = """L Lu Ll Lt Lm Lo M Mn Mc Me N Nd Nl No P Pc Pd Ps Pe Pi Pf Po S Sm Sc Sk So Z Zs Zl Zp C Cc Cf Co Cs
Cn LC LD L1 all ASCII Alnum Alpha Blank Cntrl Digit Graph Lower Print Punct Space Upper XDigit javaLowerCase
javaUpperCase javaTitleCase javaDigit javaDefined javaLetter javaLetterOrDigit javaAlphabetic javaIdeographic
javaJavaIdentifierStart javaJavaIdentifierPart javaUnicodeIdentifierStart javaUnicodeIdentifierPart
javaIdentifierIgnorable javaSpaceChar javaWhitespace javaISOControl javaMirrored IsAlphabetic IsLetter IsLowercase
IsUppercase IsTitlecase IsIdeographic IsPunctuation IsControl IsWhite_Space IsWhiteSpace IsDigit IsHexDigit
IsHex_Digit IsJoin_Control IsNoncharacter_Code_Point IsAssigned IsEmoji IsEmoji_Presentation IsEmoji_Modifier
IsEmoji_Modifier_Base IsEmoji_Component IsExtended_Pictographic IsWord IsAlnum IsBlank IsGraph IsPrint IsAlpha
IsLower IsUpper IsSpace IsPunct IsXDigit IsCntrl IsLatin IsGreek IsCommon IsInherited IsHan IsHangul IsDevanagari
IsL IsLu script=Latin sc=Grek sc=Zyyy sc=Zinh InBasicLatin InGreek InGREEK_AND_COPTIC blk=Latin1Supplement
block=Emoticons InLATIN_1_SUPPLEMENT InCombiningDiacriticalMarks InLetterlikeSymbols InHighSurrogates
InLowSurrogates InPrivateUseArea gc=Lu general_category=Nd javaLowercase IsAscii Latin Greek InLatin IsL1
IsAll Isalpha islatin InBASICLATIN""".split()


def units(text):
    data = text.encode("utf-16-be", "surrogatepass")
    return data.hex()


class Gen:
    def __init__(self, rng, theme):
        self.r = rng
        self.theme = theme
        self.abc = THEMES[theme]
        self.tags = set()
        self.groups = 0
        self.names = []
        self.comments = False

    def p(self, chance):
        return self.r.random() < chance

    def char(self):
        return self.r.choice(self.abc)

    def literal(self, c=None, inclass=False):
        c = self.char() if c is None else c
        o = ord(c)
        if self.p(0.12):
            self.tags.add("char-escape")
            forms = ["\\x{%x}" % o]
            if o < 0x100:
                forms.append("\\x%02x" % o)
                forms.append("\\0%o" % o)
            if o < 0x10000:
                forms.append("\\u%04x" % o)
            else:
                high, low = 0xd800 + ((o - 0x10000) >> 10), 0xdc00 + ((o - 0x10000) & 0x3ff)
                forms.append("\\u%04x\\u%04x" % (high, low))
            return self.r.choice(forms)
        if c in "\\^$.|?*+()[]{}&-" or (self.comments and c in " #\t\n\r\f\x0b"):
            return "\\" + c
        if c in "\r\n\t\f" and self.p(0.5):
            return {"\r": "\\r", "\n": "\\n", "\t": "\\t", "\f": "\\f"}[c]
        return c

    def surrogate(self):
        self.tags.add("lone-surrogate")
        c = self.char()
        if ord(c) < 0x10000:
            c = self.r.choice(["\U0001f600", "\U0001d538", "\U00010428"])
        o = ord(c) - 0x10000
        unit = self.r.choice([0xd800 + (o >> 10), 0xdc00 + (o & 0x3ff)])
        return self.r.choice(["\\u%04x" % unit, "\\x{%x}" % unit])

    def predefined(self):
        self.tags.add("predefined-class")
        return "\\" + self.r.choice("dDsSwWhHvV")

    def prop(self):
        self.tags.add("property")
        name = self.r.choice(PROPERTIES)
        letter = "P" if self.p(0.25) else "p"
        if len(name) == 1 and self.p(0.5):
            return "\\" + letter + name
        return "\\%s{%s}" % (letter, name)

    def class_item(self, depth):
        x = self.r.random()
        if x < 0.35:
            return self.literal(inclass=True)
        if x < 0.55:
            a, b = sorted([self.char(), self.char()])
            self.tags.add("class-range")
            return self.literal(a, True) + "-" + self.literal(b, True)
        if x < 0.65:
            return self.predefined()
        if x < 0.74:
            return self.prop()
        if x < 0.90 and depth < 2:
            self.tags.add("class-set-op")
            return self.clazz(depth + 1)
        if x < 0.93:
            return self.surrogate()
        if x < 0.96:
            self.tags.add("class-syntax")
            return self.r.choice(["-", "^", "&", "&&", "\\]", "[", "]", "\\b", "\\v-\\x{41}", "\\Qa-z\\E", " "])
        return self.literal(inclass=True)

    def clazz(self, depth=0):
        self.tags.add("class")
        out = "[" + ("^" if self.p(0.3) else "")
        out += "".join(self.class_item(depth) for _ in range(self.r.randint(1, 3)))
        if self.p(0.25):
            self.tags.add("class-set-op")
            out += "&&"
            if self.p(0.6):
                out += self.clazz(depth + 1) if depth < 2 else self.literal()
            else:
                out += "".join(self.class_item(depth + 1) for _ in range(self.r.randint(0, 2)))
            if self.p(0.15):
                out += "&&" + (self.clazz(depth + 1) if depth < 2 else self.literal())
        return out + "]"

    def flags_text(self):
        letters = "imsdux" + "U"
        if self.theme in ("graph", "case", "supp"):
            letters += "cc"
        on = "".join(sorted(set(self.r.choice(letters) for _ in range(self.r.randint(1, 2)))))
        off = "-" + self.r.choice("imsduxcU") if self.p(0.15) else ""
        self.tags.add("inline-flags")
        if "c" in on:
            self.tags.add("canon-eq")
        if "x" in on:
            self.tags.add("comments")
        if "i" in on:
            self.tags.add("case-insensitive")
        return on + off

    def atom(self, depth):
        x = self.r.random()
        deep = depth >= 3
        if x < 0.30:
            return self.literal()
        if x < 0.34:
            self.tags.add("dot")
            return "."
        if x < 0.43:
            return self.clazz()
        if x < 0.47:
            return self.predefined()
        if x < 0.50:
            return self.prop()
        if x < 0.70 and not deep:
            return self.group(depth)
        if x < 0.75:
            return self.backref()
        if x < 0.83:
            kind = self.r.choice(["^", "$", "\\A", "\\Z", "\\z", "\\b", "\\B", "\\b{g}", "\\G", "^", "$", "\\b"])
            self.tags.add({"\\b{g}": "b-g", "\\G": "G", "\\b": "word-boundary", "\\B": "word-boundary"}.get(kind, "anchor"))
            return kind
        if x < 0.86:
            self.tags.add("R")
            return "\\R"
        if x < 0.89:
            self.tags.add("X")
            return "\\X"
        if x < 0.92:
            return self.surrogate()
        if x < 0.94:
            self.tags.add("quoting")
            body = "".join(self.r.choice(self.abc + ["\\", "*", "[", "1", ")", "E", "Q"]) for _ in range(self.r.randint(0, 3)))
            return "\\Q" + body + ("\\E" if self.p(0.85) else "")
        if x < 0.955:
            self.tags.add("char-escape")
            return self.r.choice(["\\a", "\\e", "\\cA", "\\cj", "\\c@", "\\N{LATIN SMALL LETTER A}", "\\N{latin capital letter a}",
                                  "\\N{LINE FEED}", "\\N{GRINNING FACE}", "\\x{1F600}", "\\0101"])
        return self.literal()

    def backref(self):
        self.tags.add("back-reference")
        if self.names and self.p(0.3):
            return "\\k<%s>" % self.r.choice(self.names)
        n = self.r.randint(1, max(1, self.groups))
        if self.p(0.08):
            n = self.r.choice([self.groups + 1, 10, 11])
        return "\\%d" % n

    def group(self, depth):
        kind = self.r.choice(["cap", "cap", "cap", "non", "named", "ahead", "behind", "atomic", "flags"])
        saved = self.comments
        if kind == "cap":
            self.tags.add("group")
            self.groups += 1
            out = "(" + self.expr(depth + 1) + ")"
        elif kind == "non":
            out = "(?:" + self.expr(depth + 1) + ")"
        elif kind == "named":
            self.tags.add("named-group")
            self.groups += 1
            name = "n%d" % len(self.names)
            body = self.expr(depth + 1)
            self.names.append(name)
            out = "(?<%s>%s)" % (name, body)
        elif kind == "ahead":
            self.tags.add("look-ahead")
            out = "(?" + self.r.choice("=!") + self.expr(depth + 1) + ")"
        elif kind == "behind":
            self.tags.add("look-behind")
            out = "(?<" + self.r.choice("=!") + self.expr(depth + 1, bounded=True) + ")"
        elif kind == "atomic":
            self.tags.add("atomic")
            out = "(?>" + self.expr(depth + 1) + ")"
        else:
            flags = self.flags_text()
            if "x" in flags.split("-")[0]:
                self.comments = True
            if self.p(0.6):
                out = "(?" + flags + ")" + self.expr(depth + 1)
                return out
            out = "(?" + flags + ":" + self.expr(depth + 1) + ")"
        self.comments = saved
        return out

    def quantifier(self, bounded):
        q = self.r.choice(["*", "+", "?", "{2}", "{0,2}", "{1,3}", "{2,}", "{0}", "{1}", "{0,1}", "?", "*", "+"])
        if bounded and q in ("*", "+", "{2,}") and self.p(0.9):
            q = "{0,2}"
        mode = self.r.choice(["", "", "", "?", "+"])
        self.tags.add({"": "greedy", "?": "lazy", "+": "possessive"}[mode])
        return q + mode

    def term(self, depth, bounded):
        atom = self.atom(depth)
        if self.p(0.35):
            if atom.startswith("("):
                self.tags.add("quantified-group")
            atom += self.quantifier(bounded)
        if self.comments and self.p(0.2):
            self.tags.add("comments")
            atom += self.r.choice([" ", "  ", "\t", "# c\n", "#(\r", " #\u2028", "\n"])
        return atom

    def sequence(self, depth, bounded):
        n = self.r.choice([0, 1, 1, 2, 2, 3, 4]) if depth else self.r.randint(1, 5)
        return "".join(self.term(depth, bounded) for _ in range(n))

    def expr(self, depth=0, bounded=False):
        out = self.sequence(depth, bounded)
        while self.p(0.15):
            self.tags.add("alternation")
            out += "|" + self.sequence(depth, bounded)
        return out

    def soup(self):
        self.tags.add("syntax-soup")
        tokens = ["(", ")", "[", "]", "{", "}", "?", "*", "+", "|", "^", "$", "&&", "-", "\\", ":", "=", "!", "<", ">",
                  "(?", "(?<", "(?i", "1", "2", ",", "a", "b", "k", "p", "P", "Q", "E", "x", "u", "N", "c", "0", "g",
                  "In", "Is", "L", "{L}", "\\p", "\\x", "\\u", "\\N{", "\\k<", "\\0", "\\b{", " ", "#", "(?x)",
                  "\U0001f600", "\t", "d800", "script=", "n>"]
        return "".join(self.r.choice(tokens + self.abc[:4]) for _ in range(self.r.randint(1, 10)))

    def text(self, pattern):
        literals = [c for c in pattern if c in self.abc]
        out = []
        for _ in range(self.r.choice([0, 1, 2, 3, 3, 4, 5, 6, 8, 12])):
            out.append(self.r.choice(literals) if literals and self.p(0.5) else self.char())
            if self.p(0.12):
                out.append(out[-1])
        return "".join(out)

    def replacement(self):
        parts = ["$0", "$1", "-", "x", "$2", "${n0}", "\\$", "\\\\", "<", ">", ""]
        if self.p(0.93):
            choices = ["$0", "$0", "x", ""] + (["$1"] if self.groups else []) + (["${n0}"] if self.names else [])
            out = "<" + self.r.choice(choices) + ">"
            return out
        self.tags.add("replacement-syntax")
        return "".join(self.r.choice(parts + ["$", "\\", "${", "}", "$10", "${x", "${}", "${1}"]) for _ in range(self.r.randint(0, 4)))


# One character sets for the counted cases, with characters in and out of each.
COUNTED = [("a", "a", "b "), ("[a-c]", "abc", "dA\n"), ("\\d", "0123", "a\u0663"), (".", "a \u00e9\U0001f600", "\n\u2028"),
           ("[^b]", "a\u00e9\U0001f600\n", "b"), ("\\w", "a_1", " -\u00e9"), ("\\p{L}", "a\u00e9\U0001d538", "1 "),
           ("[\u00e9\U0001f600]", "\u00e9\U0001f600", "a\U0001f601"), ("\U0001f600", "\U0001f600", "a\U0001f601")]


def counted(r):
    """A counted set, mostly with runs of about the count in the input: what a search skips or walks in one pass."""
    atom, inside, outside = r.choice(COUNTED)
    large = r.random() < 0.08
    n = r.randint(1025, 1200) if large else r.choice([1, 2, 3, 4, 5, 8, 20, 65, 130])
    count = r.choice(["{%d}" % n, "{%d,}" % n, "{%d,%d}" % (n, n + r.randint(0, 3)), "{0,%d}" % n])
    body = atom + count + r.choice(["", "", "?", "+"])
    body = r.choice([body, body, "(%s)" % body, "(?:%s)" % body, "(?>%s)" % body, "(%s%s){1,2}" % (body, r.choice(["", "x"])),
                     "(?:%s%s)+" % (r.choice(inside), body)])
    head = r.choice(["", "", "", "^", "\\A", "\\G", "(?m)^", "(?<=x)", "x?"])
    # `(q){0}`, a lazy repeated group and a back reference ahead make the pattern walked.
    tail = r.choice(["", "", "x", "$", "\\b", "(q){0}", "(q)*?x", "|(x)\\1", "(?<=x)"])
    text = ""
    for _ in range(r.randint(1, 2 if large else 6)):
        run = max(0, r.choice([n - 1, n, n + 1, n // 2, 2 * n, 0, 1]))
        text += "".join(r.choice(inside) for _ in range(run))
        text += r.choice(["", "x", r.choice(outside), "xx", "q"])
    return head + body + tail, text


# Atoms for the repeat shapes an engine is tempted to rewrite, each with characters it takes.
REPEATED = [("a", "a"), ("\\d", "01"), (".", "a1/."), ("[ab]", "ab"), ("\\w", "a1_"), ("(a)", "a"), ("(?:ab|a)", "ab"),
            ("(?:a|ab)", "ab"), ("(a|b)", "ab"), ("(?:a|b|ab)", "ab")]
BETWEEN = ["\\.", "/", "a", "b", "x", "\\.", "/", "-", "[./]", "\\d", "(x)", "(?:ab)"]


def repeats(r):
    """`X+ Y? X+` and what is near it (bounded, lazy, repeated as a whole), and a repetition of a repeated group:
    shapes a regex engine rewrites, where the rewrite has to keep every answer `Pattern` gives."""
    atom, inside = r.choice(REPEATED)

    def quantifier(choices=("+", "+", "+", "*", "*", "{2,}", "?", "{1,3}", "{0,2}", "{2}", "+?", "*?", "++")):
        return r.choice(choices)

    if r.random() < 0.65:
        between = r.choice([atom, r.choice(BETWEEN), r.choice(BETWEEN)])
        parts = [atom + quantifier(), between + r.choice(["?", "?", "?", "*", "{0,2}", "??", "{0}", ""]), atom + quantifier()]
        if r.random() < 0.15:
            parts += [between + "?", atom + quantifier()]
        body = "".join(parts)
        body = r.choice([body, body, body, "(?:%s)*" % body, "(?:%s)+" % body, "(%s){2,}" % body, "(?:%s)?" % body])
    else:
        between = r.choice(BETWEEN)
        inner = atom + quantifier(("+", "+?", "*", "*?", "?", "??", "{1,}?", "{2,}", "++"))
        group = r.choice(["(%s)", "(%s)", "(?:%s)", "((?:%s))", "(?>%s)", "(?:(%s))"]) % inner
        body = group + quantifier(("*", "*", "+", "?", "{0,}", "{1,}", "{2,}", "*?", "{0,2}"))
        if r.random() < 0.2:
            body = "(?:%s)%s" % (body, r.choice("*+?"))
        if r.random() < 0.1 and group[:2] != "(?":
            body += "\\1"
    head = r.choice(["", "", "", "^", "/v", "x?"])
    tail = r.choice(["", "", "", "$", "b", "(?=b)", "\\b"])
    between = {"\\.": ".", "[./]": "/", "\\d": "1", "(x)": "x", "(?:ab)": "ab"}.get(between, between if between != atom else inside[0])
    pieces = list(inside) * 2 + [between, between, "b", "x"]
    text = ("/v" if head == "/v" else "") + "".join(r.choice(pieces) for _ in range(r.choice([0, 1, 1, 2, 2, 3, 4, 5, 7, 10])))
    return head + body + tail, text


def repeat_case(seed, i):
    r = random.Random(seed * 1000003 + i)
    pattern, text = repeats(r)
    flags = r.choice([0, 0, DOTALL, CI, DOTALL | CI | UC])
    replacement = r.choice(["<$0>", "<$0>", "", "x"])
    return "\t".join([str(i), str(flags), units(pattern), units(text), units(replacement), "repeats"])


def case(seed, i):
    r = random.Random(seed * 1000003 + i)
    g = Gen(r, r.choice(list(THEMES)))
    if r.random() < 0.06:
        pattern, text = counted(r)
        flags = r.choice([0, 0, 0, DOTALL, CI, CI | UC])
        replacement = r.choice(["<$0>", "", "x"])
        return "\t".join([str(i), str(flags), units(pattern), units(text), units(replacement), "counted"])
    flags = 0
    if r.random() < 0.3:
        flags = r.choice([DOTALL, CI, CI | UC, DOTALL | CI | UC, UC])
        g.tags.add("compile-flags")
        if flags & CI:
            g.tags.add("case-insensitive")
    if r.random() < 0.04:
        pattern = g.soup()
    else:
        prefix = ""
        if r.random() < 0.12:
            f = g.flags_text()
            prefix = "(?" + f + ")"
            g.comments = "x" in f.split("-")[0]
        pattern = prefix + g.expr()
    text = g.text(pattern)
    replacement = g.replacement()
    if any(ord(c) > 0xffff for c in text):
        g.tags.add("supplementary-input")
    g.tags.add("theme-" + g.theme)
    return "\t".join([str(i), str(flags), units(pattern), units(text), units(replacement), ",".join(sorted(g.tags))])


def table(source, name):
    """The entries of one table of tables.rs, as text."""
    body = re.search(r"(?:static|const) %s\b.*?= &\[(.*?)\];" % name, source, re.S)
    return body.group(1)


def sweep(seed):
    """Every property over every code point, and case-insensitive characters, ranges and back references over every
    cased character: what the random grammar only samples. An input `@N` stands for the code points of plane N."""
    here = os.path.dirname(os.path.abspath(__file__))
    with open(os.path.join(here, "../../src/matcher/java_pattern/tables.rs"), encoding="utf-8") as f:
        source = f.read()
    patterns = []
    for name in PROPERTIES:
        patterns.append(("\\p{%s}+" % name, 0, "property"))
        patterns.append(("\\p{%s}+" % name, CI, "property"))
        patterns.append(("(?U)\\p{%s}+" % name, 0, "property"))
    for name in re.findall(r'"(\w+)"', table(source, "SCRIPTS")):
        patterns.append(("\\p{sc=%s}+" % name, 0, "property"))
    for name in re.findall(r'\("([^"]+)",', table(source, "BLOCK_NAMES")):
        patterns.append(("\\p{blk=%s}+" % name, 0, "property"))
    for name in ["d", "D", "s", "S", "w", "W", "h", "H", "v", "V"]:
        patterns.append(("\\%s+" % name, 0, "predefined-class"))
        patterns.append(("(?U)\\%s+" % name, 0, "predefined-class"))
    patterns += [(".+", 0, "dot"), ("(?d).+", 0, "dot"), ("\\R", 0, "R"), ("\\X", 0, "X"), ("\\b{g}", 0, "b-g"),
                 ("\\b", 0, "word-boundary"), ("(?U)\\b", 0, "word-boundary")]
    lines = []
    for pattern, flags, tag in patterns:
        for plane in (0, 1, 2, 3, 14, 15, 16):
            lines.append((flags, pattern, "@%d" % plane, "sweep-" + tag))
    cased = set()
    for name in ("SIMPLE_UPPERCASE", "SIMPLE_LOWERCASE", "SIMPLE_CASE_FOLDING"):
        for a, b in re.findall(r"\(0x([0-9A-Fa-f]+), 0x([0-9A-Fa-f]+)\)", table(source, name)):
            cased.add(int(a, 16))
            cased.add(int(b, 16))
    cased = sorted(cased)
    everything = units("".join(map(chr, cased)))
    for c in cased:
        esc = "\\x{%x}" % c
        for flags in (CI, CI | UC):
            for pattern in (esc, "[%s]" % esc, esc + esc + "?", "[^%s]" % esc):
                if pattern.startswith("[^") and c % 7:
                    continue
                lines.append((flags, pattern, everything, "sweep-case"))
        lines.append((CI | UC, "(%s)\\1" % ".", units("".join(chr(c) + chr(d) for d in cased if abs(c - d) < 0x220)),
                      "sweep-back-reference"))
    r = random.Random(seed)
    for _ in range(3000):
        a = r.choice(cased)
        b = a + r.choice([0, 1, 2, 5, 16, 32, 64, 200, 1000])
        for flags in (CI, CI | UC):
            lines.append((flags, "[\\x{%x}-\\x{%x}]" % (a, b), everything, "sweep-case-range"))
    for i, (flags, pattern, text, tag) in enumerate(lines):
        print("\t".join([str(i), str(flags), units(pattern), text, units(""), tag]))


def main():
    if sys.argv[1] == "sweep":
        sweep(int(sys.argv[2]))
        return
    seed, count = int(sys.argv[1]), int(sys.argv[2])
    for i in range(count):
        print(case(seed, i))
    # A fifth as many again of the repeat shapes, after the grammar's cases so that theirs keep their numbers.
    for i in range(count, count + count // 5):
        print(repeat_case(seed, i))


if __name__ == "__main__":
    main()
