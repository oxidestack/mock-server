// Capture a request the server saw, and the response it gave, as a mock: choose how tightly it matches (exact,
// moderate, loose), adjust the method, path, status and body, look at the result as JSON or Java, then copy it,
// register it, or refine it in Mocks.
import { createMemo, createSignal, For, Show } from 'solid-js';
import { t } from '../../i18n/index.ts';
import { Dialog } from '../../kit/Dialog.tsx';
import { toast } from '../../kit/toast.ts';
import { bodyText, captureExpectation, type DiffLine, lineDiff, llmArguments, llmCaptureFrom, llmExpectation, llmProblem, looksLikeLlm, type Precision, PRECISIONS } from '../../lib/capture.ts';
import { asJava, asJson } from '../../lib/codegen.ts';
import { McpSession } from '../../lib/kinds.ts';
import { PROVIDERS } from '../../lib/llm.ts';
import { call, json } from '../../shell/api.ts';
import { handToMocks } from '../../shell/handoff.ts';
import { activeTarget } from '../../shell/target.ts';
import { copy } from './copy.ts';

type Json = Record<string, unknown>;

const TOOL_CALLS_EXAMPLE = '[{"name": "lookup", "arguments": {"id": 1}}]';

export function CaptureDialog(props: { base: string; request: Json; response: Json | undefined; onClose: () => void }) {
  const [precision, setPrecision] = createSignal<Precision>('moderate');
  const [method, setMethod] = createSignal(String(props.request.method ?? ''));
  const [path, setPath] = createSignal(String(props.request.path ?? ''));
  const [status, setStatus] = createSignal(String(props.response?.statusCode ?? 200));
  const original = bodyText(props.response?.body);
  const [body, setBody] = createSignal(original);
  const [code, setCode] = createSignal<'json' | 'java' | 'mcp'>('json');
  // an exchange with an LLM provider is offered as an LLM completion mock first
  const [kind, setKind] = createSignal<'http' | 'llm'>(looksLikeLlm(props.request) ? 'llm' : 'http');
  const [llm, setLlm] = createSignal(llmCaptureFrom(props.request, props.response));
  const setLlmField = (patch: Partial<ReturnType<typeof llm>>) => setLlm((f) => ({ ...f, ...patch }));
  const [busy, setBusy] = createSignal(false);
  const [failure, setFailure] = createSignal<string | undefined>();
  const session = new McpSession(async (body, id) => {
    const headers: Record<string, string> = { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' };
    if (id !== undefined) headers['Mcp-Session-Id'] = id;
    const answer = await call(props.base, 'mcp', { method: 'POST', headers, body: JSON.stringify(body) });
    return { status: answer.status, session: answer.headers.get('mcp-session-id'), json: json(answer) };
  });
  const llmIssue = () => llmProblem(llm());
  /** The exchange as recorded, before any edit: what the preview diff compares with. */
  const recorded = createMemo(() => asJson(captureExpectation(props.request, props.response, precision())));

  const httpExpectation = createMemo<Json>(() => {
    const draft = captureExpectation(props.request, props.response, precision());
    const request = draft.httpRequest as Json;
    const response = draft.httpResponse as Json;
    if (method().trim() === '') delete request.method;
    else request.method = method().trim();
    request.path = path();
    const statusCode = Number(status());
    if (Number.isInteger(statusCode)) response.statusCode = statusCode;
    // an edited body replaces the recorded one as plain text
    if (body() !== original) {
      if (body() === '') delete response.body;
      else response.body = body();
    }
    return draft;
  });
  const expectation = (): Json => (kind() === 'llm' ? llmExpectation(llm()) : httpExpectation());
  const statusValid = () => /^[1-9]\d{2}$/.test(status());
  const text = () => {
    if (code() === 'mcp') return JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'mock_llm_completion', arguments: llmArguments(llm()) } }, null, 2);
    if (code() === 'json') return asJson(expectation());
    const target = activeTarget();
    return asJava(expectation(), target.host, target.port);
  };
  const diff = createMemo<DiffLine[] | undefined>(() => lineDiff(recorded(), asJson(expectation())));
  const changed = () => diff()?.some((l) => l.kind !== 'same') ?? false;
  const registerLlm = async () => {
    setBusy(true);
    setFailure(undefined);
    try {
      const answer = (await session.call('mock_llm_completion', llmArguments(llm()))) as { result?: { isError?: boolean; content?: { text?: string }[] } } | undefined;
      const message = answer?.result?.content?.[0]?.text ?? '';
      if (answer?.result?.isError === true || answer?.result === undefined) setFailure(message || t('live.capture.llm.failed'));
      else {
        toast(t('live.capture.registered'), 'success');
        props.onClose();
      }
    } catch {
      setFailure(t('live.capture.llm.failed'));
    }
    setBusy(false);
  };
  const register = async () => {
    if (kind() === 'llm') return registerLlm();
    const reply = await call(props.base, 'expectation', { method: 'PUT', body: JSON.stringify(expectation()) });
    if (reply.status === 201) {
      toast(t('live.capture.registered'), 'success');
      props.onClose();
    } else toast(t('live.stub.registerFailed', { status: reply.status }), 'error');
  };

  return (
    <Dialog
      open
      size="wide"
      title={t('live.capture.title')}
      onClose={props.onClose}
      footer={
        <>
          <button type="button" class="button" onClick={() => copy(text())}>
            {code() === 'json' ? t('live.capture.copyJson') : code() === 'java' ? t('live.capture.copyJava') : t('live.capture.copyMcp')}
          </button>
          <button
            type="button"
            class="button"
            onClick={() => {
              props.onClose();
              handToMocks({ expectation: expectation(), kind: 'draft' });
            }}
          >
            {t('live.refine')}
          </button>
          <button
            type="button"
            class="button button-primary"
            disabled={busy() || (kind() === 'llm' ? llmIssue() !== undefined : !statusValid())}
            title={kind() === 'llm' ? (llmIssue() === undefined ? undefined : t(llmIssue()!)) : statusValid() ? undefined : t('live.capture.badStatus')}
            onClick={() => void register()}
          >
            {t('live.capture.register')}
          </button>
        </>
      }
    >
      <fieldset class="field-inline">
        <legend>{t('live.capture.kind')}</legend>
        <label class="field-inline">
          <input type="radio" name="capture-kind" checked={kind() === 'http'} onChange={() => (setKind('http'), setCode('json'))} />
          <span>{t('live.capture.kind.http')}</span>
        </label>
        <label class="field-inline">
          <input type="radio" name="capture-kind" checked={kind() === 'llm'} onChange={() => (setKind('llm'), setCode('json'))} />
          <span>{t('live.capture.kind.llm')}</span>
        </label>
      </fieldset>
      <Show when={kind() === 'llm'}>
        <div class="filter-row">
          <label class="field">
            <span>{t('live.capture.llm.provider')}</span>
            <select value={llm().provider} onChange={(e) => setLlmField({ provider: e.currentTarget.value as ReturnType<typeof llm>['provider'] })}>
              <For each={PROVIDERS}>{(p) => <option value={p}>{p}</option>}</For>
            </select>
          </label>
          <label class="field">
            <span>{t('live.capture.path')}</span>
            <input spellcheck={false} value={llm().path} onInput={(e) => setLlmField({ path: e.currentTarget.value })} />
          </label>
          <label class="field">
            <span>{t('live.capture.llm.model')}</span>
            <input spellcheck={false} value={llm().model} onInput={(e) => setLlmField({ model: e.currentTarget.value })} />
          </label>
        </div>
        <label class="field">
          <span>{t('live.capture.llm.text')}</span>
          <textarea rows="5" value={llm().text} onInput={(e) => setLlmField({ text: e.currentTarget.value })} />
        </label>
        <label class="field">
          <span>{t('live.capture.llm.toolCalls')}</span>
          <textarea rows="3" class="code" spellcheck={false} placeholder={TOOL_CALLS_EXAMPLE} value={llm().toolCalls} onInput={(e) => setLlmField({ toolCalls: e.currentTarget.value })} />
        </label>
        <div class="filter-row">
          <label class="field">
            <span>{t('live.capture.llm.stopReason')}</span>
            <input spellcheck={false} value={llm().stopReason} onInput={(e) => setLlmField({ stopReason: e.currentTarget.value })} />
          </label>
          <label class="field">
            <span>{t('live.capture.llm.inputTokens')}</span>
            <input inputMode="numeric" value={llm().inputTokens} onInput={(e) => setLlmField({ inputTokens: e.currentTarget.value })} />
          </label>
          <label class="field">
            <span>{t('live.capture.llm.outputTokens')}</span>
            <input inputMode="numeric" value={llm().outputTokens} onInput={(e) => setLlmField({ outputTokens: e.currentTarget.value })} />
          </label>
          <label class="field-inline">
            <input type="checkbox" checked={llm().streaming} onChange={(e) => setLlmField({ streaming: e.currentTarget.checked })} />
            <span>{t('live.capture.llm.streaming')}</span>
          </label>
        </div>
        <Show when={llmIssue()}>{(key) => <p class="field-error">{t(key())}</p>}</Show>
        <Show when={failure()}>{(message) => <p class="field-error" role="alert">{message()}</p>}</Show>
      </Show>
      <Show when={kind() === 'http'}>
      <fieldset class="field-inline">
        <legend>{t('live.capture.precision')}</legend>
        <For each={PRECISIONS}>
          {(p) => (
            <label class="field-inline">
              <input type="radio" name="capture-precision" checked={precision() === p} onChange={() => setPrecision(p)} />
              <span>{t(`live.capture.precision.${p}`)}</span>
            </label>
          )}
        </For>
      </fieldset>
      <p class="muted">{t(`live.capture.precisionHint.${precision()}`)}</p>
      <div class="filter-row">
        <label class="field">
          <span>{t('live.filter.method')}</span>
          <input value={method()} onInput={(e) => setMethod(e.currentTarget.value)} />
        </label>
        <label class="field">
          <span>{t('live.capture.path')}</span>
          <input value={path()} onInput={(e) => setPath(e.currentTarget.value)} />
        </label>
        <label class="field">
          <span>{t('live.capture.status')}</span>
          <input inputMode="numeric" value={status()} aria-invalid={!statusValid()} onInput={(e) => setStatus(e.currentTarget.value)} />
          <Show when={!statusValid()}>
            <span class="field-error">{t('live.capture.badStatus')}</span>
          </Show>
        </label>
      </div>
      <label class="field">
        <span>{t('live.capture.body')}</span>
        <textarea rows="6" value={body()} onInput={(e) => setBody(e.currentTarget.value)} />
      </label>
      </Show>
      <div class="tabs" role="tablist">
        <button type="button" role="tab" class="tab" aria-selected={code() === 'json'} onClick={() => setCode('json')}>
          {t('live.code.json')}
        </button>
        <Show when={kind() === 'http'}>
          <button type="button" role="tab" class="tab" aria-selected={code() === 'java'} onClick={() => setCode('java')}>
            {t('live.code.java')}
          </button>
        </Show>
        <Show when={kind() === 'llm'}>
          <button type="button" role="tab" class="tab" aria-selected={code() === 'mcp'} onClick={() => setCode('mcp')}>
            {t('live.code.mcp')}
          </button>
        </Show>
      </div>
      <pre class="part-json" role="tabpanel">
        {text()}
      </pre>
      <details class="preview-diff">
        <summary>{changed() ? t('live.capture.diff') : t('live.capture.diffNone')}</summary>
        <Show when={diff()} fallback={<p class="muted">{t('live.capture.diffTooLong')}</p>}>
          {(lines) => (
            <pre class="part-json diff" aria-label={t('live.capture.diff')}>
              <For each={lines()}>
                {(line) => (
                  <span class={`diff-line diff-${line.kind}`}>
                    {line.kind === 'add' ? '+ ' : line.kind === 'remove' ? '- ' : '  '}
                    {line.text}
                    {'\n'}
                  </span>
                )}
              </For>
            </pre>
          )}
        </Show>
      </details>
    </Dialog>
  );
}
