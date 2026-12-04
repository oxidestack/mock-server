// Which language the dashboard speaks: English, Russian, Chinese (Simplified) or Spanish, and in development builds
// the `en-XA` pseudo-locale.

export const LANGUAGES = ['en', 'ru', 'zh', 'es'] as const;
export type Language = (typeof LANGUAGES)[number];
export type DisplayLanguage = Language | 'en-XA';

/** Where the choice is kept in the browser. */
export const STORAGE_KEY = 'mockserver-language';

/** Each language in its own name, for the picker. */
export const NATIVE_NAMES: Readonly<Record<Language, string>> = {
  en: 'English',
  ru: 'Русский',
  zh: '中文',
  es: 'Español',
};

/**
 * One of the four from a language tag, by its primary subtag (`ru-RU` is `ru`); `en-XA` only when the pseudo-locale is
 * allowed, and English otherwise. Anything else is undefined.
 */
export function readLanguage(value: string | null | undefined, allow: { pseudo?: boolean } = {}): DisplayLanguage | undefined {
  if (value === null || value === undefined || !/^[a-zA-Z]{2,3}(-[a-zA-Z0-9]{1,8})*$/.test(value)) return undefined;
  if (value.toLowerCase() === 'en-xa') return allow.pseudo ? 'en-XA' : 'en';
  const primary = value.split('-', 1)[0]!.toLowerCase();
  return (LANGUAGES as readonly string[]).includes(primary) ? (primary as Language) : undefined;
}

export interface LanguageSources {
  /** `?lang=` in the page URL */
  query: string | null;
  /** the stored choice */
  stored: string | null;
  /** `navigator.languages` */
  browser: readonly string[];
}

/** The page URL's `?lang=`, else the stored choice, else the first browser language of the four, else English. */
export function chooseLanguage(sources: LanguageSources, allow: { pseudo?: boolean } = {}): DisplayLanguage {
  return (
    readLanguage(sources.query, allow) ??
    readLanguage(sources.stored, allow) ??
    sources.browser.map((tag) => readLanguage(tag)).find((language) => language !== undefined) ??
    'en'
  );
}

/** The BCP 47 tag for `<html lang>` and Intl. */
export function htmlLang(language: DisplayLanguage): string {
  return language === 'zh' ? 'zh-CN' : language;
}
