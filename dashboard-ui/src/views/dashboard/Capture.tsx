// Capture a request the server saw, and the response it gave, as a mock: choose how tightly it matches (exact,
// moderate, loose), adjust the method, path, status and body, look at the result as JSON or Java, then copy it,
// register it, or refine it in Mocks.
import { createMemo, createSignal, For, Show } from 'solid-js';
import { t } from '../../i18n/index.ts';
import { Dialog } from '../../kit/Dialog.tsx';
import { toast } from '../../kit/toast.ts';
import { bodyText, captureExpectation, type Precision, PRECISIONS } from '../../lib/capture.ts';
import { asJava, asJson } from '../../lib/codegen.ts';
import { call } from '../../shell/api.ts';
import { handToMocks } from '../../shell/handoff.ts';
import { activeTarget } from '../../shell/target.ts';

type Json = Record<string, unknown>;

function copy(text: string): void {
  void navigator.clipboard.writeText(text).then(
    () => toast(t('live.copied'), 'success'),
    () => toast(t('live.copyFailed'), 'error'),
  );
}

export function CaptureDialog(props: { base: string; request: Json; response: Json | undefined; onClose: () => void }) {
  const [precision, setPrecision] = createSignal<Precision>('moderate');
  const [method, setMethod] = createSignal(String(props.request.method ?? ''));
  const [path, setPath] = createSignal(String(props.request.path ?? ''));
  const [status, setStatus] = createSignal(String(props.response?.statusCode ?? 200));
  const original = bodyText(props.response?.body);
  const [body, setBody] = createSignal(original);
  const [code, setCode] = createSignal<'json' | 'java'>('json');

  const expectation = createMemo<Json>(() => {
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
  const statusValid = () => /^[1-9]\d{2}$/.test(status());
  const text = () => {
    if (code() === 'json') return asJson(expectation());
    const target = activeTarget();
    return asJava(expectation(), target.host, target.port);
  };
  const register = async () => {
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
            {code() === 'json' ? t('live.capture.copyJson') : t('live.capture.copyJava')}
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
          <button type="button" class="button button-primary" disabled={!statusValid()} title={statusValid() ? undefined : t('live.capture.badStatus')} onClick={() => void register()}>
            {t('live.capture.register')}
          </button>
        </>
      }
    >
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
      <div class="tabs" role="tablist">
        <button type="button" role="tab" class="tab" aria-selected={code() === 'json'} onClick={() => setCode('json')}>
          {t('live.code.json')}
        </button>
        <button type="button" role="tab" class="tab" aria-selected={code() === 'java'} onClick={() => setCode('java')}>
          {t('live.code.java')}
        </button>
      </div>
      <pre class="part-json" role="tabpanel">
        {text()}
      </pre>
    </Dialog>
  );
}
