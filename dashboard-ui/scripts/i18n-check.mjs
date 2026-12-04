#!/usr/bin/env node
// The dashboard's text check, run on the sources with no build. It fails on:
//
// - a message file missing beside an `en.json` (src/i18n/, src/views/<id>/i18n/, src/tools/<id>/i18n/): each needs
//   ru.json, zh.json and es.json with exactly English's keys;
// - a message that does not parse as ICU MessageFormat, or that leaves the subset src/lib/i18n/format.ts formats
//   (`{arg}`, `{n, number}`, `{n, plural, …}` with `#`, `{x, select, …}`, `{d, date|time, short|medium}`);
// - a translation whose arguments differ from English's (name or type);
// - a plural that misses a category the language's CLDR rules need (Intl.PluralRules), or gives one they never use;
// - a translation equal to English, unless its key is in src/i18n/same-as-english.txt;
// - in the sources (.tsx), JSX text with a letter in it, and a literal `title`, `aria-label`, `placeholder` or `alt`
//   with a letter in it: user-visible text comes from the catalogue, through t().
//
//     node scripts/i18n-check.mjs [<dashboard-ui dir>]
//
// Prints one line per finding and exits 1 when there is any.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse, TYPE } from '@formatjs/icu-messageformat-parser';
import ts from 'typescript';

export const TRANSLATIONS = ['ru', 'zh', 'es'];
const LOCALE = { en: 'en', ru: 'ru', zh: 'zh-CN', es: 'es' };
const TEXT_ATTRIBUTES = new Set(['title', 'aria-label', 'placeholder', 'alt']);
const LETTER = /\p{L}/u;

/** Parses a message, or returns the parser's error text. */
function tree(message) {
  try {
    return { nodes: parse(message, { ignoreTag: true }) };
  } catch (error) {
    return { error: error.message };
  }
}

/** Every argument a message uses, `name:type`, and every finding about the subset and the plural categories. */
function walk(nodes, language, found = { args: new Set(), problems: [] }) {
  const required = new Intl.PluralRules(LOCALE[language]).resolvedOptions().pluralCategories;
  for (const node of nodes) {
    switch (node.type) {
      case TYPE.literal:
      case TYPE.pound:
        break;
      case TYPE.argument:
        found.args.add(`${node.value}:argument`);
        break;
      case TYPE.number:
        found.args.add(`${node.value}:number`);
        if (node.style !== null) found.problems.push(`{${node.value}, number, …}: a number takes no style`);
        break;
      case TYPE.date:
      case TYPE.time: {
        const kind = node.type === TYPE.date ? 'date' : 'time';
        found.args.add(`${node.value}:${kind}`);
        if (node.style !== 'short' && node.style !== 'medium') {
          found.problems.push(`{${node.value}, ${kind}}: the style must be short or medium`);
        }
        break;
      }
      case TYPE.select:
        found.args.add(`${node.value}:select`);
        if (!('other' in node.options)) found.problems.push(`{${node.value}, select}: no other`);
        for (const option of Object.values(node.options)) walk(option.value, language, found);
        break;
      case TYPE.plural: {
        found.args.add(`${node.value}:plural`);
        if (node.pluralType !== 'cardinal') found.problems.push(`{${node.value}, selectordinal}: not supported`);
        if (node.offset !== 0) found.problems.push(`{${node.value}, plural, offset}: not supported`);
        const keys = Object.keys(node.options);
        for (const category of required) {
          if (!keys.includes(category)) found.problems.push(`{${node.value}, plural}: no \`${category}\`, which ${language} needs`);
        }
        for (const key of keys) {
          if (!key.startsWith('=') && !required.includes(key)) {
            found.problems.push(`{${node.value}, plural}: \`${key}\` is not a category of ${language}`);
          }
        }
        for (const option of Object.values(node.options)) walk(option.value, language, found);
        break;
      }
      default:
        found.problems.push(`unsupported syntax (type ${node.type})`);
    }
  }
  return found;
}

/**
 * The findings over one directory's message files: `files` maps a language to its parsed JSON (undefined when the
 * file is missing); `where` names the directory in each finding.
 */
export function checkCatalogue(where, files, sameAsEnglish = new Set()) {
  const findings = [];
  const english = files.en ?? {};
  const englishArgs = new Map();
  for (const [key, message] of Object.entries(english)) {
    const parsed = tree(message);
    if (parsed.error) {
      findings.push(`${where}/en.json: ${key}: does not parse: ${parsed.error}`);
      continue;
    }
    const { args, problems } = walk(parsed.nodes, 'en');
    englishArgs.set(key, [...args].sort().join(', '));
    for (const problem of problems) findings.push(`${where}/en.json: ${key}: ${problem}`);
  }
  for (const language of TRANSLATIONS) {
    const file = `${where}/${language}.json`;
    const messages = files[language];
    if (messages === undefined) {
      findings.push(`${file}: missing`);
      continue;
    }
    for (const key of Object.keys(english)) {
      if (!(key in messages)) findings.push(`${file}: ${key}: missing`);
    }
    for (const [key, message] of Object.entries(messages)) {
      if (!(key in english)) {
        findings.push(`${file}: ${key}: not in en.json`);
        continue;
      }
      if (message === english[key] && !sameAsEnglish.has(key)) {
        findings.push(`${file}: ${key}: untranslated (equal to English; same-as-english.txt lists the keys that may be)`);
      }
      const parsed = tree(message);
      if (parsed.error) {
        findings.push(`${file}: ${key}: does not parse: ${parsed.error}`);
        continue;
      }
      const { args, problems } = walk(parsed.nodes, language);
      for (const problem of problems) findings.push(`${file}: ${key}: ${problem}`);
      const theirs = [...args].sort().join(', ');
      if (englishArgs.has(key) && theirs !== englishArgs.get(key)) {
        findings.push(`${file}: ${key}: arguments {${theirs}} differ from English's {${englishArgs.get(key)}}`);
      }
    }
  }
  return findings;
}

/** The findings over one source file: user-visible text written in place instead of taken from the catalogue. */
export function checkSource(name, text) {
  const findings = [];
  const source = ts.createSourceFile(name, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const at = (node, offset = 0) => `${name}:${source.getLineAndCharacterOfPosition(node.getStart(source) + offset).line + 1}`;
  const visit = (node) => {
    if (ts.isJsxText(node) && LETTER.test(node.text)) {
      findings.push(`${at(node, node.getText(source).search(/\S/))}: JSX text ${JSON.stringify(node.text.trim())}: use t()`);
    } else if (ts.isJsxAttribute(node) && TEXT_ATTRIBUTES.has(node.name.getText(source))) {
      let value = node.initializer;
      if (value !== undefined && ts.isJsxExpression(value)) value = value.expression;
      if (value !== undefined && (ts.isStringLiteral(value) || ts.isNoSubstitutionTemplateLiteral(value)) && LETTER.test(value.text)) {
        findings.push(`${at(node)}: ${node.name.getText(source)} ${JSON.stringify(value.text)}: use t()`);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return findings;
}

function readJson(path) {
  return existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : undefined;
}

/** Every finding over the dashboard's sources under `root` (the dashboard-ui directory). */
export function checkAll(root) {
  const src = join(root, 'src');
  const files = readdirSync(src, { recursive: true }).map((f) => String(f).split('\\').join('/'));
  const sameAsEnglish = new Set(
    readFileSync(join(src, 'i18n/same-as-english.txt'), 'utf8')
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line !== '' && !line.startsWith('#')),
  );
  const findings = [];
  for (const english of files.filter((f) => f === 'i18n/en.json' || f.endsWith('/i18n/en.json'))) {
    const dir = dirname(join(src, english));
    const catalogue = { en: readJson(join(dir, 'en.json')) };
    for (const language of TRANSLATIONS) catalogue[language] = readJson(join(dir, `${language}.json`));
    findings.push(...checkCatalogue(relative(root, dir), catalogue, sameAsEnglish));
  }
  for (const file of files.filter((f) => f.endsWith('.tsx'))) {
    findings.push(...checkSource(`src/${file}`, readFileSync(join(src, file), 'utf8')));
  }
  return findings;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = process.argv[2] ?? fileURLToPath(new URL('..', import.meta.url));
  const findings = checkAll(root);
  for (const finding of findings) console.error(finding);
  console.log(`i18n-check: ${findings.length === 0 ? 'ok' : `${findings.length} finding(s)`}`);
  process.exit(findings.length === 0 ? 0 : 1);
}
