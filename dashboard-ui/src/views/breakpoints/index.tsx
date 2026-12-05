// Breakpoints: matchers registered under this page's callback WebSocket client, and the exchanges and stream frames
// the server holds for it, each continued, changed or ended from here. Matchers are listed from
// `GET /mockserver/breakpoint/matchers` every 5 seconds while shown; held items arrive on the socket (session.ts).
// `#/breakpoints?method=GET&path=/orders/7` fills the form, for a hand-off from a log row.
import { createSignal, For, onCleanup, Show } from 'solid-js';
import { createStore } from 'solid-js/store';
import { language, loadMessages, t } from '../../i18n/index.ts';
import { Dialog } from '../../kit/Dialog.tsx';
import { toast } from '../../kit/toast.ts';
import {
  abortResponse,
  applyScope,
  base64ToUtf8,
  catchAll,
  emptyMatcher,
  type Exchange,
  FRAME_ACTIONS,
  type FrameAction,
  frameDecision,
  matcherProblems,
  PHASES,
  readMatchers,
  type Registered,
  registration,
  requestDecision,
  responseDecision,
  type StreamFrame,
  summary,
  utf8ToBase64,
} from '../../lib/breakpoints.ts';
import type { Messages } from '../../lib/i18n/catalogue.ts';
import { htmlLang } from '../../lib/i18n/language.ts';
import { call, json, poll } from '../../shell/api.ts';
import { useFeed } from '../../shell/feedContext.ts';
import { query } from '../../shell/router.ts';
import './breakpoints.css';
import { sessionFor } from './session.ts';

await loadMessages(import.meta.glob<Messages>('./i18n/*.json', { import: 'default' }));

const POLL_MS = 5_000;
const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'];
const PREVIEW = 120;

type Tab = 'matchers' | 'exchanges' | 'streams';

/** What a dialog edits: a held exchange as JSON, or a frame's text for MODIFY or INJECT. */
type Editing = { kind: 'exchange'; exchange: Exchange; text: string } | { kind: 'frame'; frame: StreamFrame; action: 'MODIFY' | 'INJECT'; text: string };

function editTitle(editing: Editing | undefined): string {
  if (editing === undefined) return '';
  if (editing.kind === 'frame') return t(editing.action === 'INJECT' ? 'bp.edit.inject' : 'bp.edit.frame');
  return t(editing.exchange.phase === 'RESPONSE' ? 'bp.edit.response' : 'bp.edit.request');
}

function preview(frame: StreamFrame): string {
  const text = base64ToUtf8(frame.body);
  if (text === undefined) return t('bp.binary', { bytes: Math.floor((frame.body.length * 3) / 4) });
  return text.length > PREVIEW ? `${text.slice(0, PREVIEW)}…` : text;
}

export default function Breakpoints() {
  const feed = useFeed();
  const session = sessionFor(feed.base);
  const [tab, setTab] = createSignal<Tab>('matchers');
  const [form, setForm] = createStore(emptyMatcher());
  const [scope, setScope] = createSignal('');
  const [matchers, setMatchers] = createSignal<Registered[]>([]);
  const [error, setError] = createSignal<string | undefined>();
  const [confirming, setConfirming] = createSignal(false);
  const [editing, setEditing] = createSignal<Editing | undefined>();
  const [editError, setEditError] = createSignal<string | undefined>();
  const locale = () => htmlLang(language());
  const time = (at: number) => new Intl.DateTimeFormat(locale(), { timeStyle: 'medium' }).format(at);
  const problems = () => matcherProblems(form);
  const connected = () => session.state() === 'open' && session.clientId() !== undefined;
  const paused = () => session.exchanges().length + session.frames().length;

  const initial = query();
  if (initial.get('method') !== null || initial.get('path') !== null) {
    setForm({ method: (initial.get('method') ?? '').toUpperCase(), path: initial.get('path') ?? '' });
  }

  const refresh = async () => {
    const answer = await call(feed.base, 'breakpoint/matchers');
    const list = answer.status === 200 ? readMatchers(json(answer)) : undefined;
    if (list === undefined) {
      setError(answer.status === 0 ? t('bp.unreachable') : answer.text.trim() || `HTTP ${answer.status}`);
      return;
    }
    setError(undefined);
    setMatchers(list);
  };
  const stop = poll(refresh, POLL_MS);
  onCleanup(stop);

  const register = async () => {
    const id = session.clientId();
    if (id === undefined) return;
    const answer = await call(feed.base, 'breakpoint/matcher', { method: 'PUT', body: JSON.stringify(registration(form, id)) });
    if (answer.status === 201 || answer.status === 200) {
      toast(t('bp.registered'), 'success');
      await refresh();
    } else {
      const body = json<{ error?: string }>(answer);
      setError(body?.error ?? (answer.text.trim() || `HTTP ${answer.status}`));
    }
  };
  const remove = async (id: string) => {
    await call(feed.base, 'breakpoint/matcher/remove', { method: 'PUT', body: JSON.stringify({ id }) });
    await refresh();
  };
  const clear = async () => {
    await call(feed.base, 'breakpoint/matcher/clear', { method: 'PUT' });
    await refresh();
  };
  const send = (correlationId: string, frame: string) => {
    if (!session.decide(correlationId, frame)) toast(t('bp.notSent'), 'error');
  };
  const saveEdit = () => {
    const current = editing();
    if (current === undefined) return;
    if (current.kind === 'frame') {
      send(current.frame.correlationId, frameDecision(current.frame.correlationId, current.action, utf8ToBase64(current.text)));
      setEditing(undefined);
      return;
    }
    let value: unknown;
    try {
      value = JSON.parse(current.text);
    } catch {
      setEditError(t('bp.edit.invalid'));
      return;
    }
    if (value === null || typeof value !== 'object' || Array.isArray(value)) {
      setEditError(t('bp.edit.invalid'));
      return;
    }
    const e = current.exchange;
    send(e.correlationId, e.phase === 'REQUEST' ? requestDecision(e, value as Record<string, unknown>) : responseDecision(e, value as Record<string, unknown>));
    setEditing(undefined);
  };

  return (
    <section class="page breakpoints">
      <h1>{t('view.breakpoints.title')}</h1>
      <div class="bp-head">
        <span class={`chip bp-connection bp-${session.state()}`} title={session.clientId() ? t('bp.clientId', { id: session.clientId()! }) : undefined}>
          <span class="dot" />
          {t(`bp.state.${session.state()}`)}
        </span>
        <span class="chip">{t('bp.paused', { count: paused() })}</span>
      </div>

      <For each={session.notices()}>
        {(notice) => (
          <div class="banner banner-warn bp-notice" role="status">
            <p>{t(`bp.notice.${notice.key}`)}</p>
            <div class="banner-actions">
              <button type="button" class="button" onClick={() => session.dismiss(notice.id)}>
                {t('bp.dismiss')}
              </button>
            </div>
          </div>
        )}
      </For>
      <Show when={error()}>
        {(message) => (
          <div class="banner banner-bad" role="alert">
            <p>{message()}</p>
            <div class="banner-actions">
              <button type="button" class="button" onClick={() => setError(undefined)}>
                {t('bp.dismiss')}
              </button>
            </div>
          </div>
        )}
      </Show>

      <div class="tabs" role="tablist" aria-label={t('bp.tabs')}>
        <button type="button" role="tab" class="tab" aria-selected={tab() === 'matchers'} onClick={() => setTab('matchers')}>
          {t('bp.tab.matchers', { count: matchers().length })}
        </button>
        <button type="button" role="tab" class="tab" aria-selected={tab() === 'exchanges'} onClick={() => setTab('exchanges')}>
          {t('bp.tab.exchanges', { count: session.exchanges().length })}
        </button>
        <button type="button" role="tab" class="tab" aria-selected={tab() === 'streams'} onClick={() => setTab('streams')}>
          {t('bp.tab.streams', { count: session.frames().length })}
        </button>
      </div>

      <Show when={tab() === 'matchers'}>
        <form
          class="bp-scope"
          onSubmit={(e) => {
            e.preventDefault();
            setForm(applyScope({ ...form, phases: [...form.phases] }, scope()));
          }}
        >
          <label class="field field-grow">
            <span>{t('bp.scope')}</span>
            <input value={scope()} placeholder={t('bp.scopePlaceholder', { example: 'method:POST path:/orders/* status:>=500' })} onInput={(e) => setScope(e.currentTarget.value)} />
          </label>
          <button type="submit" class="button">
            {t('bp.applyScope')}
          </button>
        </form>

        <form
          class="bp-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (!connected() || problems().length > 0) return;
            if (catchAll(form)) setConfirming(true);
            else void register();
          }}
        >
          <div class="bp-row">
            <label class="field">
              <span>{t('bp.method')}</span>
              <select value={form.method} onChange={(e) => setForm('method', e.currentTarget.value)}>
                <option value="">{t('bp.anyMethod')}</option>
                <For each={METHODS}>{(m) => <option value={m}>{m}</option>}</For>
              </select>
            </label>
            <label class="field field-grow">
              <span>{t('bp.path')}</span>
              <input value={form.path} placeholder={t('bp.pathPlaceholder')} aria-invalid={problems().includes('path')} onInput={(e) => setForm('path', e.currentTarget.value)} />
            </label>
            <label class="field">
              <span>{t('bp.skip')}</span>
              <input type="number" min="0" value={form.skip} onInput={(e) => setForm('skip', e.currentTarget.value)} />
            </label>
            <label class="field">
              <span>{t('bp.statusMin')}</span>
              <input type="number" min="100" max="599" value={form.statusMin} onInput={(e) => setForm('statusMin', e.currentTarget.value)} />
            </label>
            <label class="field">
              <span>{t('bp.statusMax')}</span>
              <input type="number" min="100" max="599" value={form.statusMax} onInput={(e) => setForm('statusMax', e.currentTarget.value)} />
            </label>
          </div>
          <div class="bp-row">
            <label class="field field-grow">
              <span>{t('bp.headers')}</span>
              <textarea rows="2" value={form.headers} placeholder={t('bp.headersPlaceholder')} onInput={(e) => setForm('headers', e.currentTarget.value)} />
            </label>
            <label class="field field-grow">
              <span>{t('bp.query')}</span>
              <textarea rows="2" value={form.query} placeholder={t('bp.queryPlaceholder')} onInput={(e) => setForm('query', e.currentTarget.value)} />
            </label>
            <label class="field field-grow">
              <span>{t('bp.cookies')}</span>
              <textarea rows="2" value={form.cookies} placeholder={t('bp.cookiesPlaceholder')} onInput={(e) => setForm('cookies', e.currentTarget.value)} />
            </label>
          </div>
          <fieldset class="bp-phases">
            <legend>{t('bp.phases')}</legend>
            <For each={PHASES}>
              {(phase) => (
                <label class="field-inline" title={t(`bp.phaseHint.${phase}`)}>
                  <input
                    type="checkbox"
                    checked={form.phases.includes(phase)}
                    onChange={(e) =>
                      setForm('phases', (list) => (e.currentTarget.checked ? [...list, phase] : list.filter((p) => p !== phase)))
                    }
                  />
                  <span>{t(`bp.phase.${phase}`)}</span>
                </label>
              )}
            </For>
          </fieldset>
          <For each={problems()}>{(problem) => <p class="field-error">{t(`bp.problem.${problem}`)}</p>}</For>
          <div class="bp-actions">
            <button type="submit" class="button button-primary" disabled={!connected() || problems().length > 0}>
              {t('bp.register')}
            </button>
            <Show when={!connected()}>
              <span class="muted">{t('bp.waitConnection')}</span>
            </Show>
          </div>
        </form>

        <div class="bp-list-head">
          <h2 class="section-title">{t('bp.registeredTitle')}</h2>
          <button type="button" class="button" onClick={() => void refresh()}>
            {t('bp.refresh')}
          </button>
          <button type="button" class="button button-danger" disabled={matchers().length === 0} onClick={() => void clear()}>
            {t('bp.clear')}
          </button>
        </div>
        <Show when={matchers().length > 0} fallback={<p class="muted">{t('bp.noMatchers')}</p>}>
          <table class="table bp-matchers">
            <thead>
              <tr>
                <th scope="col">{t('bp.col.id')}</th>
                <th scope="col">{t('bp.col.matcher')}</th>
                <th scope="col">{t('bp.col.phases')}</th>
                <th scope="col">{t('bp.col.skip')}</th>
                <th scope="col">{t('bp.col.owner')}</th>
                <th scope="col">
                  <span class="visually-hidden">{t('bp.remove')}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              <For each={matchers()}>
                {(m) => (
                  <tr>
                    <td>
                      <code title={m.id}>{m.id.slice(0, 8)}</code>
                    </td>
                    <td>
                      <code>{summary(m.request)}</code>
                      <Show when={m.statusMin !== undefined || m.statusMax !== undefined}>
                        <span class="muted"> {t('bp.statusRange', { min: m.statusMin ?? 100, max: m.statusMax ?? 599 })}</span>
                      </Show>
                    </td>
                    <td>{m.phases.map((p) => t(`bp.phase.${p}`)).join(', ')}</td>
                    <td>{m.skip ?? 0}</td>
                    <td>{m.clientId === session.clientId() ? t('bp.owner.page') : t('bp.owner.other')}</td>
                    <td>
                      <button type="button" class="button" onClick={() => void remove(m.id)}>
                        {t('bp.remove')}
                      </button>
                    </td>
                  </tr>
                )}
              </For>
            </tbody>
          </table>
        </Show>
      </Show>

      <Show when={tab() === 'exchanges'}>
        <Show when={session.exchanges().length > 0} fallback={<p class="muted">{t('bp.noExchanges')}</p>}>
          <table class="table bp-exchanges">
            <thead>
              <tr>
                <th scope="col">{t('bp.col.time')}</th>
                <th scope="col">{t('bp.col.phase')}</th>
                <th scope="col">{t('bp.col.what')}</th>
                <th scope="col">{t('bp.col.path')}</th>
                <th scope="col">{t('bp.col.actions')}</th>
              </tr>
            </thead>
            <tbody>
              <For each={session.exchanges()}>
                {(e) => (
                  <tr>
                    <td>{time(e.at)}</td>
                    <td>{t(`bp.phase.${e.phase}`)}</td>
                    <td>
                      <code>{e.phase === 'REQUEST' ? String(e.request.method ?? '') : String(e.response?.statusCode ?? 200)}</code>
                    </td>
                    <td>
                      <code>{String(e.request.path ?? '')}</code>
                    </td>
                    <td class="bp-buttons">
                      <button type="button" class="button button-primary" onClick={() => send(e.correlationId, e.phase === 'REQUEST' ? requestDecision(e) : responseDecision(e, e.response ?? {}))}>
                        {t('bp.continue')}
                      </button>
                      <button
                        type="button"
                        class="button"
                        onClick={() => {
                          setEditError(undefined);
                          setEditing({ kind: 'exchange', exchange: e, text: JSON.stringify(e.phase === 'REQUEST' ? e.request : e.response, null, 2) });
                        }}
                      >
                        {t('bp.modify')}
                      </button>
                      <Show when={e.phase === 'REQUEST'}>
                        <button type="button" class="button button-danger" title={t('bp.abortHint')} onClick={() => send(e.correlationId, responseDecision(e, abortResponse()))}>
                          {t('bp.abort')}
                        </button>
                      </Show>
                    </td>
                  </tr>
                )}
              </For>
            </tbody>
          </table>
        </Show>
      </Show>

      <Show when={tab() === 'streams'}>
        <Show when={session.frames().length > 0} fallback={<p class="muted">{t('bp.noFrames')}</p>}>
          <table class="table bp-frames">
            <thead>
              <tr>
                <th scope="col">{t('bp.col.phase')}</th>
                <th scope="col">{t('bp.col.direction')}</th>
                <th scope="col">{t('bp.col.stream')}</th>
                <th scope="col">{t('bp.col.sequence')}</th>
                <th scope="col">{t('bp.col.path')}</th>
                <th scope="col">{t('bp.col.body')}</th>
                <th scope="col">{t('bp.col.actions')}</th>
              </tr>
            </thead>
            <tbody>
              <For each={session.frames()}>
                {(f) => (
                  <tr>
                    <td>{t(`bp.phase.${f.phase}`)}</td>
                    <td>{f.direction === 'INBOUND' ? t('bp.direction.in') : t('bp.direction.out')}</td>
                    <td>
                      <code title={f.streamId}>{f.streamId.slice(0, 8)}</code>
                    </td>
                    <td>{f.sequence}</td>
                    <td>
                      <code>{[f.method, f.path].filter(Boolean).join(' ')}</code>
                    </td>
                    <td>
                      <code class="bp-body">{preview(f)}</code>
                    </td>
                    <td class="bp-buttons">
                      <For each={FRAME_ACTIONS}>
                        {(action: FrameAction) => (
                          <button
                            type="button"
                            class={`button ${action === 'CONTINUE' ? 'button-primary' : action === 'DROP' || action === 'CLOSE' ? 'button-danger' : ''}`}
                            title={t(`bp.frameHint.${action}`)}
                            onClick={() => {
                              if (action === 'MODIFY' || action === 'INJECT') {
                                setEditing({ kind: 'frame', frame: f, action, text: action === 'MODIFY' ? (base64ToUtf8(f.body) ?? '') : '' });
                              } else send(f.correlationId, frameDecision(f.correlationId, action));
                            }}
                          >
                            {t(`bp.frame.${action}`)}
                          </button>
                        )}
                      </For>
                    </td>
                  </tr>
                )}
              </For>
            </tbody>
          </table>
        </Show>
      </Show>

      <Dialog
        open={confirming()}
        onClose={() => setConfirming(false)}
        title={t('bp.catchAll.title')}
        footer={
          <>
            <button type="button" class="button" onClick={() => setConfirming(false)}>
              {t('bp.cancel')}
            </button>
            <button
              type="button"
              class="button button-danger"
              onClick={() => {
                setConfirming(false);
                void register();
              }}
            >
              {t('bp.catchAll.confirm')}
            </button>
          </>
        }
      >
        <p>{t('bp.catchAll.body')}</p>
      </Dialog>

      <Dialog
        open={editing() !== undefined}
        onClose={() => setEditing(undefined)}
        size="wide"
        title={editTitle(editing())}
        footer={
          <>
            <button type="button" class="button" onClick={() => setEditing(undefined)}>
              {t('bp.cancel')}
            </button>
            <button type="button" class="button button-primary" onClick={saveEdit}>
              {t('bp.send')}
            </button>
          </>
        }
      >
        <textarea
          class="bp-editor"
          rows="16"
          spellcheck={false}
          aria-label={t('bp.edit.text')}
          value={editing()?.text ?? ''}
          onInput={(e) => {
            const current = editing();
            if (current !== undefined) setEditing({ ...current, text: e.currentTarget.value });
          }}
        />
        <Show when={editError()}>{(m) => <p class="field-error">{m()}</p>}</Show>
      </Dialog>
    </section>
  );
}
