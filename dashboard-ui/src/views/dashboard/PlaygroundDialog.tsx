// The matcher playground over one expectation from the live view: its text is Mocks', loaded here with it.
import { loadMessages } from '../../i18n/index.ts';
import type { Messages } from '../../lib/i18n/catalogue.ts';
import { Playground } from '../composer/MatcherTools.tsx';

await loadMessages(import.meta.glob<Messages>('../composer/i18n/*.json', { import: 'default' }));

export default function PlaygroundDialog(props: { draft: Record<string, unknown>; onClose: () => void }) {
  return <Playground draft={props.draft} onClose={props.onClose} />;
}
