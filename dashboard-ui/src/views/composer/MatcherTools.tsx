// Dialogs over the draft's request matcher: build a date-time matcher for a header, query, cookie or path parameter;
// Try It, a panel beside the form that sends a real request derived from the matcher and shows the answer; and the matcher playground, which
// says in the browser whether the matcher would match a sample request, and which fields decide it.
import { createMemo, createSignal, For, onMount, Show } from 'solid-js';
import { t } from '../../i18n/index.ts';
import { Dialog } from '../../kit/Dialog.tsx';
import {
  boundPorts,
  DATE_COMPARISONS,
  type DateTimeSpec,
  dateTimeMatcher,
  dateTimeValueValid,
  deriveRequest,
  EMPTY_DATE_TIME,
  previewMatch,
  sampleFromDerived,
} from '../../lib/matcherTools.ts';
import { isRecord } from '../../lib/storage.ts';
import { call, json } from '../../shell/api.ts';

type Json = Record<string, unknown>;

export type LineTarget = 'headers' | 'query' | 'cookies' | 'pathParameters';

export function DateTimeDialog(props: { onInsert: (target: LineTarget, name: string, matcher: Json) => void; onClose: () => void }) {
  const [target, setTarget] = createSignal<LineTarget>('headers');
  const [name, setName] = createSignal('');
  const [spec, setSpec] = createSignal<DateTimeSpec>({ ...EMPTY_DATE_TIME });
  const set = (patch: Partial<DateTimeSpec>) => setSpec((s) => ({ ...s, ...patch }));
  const problem = () => (name().trim() === '' ? t('mocks.dateTime.needName') : !dateTimeValueValid(spec().value) ? t('mocks.dateTime.badValue') : undefined);
  const field = (label: string, key: 'actualFormat' | 'zone' | 'truncateExpected' | 'truncateActual', hint: string) => (
    <label class="field">
      <span>{label}</span>
      <input spellcheck={false} placeholder={hint} value={spec()[key]} onInput={(e) => set({ [key]: e.currentTarget.value })} />
    </label>
  );
  return (
    <Dialog
      open
      onClose={props.onClose}
      title={t('mocks.dateTime.title')}
      footer={
        <>
          <Show when={problem()}>{(text) => <span class="field-error">{text()}</span>}</Show>
          <button type="button" class="button button-primary" disabled={problem() !== undefined} onClick={() => props.onInsert(target(), name(), dateTimeMatcher(spec()))}>
            {t('mocks.dateTime.insert')}
          </button>
        </>
      }
    >
      <div class="mock-form">
        <div class="filter-row">
          <label class="field">
            <span>{t('mocks.dateTime.target')}</span>
            <select value={target()} onChange={(e) => setTarget(e.currentTarget.value as LineTarget)}>
              <option value="headers">{t('mocks.adv.headers')}</option>
              <option value="query">{t('mocks.adv.query')}</option>
              <option value="cookies">{t('mocks.adv.cookies')}</option>
              <option value="pathParameters">{t('mocks.adv.pathParameters')}</option>
            </select>
          </label>
          <label class="field field-grow">
            <span>{t('mocks.dateTime.name')}</span>
            <input spellcheck={false} value={name()} onInput={(e) => setName(e.currentTarget.value)} />
          </label>
        </div>
        <div class="filter-row">
          <label class="field">
            <span>{t('mocks.dateTime.comparison')}</span>
            <select value={spec().comparison} onChange={(e) => set({ comparison: e.currentTarget.value as DateTimeSpec['comparison'] })}>
              <For each={DATE_COMPARISONS}>{(c) => <option value={c}>{t(`mocks.dateTime.${c}`)}</option>}</For>
            </select>
          </label>
          <label class="field field-grow">
            <span>{t('mocks.dateTime.value')}</span>
            <input spellcheck={false} value={spec().value} onInput={(e) => set({ value: e.currentTarget.value })} />
          </label>
        </div>
        <p class="muted">{t('mocks.dateTime.valueHint')}</p>
        <div class="filter-row">
          {field(t('mocks.dateTime.format'), 'actualFormat', t('mocks.dateTime.formatHint'))}
          {field(t('mocks.dateTime.zone'), 'zone', 'UTC')}
        </div>
        <div class="filter-row">
          {field(t('mocks.dateTime.truncateExpected'), 'truncateExpected', 'startOfDay')}
          {field(t('mocks.dateTime.truncateActual'), 'truncateActual', 'startOfDay')}
        </div>
        <label class="field-inline">
          <input type="checkbox" checked={spec().applyTruncationLast} onChange={(e) => set({ applyTruncationLast: e.currentTarget.checked })} />
          <span>{t('mocks.dateTime.truncateLast')}</span>
        </label>
        <label class="field-inline">
          <input type="checkbox" checked={spec().not} onChange={(e) => set({ not: e.currentTarget.checked })} />
          <span>{t('mocks.dateTime.not')}</span>
        </label>
        <pre class="part-json">{JSON.stringify(dateTimeMatcher(spec()))}</pre>
      </div>
    </Dialog>
  );
}

interface TryAnswer {
  status: number;
  statusText: string;
  ms: number;
  headers: [string, string][];
  body: string;
}

export function TryIt(props: { draft: Json; base: string; onClose: () => void }) {
  /** the draft as it was when the request was derived: a later change offers to derive again */
  const [derivedFrom, setDerivedFrom] = createSignal(JSON.stringify(props.draft));
  const [derived, setDerived] = createSignal(deriveRequest(props.draft));
  const pageOrigin = new URL(props.base, location.href).href.replace(/\/$/, '');
  const [target, setTarget] = createSignal(pageOrigin);
  const [ports, setPorts] = createSignal<number[]>([]);
  const [answer, setAnswer] = createSignal<TryAnswer | undefined>();
  const [failure, setFailure] = createSignal<string | undefined>();
  const [busy, setBusy] = createSignal(false);
  const changed = () => JSON.stringify(props.draft) !== derivedFrom();
  const rederive = () => {
    setDerived(deriveRequest(props.draft));
    setDerivedFrom(JSON.stringify(props.draft));
  };
  onMount(async () => setPorts(boundPorts(json(await call(props.base, 'status', { method: 'PUT' })))));
  const crossOrigin = () => {
    try {
      return new URL(target()).origin !== location.origin;
    } catch {
      return false;
    }
  };
  const portUrl = (port: number) => {
    const url = new URL(pageOrigin);
    url.port = String(port);
    return url.href.replace(/\/$/, '');
  };
  const send = async () => {
    setBusy(true);
    setFailure(undefined);
    setAnswer(undefined);
    const d = derived();
    const started = performance.now();
    try {
      const response = await fetch(`${target().replace(/\/$/, '')}${d.path}`, {
        method: d.method,
        headers: d.headers,
        cache: 'no-store',
        signal: AbortSignal.timeout(15_000),
        ...(d.body !== undefined && d.method !== 'GET' && d.method !== 'HEAD' ? { body: d.body } : {}),
      });
      const body = await response.text();
      setAnswer({ status: response.status, statusText: response.statusText, ms: Math.round(performance.now() - started), headers: [...response.headers.entries()], body });
    } catch (error) {
      setFailure(error instanceof DOMException && error.name === 'TimeoutError' ? t('mocks.try.timeout') : t('mocks.try.failed'));
    }
    setBusy(false);
  };
  return (
    <section class="mock-section try-it" aria-label={t('mocks.try.title')}>
      <div class="dialog-head">
        <h2 class="section-title">{t('mocks.try.title')}</h2>
        <button type="button" class="link-button" onClick={() => props.onClose()}>
          {t('mocks.try.close')}
        </button>
      </div>
      <div class="mock-form">
        <div class="filter-row">
          <label class="field field-grow">
            <span>{t('mocks.try.target')}</span>
            <input spellcheck={false} value={target()} onInput={(e) => setTarget(e.currentTarget.value)} />
          </label>
        </div>
        <Show when={ports().length > 1}>
          <div class="snippets" role="group" aria-label={t('mocks.try.ports')}>
            <span class="muted">{t('mocks.try.ports')}</span>
            <For each={ports()}>
              {(port) => (
                <button type="button" class="chip chip-button" aria-pressed={target() === portUrl(port)} onClick={() => setTarget(portUrl(port))}>
                  {String(port)}
                </button>
              )}
            </For>
          </div>
        </Show>
        <Show when={crossOrigin()}>
          <p class="banner" role="note">{t('mocks.try.cors')}</p>
        </Show>
        <Show when={changed()}>
          <div class="banner" role="status">
            <p>{t('mocks.try.changed')}</p>
            <button type="button" class="button" onClick={rederive}>
              {t('mocks.try.rederive')}
            </button>
          </div>
        </Show>
        <pre class="part-json" aria-label={t('mocks.try.request')}>
          {`${derived().method} ${derived().path}\n${derived().headers.map(([n, v]) => `${n}: ${v}`).join('\n')}${derived().body === undefined ? '' : `\n\n${derived().body}`}`}
        </pre>
        <Show when={derived().underived.length > 0}>
          <p class="muted">{t('mocks.try.underived', { fields: derived().underived.join(', ') })}</p>
        </Show>
        <Show when={derived().refused.length > 0}>
          <p class="muted">{t('mocks.try.refused', { headers: derived().refused.join(', ') })}</p>
        </Show>
        <div class="detail-actions">
          <button type="button" class="button button-primary" disabled={busy()} onClick={() => void send()}>
            {busy() ? t('mocks.try.sending') : t('mocks.try.send')}
          </button>
        </div>
        <Show when={failure()}>{(text) => <p class="field-error" role="alert">{text()}</p>}</Show>
        <Show when={answer()}>
          {(a) => (
            <section aria-label={t('mocks.try.answer')}>
              <p role="status">{t('mocks.try.status', { status: a().status, text: a().statusText, ms: a().ms })}</p>
              <pre class="part-json">{a().headers.map(([n, v]) => `${n}: ${v}`).join('\n')}</pre>
              <pre class="part-json">{a().body}</pre>
            </section>
          )}
        </Show>
      </div>
    </section>
  );
}

/** The sample request a draft would be tried with, as editable JSON. */
export function sampleOf(draft: Json): string {
  return JSON.stringify(sampleFromDerived(deriveRequest(draft)), null, 2);
}

/** The verdict of a matcher on a sample request, field by field: the sample is edited here, the matcher is the caller's. */
export function PlaygroundBody(props: { draft: Json | undefined; sample: string; onSample: (text: string) => void }) {
  const parsed = createMemo(() => {
    try {
      const value: unknown = JSON.parse(props.sample);
      return isRecord(value) ? value : undefined;
    } catch {
      return undefined;
    }
  });
  const preview = createMemo(() => {
    const value = parsed();
    return value === undefined || props.draft === undefined ? undefined : previewMatch(props.draft, value);
  });
  return (
    <>
      <p class="muted">{t('mocks.play.note')}</p>
      <label class="field">
        <span>{t('mocks.play.sample')}</span>
        <textarea rows="8" class="code" spellcheck={false} value={props.sample} onInput={(e) => props.onSample(e.currentTarget.value)} />
      </label>
      <Show when={preview()} fallback={<p class="field-error">{t('mocks.play.badSample')}</p>}>
        {(p) => (
          <>
            <p role="status" class={p().verdict === 'match' ? 'severity-ok' : p().verdict === 'no' ? 'severity-error' : 'severity-warning'}>
              {t(`mocks.play.verdict.${p().verdict}`)}
            </p>
            <table class="table">
              <thead>
                <tr>
                  <th>{t('mocks.play.field')}</th>
                  <th>{t('mocks.play.result')}</th>
                  <th>{t('mocks.play.expected')}</th>
                </tr>
              </thead>
              <tbody>
                <For each={p().fields}>
                  {(f) => (
                    <tr>
                      <td>
                        <code>{f.field}</code>
                      </td>
                      <td>{t(`mocks.play.field.${f.verdict}`)}</td>
                      <td>
                        <code>{f.expected ?? ''}</code>
                      </td>
                    </tr>
                  )}
                </For>
              </tbody>
            </table>
          </>
        )}
      </Show>
    </>
  );
}

export function Playground(props: { draft: Json; onClose: () => void }) {
  const [sample, setSample] = createSignal(sampleOf(props.draft));
  return (
    <Dialog open onClose={props.onClose} title={t('mocks.play.title')} size="wide">
      <div class="mock-form">
        <PlaygroundBody draft={props.draft} sample={sample()} onSample={setSample} />
      </div>
    </Dialog>
  );
}
