#!/usr/bin/env node
// The clean-room check: our dashboard shares no code, text, palette or file with MockServer's (mockserver-ui). It
// compares, mechanically, so its authors never open the other source:
//
// 1. code: both src/ trees tokenised by the TypeScript scanner (identifiers and literals kept, comments and
//    whitespace dropped) and fingerprinted by winnowing 25-token windows; a shared fingerprint fails, with both
//    places, unless every identifier and literal in the window is a contract name in clean-room-allow.txt;
// 2. text: every English message of ours against every string of four words or more in theirs, case-folded;
// 3. styles: the colours of our CSS custom properties against every colour in theirs; five or more shared fail;
// 4. files: no file of ours has the SHA-256 of one of theirs.
//
//     node scripts/clean-room.mjs [--theirs <mockserver-ui dir>] [<dashboard-ui dir>]
//
// <mockserver-ui dir> defaults to the repository's upstream/mockserver/mockserver-ui (a submodule). Prints one line
// per finding and exits 1 when there is any; exits 2 with a `missing: …` line when the other source is not there.
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, extname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

export const K = 25;
const WINDOW = 8;
const SOURCE = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs']);
const SKIP_DIRS = new Set(['node_modules', 'dist', 'build', 'coverage', '.git', 'test-results', 'playwright-report']);

function files(dir) {
  const out = [];
  const walk = (at) => {
    for (const entry of readdirSync(at, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        if (!SKIP_DIRS.has(entry.name)) walk(join(at, entry.name));
      } else if (entry.isFile()) out.push(join(at, entry.name));
    }
  };
  if (existsSync(dir)) walk(dir);
  return out;
}

/** The tokens of a source file: `{text, line, contract}`; identifiers and literals keep their text. */
export function tokens(source, jsx) {
  const scanner = ts.createScanner(ts.ScriptTarget.Latest, true, jsx ? ts.LanguageVariant.JSX : ts.LanguageVariant.Standard, source);
  const out = [];
  for (let kind = scanner.scan(); kind !== ts.SyntaxKind.EndOfFileToken; kind = scanner.scan()) {
    const line = source.slice(0, scanner.getTokenStart()).split('\n').length;
    const named = kind === ts.SyntaxKind.Identifier || (kind >= ts.SyntaxKind.FirstLiteralToken && kind <= ts.SyntaxKind.LastLiteralToken);
    out.push({ text: named ? scanner.getTokenValue() : ts.tokenToString(kind) ?? String(kind), line, named });
  }
  return out;
}

function hash(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0;
  return h;
}

/** Winnowed fingerprints of a token list: hash → the window's first token index. */
export function fingerprints(list) {
  const grams = [];
  for (let i = 0; i + K <= list.length; i++) grams.push(hash(list.slice(i, i + K).map((t) => t.text).join('\u0001')));
  const chosen = new Map();
  for (let i = 0; i + WINDOW <= grams.length; i++) {
    let best = i;
    for (let j = i; j < i + WINDOW; j++) if (grams[j] <= grams[best]) best = j;
    if (!chosen.has(grams[best])) chosen.set(grams[best], best);
  }
  if (grams.length > 0 && grams.length < WINDOW) chosen.set(Math.min(...grams), grams.indexOf(Math.min(...grams)));
  return chosen;
}

const WORDS = /[\p{L}\p{N}']+/gu;
function normalise(text) {
  return (text.toLowerCase().match(WORDS) ?? []).join(' ');
}

/** The strings of four words or more in a source file: string literals, template parts and JSX text. */
export function phrases(source, jsx) {
  const out = new Set();
  const file = ts.createSourceFile('x' + (jsx ? '.tsx' : '.ts'), source, ts.ScriptTarget.Latest, false, jsx ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const visit = (node) => {
    let text;
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) text = node.text;
    else if (ts.isJsxText(node)) text = node.text;
    else if (ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) text = node.text;
    if (text !== undefined) {
      const words = normalise(text);
      if (words.split(' ').length >= 4) out.add(words);
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return out;
}

const COLOUR = /#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b|rgba?\([^)]*\)/g;
function colours(text) {
  return new Set((text.match(COLOUR) ?? []).map((c) => c.toLowerCase().replace(/\s+/g, '')));
}

/** Every finding, as text lines. */
export function check(ours, theirs, allow) {
  const findings = [];
  const oursSrc = files(join(ours, 'src')).filter((f) => !f.includes('.test.'));
  const theirsSrc = files(join(theirs, 'src'));

  // 1. code
  const theirPrints = new Map();
  for (const file of theirsSrc.filter((f) => SOURCE.has(extname(f)))) {
    const list = tokens(readFileSync(file, 'utf8'), /x$/.test(file));
    for (const [h, at] of fingerprints(list)) if (!theirPrints.has(h)) theirPrints.set(h, `${relative(theirs, file)}:${list[at].line}`);
  }
  for (const file of oursSrc.filter((f) => SOURCE.has(extname(f)))) {
    const list = tokens(readFileSync(file, 'utf8'), /x$/.test(file));
    for (const [h, at] of fingerprints(list)) {
      const there = theirPrints.get(h);
      if (there === undefined) continue;
      const named = list.slice(at, at + K).filter((t) => t.named);
      if (named.every((t) => allow.has(t.text))) continue;
      findings.push(`code: ${relative(ours, file)}:${list[at].line} shares ${K} tokens with ${there}`);
    }
  }

  // 2. text
  const theirPhrases = new Set();
  for (const file of theirsSrc.filter((f) => SOURCE.has(extname(f)))) for (const p of phrases(readFileSync(file, 'utf8'), /x$/.test(file))) theirPhrases.add(p);
  for (const file of oursSrc.filter((f) => f.endsWith('/en.json'))) {
    for (const [key, message] of Object.entries(JSON.parse(readFileSync(file, 'utf8')))) {
      const words = normalise(message);
      if (words.split(' ').length >= 4 && theirPhrases.has(words) && !allow.has(key)) findings.push(`text: ${relative(ours, file)} ${key} equals one of theirs`);
    }
  }

  // 3. styles
  const theirColours = new Set();
  for (const file of theirsSrc) if (/\.(tsx?|jsx?|css)$/.test(file)) for (const c of colours(readFileSync(file, 'utf8'))) theirColours.add(c);
  const ourColours = new Set();
  for (const file of oursSrc.filter((f) => f.endsWith('.css'))) {
    for (const line of readFileSync(file, 'utf8').split('\n')) if (/^\s*--[\w-]+\s*:/.test(line)) for (const c of colours(line)) ourColours.add(c);
  }
  const shared = [...ourColours].filter((c) => theirColours.has(c));
  if (shared.length >= 5) findings.push(`styles: ${shared.length} of our palette's colours are theirs: ${shared.join(' ')}`);

  // 4. files
  const sha = (file) => createHash('sha256').update(readFileSync(file)).digest('hex');
  const theirHashes = new Map(files(theirs).filter((f) => statSync(f).size > 0).map((f) => [sha(f), relative(theirs, f)]));
  for (const file of [...files(join(ours, 'src')), ...files(join(ours, 'public'))]) {
    const there = theirHashes.get(sha(file));
    if (there !== undefined && statSync(file).size > 0) findings.push(`file: ${relative(ours, file)} is ${there}`);
  }
  return findings;
}

export function readAllow(file) {
  if (!existsSync(file)) return new Set();
  return new Set(readFileSync(file, 'utf8').split('\n').map((l) => l.trim()).filter((l) => l !== '' && !l.startsWith('#')));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const at = args.indexOf('--theirs');
  const here = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const theirs = at >= 0 ? resolve(args.splice(at, 2)[1]) : resolve(here, '../upstream/mockserver/mockserver-ui');
  const ours = resolve(args[0] ?? here);
  if (!existsSync(join(theirs, 'src'))) {
    console.error(`missing: MockServer's dashboard source at ${theirs} (git submodule update --init upstream/mockserver)`);
    process.exit(2);
  }
  const findings = check(ours, theirs, readAllow(join(ours, 'scripts', 'clean-room-allow.txt')));
  for (const finding of findings) console.log(finding);
  console.log(findings.length === 0 ? 'clean-room: ok' : `clean-room: ${findings.length} finding(s)`);
  process.exit(findings.length === 0 ? 0 : 1);
}
