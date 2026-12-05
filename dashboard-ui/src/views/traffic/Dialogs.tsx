// Traffic's dialogs: comparing two requests (the server's field diff and a line diff of the bodies), replaying one
// (a real request: the warning first, then the upstream's answer, again on demand), repeating a replay, promoting
// recorded traffic to mocks, and why recent requests matched nothing.
import { createMemo, createResource, createSignal, For, onCleanup, Show } from 'solid-js';
import { t } from '../../i18n/index.ts';
import { Dialog } from '../../kit/Dialog.tsx';
import { toast } from '../../kit/toast.ts';
import { lineDiff } from '../../lib/mockForm.ts';
import { isRecord } from '../../lib/storage.ts';
import {
  bodyText,
  diffable,
  isSecretHeader,
  MASK,
  prettyBody,
  readDiff,
  repeat,
  repeatOptions,
  type RepeatResult,
  REPEAT_LIMITS,
} from '../../lib/traffic.ts';
import { call, json } from '../../shell/api.ts';
import { navigate } from '../../shell/router.ts';

type Json = Record<string, unknown>;

/** Header diffs quote credentials: masked like everywhere else. */
function shownValue(field: string, value: string | undefined): string {
  if (value === undefined) return '';
  return (field.startsWith('header.') && isSecretHeader(field.slice(7))) || (field.startsWith('cookie.') && value !== '') ? MASK : value;
}

export function CompareDialog(props: { base: string; expected: Json; actual: Json; labels: [string, string]; onClose: () => void }) {
  const [answer] = createResource(async () => {
    const reply = await call(props.base, 'diff', { method: 'PUT', body: JSON.stringify({ expected: diffable(props.expected), actual: diffable(props.actual) }) });
    if (reply.status !== 200) return { error: (json<{ error?: string }>(reply)?.error ?? reply.text) || `HTTP ${reply.status}` };
    const diff = readDiff(json(reply));
    return diff === undefined ? { error: reply.text } : { diff };
  });
  const bodies = createMemo(() => lineDiff(prettyBody(bodyText(props.expected.body)), prettyBody(bodyText(props.actual.body))));
  return (
    <Dialog open size="wide" title={t('traffic.compare.title')} onClose={props.onClose}>
      <p class="muted">{t('traffic.compare.sides', { expected: props.labels[0], actual: props.labels[1] })}</p>
      <Show when={answer()} fallback={<p class="muted">{t('traffic.loading')}</p>}>
        {(result) => (
          <Show when={'diff' in result() ? result().diff : undefined} fallback={<p class="banner banner-bad" role="alert">{'error' in result() ? result().error : ''}</p>}>
            {(diff) => (
              <Show when={!diff().identical} fallback={<p class="banner banner-ok" role="status">{t('traffic.compare.identical')}</p>}>
                <table class="table">
                  <thead>
                    <tr>
                      <th scope="col">{t('traffic.compare.field')}</th>
                      <th scope="col">{t('traffic.compare.change')}</th>
                      <th scope="col">{t('traffic.compare.expected')}</th>
                      <th scope="col">{t('traffic.compare.actual')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    <For each={diff().diffs}>
                      {(d) => (
                        <tr>
                          <td>
                            <code>{d.field}</code>
                          </td>
                          <td>{t(`traffic.compare.kind.${['ADDED', 'REMOVED', 'CHANGED'].includes(d.kind) ? d.kind : 'CHANGED'}`)}</td>
                          <td class="diff-removed">{d.field === 'body' ? '' : shownValue(d.field, d.expected)}</td>
                          <td class="diff-added">{d.field === 'body' ? '' : shownValue(d.field, d.actual)}</td>
                        </tr>
                      )}
                    </For>
                  </tbody>
                </table>
              </Show>
            )}
          </Show>
        )}
      </Show>
      <Show when={bodies().some((line) => line.kind !== 'same')}>
        <h3 class="traffic-subtitle">{t('traffic.compare.bodies')}</h3>
        <pre class="part-json diff">
          <For each={bodies()}>{(line) => <span class={`diff-${line.kind}`}>{`${line.kind === 'added' ? '+' : line.kind === 'removed' ? '-' : ' '} ${line.text}\n`}</span>}</For>
        </pre>
      </Show>
    </Dialog>
  );
}

type ReplayAnswer = { status: number; response?: Json; error?: string };

async function replayOnce(base: string, request: Json): Promise<ReplayAnswer> {
  const reply = await call(base, 'replay', { method: 'PUT', body: JSON.stringify(request) });
  if (reply.status === 200) {
    const response = json<Json>(reply);
    return { status: typeof response?.statusCode === 'number' ? response.statusCode : 200, ...(response === undefined ? {} : { response }) };
  }
  return { status: 0, error: (json<{ error?: string }>(reply)?.error ?? reply.text) || (reply.status === 0 ? t('traffic.unreachable') : `HTTP ${reply.status}`) };
}

export function ReplayDialog(props: { base: string; request: Json; onClose: () => void }) {
  const [answer, setAnswer] = createSignal<ReplayAnswer | undefined>();
  const [sending, setSending] = createSignal(false);
  const send = async () => {
    setSending(true);
    setAnswer(await replayOnce(props.base, props.request));
    setSending(false);
  };
  return (
    <Dialog
      open
      size="wide"
      title={t('traffic.replay.title')}
      onClose={props.onClose}
      footer={
        <>
          <button type="button" class="button" onClick={() => props.onClose()}>
            {t('traffic.close')}
          </button>
          <button type="button" class="button button-primary" disabled={sending()} onClick={() => void send()}>
            {answer() === undefined ? t('traffic.replay.send') : t('traffic.replay.again')}
          </button>
        </>
      }
    >
      <p class="banner banner-warn">{t('traffic.replay.warning', { target: `${String(props.request.method ?? 'GET')} ${String(props.request.path ?? '')}` })}</p>
      <Show when={sending()}>
        <p class="muted">{t('traffic.replay.sending')}</p>
      </Show>
      <Show when={answer()} keyed>
        {(a) => (
          <Show when={a.response} fallback={<p class="banner banner-bad" role="alert">{a.error}</p>}>
            {(response) => (
              <>
                <p role="status">{t('traffic.replay.answered', { status: a.status })}</p>
                <pre class="part-json">{prettyBody(bodyText(response().body)) || JSON.stringify(response(), null, 2)}</pre>
              </>
            )}
          </Show>
        )}
      </Show>
    </Dialog>
  );
}

export function RepeatDialog(props: { base: string; request: Json; onClose: () => void }) {
  const [iterations, setIterations] = createSignal('10');
  const [concurrency, setConcurrency] = createSignal('2');
  const [delay, setDelay] = createSignal('0');
  const [results, setResults] = createSignal<RepeatResult[]>([]);
  const [running, setRunning] = createSignal(false);
  const [total, setTotal] = createSignal(0);
  let abort: AbortController | undefined;
  onCleanup(() => abort?.abort());
  const options = () => repeatOptions(iterations(), concurrency(), delay());
  const start = async () => {
    const chosen = options();
    if (chosen === undefined) return;
    abort = new AbortController();
    setResults([]);
    setTotal(chosen.iterations);
    setRunning(true);
    await repeat(chosen, async () => (await replayOnce(props.base, props.request)).status, (r) => setResults((list) => [...list, r]), abort.signal);
    setRunning(false);
  };
  const summary = createMemo(() => {
    const counts = new Map<number, number>();
    for (const r of results()) counts.set(r.status, (counts.get(r.status) ?? 0) + 1);
    const times = results().map((r) => r.ms).sort((a, b) => a - b);
    return { counts: [...counts.entries()].sort((a, b) => a[0] - b[0]), median: times.length === 0 ? 0 : Math.round(times[Math.floor(times.length / 2)]!) };
  });
  return (
    <Dialog
      open
      title={t('traffic.repeat.title')}
      onClose={props.onClose}
      footer={
        <>
          <Show when={running()} fallback={<button type="button" class="button" onClick={() => props.onClose()}>{t('traffic.close')}</button>}>
            <button type="button" class="button button-danger" onClick={() => abort?.abort()}>
              {t('traffic.repeat.cancel')}
            </button>
          </Show>
          <button type="button" class="button button-primary" disabled={running() || options() === undefined} onClick={() => void start()}>
            {t('traffic.repeat.start')}
          </button>
        </>
      }
    >
      <p class="banner banner-warn">{t('traffic.repeat.warning')}</p>
      <div class="traffic-repeat-fields">
        <label class="field">
          <span>{t('traffic.repeat.iterations')}</span>
          <input inputmode="numeric" value={iterations()} onInput={(e) => setIterations(e.currentTarget.value)} />
        </label>
        <label class="field">
          <span>{t('traffic.repeat.concurrency')}</span>
          <input inputmode="numeric" value={concurrency()} onInput={(e) => setConcurrency(e.currentTarget.value)} />
        </label>
        <label class="field">
          <span>{t('traffic.repeat.delay')}</span>
          <input inputmode="numeric" value={delay()} onInput={(e) => setDelay(e.currentTarget.value)} />
        </label>
      </div>
      <Show when={options() === undefined}>
        <p class="field-error">{t('traffic.repeat.invalid', REPEAT_LIMITS)}</p>
      </Show>
      <Show when={total() > 0}>
        <progress class="traffic-progress" max={total()} value={results().length} aria-label={t('traffic.repeat.progress')} />
        <p role="status">{t('traffic.repeat.done', { done: results().length, total: total(), median: summary().median })}</p>
        <ul class="traffic-repeat-counts">
          <For each={summary().counts}>
            {([status, count]) => <li>{status === 0 ? t('traffic.repeat.failed', { count }) : t('traffic.repeat.status', { status, count })}</li>}
          </For>
        </ul>
      </Show>
    </Dialog>
  );
}

export function PromoteDialog(props: { base: string; method: string; path: string; onClose: () => void }) {
  const [method, setMethod] = createSignal(props.method);
  const [path, setPath] = createSignal(props.path);
  const [consolidate, setConsolidate] = createSignal(true);
  const [parameterize, setParameterize] = createSignal(true);
  const [busy, setBusy] = createSignal(false);
  const [created, setCreated] = createSignal<number | undefined>();
  const [error, setError] = createSignal<string | undefined>();
  const promote = async () => {
    setBusy(true);
    setError(undefined);
    const filter: Json = {};
    if (method().trim() !== '') filter.method = method().trim().toUpperCase();
    if (path().trim() !== '') filter.path = path().trim();
    const query = `recordings/promote?consolidate=${consolidate()}&parameterize=${parameterize()}`;
    const reply = await call(props.base, query, { method: 'PUT', body: Object.keys(filter).length === 0 ? '' : JSON.stringify(filter) });
    setBusy(false);
    if (reply.status === 201) {
      const list = json<unknown[]>(reply);
      setCreated(Array.isArray(list) ? list.length : 0);
    } else setError(reply.text.trim() || (reply.status === 0 ? t('traffic.unreachable') : `HTTP ${reply.status}`));
  };
  return (
    <Dialog
      open
      title={t('traffic.promote.title')}
      onClose={props.onClose}
      footer={
        <>
          <button type="button" class="button" onClick={() => props.onClose()}>
            {t('traffic.close')}
          </button>
          <button type="button" class="button button-primary" disabled={busy()} onClick={() => void promote()}>
            {t('traffic.promote.run')}
          </button>
        </>
      }
    >
      <p class="muted">{t('traffic.promote.note')}</p>
      <label class="field">
        <span>{t('traffic.promote.method')}</span>
        <input value={method()} placeholder={t('traffic.promote.any')} onInput={(e) => setMethod(e.currentTarget.value)} />
      </label>
      <label class="field">
        <span>{t('traffic.promote.path')}</span>
        <input value={path()} placeholder={t('traffic.promote.any')} onInput={(e) => setPath(e.currentTarget.value)} />
      </label>
      <label class="field-inline">
        <input type="checkbox" checked={consolidate()} onChange={(e) => setConsolidate(e.currentTarget.checked)} />
        <span>{t('traffic.promote.consolidate')}</span>
      </label>
      <label class="field-inline">
        <input type="checkbox" checked={parameterize()} onChange={(e) => setParameterize(e.currentTarget.checked)} />
        <span>{t('traffic.promote.parameterize')}</span>
      </label>
      <Show when={created() !== undefined}>
        {(_) => (
          <p class="banner banner-ok" role="status">
            {t('traffic.promote.created', { count: created() ?? 0 })}{' '}
            <button type="button" class="link-button" onClick={() => navigate('composer')}>
              {t('traffic.promote.toMocks')}
            </button>
          </p>
        )}
      </Show>
      <Show when={error()}>{(message) => <p class="banner banner-bad" role="alert">{message()}</p>}</Show>
    </Dialog>
  );
}

interface Closest {
  expectationId?: string;
  differingFieldCount?: number;
  differences?: Record<string, string[]>;
  remediation?: Record<string, string>;
}
interface Unmatched {
  timestamp?: string;
  method?: string;
  path?: string;
  closestExpectations?: Closest[];
}

export function UnmatchedDialog(props: { base: string; onClose: () => void }) {
  const [answer] = createResource(async () => {
    const reply = await call(props.base, 'explainUnmatched', { method: 'PUT', body: JSON.stringify({ limit: 20 }) });
    const body = json<{ unmatchedRequests?: Unmatched[]; error?: string }>(reply);
    if (reply.status !== 200 || body === undefined) return { error: body?.error ?? (reply.text || `HTTP ${reply.status}`) };
    return { requests: (body.unmatchedRequests ?? []).filter(isRecord) as Unmatched[] };
  });
  return (
    <Dialog open size="wide" title={t('traffic.unmatched.title')} onClose={props.onClose}>
      <Show when={answer()} fallback={<p class="muted">{t('traffic.loading')}</p>}>
        {(result) => (
          <Show when={'requests' in result() && (result() as { requests: Unmatched[] }).requests} fallback={<p class="banner banner-bad" role="alert">{(result() as { error?: string }).error}</p>}>
            {(requests) => (
              <Show when={requests().length > 0} fallback={<p>{t('traffic.unmatched.none')}</p>}>
                <For each={requests()}>
                  {(request) => (
                    <section class="traffic-unmatched">
                      <h3 class="traffic-subtitle">
                        <code>
                          {request.method ?? ''} {request.path ?? ''}
                        </code>{' '}
                        <span class="muted">{request.timestamp ?? ''}</span>
                      </h3>
                      <Show when={(request.closestExpectations ?? []).length > 0} fallback={<p class="muted">{t('traffic.unmatched.noExpectations')}</p>}>
                        <For each={(request.closestExpectations ?? []).slice(0, 3)}>
                          {(closest) => (
                            <div class="traffic-closest">
                              <p>{t('traffic.unmatched.closest', { id: closest.expectationId ?? '', count: closest.differingFieldCount ?? 0 })}</p>
                              <ul>
                                <For each={Object.entries(closest.differences ?? {})}>
                                  {([field, reasons]) => (
                                    <li>
                                      <code>{field}</code>: {reasons.join(' ')}
                                      <Show when={closest.remediation?.[field]}>{(hint) => <span class="muted"> {hint()}</span>}</Show>
                                    </li>
                                  )}
                                </For>
                              </ul>
                            </div>
                          )}
                        </For>
                      </Show>
                    </section>
                  )}
                </For>
              </Show>
            )}
          </Show>
        )}
      </Show>
    </Dialog>
  );
}

export function copyText(text: string): void {
  void navigator.clipboard.writeText(text).then(
    () => toast(t('traffic.copied'), 'success'),
    () => toast(t('traffic.copyFailed'), 'error'),
  );
}
