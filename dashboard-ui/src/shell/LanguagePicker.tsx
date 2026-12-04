import { For } from 'solid-js';
import { language, setLanguage, t } from '../i18n/index.ts';
import { LANGUAGES, NATIVE_NAMES, readLanguage } from '../lib/i18n/language.ts';

/** The language picker: each language in its own name; the choice applies at once and is kept. */
export function LanguagePicker() {
  return (
    <select
      class="language-picker"
      aria-label={t('shell.language.label')}
      value={language() === 'en-XA' ? 'en' : language()}
      onChange={(event) => {
        const next = readLanguage(event.currentTarget.value);
        if (next !== undefined) void setLanguage(next);
      }}
    >
      <For each={LANGUAGES}>{(code) => <option value={code} lang={code === 'zh' ? 'zh-CN' : code}>{NATIVE_NAMES[code]}</option>}</For>
    </select>
  );
}
