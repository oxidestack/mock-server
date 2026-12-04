// The dashboard's ICU message formatter: the subset the catalogue uses, over the browser's own Intl.
//
//   {arg}                                  the argument as text
//   {n, number}                            Intl.NumberFormat
//   {n, plural, =0 {…} one {…} other {…}}  Intl.PluralRules; `#` is n, formatted as a number
//   {x, select, a {…} other {…}}           the branch named by x, else other
//   {d, date|time, short|medium}           Intl.DateTimeFormat
//
// Quoting is ICU's: `''` is an apostrophe, and an apostrophe before `{`, `}` (or `#` inside a plural) quotes up to the
// next one. A message is parsed once and kept; the Intl objects are kept per language. The CI check holds the
// catalogue to this subset (scripts/i18n-check.mjs).

export type Args = Readonly<Record<string, string | number | Date>>;

export interface FormatOptions {
  /** Dates and times in this time zone instead of the browser's. */
  timeZone?: string;
  /** The `en-XA` pseudo-locale: the text accented, padded and bracketed, so text outside the catalogue stands out. */
  pseudo?: boolean;
}

type Node =
  | string
  | { kind: 'arg'; name: string }
  | { kind: 'number'; name: string }
  | { kind: 'date' | 'time'; name: string; style: 'short' | 'medium' }
  | { kind: 'plural' | 'select'; name: string; options: Map<string, Node[]> }
  | { kind: 'pound' };

class Parser {
  private at = 0;
  constructor(private readonly text: string) {}

  parse(): Node[] {
    const nodes = this.nodes(false);
    if (this.at < this.text.length) throw this.error('unexpected `}`');
    return nodes;
  }

  private error(what: string): Error {
    return new Error(`${what} at ${this.at} in ${JSON.stringify(this.text)}`);
  }

  /** Text and arguments up to an unmatched `}` or the end. */
  private nodes(inPlural: boolean): Node[] {
    const nodes: Node[] = [];
    let literal = '';
    const text = this.text;
    while (this.at < text.length) {
      const c = text[this.at]!;
      if (c === "'") {
        const next = text[this.at + 1];
        if (next === "'") {
          literal += "'";
          this.at += 2;
        } else if (next === '{' || next === '}' || (inPlural && next === '#')) {
          const end = text.indexOf("'", this.at + 1);
          if (end < 0) throw this.error('unclosed quote');
          literal += text.slice(this.at + 1, end);
          this.at = end + 1;
        } else {
          literal += c;
          this.at++;
        }
      } else if (c === '{') {
        if (literal !== '') nodes.push(literal);
        literal = '';
        this.at++;
        nodes.push(this.argument(inPlural));
      } else if (c === '}') {
        break;
      } else if (c === '#' && inPlural) {
        if (literal !== '') nodes.push(literal);
        literal = '';
        nodes.push({ kind: 'pound' });
        this.at++;
      } else {
        literal += c;
        this.at++;
      }
    }
    if (literal !== '') nodes.push(literal);
    return nodes;
  }

  private word(): string {
    this.space();
    const start = this.at;
    while (this.at < this.text.length && /[^\s,{}]/.test(this.text[this.at]!)) this.at++;
    if (start === this.at) throw this.error('expected a name');
    return this.text.slice(start, this.at);
  }

  private space(): void {
    while (this.at < this.text.length && /\s/.test(this.text[this.at]!)) this.at++;
  }

  private expect(c: string): void {
    this.space();
    if (this.text[this.at] !== c) throw this.error(`expected \`${c}\``);
    this.at++;
  }

  /** After `{`: through the matching `}`. */
  private argument(inPlural: boolean): Node {
    const name = this.word();
    this.space();
    if (this.text[this.at] === '}') {
      this.at++;
      return { kind: 'arg', name };
    }
    this.expect(',');
    const type = this.word();
    switch (type) {
      case 'number':
        this.expect('}');
        return { kind: 'number', name };
      case 'date':
      case 'time': {
        this.expect(',');
        const style = this.word();
        if (style !== 'short' && style !== 'medium') throw this.error(`unsupported ${type} style \`${style}\``);
        this.expect('}');
        return { kind: type, name, style };
      }
      case 'plural':
      case 'select': {
        this.expect(',');
        const options = new Map<string, Node[]>();
        for (;;) {
          this.space();
          if (this.text[this.at] === '}') break;
          const key = this.word();
          this.expect('{');
          options.set(key, this.nodes(inPlural || type === 'plural'));
          this.expect('}');
        }
        this.at++;
        if (!options.has('other')) throw this.error(`${type} without \`other\``);
        return { kind: type, name, options };
      }
      default:
        throw this.error(`unsupported argument type \`${type}\``);
    }
  }
}

const parsed = new Map<string, Node[]>();

/** The message's syntax tree; throws on anything outside the subset. */
export function parse(message: string): Node[] {
  let nodes = parsed.get(message);
  if (nodes === undefined) {
    nodes = new Parser(message).parse();
    parsed.set(message, nodes);
  }
  return nodes;
}

const intl = new Map<string, Intl.PluralRules | Intl.NumberFormat | Intl.DateTimeFormat>();

function cached<T extends Intl.PluralRules | Intl.NumberFormat | Intl.DateTimeFormat>(key: string, make: () => T): T {
  let value = intl.get(key) as T | undefined;
  if (value === undefined) {
    value = make();
    intl.set(key, value);
  }
  return value;
}

const PLAIN = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
const ACCENTED = 'áƀçðéƒĝĥíĵķļɱñóþǫŕšţúṽŵẋýžÁƁÇÐÉƑĜĤÍĴĶĻṀÑÓÞǪŔŠŢÚṼŴẊÝŽ';

function accent(text: string): string {
  let out = '';
  for (const c of text) {
    const i = PLAIN.indexOf(c);
    out += i < 0 ? c : ACCENTED[i];
  }
  return out;
}

/** Formats `message` in `locale` (a BCP 47 tag) with `args`. */
export function format(message: string, locale: string, args: Args = {}, options: FormatOptions = {}): string {
  const number = (n: number) => cached(`n|${locale}`, () => new Intl.NumberFormat(locale)).format(n) as string;
  const render = (nodes: Node[], pound: number | undefined): string => {
    let out = '';
    for (const node of nodes) {
      if (typeof node === 'string') {
        out += options.pseudo ? accent(node) : node;
        continue;
      }
      if (node.kind === 'pound') {
        out += pound === undefined ? '#' : number(pound);
        continue;
      }
      const value = args[node.name];
      if (value === undefined) {
        out += `{${node.name}}`;
        continue;
      }
      switch (node.kind) {
        case 'arg':
          out += value instanceof Date ? value.toISOString() : String(value);
          break;
        case 'number':
          out += number(Number(value));
          break;
        case 'date':
        case 'time': {
          const zone = options.timeZone ?? '';
          const style = node.style;
          const formatter = cached(`${node.kind}|${style}|${zone}|${locale}`, () =>
            new Intl.DateTimeFormat(locale, {
              ...(node.kind === 'date' ? { dateStyle: style } : { timeStyle: style }),
              ...(options.timeZone === undefined ? {} : { timeZone: options.timeZone }),
            }),
          ) as Intl.DateTimeFormat;
          out += formatter.format(value instanceof Date ? value : new Date(value));
          break;
        }
        case 'select':
          out += render(node.options.get(String(value)) ?? node.options.get('other')!, pound);
          break;
        case 'plural': {
          const n = Number(value);
          const rules = cached(`p|${locale}`, () => new Intl.PluralRules(locale)) as Intl.PluralRules;
          const branch = node.options.get(`=${n}`) ?? node.options.get(rules.select(n)) ?? node.options.get('other')!;
          out += render(branch, n);
          break;
        }
      }
    }
    return out;
  };
  const out = render(parse(message), undefined);
  if (!options.pseudo) return out;
  return `[${out}${'·'.repeat(Math.ceil(out.length * 0.3))}]`;
}
