// Import into the server: a format, a source (pasted text, a URL for OpenAPI, or a file), the importers' options, then
// what the server made of it: how many expectations, skipped recorded lines, lint warnings, the importers' warnings and
// OpenAPI's load problems, or the server's error. Mocks shows it as a tab; Get Started and the live view open it as a
// dialog.
import { createMemo, createResource, createSignal, For, lazy, Show } from 'solid-js';
import { loadMessages, t } from '../../i18n/index.ts';
import { Dialog } from '../../kit/Dialog.tsx';
import { toast } from '../../kit/toast.ts';
import type { Messages } from '../../lib/i18n/catalogue.ts';
import { type Format, FORMATS, groupProblems, importCall, type ImportResult, isBinary, MAX_PROBLEMS, namedExamples, operationChoices, readImportAnswer, takesImporterOptions, takesUrl, withoutOperationId } from '../../lib/importing.ts';
import { call } from '../../shell/api.ts';

await loadMessages(import.meta.glob<Messages>('./i18n/*.json', { import: 'default' }));

const LintDialog = lazy(() => import('../lint/index.tsx'));

type Source = 'paste' | 'url' | 'file';

export function ImportForm(props: { base: string; format?: Format; onEdit?: (id: string) => void; onDone?: (result: ImportResult) => void }) {
  const [format, setFormat] = createSignal<Format>(props.format ?? 'openapi');
  const [source, setSource] = createSignal<Source>(isBinary(props.format ?? 'openapi') ? 'file' : 'paste');
  const [text, setText] = createSignal('');
  const [file, setFile] = createSignal<File | undefined>();
  const [graphqlPath, setGraphqlPath] = createSignal('');
  const [consolidate, setConsolidate] = createSignal(false);
  const [parameterize, setParameterize] = createSignal(false);
  const [redact, setRedact] = createSignal(false);
  const [busy, setBusy] = createSignal(false);
  const [result, setResult] = createSignal<ImportResult | undefined>();
  const [lint, setLint] = createSignal(false);
  const [picked, setPicked] = createSignal<Record<string, string>>({});
  // OpenAPI: the examples a spec names, from the pasted text or the chosen file, when it is JSON
  const [fileText] = createResource(
    () => (format() === 'openapi' && source() === 'file' ? file() : undefined),
    (f) => f.text(),
  );
  const specText = () => (format() !== 'openapi' ? '' : source() === 'paste' ? text() : source() === 'file' ? (fileText() ?? '') : '');
  const offered = createMemo(() => (specText().length > 2_000_000 ? [] : namedExamples(specText())));
  const choices = () => operationChoices(specText(), picked());

  const chooseFormat = (next: Format) => {
    setFormat(next);
    setResult(undefined);
    if (isBinary(next)) setSource('file');
    else if (source() === 'url' && !takesUrl(next)) setSource('paste');
    else if (source() === 'file' && !isBinary(next) && file() === undefined) setSource('paste');
  };
  /** Why Import is disabled, or undefined when it is not. */
  const blocked = (): string | undefined => {
    if (busy()) return t('import.busy');
    if (source() === 'file') return file() === undefined ? t('import.needFile') : undefined;
    return text().trim() === '' ? (source() === 'url' ? t('import.needUrl') : t('import.needText')) : undefined;
  };

  const run = async (fromDisk = false) => {
    setBusy(true);
    setResult(undefined);
    try {
      const content: string | ArrayBuffer = fromDisk ? '' : source() === 'file' ? await file()!.arrayBuffer() : text();
      const request = importCall(format(), content, {
        url: source() === 'url',
        graphqlPath: graphqlPath(),
        consolidate: consolidate(),
        parameterize: parameterize(),
        redact: redact(),
        fromDisk,
        operations: format() === 'openapi' && source() !== 'url' ? choices() : {},
      });
      const headers: Record<string, string> = {};
      if (request.contentType !== undefined) headers['content-type'] = request.contentType;
      const answer = await call(props.base, request.path, { method: 'PUT', headers, body: request.body ?? null });
      const read = answer.status === 0 ? { ...readImportAnswer(format(), 0, '', () => null), error: t('import.unreachable') } : readImportAnswer(format(), answer.status, answer.text, (name) => answer.headers.get(name));
      setResult(read);
      if (read.ok) {
        toast(t('import.done'), 'success');
        // the text stays when OpenAPI made nothing of it and said why, so it can be fixed in place
        if (read.problems.length === 0 || read.count > 0) setText('');
        props.onDone?.(read);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      class="import-form"
      onSubmit={(event) => {
        event.preventDefault();
        if (blocked() === undefined) void run();
      }}
    >
      <div class="filter-row">
        <label class="field">
          <span>{t('import.format')}</span>
          <select value={format()} onChange={(e) => chooseFormat(e.currentTarget.value as Format)}>
            <For each={FORMATS}>{(f) => <option value={f}>{t(`import.format.${f}`)}</option>}</For>
          </select>
        </label>
        <Show when={!isBinary(format())}>
          <fieldset class="field-inline">
            <legend>{t('import.source')}</legend>
            <label class="field-inline">
              <input type="radio" name="import-source" checked={source() === 'paste'} onChange={() => setSource('paste')} />
              <span>{t('import.source.paste')}</span>
            </label>
            <Show when={takesUrl(format())}>
              <label class="field-inline">
                <input type="radio" name="import-source" checked={source() === 'url'} onChange={() => setSource('url')} />
                <span>{t('import.source.url')}</span>
              </label>
            </Show>
            <label class="field-inline">
              <input type="radio" name="import-source" checked={source() === 'file'} onChange={() => setSource('file')} />
              <span>{t('import.source.file')}</span>
            </label>
          </fieldset>
        </Show>
      </div>
      <p class="muted">{t(`import.hint.${format()}`)}</p>
      <Show when={source() === 'paste'}>
        <label class="field">
          <span>{t('import.text')}</span>
          <textarea rows="10" spellcheck={false} value={text()} onInput={(e) => setText(e.currentTarget.value)} />
        </label>
      </Show>
      <Show when={source() === 'url'}>
        <label class="field">
          <span>{t('import.url')}</span>
          <input type="url" value={text()} placeholder={t('import.urlPlaceholder')} onInput={(e) => setText(e.currentTarget.value)} />
        </label>
      </Show>
      <Show when={source() === 'file'}>
        <label class="field">
          <span>{t('import.file')}</span>
          <input type="file" onChange={(e) => setFile(e.currentTarget.files?.[0])} />
        </label>
      </Show>
      <Show when={offered().length > 0}>
        <fieldset class="mock-section">
          <legend>{t('import.examples')}</legend>
          <p class="muted">{t('import.examples.hint')}</p>
          <For each={offered()}>
            {(o) => (
              <label class="field">
                <span>
                  <code>
                    {o.method} {o.path}
                  </code>{' '}
                  <span class="muted">{o.operationId}</span>
                </span>
                <select value={picked()[o.operationId] ?? ''} onChange={(e) => setPicked((p) => ({ ...p, [o.operationId]: e.currentTarget.value }))}>
                  <option value="">{t('import.examples.default')}</option>
                  <For each={o.examples}>{(x) => <option value={x.name}>{t('import.examples.option', { name: x.name, status: x.status })}</option>}</For>
                </select>
              </label>
            )}
          </For>
          <Show when={Object.keys(choices()).length > 0 && withoutOperationId(specText()) > 0}>
            <p class="muted">{t('import.examples.noId', { count: withoutOperationId(specText()) })}</p>
          </Show>
        </fieldset>
      </Show>
      <Show when={format() === 'graphql'}>
        <label class="field">
          <span>{t('import.graphqlPath')}</span>
          <input value={graphqlPath()} placeholder={t('import.graphqlPathPlaceholder')} onInput={(e) => setGraphqlPath(e.currentTarget.value)} />
        </label>
      </Show>
      <Show when={takesImporterOptions(format())}>
        <div class="field-inline">
          <label class="field-inline">
            <input type="checkbox" checked={consolidate()} onChange={(e) => setConsolidate(e.currentTarget.checked)} />
            <span>{t('import.consolidate')}</span>
          </label>
          <label class="field-inline">
            <input type="checkbox" checked={parameterize()} onChange={(e) => setParameterize(e.currentTarget.checked)} />
            <span>{t('import.parameterize')}</span>
          </label>
          <label class="field-inline">
            <input type="checkbox" checked={redact()} onChange={(e) => setRedact(e.currentTarget.checked)} />
            <span>{t('import.redact')}</span>
          </label>
        </div>
      </Show>
      <div class="detail-actions">
        <button type="submit" class="button button-primary" disabled={blocked() !== undefined} title={blocked()}>
          {t('import.run')}
        </button>
        <Show when={format() === 'recording'}>
          <button type="button" class="button" disabled={busy()} onClick={() => void run(true)}>
            {t('import.fromDisk')}
          </button>
        </Show>
      </div>
      <Show when={result()}>
        {(r) => (
          <div class={`banner ${r().ok ? '' : 'banner-bad'}`} role={r().ok ? 'status' : 'alert'}>
            <Show
              when={r().ok}
              fallback={
                <>
                  <p>{t('import.failed')}</p>
                  <details>
                    <summary>{t('import.details')}</summary>
                    <pre>{r().error}</pre>
                  </details>
                </>
              }
            >
              <p>
                {format() === 'asyncapi' && r().spec !== undefined
                  ? t('import.loadedAsyncApi', { title: r().spec!.title, channels: r().spec!.channels })
                  : format() === 'grpc'
                    ? t('import.loadedDescriptors')
                    : format() === 'recording'
                      ? t('import.loadedRecording', { count: r().count })
                      : t('import.created', { count: r().count })}{' '}
                <Show when={r().lintWarnings > 0}>
                  <button type="button" class="chip chip-button severity-warning" onClick={() => setLint(true)}>
                    {t('import.lintWarnings', { count: r().lintWarnings })}
                  </button>
                </Show>
              </p>
              <Show when={r().skipped > 0}>
                <p>{t('import.skipped', { count: r().skipped })}</p>
              </Show>
              <Show when={r().warnings.length > 0}>
                <p>{t('import.warnings', { count: r().warnings.length })}</p>
                <ul>
                  <For each={r().warnings}>
                    {(w) => (
                      <li>
                        <code>{w.construct}</code> {w.item} <span class="muted">{w.detail}</span>
                      </li>
                    )}
                  </For>
                </ul>
              </Show>
            </Show>
            <Show when={r().problems.length > 0}>
              <p>
                <strong>{t('import.problems', { count: r().problems.length })}</strong>
                <Show when={r().problems.length > MAX_PROBLEMS}> {t('import.problemsShown', { shown: MAX_PROBLEMS })}</Show>
              </p>
              <For each={groupProblems(r().problems)}>
                {(group) => (
                  <details open>
                    <summary>
                      {group.label} ({group.problems.length})
                    </summary>
                    <ul>
                      <For each={group.problems}>
                        {(p) => (
                          <li>
                            <code>{p.location}</code> {p.description}
                            <Show when={p.hint}>
                              <span class="muted"> {t('import.hint', { hint: p.hint ?? '' })}</span>
                            </Show>
                          </li>
                        )}
                      </For>
                    </ul>
                  </details>
                )}
              </For>
            </Show>
          </div>
        )}
      </Show>
      <Show when={lint()}>
        <LintDialog
          base={props.base}
          onClose={() => setLint(false)}
          {...(props.onEdit === undefined
            ? {}
            : {
                onEdit: (id: string) => {
                  setLint(false);
                  props.onEdit?.(id);
                },
              })}
        />
      </Show>
    </form>
  );
}

export default function ImportDialog(props: { base: string; format?: Format; onClose: () => void }) {
  return (
    <Dialog open size="wide" title={t('import.title')} onClose={props.onClose}>
      <ImportForm base={props.base} {...(props.format === undefined ? {} : { format: props.format })} />
    </Dialog>
  );
}
