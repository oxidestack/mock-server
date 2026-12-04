import { describe, expect, it } from 'vitest';
import { format } from './format.ts';

const files = '{count, plural, =0 {no files} one {# file} other {# files}}';

describe('plain text and arguments', () => {
  it('returns text without arguments as it is', () => {
    expect(format('Clear the log', 'en')).toBe('Clear the log');
  });

  it('puts in each argument by name', () => {
    expect(format('{name} on port {port}', 'en', { name: 'mock-server', port: 1080 })).toBe('mock-server on port 1080');
  });

  it('keeps a quoted brace and a doubled apostrophe literal', () => {
    expect(format("Use '{'braces'}' and it''s fine", 'en')).toBe("Use {braces} and it's fine");
  });

  it('leaves a missing argument visible by name', () => {
    expect(format('Hello {who}', 'en', {})).toBe('Hello {who}');
  });
});

describe('numbers', () => {
  it('groups digits as the language does', () => {
    expect(format('{n, number}', 'en', { n: 12345.5 })).toBe('12,345.5');
    expect(format('{n, number}', 'ru', { n: 12345.5 })).toBe('12 345,5');
    expect(format('{n, number}', 'es', { n: 12345.5 })).toBe('12.345,5');
    expect(format('{n, number}', 'zh-CN', { n: 12345.5 })).toBe('12,345.5');
  });
});

describe('plurals', () => {
  it('English: one and other, and an exact =0', () => {
    expect([0, 1, 2, 21].map((count) => format(files, 'en', { count }))).toEqual(['no files', '1 file', '2 files', '21 files']);
  });

  it('Russian: one, few, many and other', () => {
    const message = '{n, plural, one {# запрос} few {# запроса} many {# запросов} other {# запроса}}';
    expect([1, 2, 5, 11, 21, 22, 25, 1.5].map((n) => format(message, 'ru', { n }))).toEqual([
      '1 запрос',
      '2 запроса',
      '5 запросов',
      '11 запросов',
      '21 запрос',
      '22 запроса',
      '25 запросов',
      '1,5 запроса',
    ]);
  });

  it('Spanish: one, many and other', () => {
    const message = '{n, plural, one {# solicitud} many {# de solicitudes} other {# solicitudes}}';
    expect([1, 2, 1000000].map((n) => format(message, 'es', { n }))).toEqual([
      '1 solicitud',
      '2 solicitudes',
      '1.000.000 de solicitudes',
    ]);
  });

  it('Chinese: other only', () => {
    const message = '{n, plural, other {# 个请求}}';
    expect([1, 2].map((n) => format(message, 'zh-CN', { n }))).toEqual(['1 个请求', '2 个请求']);
  });

  it('falls back to other when the category is not given', () => {
    expect(format('{n, plural, other {# items}}', 'ru', { n: 1 })).toBe('1 items');
  });

  it('formats # inside a nested select', () => {
    const message = '{n, plural, one {{kind, select, mock {# mock} other {# item}}} other {# things}}';
    expect(format(message, 'en', { n: 1, kind: 'mock' })).toBe('1 mock');
  });
});

describe('select', () => {
  const message = '{state, select, open {Connected} closed {Disconnected} other {Connecting}}';

  it('picks the matching branch', () => {
    expect(format(message, 'en', { state: 'open' })).toBe('Connected');
  });

  it('uses other for any other value', () => {
    expect(format(message, 'en', { state: 'auth-required' })).toBe('Connecting');
  });
});

describe('dates and times', () => {
  const at = new Date(Date.UTC(2026, 11, 4, 15, 30));

  it('formats a date and a time in the short and medium styles', () => {
    const options = { timeZone: 'UTC' } as const;
    expect(format('{d, date, medium}', 'en', { d: at }, options)).toBe('Dec 4, 2026');
    // ICU puts a narrow no-break space before PM, or a plain one in older data.
    expect(format('{d, time, short}', 'en', { d: at }, options).replace(/\s/g, ' ')).toBe('3:30 PM');
    expect(format('{d, date, short}', 'ru', { d: at }, options)).toBe('04.12.2026');
  });
});

describe('pseudo-localisation', () => {
  it('accents and pads the text and keeps the arguments readable', () => {
    const out = format('{count, plural, one {# file} other {# files}} on {host}', 'en', { count: 2, host: 'example' }, {
      pseudo: true,
    });
    expect(out.startsWith('[')).toBe(true);
    expect(out.endsWith(']')).toBe(true);
    expect(out).toContain('2');
    expect(out).toContain('example');
    expect(out).not.toMatch(/files|on/);
  });
});
