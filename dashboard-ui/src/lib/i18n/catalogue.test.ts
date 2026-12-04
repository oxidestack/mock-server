import { describe, expect, it } from 'vitest';
import { translate } from './catalogue.ts';

const english = { 'shell.language': 'Language', 'shell.rows': '{n, plural, one {# row} other {# rows}}' };
const russian = { 'shell.language': 'Язык' };

describe('translate', () => {
  it('formats the message of the current language', () => {
    const missing: string[] = [];
    const text = translate('shell.language', {}, { messages: russian, english, locale: 'ru', onMissing: (k) => missing.push(k) });
    expect(text).toBe('Язык');
    expect(missing).toEqual([]);
  });

  it('falls back to English for a message the language lacks, and reports it', () => {
    const missing: string[] = [];
    const text = translate('shell.rows', { n: 2 }, { messages: russian, english, locale: 'ru', onMissing: (k) => missing.push(k) });
    expect(text).toBe('2 rows');
    expect(missing).toEqual(['shell.rows']);
  });

  it('shows the key of a message no catalogue has, and reports it', () => {
    const missing: string[] = [];
    const text = translate('shell.nothing', {}, { messages: russian, english, locale: 'ru', onMissing: (k) => missing.push(k) });
    expect(text).toBe('shell.nothing');
    expect(missing).toEqual(['shell.nothing']);
  });

  it('renders the pseudo-locale from English', () => {
    const text = translate('shell.language', {}, { messages: english, english, locale: 'en-XA', pseudo: true });
    expect(text).toMatch(/^\[Ļáñĝúáĝé·+\]$/);
  });
});
