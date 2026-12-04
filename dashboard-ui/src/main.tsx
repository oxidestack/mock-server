import { render } from 'solid-js/web';
import { App } from './App.tsx';
import { startLanguage } from './i18n/index.ts';
import './styles.css';

// The first render waits for the language's messages, so the page never shows English first.
await startLanguage();
const root = document.getElementById('app');
if (root !== null) render(() => <App />, root);
