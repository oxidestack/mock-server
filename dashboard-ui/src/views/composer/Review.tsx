// Review before saving: what changes against the mock as the server has it (a line diff of the JSON), and the mock as
// code to paste: JSON, a curl call that creates it, or Java over the client API.
import { createMemo, createSignal, For, Show } from 'solid-js';
import { t } from '../../i18n/index.ts';
import { toast } from '../../kit/toast.ts';
import { asCurl, asJava, asJson } from '../../lib/codegen.ts';
import { lineDiff } from '../../lib/mockForm.ts';
import { activeTarget } from '../../shell/target.ts';

type Tab = 'diff' | 'json' | 'curl' | 'java';

export function Review(props: { draft: Record<string, unknown>; original: Record<string, unknown> | undefined; editing: boolean; base: string }) {
  const [tab, setTab] = createSignal<Tab>(props.editing ? 'diff' : 'json');
  const tabs = (): Tab[] => (props.editing ? ['diff', 'json', 'curl', 'java'] : ['json', 'curl', 'java']);
  const shown = () => (tabs().includes(tab()) ? tab() : tabs()[0]!);
  const diff = createMemo(() => (props.original === undefined ? [] : lineDiff(asJson(props.original), asJson(props.draft))));
  const code = () => {
    const target = activeTarget();
    if (shown() === 'curl') return asCurl(props.draft, new URL(props.base, location.href).href.replace(/\/$/, ''));
    if (shown() === 'java') return asJava(props.draft, target.host, target.port);
    return asJson(props.draft);
  };
  const copy = () =>
    void navigator.clipboard.writeText(code()).then(
      () => toast(t('mocks.review.copied'), 'success'),
      () => toast(t('mocks.review.copyFailed'), 'error'),
    );
  return (
    <section class="mock-review" aria-label={t('mocks.review.title')}>
      <h2 class="section-title">{t('mocks.review.title')}</h2>
      <div class="tabs" role="tablist">
        <For each={tabs()}>
          {(name) => (
            <button type="button" role="tab" class="tab" aria-selected={shown() === name} onClick={() => setTab(name)}>
              {t(`mocks.review.tab.${name}`)}
            </button>
          )}
        </For>
        <Show when={shown() !== 'diff'}>
          <button type="button" class="button" onClick={copy}>
            {t('mocks.review.copy')}
          </button>
        </Show>
      </div>
      <Show
        when={shown() === 'diff'}
        fallback={
          <pre class="part-json" role="tabpanel">
            {code()}
          </pre>
        }
      >
        <pre class="part-json diff" role="tabpanel">
          <Show when={diff().some((line) => line.kind !== 'same')} fallback={<span class="muted">{t('mocks.review.unchanged')}</span>}>
            <For each={diff()}>{(line) => <span class={`diff-${line.kind}`}>{`${line.kind === 'added' ? '+' : line.kind === 'removed' ? '-' : ' '} ${line.text}\n`}</span>}</For>
          </Show>
        </pre>
      </Show>
    </section>
  );
}
