// Review before saving: what changes against the mock as the server has it (a line diff of the JSON), and the mock as
// code to paste: JSON, a curl call that creates it, Java over the client API, or a program in Node.js, Python, Go, C#,
// Ruby or Rust that sends it to the server.
import { createMemo, createSignal, For, Show } from 'solid-js';
import { t } from '../../i18n/index.ts';
import { toast } from '../../kit/toast.ts';
import { asCurl, asJava, asJson, asProgram, REST_LANGUAGES, type RestLanguage } from '../../lib/codegen.ts';
import { lineDiff } from '../../lib/mockForm.ts';
import { activeTarget } from '../../shell/target.ts';

type Tab = 'diff' | 'json' | 'curl' | 'java' | RestLanguage;

const CODE_TABS: Tab[] = ['json', 'curl', 'java', ...REST_LANGUAGES];

export function Review(props: { draft: Record<string, unknown>; original: Record<string, unknown> | undefined; editing: boolean; base: string }) {
  const [tab, setTab] = createSignal<Tab>(props.editing ? 'diff' : 'json');
  const tabs = (): Tab[] => (props.editing ? ['diff', ...CODE_TABS] : CODE_TABS);
  const shown = () => (tabs().includes(tab()) ? tab() : tabs()[0]!);
  const diff = createMemo(() => (props.original === undefined ? [] : lineDiff(asJson(props.original), asJson(props.draft))));
  const code = () => {
    const target = activeTarget();
    const origin = new URL(props.base, location.href).href.replace(/\/$/, '');
    const tab = shown();
    if (tab === 'curl') return asCurl(props.draft, origin);
    if (tab === 'java') return asJava(props.draft, target.host, target.port);
    if ((REST_LANGUAGES as readonly string[]).includes(tab)) return asProgram(tab as RestLanguage, props.draft, origin);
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
