// The dashboard's text: the language signal, the shell's messages, `t()`. English is the source, built into the first
// load because every other language falls back to it; Russian, Chinese and Spanish are chunks of their own, loaded
// when chosen. Switching needs no reload: the new file loads, then every `t()` updates through the signal.
import { batch, createSignal } from 'solid-js';
import type { Args } from '../lib/i18n/format.ts';
import { type Messages, translate } from '../lib/i18n/catalogue.ts';
import {
  chooseLanguage,
  type DisplayLanguage,
  htmlLang,
  type Language,
  readLanguage,
  STORAGE_KEY,
} from '../lib/i18n/language.ts';
import english from './en.json';

const loaders = import.meta.glob<Messages>(['./ru.json', './zh.json', './es.json'], { import: 'default' });

const [language, setLanguageSignal] = createSignal<DisplayLanguage>('en');
const [messages, setMessages] = createSignal<Messages>(english);

export { language };

declare global {
  interface Window {
    /** Development builds: every message key a page asked for that its language lacks, for the browser tests. */
    __dashboardMissingMessages?: string[];
  }
}

function missing(key: string): void {
  if (!__DEV_TOOLS__) return;
  const keys = (window.__dashboardMissingMessages ??= []);
  if (!keys.includes(key)) keys.push(key);
}

/** The text of `key` in the current language. */
export function t(key: string, args: Args = {}): string {
  const current = language();
  return translate(key, args, {
    messages: messages(),
    english,
    locale: htmlLang(current),
    pseudo: current === 'en-XA',
    onMissing: missing,
  });
}

function stored(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

function store(value: DisplayLanguage): void {
  try {
    localStorage.setItem(STORAGE_KEY, value);
  } catch {
    // storage refused (a private window): the choice lasts for this page only
  }
}

/** Switches to `next`, after its messages have loaded; `remember` keeps the choice for the next visit. */
export async function setLanguage(next: DisplayLanguage, remember = true): Promise<void> {
  const loader = next === 'en' || next === 'en-XA' ? undefined : loaders[`./${next satisfies Language}.json`];
  const loaded = loader === undefined ? english : await loader();
  batch(() => {
    setMessages(loaded);
    setLanguageSignal(next);
  });
  document.documentElement.lang = htmlLang(next);
  if (remember) store(next);
}

/**
 * The language at start: `?lang=` in the page URL (kept as the choice), else the stored choice, else the browser's
 * first of the four, else English.
 */
export function startLanguage(): Promise<void> {
  const query = new URLSearchParams(location.search).get('lang');
  const allow = { pseudo: __DEV_TOOLS__ };
  const chosen = chooseLanguage({ query, stored: stored(), browser: navigator.languages }, allow);
  return setLanguage(chosen, readLanguage(query, allow) !== undefined);
}
