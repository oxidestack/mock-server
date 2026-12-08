// AsyncAPI: what the server loaded (the spec, its channels, the broker connections and the messages recorded), loading
// a spec, HTTP expectations written from a spec's channels, and a check that messages arrived on a channel.
import { createSignal, For, lazy, Match, onMount, Show, Suspense, Switch } from 'solid-js';
import { loadMessages, t } from '../../i18n/index.ts';
import { Dialog } from '../../kit/Dialog.tsx';
import { toast } from '../../kit/toast.ts';
import { type AsyncStatus, COUNT_MODES, EMPTY_VERIFY, httpExpectationsBody, readStatus, readVerify, shorten, verifyBody, type VerifyForm, type VerifyVerdict } from '../../lib/asyncapi.ts';
import type { Messages } from '../../lib/i18n/catalogue.ts';
import { call, json } from '../../shell/api.ts';
import type { ToolProps } from '../../shell/ToolsMenu.tsx';

await loadMessages(import.meta.glob<Messages>('./i18n/*.json', { import: 'default' }));

const ImportForm = lazy(() => import('../import/index.tsx').then((m) => ({ default: m.ImportForm })));

const PREFIX_EXAMPLE = '/events';
const PATH_EXAMPLE = '$.id';
const TABS = ['status', 'load', 'http', 'verify'] as const;
type Tab = (typeof TABS)[number];

function Status(props: { base: string }) {
  const [status, setStatus] = createSignal<AsyncStatus | undefined>();
  const [note, setNote] = createSignal<string | undefined>();
  const refresh = async () => {
    const answer = await call(props.base, 'asyncapi');
    if (answer.status === 501) setNote(t('async.tool.unavailable'));
    else if (answer.status === 0) setNote(t('async.tool.unreachable'));
    else setNote(undefined);
    setStatus(answer.status === 200 ? readStatus(json(answer)) : undefined);
  };
  onMount(() => void refresh());
  return (
    <div class="mock-form">
      <div class="detail-actions">
        <button type="button" class="button" onClick={() => void refresh()}>
          {t('async.tool.refresh')}
        </button>
      </div>
      <Show when={note()}>{(n) => <p class="muted">{n()}</p>}</Show>
      <Show when={status()}>
        {(s) => (
          <Show when={s().loaded} fallback={<p class="muted">{t('async.tool.none')}</p>}>
            <p>
              <strong>{s().title}</strong> <span class="muted">{s().version}</span>
            </p>
            <p class="muted">{t('async.tool.connections', { publishers: s().publishers, subscribers: s().subscribers })}</p>
            <Show when={s().lastPublishFailure}>{(f) => <p class="field-error">{t('async.tool.publishFailure', { error: f() })}</p>}</Show>
            <table class="table">
              <thead>
                <tr>
                  <th>{t('async.tool.channel')}</th>
                  <th>{t('async.tool.schema')}</th>
                  <th>{t('async.tool.examples')}</th>
                </tr>
              </thead>
              <tbody>
                <For each={s().channels}>
                  {(c) => (
                    <tr>
                      <td>
                        <code>{c.name}</code>
                      </td>
                      <td>{c.hasSchema ? t('async.tool.yes') : t('async.tool.no')}</td>
                      <td>{c.examples}</td>
                    </tr>
                  )}
                </For>
              </tbody>
            </table>
            <h3 class="section-title">{t('async.tool.recorded', { count: s().recorded.length })}</h3>
            <table class="table">
              <thead>
                <tr>
                  <th>{t('async.tool.channel')}</th>
                  <th>{t('async.tool.payload')}</th>
                  <th>{t('async.tool.valid')}</th>
                </tr>
              </thead>
              <tbody>
                <For each={s().recorded.slice(-50).reverse()}>
                  {(m) => (
                    <tr>
                      <td>
                        <code>{m.channel}</code>
                      </td>
                      <td>
                        <code>{shorten(m.payload ?? '', 100)}</code>
                      </td>
                      <td>{m.valid === undefined ? '' : m.valid ? t('async.tool.yes') : (m.errors ?? t('async.tool.no'))}</td>
                    </tr>
                  )}
                </For>
              </tbody>
            </table>
          </Show>
        )}
      </Show>
    </div>
  );
}

function Http(props: { base: string }) {
  const [spec, setSpec] = createSignal('');
  const [prefix, setPrefix] = createSignal('');
  const [error, setError] = createSignal<string | undefined>();
  const [created, setCreated] = createSignal<{ method: string; path: string }[] | undefined>();
  const [busy, setBusy] = createSignal(false);
  const run = async () => {
    setBusy(true);
    setError(undefined);
    setCreated(undefined);
    const answer = await call(props.base, 'asyncapi/http', { method: 'PUT', body: httpExpectationsBody(spec(), prefix()) });
    setBusy(false);
    const body = json<unknown>(answer);
    if (answer.status === 201 && Array.isArray(body)) {
      setCreated(
        body.map((e: { httpRequest?: { method?: unknown; path?: unknown } }) => ({ method: String(e.httpRequest?.method ?? ''), path: String(e.httpRequest?.path ?? '') })),
      );
      toast(t('async.tool.http.done'), 'success');
    } else setError(answer.status === 0 ? t('async.tool.unreachable') : ((body as { error?: string } | undefined)?.error ?? (answer.text.trim() || `HTTP ${answer.status}`)));
  };
  return (
    <form
      class="mock-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (spec().trim() !== '' && !busy()) void run();
      }}
    >
      <p class="muted">{t('async.tool.http.about')}</p>
      <label class="field">
        <span>{t('async.tool.http.spec')}</span>
        <textarea rows={10} class="code" spellcheck={false} value={spec()} onInput={(e) => setSpec(e.currentTarget.value)} />
      </label>
      <label class="field">
        <span>{t('async.tool.http.prefix')}</span>
        <input spellcheck={false} value={prefix()} placeholder={PREFIX_EXAMPLE} onInput={(e) => setPrefix(e.currentTarget.value)} />
      </label>
      <Show when={error()}>
        {(e) => (
          <p class="field-error" role="alert">
            {e()}
          </p>
        )}
      </Show>
      <div class="detail-actions">
        <button type="submit" class="button button-primary" disabled={spec().trim() === '' || busy()}>
          {t('async.tool.http.run')}
        </button>
      </div>
      <Show when={created()}>
        {(items) => (
          <section aria-label={t('async.tool.http.result')}>
            <p role="status">{t('async.tool.http.count', { count: items().length })}</p>
            <ul>
              <For each={items()}>
                {(i) => (
                  <li>
                    <code>
                      {i.method} {i.path}
                    </code>
                  </li>
                )}
              </For>
            </ul>
          </section>
        )}
      </Show>
    </form>
  );
}

function Verify(props: { base: string }) {
  const [form, setForm] = createSignal<VerifyForm>(EMPTY_VERIFY);
  const [verdict, setVerdict] = createSignal<VerifyVerdict | undefined>();
  const [busy, setBusy] = createSignal(false);
  const set = (patch: Partial<VerifyForm>) => setForm((f) => ({ ...f, ...patch }));
  const built = () => verifyBody(form());
  const run = async () => {
    const b = built();
    if (b.body === undefined) return;
    setBusy(true);
    const answer = await call(props.base, 'asyncapi/verify', { method: 'PUT', body: JSON.stringify(b.body) });
    setBusy(false);
    setVerdict(answer.status === 0 ? { kind: 'error', message: t('async.tool.unreachable') } : readVerify(answer.status, answer.text));
  };
  return (
    <form
      class="mock-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (built().problem === undefined && !busy()) void run();
      }}
    >
      <p class="muted">{t('async.tool.verify.about')}</p>
      <div class="filter-row">
        <label class="field field-grow">
          <span>{t('async.tool.channel')}</span>
          <input spellcheck={false} value={form().channel} onInput={(e) => set({ channel: e.currentTarget.value })} />
        </label>
        <label class="field">
          <span>{t('async.tool.verify.mode')}</span>
          <select value={form().mode} onChange={(e) => set({ mode: e.currentTarget.value as VerifyForm['mode'] })}>
            <For each={COUNT_MODES}>{(m) => <option value={m}>{t(`async.tool.verify.mode.${m}`)}</option>}</For>
          </select>
        </label>
        <label class="field">
          <span>{t('async.tool.verify.count')}</span>
          <input inputmode="numeric" value={form().count} onInput={(e) => set({ count: e.currentTarget.value })} />
        </label>
      </div>
      <label class="field">
        <span>{t('async.tool.verify.substring')}</span>
        <input spellcheck={false} value={form().substring} onInput={(e) => set({ substring: e.currentTarget.value })} />
      </label>
      <div class="filter-row">
        <label class="field field-grow">
          <span>{t('async.tool.verify.jsonPath')}</span>
          <input spellcheck={false} value={form().jsonPath} placeholder={PATH_EXAMPLE} onInput={(e) => set({ jsonPath: e.currentTarget.value })} />
        </label>
        <label class="field field-grow">
          <span>{t('async.tool.verify.expected')}</span>
          <input spellcheck={false} value={form().expected} onInput={(e) => set({ expected: e.currentTarget.value })} />
        </label>
      </div>
      <Show when={built().problem}>{(p) => <p class="field-error">{t(`async.tool.verify.problem.${p()}`)}</p>}</Show>
      <div class="detail-actions">
        <button type="submit" class="button button-primary" disabled={built().problem !== undefined || busy()}>
          {t('async.tool.verify.run')}
        </button>
      </div>
      <Show when={verdict()}>
        {(v) => (
          <Switch>
            <Match when={v().kind === 'passed'}>
              <p role="status" class="severity-ok">
                {t('async.tool.verify.passed')}
              </p>
            </Match>
            <Match when={v().kind === 'failed'}>
              <p role="alert" class="severity-error">
                {t('async.tool.verify.failed')}
              </p>
              <pre class="part-json">{(v() as Extract<VerifyVerdict, { kind: 'failed' }>).report}</pre>
            </Match>
            <Match when={v().kind === 'error'}>
              <p class="field-error" role="alert">
                {(v() as Extract<VerifyVerdict, { kind: 'error' }>).message}
              </p>
            </Match>
          </Switch>
        )}
      </Show>
    </form>
  );
}

export default function AsyncApiDialog(props: ToolProps) {
  const [tab, setTab] = createSignal<Tab>('status');
  return (
    <Dialog open size="wide" title={t('async.tool.title')} onClose={props.onClose}>
      <div class="tabs" role="tablist">
        <For each={TABS}>
          {(id) => (
            <button type="button" role="tab" class="tab" aria-selected={tab() === id} onClick={() => setTab(id)}>
              {t(`async.tool.tab.${id}`)}
            </button>
          )}
        </For>
      </div>
      <div role="tabpanel" aria-label={t(`async.tool.tab.${tab()}`)}>
        <Switch>
          <Match when={tab() === 'status'}>
            <Status base={props.base} />
          </Match>
          <Match when={tab() === 'load'}>
            <Suspense fallback={<p class="muted">{t('shell.loading')}</p>}>
              <ImportForm base={props.base} format="asyncapi" />
            </Suspense>
          </Match>
          <Match when={tab() === 'http'}>
            <Http base={props.base} />
          </Match>
          <Match when={tab() === 'verify'}>
            <Verify base={props.base} />
          </Match>
        </Switch>
      </div>
    </Dialog>
  );
}
