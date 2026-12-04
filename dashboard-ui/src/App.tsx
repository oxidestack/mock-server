import { t } from './i18n/index.ts';
import { LanguagePicker } from './shell/LanguagePicker.tsx';

/** The product's name: never translated. */
const PRODUCT = 'MockServer';

/** The app shell. For now: the bar with the product name and the language picker, and a preview notice. */
export function App() {
  return (
    <>
      <header class="bar">
        <span class="product">{PRODUCT}</span>
        <span class="bar-end">
          <LanguagePicker />
        </span>
      </header>
      <main class="page">
        <h1>{t('shell.preview.title')}</h1>
        <p>{t('shell.preview.body')}</p>
      </main>
    </>
  );
}
