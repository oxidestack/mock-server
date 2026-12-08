// The matcher playground from the bar: a request matcher (typed, or taken from one of the server's mocks) tried on a
// sample request in the browser, field by field. Nothing is sent to the server but the list of mocks to pick from.
import { createMemo, createSignal, For, onMount, Show } from 'solid-js';
import { loadMessages, t } from '../../i18n/index.ts';
import { Dialog } from '../../kit/Dialog.tsx';
import type { Messages } from '../../lib/i18n/catalogue.ts';
import { draftOf } from '../../lib/matcherTools.ts';
import { isRecord } from '../../lib/storage.ts';
import { call, json } from '../../shell/api.ts';
import type { ToolProps } from '../../shell/ToolsMenu.tsx';
import { PlaygroundBody, sampleOf } from '../../views/composer/MatcherTools.tsx';

await loadMessages(import.meta.glob<Messages>('../../views/composer/i18n/*.json', { import: 'default' }));
await loadMessages(import.meta.glob<Messages>('./i18n/*.json', { import: 'default' }));

type Json = Record<string, unknown>;

const START = '{\n  "method": "GET",\n  "path": "/hello"\n}';

export default function PlaygroundDialog(props: ToolProps) {
  const [matcher, setMatcher] = createSignal(START);
  const [sample, setSample] = createSignal('{\n  "method": "GET",\n  "path": "/hello"\n}');
  const [mocks, setMocks] = createSignal<Json[]>([]);
  const draft = createMemo(() => draftOf(matcher()));
  onMount(async () => {
    const list = json<unknown>(await call(props.base, 'retrieve?type=active_expectations&format=json', { method: 'PUT' }));
    if (Array.isArray(list)) setMocks(list.filter(isRecord));
  });
  const label = (e: Json) => {
    const request = isRecord(e.httpRequest) ? e.httpRequest : {};
    const plain = (v: unknown) => (typeof v === 'string' ? v : isRecord(v) && typeof v.value === 'string' ? v.value : '');
    return `${plain(request.method) || '*'} ${plain(request.path) || '/'}`;
  };
  return (
    <Dialog open size="wide" title={t('mocks.play.title')} onClose={props.onClose}>
      <div class="mock-form">
        <label class="field">
          <span>{t('play.matcher')}</span>
          <textarea rows="6" class="code" spellcheck={false} value={matcher()} onInput={(e) => setMatcher(e.currentTarget.value)} />
        </label>
        <Show when={draft() === undefined}>
          <p class="field-error">{t('play.badMatcher')}</p>
        </Show>
        <div class="filter-row">
          <Show when={mocks().length > 0}>
            <label class="field">
              <span>{t('play.pick')}</span>
              <select
                value=""
                onChange={(e) => {
                  const mock = mocks()[Number(e.currentTarget.value)];
                  if (mock !== undefined) setMatcher(JSON.stringify(mock.httpRequest ?? {}, null, 2));
                  e.currentTarget.value = '';
                }}
              >
                <option value="">{t('play.pickNone')}</option>
                <For each={mocks()}>{(m, i) => <option value={i()}>{label(m)}</option>}</For>
              </select>
            </label>
          </Show>
          <button type="button" class="button" disabled={draft() === undefined} onClick={() => setSample(sampleOf(draft()!))}>
            {t('play.derive')}
          </button>
        </div>
        <PlaygroundBody draft={draft()} sample={sample()} onSample={setSample} />
      </div>
    </Dialog>
  );
}
