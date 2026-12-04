import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { checkAll, checkCatalogue, checkSource } from './i18n-check.mjs';

const rows = '{n, plural, one {# row} other {# rows}}';
const complete = {
  en: { 'a.rows': rows, 'a.title': 'Traffic' },
  ru: { 'a.rows': '{n, plural, one {# строка} few {# строки} many {# строк} other {# строки}}', 'a.title': 'Трафик' },
  zh: { 'a.rows': '{n, plural, other {# 行}}', 'a.title': '流量' },
  es: { 'a.rows': '{n, plural, one {# fila} many {# de filas} other {# filas}}', 'a.title': 'Tráfico' },
};

describe('the message files', () => {
  it('pass when every language has every key, translated, with the plural categories it needs', () => {
    expect(checkCatalogue('src/i18n', complete)).toEqual([]);
  });

  it('fail on a missing file and a missing key', () => {
    const { zh: _zh, ...withoutChinese } = complete;
    const findings = checkCatalogue('src/i18n', { ...withoutChinese, es: { 'a.title': 'Tráfico' } });
    expect(findings).toEqual(['src/i18n/zh.json: missing', 'src/i18n/es.json: a.rows: missing']);
  });

  it('fail on a key English does not have', () => {
    const findings = checkCatalogue('src/i18n', { ...complete, ru: { ...complete.ru, 'a.extra': 'Лишнее' } });
    expect(findings).toEqual(['src/i18n/ru.json: a.extra: not in en.json']);
  });

  it('fail on a message left in English, unless its key may be', () => {
    const files = { ...complete, es: { ...complete.es, 'a.title': 'Traffic' } };
    expect(checkCatalogue('src/i18n', files)).toEqual([
      'src/i18n/es.json: a.title: untranslated (equal to English; same-as-english.txt lists the keys that may be)',
    ]);
    expect(checkCatalogue('src/i18n', files, new Set(['a.title']))).toEqual([]);
  });

  it('fail on a plural without a category the language needs', () => {
    const files = { ...complete, ru: { ...complete.ru, 'a.rows': '{n, plural, one {# строка} other {# строки}}' } };
    expect(checkCatalogue('src/i18n', files)).toEqual([
      'src/i18n/ru.json: a.rows: {n, plural}: no `few`, which ru needs',
      'src/i18n/ru.json: a.rows: {n, plural}: no `many`, which ru needs',
    ]);
  });

  it('fail on arguments that differ from English', () => {
    const files = { ...complete, zh: { ...complete.zh, 'a.rows': '{count, plural, other {# 行}}' } };
    expect(checkCatalogue('src/i18n', files)).toEqual([
      "src/i18n/zh.json: a.rows: arguments {count:plural} differ from English's {n:plural}",
    ]);
  });

  it('fail on syntax outside the subset and on a message that does not parse', () => {
    const files = {
      ...complete,
      en: { ...complete.en, 'a.place': '{n, selectordinal, one {#st} other {#th}}', 'a.money': '{n, number, ::currency/EUR}' },
      ru: { ...complete.ru, 'a.place': '{n, selectordinal, other {#-й}}', 'a.money': '{n, number' },
      zh: { ...complete.zh, 'a.place': '{n, selectordinal, other {第#}}', 'a.money': '{n, number}' },
      es: { ...complete.es, 'a.place': '{n, selectordinal, other {#.º}}', 'a.money': '{n, number}' },
    };
    const findings = checkCatalogue('src/i18n', files);
    expect(findings).toContain('src/i18n/en.json: a.place: {n, selectordinal}: not supported');
    expect(findings).toContain('src/i18n/en.json: a.money: {n, number, …}: a number takes no style');
    expect(findings.some((f) => f.startsWith('src/i18n/ru.json: a.money: does not parse'))).toBe(true);
  });
});

describe('the sources', () => {
  it('fail on JSX text and on literal text attributes', () => {
    const source = [
      'export const A = () => (',
      '  <div title="Close" aria-label={t("x")}>',
      '    Clear the log',
      '    <input placeholder={"Search"} alt="" />',
      '  </div>',
      ');',
    ].join('\n');
    expect(checkSource('src/A.tsx', source)).toEqual([
      'src/A.tsx:2: title "Close": use t()',
      'src/A.tsx:3: JSX text "Clear the log": use t()',
      'src/A.tsx:4: placeholder "Search": use t()',
    ]);
  });

  it('pass text from the catalogue, constants and punctuation', () => {
    const source = 'export const A = () => <p>{t("a.title")} · {PRODUCT} — 42</p>;';
    expect(checkSource('src/A.tsx', source)).toEqual([]);
  });
});

describe("the dashboard's own sources", () => {
  it('pass', () => {
    expect(checkAll(fileURLToPath(new URL('..', import.meta.url)))).toEqual([]);
  });
});
