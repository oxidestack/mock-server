// The template actions' editor: the engine, the template, a palette of snippets to insert at the cursor, and a test
// that renders the template on the server against a sample request (one of the recorded ones, or one written here)
// without registering anything.
import { createSignal, For, onMount, Show } from 'solid-js';
import { t } from '../../i18n/index.ts';
import { Dialog } from '../../kit/Dialog.tsx';
import { TEMPLATE_TYPES, type TemplateType } from '../../lib/mockExtras.ts';
import { SNIPPETS, type TestReport, insertAt, sampleRequests, testBody } from '../../lib/templates.ts';
import { call, json } from '../../shell/api.ts';

const ENGINE_NAMES: Readonly<Record<TemplateType, string>> = { VELOCITY: 'Velocity', MUSTACHE: 'Mustache', JAVASCRIPT: 'JavaScript' };

export function TemplateEditor(props: {
  forward: boolean;
  templateType: TemplateType;
  template: string;
  set: (patch: { templateType?: TemplateType; template?: string }) => void;
  base: string;
}) {
  let area: HTMLTextAreaElement | undefined;
  const [testing, setTesting] = createSignal(false);
  const insert = (snippet: string) => {
    const at = area?.selectionStart ?? props.template.length;
    const { text, cursor } = insertAt(props.template, at, area?.selectionEnd ?? at, snippet);
    props.set({ template: text });
    queueMicrotask(() => {
      area?.focus();
      area?.setSelectionRange(cursor, cursor);
    });
  };
  return (
    <div class="template-editor">
      <div class="filter-row">
        <label class="field">
          <span>{t('mocks.template.engine')}</span>
          <select value={props.templateType} onChange={(e) => props.set({ templateType: e.currentTarget.value as TemplateType })}>
            <For each={TEMPLATE_TYPES}>{(type) => <option value={type}>{ENGINE_NAMES[type]}</option>}</For>
          </select>
        </label>
        <button type="button" class="button" disabled={props.template.trim() === ''} onClick={() => setTesting(true)}>
          {t('mocks.template.test')}
        </button>
      </div>
      <Show when={props.templateType === 'JAVASCRIPT'}>
        <p class="muted">{t('mocks.template.javascript')}</p>
      </Show>
      <div class="snippets" role="group" aria-label={t('mocks.template.snippets')}>
        <span class="muted">{t('mocks.template.snippets')}</span>
        <For each={SNIPPETS[props.templateType].filter((s) => s.forward === undefined || s.forward === props.forward)}>
          {(snippet) => (
            <button type="button" class="chip chip-button" title={snippet.text} onClick={() => insert(snippet.text)}>
              {t(`mocks.template.snippet.${snippet.id}`)}
            </button>
          )}
        </For>
      </div>
      <label class="field">
        <span>{props.forward ? t('mocks.template.forwardText') : t('mocks.template.responseText')}</span>
        <textarea ref={area} rows="8" class="code" spellcheck={false} value={props.template} onInput={(e) => props.set({ template: e.currentTarget.value })} />
      </label>
      <Show when={testing()}>
        <TemplateTest base={props.base} forward={props.forward} templateType={props.templateType} template={props.template} onClose={() => setTesting(false)} />
      </Show>
    </div>
  );
}

function TemplateTest(props: { base: string; forward: boolean; templateType: TemplateType; template: string; onClose: () => void }) {
  const [samples, setSamples] = createSignal<Record<string, unknown>[]>([]);
  const [request, setRequest] = createSignal('{\n  "method": "GET",\n  "path": "/"\n}');
  const [report, setReport] = createSignal<TestReport | undefined>();
  const [failure, setFailure] = createSignal<string | undefined>();
  const [busy, setBusy] = createSignal(false);
  onMount(async () => {
    const answer = await call(props.base, 'retrieve?type=REQUESTS&format=json', { method: 'PUT' });
    setSamples(sampleRequests(json(answer)));
  });
  const run = async () => {
    setBusy(true);
    setFailure(undefined);
    setReport(undefined);
    const body = testBody(props.templateType, props.template, props.forward, request());
    if (body === undefined) {
      setBusy(false);
      setFailure(t('mocks.template.sampleJson'));
      return;
    }
    const answer = await call(props.base, 'template/test', { method: 'PUT', body: JSON.stringify(body), signal: AbortSignal.timeout(15_000) });
    setBusy(false);
    const parsed = json<TestReport>(answer);
    if (answer.status === 0) setFailure(t('mocks.template.unreachable'));
    else if (parsed === undefined || (answer.status !== 200 && parsed.valid === undefined)) setFailure(parsed?.error?.message ?? (typeof parsed?.error === 'string' ? parsed.error : answer.text || `HTTP ${answer.status}`));
    else setReport(parsed);
  };
  return (
    <Dialog open onClose={props.onClose} title={t('mocks.template.testTitle')} size="wide">
      <div class="mock-form">
        <Show when={samples().length > 0}>
          <label class="field">
            <span>{t('mocks.template.sample')}</span>
            <select onChange={(e) => e.currentTarget.value !== '' && setRequest(JSON.stringify(samples()[Number(e.currentTarget.value)], null, 2))}>
              <option value="">{t('mocks.template.sampleWritten')}</option>
              <For each={samples()}>{(sample, i) => <option value={i()}>{`${String(sample.method ?? '')} ${String(sample.path ?? '')}`}</option>}</For>
            </select>
          </label>
        </Show>
        <label class="field">
          <span>{t('mocks.template.request')}</span>
          <textarea rows="6" class="code" spellcheck={false} value={request()} onInput={(e) => setRequest(e.currentTarget.value)} />
        </label>
        <div class="detail-actions">
          <button type="button" class="button button-primary" disabled={busy()} onClick={() => void run()}>
            {busy() ? t('mocks.template.running') : t('mocks.template.run')}
          </button>
        </div>
        <Show when={failure()}>{(text) => <p class="field-error" role="alert">{text()}</p>}</Show>
        <Show when={report()}>
          {(r) => (
            <section class="template-report" aria-label={t('mocks.template.result')}>
              <p role="status" class={r().valid ? 'severity-ok' : 'severity-error'}>
                {r().timedOut ? t('mocks.template.timedOut') : r().valid ? t('mocks.template.valid', { ms: r().durationMillis ?? 0 }) : t('mocks.template.invalid')}
              </p>
              <Show when={r().error}>
                {(error) => (
                  <div class="banner banner-bad">
                    <p>{error().message}</p>
                    <Show when={error().line !== undefined}>
                      <p class="muted">{t('mocks.template.position', { line: error().line ?? 0, column: error().column ?? 0 })}</p>
                    </Show>
                    <Show when={error().validationErrors}>{(errors) => <pre>{errors()}</pre>}</Show>
                  </div>
                )}
              </Show>
              <Show when={(r().warnings ?? []).length > 0}>
                <h3 class="section-title">{t('mocks.template.warnings')}</h3>
                <ul>
                  <For each={r().warnings}>
                    {(w) => <li>{w.line === undefined ? w.message : t('mocks.template.warningAt', { message: w.message, line: w.line, column: w.column ?? 0 })}</li>}
                  </For>
                </ul>
              </Show>
              <Show when={r().renderedResponse ?? r().renderedRequest ?? r().renderedOutput}>
                {(out) => <pre class="part-json">{typeof out() === 'string' ? (out() as string) : JSON.stringify(out(), null, 2)}</pre>}
              </Show>
            </section>
          )}
        </Show>
      </div>
    </Dialog>
  );
}
