// A log entry's message parts: text, the "because" list, JSON as a tree with copy, and for a body the feed shortened
// either a button that loads it whole from the server or a note that the event log no longer holds the rest.
import { createSignal, For, Show } from 'solid-js';
import { t } from '../../i18n/index.ts';
import { toast } from '../../kit/toast.ts';
import { type MessagePart, truncationOf } from '../../lib/rows.ts';
import { isRecord } from '../../lib/storage.ts';
import { call, json } from '../../shell/api.ts';
import { pretty } from './copy.ts';
import { JsonTree } from './JsonTree.tsx';

function Part(props: { part: MessagePart; base: string }) {
  const [whole, setWhole] = createSignal<unknown>();
  const [loading, setLoading] = createSignal(false);
  const value = () => whole() ?? props.part.value;
  const marker = () => (whole() === undefined ? truncationOf(props.part) : undefined);
  const load = async (id: string, part: string) => {
    setLoading(true);
    const answer = await call(props.base, `logEntryBody?id=${encodeURIComponent(id)}&part=${part}`);
    setLoading(false);
    const body = json<Record<string, unknown>>(answer);
    const message = isRecord(body) ? body[part === 'request' ? 'httpRequest' : 'httpResponse'] : undefined;
    if (answer.status === 200 && message !== undefined) setWhole(message);
    else toast(t('live.body.gone'), 'error');
  };
  return (
    <>
      <Show
        when={props.part.because}
        fallback={
          <Show when={props.part.json} fallback={<p class="part-text">{pretty(value())}</p>}>
            <Show when={typeof value() === 'object' && value() !== null} fallback={<pre class="part-json">{pretty(value())}</pre>}>
              <JsonTree value={value()} />
            </Show>
          </Show>
        }
      >
        <details class="because" open>
          <summary>{t('live.because')}</summary>
          <pre>{(Array.isArray(value()) ? (value() as unknown[]) : [value()]).map(String).join('\n').trim()}</pre>
        </details>
      </Show>
      <Show when={marker()}>
        {(m) => (
          <div class="body-note" role="note">
            <Show
              when={m().loadable}
              fallback={
                <p class="muted">
                  {t('live.body.lost', { shown: m().shownLength, original: m().originalLength })}
                </p>
              }
            >
              <p class="muted">{t('live.body.cut', { shown: m().shownLength, original: m().originalLength })}</p>
              <button type="button" class="button" disabled={loading()} onClick={() => void load(m().logEntryId, m().part)}>
                {loading() ? t('shell.loading') : t('live.body.load')}
              </button>
            </Show>
          </div>
        )}
      </Show>
    </>
  );
}

export function Parts(props: { parts: readonly MessagePart[]; base: string }) {
  return <For each={props.parts}>{(part) => <Part part={part} base={props.base} />}</For>;
}
