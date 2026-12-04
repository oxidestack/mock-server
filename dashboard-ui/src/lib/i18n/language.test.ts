import { describe, expect, it } from 'vitest';
import { chooseLanguage, htmlLang, readLanguage } from './language.ts';

describe('reading a language', () => {
  it('takes each of the four by its primary subtag, in any case', () => {
    expect(['en', 'ru-RU', 'ZH-cn', 'zh-Hans-CN', 'es-419'].map((value) => readLanguage(value))).toEqual([
      'en',
      'ru',
      'zh',
      'zh',
      'es',
    ]);
  });

  it('refuses any other language and anything that is not a tag', () => {
    expect([undefined, '', 'de', 'fr-FR', 'english', 'r', '../ru'].map((value) => readLanguage(value))).toEqual(
      Array(7).fill(undefined),
    );
  });

  it('takes the pseudo-locale only where it is allowed', () => {
    expect(readLanguage('en-XA')).toBe('en');
    expect(readLanguage('en-XA', { pseudo: true })).toBe('en-XA');
  });
});

describe('choosing the language', () => {
  it('takes the page URL first', () => {
    expect(chooseLanguage({ query: 'es', stored: 'ru', browser: ['zh-CN'] })).toBe('es');
  });

  it('then the stored choice', () => {
    expect(chooseLanguage({ query: 'de', stored: 'ru', browser: ['zh-CN'] })).toBe('ru');
  });

  it('then the first browser language that is one of the four', () => {
    expect(chooseLanguage({ query: null, stored: null, browser: ['de-DE', 'zh-CN', 'ru'] })).toBe('zh');
  });

  it('then English', () => {
    expect(chooseLanguage({ query: null, stored: 'garbage', browser: ['de', 'fr'] })).toBe('en');
    expect(chooseLanguage({ query: null, stored: null, browser: [] })).toBe('en');
  });
});

describe('the language tag of the page', () => {
  it('tags Chinese as Simplified, written in China', () => {
    expect(['en', 'ru', 'zh', 'es', 'en-XA'].map((l) => htmlLang(l as Parameters<typeof htmlLang>[0]))).toEqual([
      'en',
      'ru',
      'zh-CN',
      'es',
      'en-XA',
    ]);
  });
});
