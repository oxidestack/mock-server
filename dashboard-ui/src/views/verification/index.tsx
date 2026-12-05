// Verify: asks the server whether requests matching a matcher arrived (at least, at most, exactly or between so many
// times, optionally with a matching response), or arrived in a given order. The answer is a pass, or the server's
// report of what it found instead. The hash's `q` (a search with method:, path:, status:) and `request` (a request as
// the server logs it, JSON) fill the form, so other views can link to a verification.
import { createMemo, createSignal, For, Index, Show } from 'solid-js';
import { createStore, produce } from 'solid-js/store';
import { loadMessages, t } from '../../i18n/index.ts';
import { toast } from '../../kit/toast.ts';
import type { Messages } from '../../lib/i18n/catalogue.ts';
import { METHODS } from '../../lib/mockForm.ts';
import {
  type Built,
  EMPTY_REQUEST,
  EMPTY_RESPONSE,
  EMPTY_TIMES,
  quickScope,
  type RequestForm,
  requestFormOf,
  type ResponseForm,
  sequence,
  type Step,
  TIMES_MODES,
  type TimesForm,
  verification,
  verifyCurl,
  verifyJava,
  verifyProgram,
} from '../../lib/verification.ts';
import { REST_LANGUAGES, type RestLanguage } from '../../lib/codegen.ts';
import { activeTarget } from '../../shell/target.ts';
import { call } from '../../shell/api.ts';
import { useFeed } from '../../shell/feedContext.ts';
import { query } from '../../shell/router.ts';
import './verification.css';

await loadMessages(import.meta.glob<Messages>('./i18n/*.json', { import: 'default' }));

type Mode = 'single' | 'sequence';
type CodeTab = 'json' | 'curl' | 'java' | RestLanguage;
const CODE_TABS: readonly CodeTab[] = ['json', 'curl', 'java', ...REST_LANGUAGES];
type Result = { kind: 'passed' } | { kind: 'failed'; report: string } | { kind: 'error'; message: string };

function copy(text: string): void {
  void navigator.clipboard.writeText(text).then(
    () => toast(t('verify.copied'), 'success'),
    () => toast(t('verify.copyFailed'), 'error'),
  );
}

function initialRequest(): { request: RequestForm; status: string } {
  const params = query();
  let request = { ...EMPTY_REQUEST };
  const logged = params.get('request');
  if (logged !== null) {
    try {
      request = requestFormOf(JSON.parse(logged));
    } catch {
      // a broken link: start empty
    }
  }
  const scope = quickScope(params.get('q') ?? '');
  return { request: { ...request, ...(scope.method === undefined ? {} : { method: scope.method }), ...(scope.path === undefined ? {} : { path: scope.path }) }, status: scope.status ?? '' };
}

function RequestFields(props: { form: RequestForm; set: (field: keyof RequestForm, value: string) => void; label: string }) {
  return (
    <fieldset class="verify-fields">
      <legend>{props.label}</legend>
      <div class="verify-row">
        <label class="field verify-method">
          <span>{t('verify.method')}</span>
          <select value={props.form.method} onChange={(e) => props.set('method', e.currentTarget.value)}>
            <option value="">{t('verify.anyMethod')}</option>
            <For each={METHODS}>{(method) => <option value={method}>{method}</option>}</For>
          </select>
        </label>
        <label class="field verify-grow">
          <span>{t('verify.path')}</span>
          <input value={props.form.path} placeholder={t('verify.pathHint')} onInput={(e) => props.set('path', e.currentTarget.value)} />
        </label>
      </div>
      <details class="verify-more" open={props.form.headers !== '' || props.form.query !== '' || props.form.body !== ''}>
        <summary>{t('verify.more')}</summary>
        <label class="field">
          <span>{t('verify.headers')}</span>
          <textarea rows="2" value={props.form.headers} placeholder={t('verify.headersHint')} onInput={(e) => props.set('headers', e.currentTarget.value)} />
        </label>
        <label class="field">
          <span>{t('verify.query')}</span>
          <textarea rows="2" value={props.form.query} placeholder={t('verify.queryHint')} onInput={(e) => props.set('query', e.currentTarget.value)} />
        </label>
        <label class="field">
          <span>{t('verify.body')}</span>
          <textarea rows="3" value={props.form.body} placeholder={t('verify.bodyHint')} onInput={(e) => props.set('body', e.currentTarget.value)} />
        </label>
      </details>
    </fieldset>
  );
}

function ResponseFields(props: { form: ResponseForm; set: (field: keyof ResponseForm, value: string) => void; label: string }) {
  return (
    <fieldset class="verify-fields">
      <legend>{props.label}</legend>
      <p class="muted">{t('verify.responseNote')}</p>
      <div class="verify-row">
        <label class="field verify-status">
          <span>{t('verify.status')}</span>
          <input value={props.form.status} placeholder={t('verify.statusHint')} onInput={(e) => props.set('status', e.currentTarget.value)} />
        </label>
        <label class="field verify-grow">
          <span>{t('verify.headers')}</span>
          <textarea rows="1" value={props.form.headers} placeholder={t('verify.responseHeadersHint')} onInput={(e) => props.set('headers', e.currentTarget.value)} />
        </label>
      </div>
      <label class="field">
        <span>{t('verify.body')}</span>
        <textarea rows="2" value={props.form.body} placeholder={t('verify.bodyHint')} onInput={(e) => props.set('body', e.currentTarget.value)} />
      </label>
    </fieldset>
  );
}

export default function Verification() {
  const feed = useFeed();
  const start = initialRequest();
  const [mode, setMode] = createSignal<Mode>('single');
  const [single, setSingle] = createStore<{ request: RequestForm; response: ResponseForm; times: TimesForm }>({
    request: start.request,
    response: { ...EMPTY_RESPONSE, status: start.status },
    times: { ...EMPTY_TIMES },
  });
  const [steps, setSteps] = createStore<Step[]>([
    { request: { ...EMPTY_REQUEST }, response: { ...EMPTY_RESPONSE } },
    { request: { ...EMPTY_REQUEST }, response: { ...EMPTY_RESPONSE } },
  ]);
  const [scope, setScope] = createSignal('');
  const [result, setResult] = createSignal<Result | undefined>();
  const [running, setRunning] = createSignal(false);
  const [code, setCode] = createSignal<CodeTab>('json');

  const built = createMemo<Built<Record<string, unknown>>>(() =>
    mode() === 'single' ? verification(single.request, single.response, single.times) : sequence(steps),
  );
  const endpoint = () => (mode() === 'single' ? 'verify' : 'verifySequence');
  const origin = () => new URL(feed.base, location.href).href.replace(/\/$/, '');
  const codeText = () => {
    const value = built().value;
    if (value === undefined) return '';
    const tab = code();
    if (tab === 'json') return JSON.stringify(value, null, 2);
    if (tab === 'curl') return verifyCurl(endpoint(), value, origin());
    if (tab === 'java') return verifyJava(endpoint(), value, activeTarget().host, activeTarget().port);
    return verifyProgram(tab, endpoint(), value, origin());
  };

  const applyScope = (text: string) => {
    setScope(text);
    const found = quickScope(text);
    if (found.method !== undefined) setSingle('request', 'method', found.method);
    if (found.path !== undefined) setSingle('request', 'path', found.path);
    if (found.status !== undefined) setSingle('response', 'status', found.status);
  };

  const run = async () => {
    const value = built().value;
    if (value === undefined) return;
    setRunning(true);
    const answer = await call(feed.base, endpoint(), { method: 'PUT', body: JSON.stringify(value) });
    setRunning(false);
    if (answer.status === 202) setResult({ kind: 'passed' });
    else if (answer.status === 406) setResult({ kind: 'failed', report: answer.text });
    else setResult({ kind: 'error', message: answer.status === 0 ? t('verify.unreachable') : answer.text.trim() || `HTTP ${answer.status}` });
  };

  return (
    <section class="page verification">
      <h1>{t('view.verification.title')}</h1>
      <div class="tabs" role="tablist" aria-label={t('verify.mode')}>
        <button type="button" role="tab" class="tab" aria-selected={mode() === 'single'} onClick={() => setMode('single')}>
          {t('verify.mode.single')}
        </button>
        <button type="button" role="tab" class="tab" aria-selected={mode() === 'sequence'} onClick={() => setMode('sequence')}>
          {t('verify.mode.sequence')}
        </button>
      </div>
      <div class="verify-layout">
        <form
          class="verify-form"
          onSubmit={(e) => {
            e.preventDefault();
            void run();
          }}
        >
          <Show
            when={mode() === 'single'}
            fallback={
              <>
                <p class="muted">{t('verify.sequenceNote')}</p>
                <Index each={steps}>
                  {(step, i) => (
                    <div class="verify-step" role="group" aria-label={t('verify.step', { n: i + 1 })}>
                      <div class="verify-step-head">
                        <h2 class="section-title">{t('verify.step', { n: i + 1 })}</h2>
                        <button
                          type="button"
                          class="button"
                          disabled={steps.length <= 1}
                          onClick={() => setSteps(produce((list) => void list.splice(i, 1)))}
                        >
                          {t('verify.removeStep')}
                        </button>
                      </div>
                      <RequestFields form={step().request} label={t('verify.request')} set={(field, value) => setSteps(i, 'request', field, value)} />
                      <details class="verify-more">
                        <summary>{t('verify.stepResponse')}</summary>
                        <ResponseFields form={step().response} label={t('verify.response')} set={(field, value) => setSteps(i, 'response', field, value)} />
                      </details>
                    </div>
                  )}
                </Index>
                <button
                  type="button"
                  class="button"
                  onClick={() => setSteps(steps.length, { request: { ...EMPTY_REQUEST }, response: { ...EMPTY_RESPONSE } })}
                >
                  {t('verify.addStep')}
                </button>
              </>
            }
          >
            <label class="field">
              <span>{t('verify.scope')}</span>
              <input type="search" value={scope()} placeholder={t('verify.scopeHint')} onInput={(e) => applyScope(e.currentTarget.value)} />
            </label>
            <RequestFields form={single.request} label={t('verify.request')} set={(field, value) => setSingle('request', field, value)} />
            <ResponseFields form={single.response} label={t('verify.response')} set={(field, value) => setSingle('response', field, value)} />
            <fieldset class="verify-fields">
              <legend>{t('verify.times')}</legend>
              <div class="verify-row">
                <label class="field">
                  <span>{t('verify.timesMode')}</span>
                  <select value={single.times.mode} onChange={(e) => setSingle('times', 'mode', e.currentTarget.value as TimesForm['mode'])}>
                    <For each={TIMES_MODES}>{(m) => <option value={m}>{t(`verify.times.${m}`)}</option>}</For>
                  </select>
                </label>
                <label class="field verify-count">
                  <span>{single.times.mode === 'between' ? t('verify.from') : t('verify.count')}</span>
                  <input inputmode="numeric" value={single.times.count} onInput={(e) => setSingle('times', 'count', e.currentTarget.value)} />
                </label>
                <Show when={single.times.mode === 'between'}>
                  <label class="field verify-count">
                    <span>{t('verify.to')}</span>
                    <input inputmode="numeric" value={single.times.max} onInput={(e) => setSingle('times', 'max', e.currentTarget.value)} />
                  </label>
                </Show>
              </div>
            </fieldset>
          </Show>
          <div class="verify-actions">
            <button type="submit" class="button button-primary" disabled={built().problem !== undefined || running()}>
              {running() ? t('verify.running') : t('verify.run')}
            </button>
            <Show when={built().problem}>{(problem) => <span class="field-error">{t(problem())}</span>}</Show>
          </div>
          <Show when={result()} keyed>
            {(outcome) => (
              <Show
                when={outcome.kind === 'passed'}
                fallback={
                  <div class="banner banner-bad" role="alert">
                    <p>{outcome.kind === 'failed' ? t('verify.failed') : t('verify.error')}</p>
                    <pre class="verify-report">{outcome.kind === 'failed' ? outcome.report : outcome.kind === 'error' ? outcome.message : ''}</pre>
                  </div>
                }
              >
                <div class="banner banner-ok" role="status">
                  <p>{mode() === 'single' ? t('verify.passed') : t('verify.passedSequence')}</p>
                </div>
              </Show>
            )}
          </Show>
        </form>
        <aside class="verify-code" aria-label={t('verify.code')}>
          <div class="verify-code-head">
            <div class="tabs" role="tablist" aria-label={t('verify.code')}>
              <For each={CODE_TABS}>
                {(tab) => (
                  <button type="button" role="tab" class="tab" aria-selected={code() === tab} onClick={() => setCode(tab)}>
                    {t(`verify.code.${tab}`)}
                  </button>
                )}
              </For>
            </div>
            <button type="button" class="button" disabled={codeText() === ''} onClick={() => copy(codeText())}>
              {t('verify.copy')}
            </button>
          </div>
          <pre class="verify-code-text">{codeText()}</pre>
        </aside>
      </div>
    </section>
  );
}
