import { type Args, format } from './format.ts';

export type Messages = Readonly<Record<string, string>>;

export interface Catalogue {
  /** The current language's messages. */
  messages: Messages;
  /** English, the source, which every other language falls back to. */
  english: Messages;
  /** The BCP 47 tag numbers, dates and plurals follow. */
  locale: string;
  pseudo?: boolean;
  /** Told of every key the current language lacks (and of every key no catalogue has). */
  onMissing?: (key: string) => void;
}

/** The text of `key` in the catalogue's language, else in English, else the key itself. */
export function translate(key: string, args: Args, catalogue: Catalogue): string {
  const message = catalogue.messages[key];
  if (message !== undefined) {
    return format(message, catalogue.locale, args, catalogue.pseudo ? { pseudo: true } : {});
  }
  catalogue.onMissing?.(key);
  const fallback = catalogue.english[key];
  return fallback === undefined ? key : format(fallback, catalogue.locale, args);
}
