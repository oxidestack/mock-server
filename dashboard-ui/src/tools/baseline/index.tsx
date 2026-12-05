// Compare against a baseline: a set of expectations (the server's mocks, or ones exported earlier) against the
// requests the server has received, or against a second set; the interactions added, removed and changed.
import { createSignal, For, Show } from 'solid-js';
import { loadMessages, t } from '../../i18n/index.ts';
import { Dialog } from '../../kit/Dialog.tsx';
import type { Messages } from '../../lib/i18n/catalogue.ts';
import { call, json } from '../../shell/api.ts';
import type { ToolProps } from '../../shell/ToolsMenu.tsx';

await loadMessages(import.meta.glob<Messages>('./i18n/*.json', { import: 'default' }));

interface Report {
  added: { key: string }[];
  removed: { key: string }[];
  changed: { key: string; [k: string]: unknown }[];
  hasDrift: boolean;
}

const keys = (v: unknown): { key: string }[] => (Array.isArray(v) ? v.filter((x): x is { key: string } => typeof x === 'object' && x !== null && typeof (x as { key?: unknown }).key === 'string') : []);

export default function BaselineDialog(props: ToolProps) {
  const [baseline, setBaseline] = createSignal('');
  const [current, setCurrent] = createSignal('');
  const [report, setReport] = createSignal<Report | undefined>();
  const [error, setError] = createSignal<string | undefined>();

  const fromServer = async () => {
    const answer = await call(props.base, 'retrieve?type=active_expectations&format=json', { method: 'PUT' });
    if (answer.status === 200) setBaseline(JSON.stringify(json(answer) ?? [], null, 2));
  };
  const run = async () => {
    setError(undefined);
    const body: Record<string, unknown> = {};
    try {
      body.baseline = JSON.parse(baseline()) as unknown;
      if (current().trim() !== '') body.current = JSON.parse(current()) as unknown;
    } catch {
      setError(t('base.badJson'));
      return;
    }
    const answer = await call(props.base, 'baseline/compare', { method: 'PUT', body: JSON.stringify(body) });
    const value = json<Record<string, unknown>>(answer);
    if (answer.status !== 200 || value === undefined || typeof value.hasDrift !== 'boolean') {
      setError((typeof value?.error === 'string' ? value.error : answer.text.trim()) || t('base.failed'));
      return;
    }
    setReport({ added: keys(value.added), removed: keys(value.removed), changed: keys(value.changed), hasDrift: value.hasDrift });
  };

  const Group = (p: { kind: 'added' | 'removed' | 'changed'; items: { key: string }[] }) => (
    <section aria-label={t(`base.${p.kind}`, { count: p.items.length })}>
      <h3 class="section-title">{t(`base.${p.kind}`, { count: p.items.length })}</h3>
      <ul>
        <For each={p.items}>
          {(i) => (
            <li class={p.kind === 'added' ? 'diff-added' : p.kind === 'removed' ? 'diff-removed' : ''}>
              <code>{i.key}</code>
            </li>
          )}
        </For>
      </ul>
    </section>
  );

  return (
    <Dialog open title={t('base.title')} size="wide" onClose={props.onClose}>
      <form
        class="mock-form"
        onSubmit={(e) => {
          e.preventDefault();
          void run();
        }}
      >
        <p class="muted">{t('base.about')}</p>
        <label class="field">
          <span>{t('base.baseline')}</span>
          <textarea rows={8} spellcheck={false} value={baseline()} onInput={(e) => setBaseline(e.currentTarget.value)} />
        </label>
        <button type="button" class="button" onClick={() => void fromServer()}>
          {t('base.fromServer')}
        </button>
        <label class="field">
          <span>{t('base.current')}</span>
          <textarea rows={5} spellcheck={false} value={current()} placeholder={t('base.currentPlaceholder')} onInput={(e) => setCurrent(e.currentTarget.value)} />
        </label>
        <button type="submit" class="button button-primary" disabled={baseline().trim() === ''}>
          {t('base.run')}
        </button>
        <Show when={error()}>
          {(e) => (
            <p class="field-error" role="alert">
              {e()}
            </p>
          )}
        </Show>
        <Show when={report()}>
          {(r) => (
            <Show when={r().hasDrift} fallback={<p role="status">{t('base.same')}</p>}>
              <Group kind="added" items={r().added} />
              <Group kind="removed" items={r().removed} />
              <Group kind="changed" items={r().changed} />
            </Show>
          )}
        </Show>
      </form>
    </Dialog>
  );
}
