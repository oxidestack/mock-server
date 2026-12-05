// Diff two requests: two requests as JSON, headers to leave out, and what the server finds different (field, kind,
// expected and actual values) or that they are the same.
import { createSignal, For, Show } from 'solid-js';
import { loadMessages, t } from '../../i18n/index.ts';
import { Dialog } from '../../kit/Dialog.tsx';
import type { Messages } from '../../lib/i18n/catalogue.ts';
import { type Difference, withoutIgnored } from '../../lib/requestDiff.ts';
import { call, json } from '../../shell/api.ts';
import type { ToolProps } from '../../shell/ToolsMenu.tsx';

await loadMessages(import.meta.glob<Messages>('./i18n/*.json', { import: 'default' }));

const SAMPLE = '{\n  "method": "GET",\n  "path": "/orders"\n}';

export default function DiffDialog(props: ToolProps) {
  const [expected, setExpected] = createSignal(SAMPLE);
  const [actual, setActual] = createSignal(SAMPLE);
  const [ignored, setIgnored] = createSignal('');
  const [result, setResult] = createSignal<Difference[] | undefined>();
  const [error, setError] = createSignal<string | undefined>();

  const run = async () => {
    setError(undefined);
    let body: unknown;
    try {
      body = { expected: JSON.parse(expected()) as unknown, actual: JSON.parse(actual()) as unknown };
    } catch {
      setError(t('diff.badJson'));
      return;
    }
    const answer = await call(props.base, 'diff', { method: 'PUT', body: JSON.stringify(body) });
    const value = json<{ diffs?: Difference[]; error?: string }>(answer);
    if (answer.status !== 200 || !Array.isArray(value?.diffs)) {
      setError(value?.error ?? (answer.text.trim() || t('diff.failed')));
      return;
    }
    setResult(withoutIgnored(value.diffs, ignored()));
  };

  return (
    <Dialog open title={t('diff.title')} size="wide" onClose={props.onClose}>
      <form
        class="mock-form"
        onSubmit={(e) => {
          e.preventDefault();
          void run();
        }}
      >
        <div class="filter-row">
          <label class="field field-grow">
            <span>{t('diff.expected')}</span>
            <textarea rows={8} spellcheck={false} value={expected()} onInput={(e) => setExpected(e.currentTarget.value)} />
          </label>
          <label class="field field-grow">
            <span>{t('diff.actual')}</span>
            <textarea rows={8} spellcheck={false} value={actual()} onInput={(e) => setActual(e.currentTarget.value)} />
          </label>
        </div>
        <label class="field">
          <span>{t('diff.ignore')}</span>
          <input spellcheck={false} value={ignored()} placeholder={t('diff.ignorePlaceholder')} onInput={(e) => setIgnored(e.currentTarget.value)} />
        </label>
        <button type="submit" class="button button-primary">
          {t('diff.run')}
        </button>
        <Show when={error()}>
          {(e) => (
            <p class="field-error" role="alert">
              {e()}
            </p>
          )}
        </Show>
        <Show when={result()}>
          {(diffs) => (
            <Show when={diffs().length > 0} fallback={<p role="status">{t('diff.same')}</p>}>
              <table class="table" aria-label={t('diff.result')}>
                <thead>
                  <tr>
                    <th>{t('diff.col.field')}</th>
                    <th>{t('diff.col.kind')}</th>
                    <th>{t('diff.col.expected')}</th>
                    <th>{t('diff.col.actual')}</th>
                  </tr>
                </thead>
                <tbody>
                  <For each={diffs()}>
                    {(d) => (
                      <tr>
                        <td>
                          <code>{d.field}</code>
                        </td>
                        <td>{t(`diff.kind.${d.diffType === 'ADDED' || d.diffType === 'REMOVED' ? d.diffType : 'CHANGED'}`)}</td>
                        <td class="diff-removed">{d.expectedValue ?? '–'}</td>
                        <td class="diff-added">{d.actualValue ?? '–'}</td>
                      </tr>
                    )}
                  </For>
                </tbody>
              </table>
            </Show>
          )}
        </Show>
      </form>
    </Dialog>
  );
}
