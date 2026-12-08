// The LLM conversation kind: the conversations the server holds (each a scenario of chained expectations), and a form
// for one: provider, path, model, per-session isolation, and turns, each matched on the conversation so far and
// answered with a completion, with optional chaos. Registering goes through the server's `create_llm_conversation` MCP
// tool; an edited conversation keeps its expectation ids, and one whose turn count changed replaces the old turns.
import { createEffect, createSignal, For, on, onMount, Show } from 'solid-js';
import { t } from '../../i18n/index.ts';
import { toast } from '../../kit/toast.ts';
import { McpSession } from '../../lib/kinds.ts';
import {
  type Conversation,
  conversationProblem,
  DEFAULT_PATHS,
  EMPTY_CONVERSATION,
  EMPTY_TURN,
  ISOLATION,
  mcpRequest,
  PROVIDERS,
  ROLES,
  type StoredConversation,
  storedConversations,
  toolArguments,
  type Turn,
} from '../../lib/llm.ts';
import { call, json } from '../../shell/api.ts';

/** `select`: the scenario of a conversation to open, such as the one of a turn picked from the mock list. */
export function LlmConversations(props: { base: string; select?: string | undefined }) {
  const [stored, setStored] = createSignal<StoredConversation[]>([]);
  const [editing, setEditing] = createSignal<StoredConversation | undefined>();
  const [form, setForm] = createSignal<Conversation>(structuredClone(EMPTY_CONVERSATION));
  const [code, setCode] = createSignal<'json' | 'mcp'>('json');
  const [busy, setBusy] = createSignal(false);
  const [failure, setFailure] = createSignal<string | undefined>();
  const session = new McpSession(async (body, id) => {
    const headers: Record<string, string> = { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' };
    if (id !== undefined) headers['Mcp-Session-Id'] = id;
    const answer = await call(props.base, 'mcp', { method: 'POST', headers, body: JSON.stringify(body) });
    return { status: answer.status, session: answer.headers.get('mcp-session-id'), json: json(answer) };
  });
  const refresh = async () => setStored(storedConversations(json(await call(props.base, 'retrieve?type=active_expectations&format=json', { method: 'PUT' }))));
  onMount(async () => {
    await refresh();
    const wanted = stored().find((c) => c.scenarioName === props.select);
    if (wanted !== undefined) edit(wanted);
  });

  // a turn picked from the list of mocks while this form is open opens its conversation
  createEffect(
    on(
      () => props.select,
      async (name) => {
        if (name === undefined) return;
        if (stored().every((c) => c.scenarioName !== name)) await refresh();
        const wanted = stored().find((c) => c.scenarioName === name);
        if (wanted !== undefined) edit(wanted);
      },
      { defer: true },
    ),
  );

  const set = (patch: Partial<Conversation>) => setForm((f) => ({ ...f, ...patch }));
  const turn = (index: number, patch: Partial<Turn>) => set({ turns: form().turns.map((x, i) => (i === index ? { ...x, ...patch } : x)) });
  const edit = (c: StoredConversation) => {
    setEditing(c);
    setForm(structuredClone(c.form));
    setFailure(undefined);
  };
  const startNew = () => {
    setEditing(undefined);
    setForm(structuredClone(EMPTY_CONVERSATION));
  };
  const replacing = () => editing() !== undefined && editing()!.ids.length !== form().turns.length;
  const args = () => toolArguments(form(), editing() !== undefined && !replacing() ? editing()!.ids : []);
  const problem = () => conversationProblem(form());

  const register = async () => {
    setBusy(true);
    setFailure(undefined);
    try {
      if (replacing()) for (const id of editing()!.ids) await call(props.base, 'clear?type=expectations', { method: 'PUT', body: JSON.stringify({ id }) });
      const answer = (await session.call('create_llm_conversation', args())) as { result?: { isError?: boolean; content?: { text?: string }[] } } | undefined;
      const text = answer?.result?.content?.[0]?.text ?? '';
      if (answer?.result?.isError === true || answer?.result === undefined) setFailure(text || t('mocks.llm.failed'));
      else {
        toast(t('mocks.llm.saved', { count: form().turns.length }), 'success');
        await refresh();
        const created = (JSON.parse(text) as { scenarioName?: string }).scenarioName;
        const again = stored().find((c) => c.scenarioName === created);
        if (again !== undefined) edit(again);
      }
    } catch {
      setFailure(t('mocks.llm.failed'));
    }
    setBusy(false);
  };

  const text = (label: string, value: string, onInput: (v: string) => void, extra: { placeholder?: string; inputMode?: 'numeric' | 'decimal' } = {}) => (
    <label class="field">
      <span>{label}</span>
      <input spellcheck={false} {...extra} value={value} onInput={(e) => onInput(e.currentTarget.value)} />
    </label>
  );

  return (
    <div class="mock-form">
      <section class="mock-section" aria-label={t('mocks.llm.list')}>
        <div class="filter-row">
          <h2 class="section-title">{t('mocks.llm.list')}</h2>
          <button type="button" class="button" onClick={() => void refresh()}>
            {t('mocks.llm.refresh')}
          </button>
          <button type="button" class="button" onClick={startNew}>
            {t('mocks.llm.new')}
          </button>
        </div>
        <Show when={stored().length > 0} fallback={<p class="muted">{t('mocks.llm.none')}</p>}>
          <ul class="picker-list">
            <For each={stored()}>
              {(c) => (
                <li>
                  <button type="button" class="row-button" aria-current={editing()?.scenarioName === c.scenarioName ? 'true' : undefined} onClick={() => edit(c)}>
                    <span class="method">{c.form.provider}</span>
                    <span class="path">{c.form.path}</span>
                    <span class="action">{t('mocks.llm.turns', { count: c.ids.length })}</span>
                  </button>
                </li>
              )}
            </For>
          </ul>
        </Show>
      </section>

      <fieldset class="mock-section">
        <legend>{t('mocks.llm.endpoint')}</legend>
        <div class="filter-row">
          <label class="field">
            <span>{t('mocks.llm.provider')}</span>
            <select
              value={form().provider}
              onChange={(e) => {
                const provider = e.currentTarget.value as Conversation['provider'];
                const was = DEFAULT_PATHS[form().provider];
                set({ provider, ...(form().path === was || form().path === '' ? { path: DEFAULT_PATHS[provider] ?? form().path } : {}) });
              }}
            >
              <For each={PROVIDERS}>{(p) => <option value={p}>{p}</option>}</For>
            </select>
          </label>
          <div class="field-grow">{text(t('mocks.path'), form().path, (path) => set({ path }))}</div>
          {text(t('mocks.llm.model'), form().model, (model) => set({ model }))}
        </div>
        <div class="filter-row">
          <label class="field">
            <span>{t('mocks.llm.isolate')}</span>
            <select value={form().isolateSource} onChange={(e) => set({ isolateSource: e.currentTarget.value as Conversation['isolateSource'] })}>
              <For each={ISOLATION}>{(s) => <option value={s}>{t(`mocks.llm.isolate.${s === '' ? 'none' : s}`)}</option>}</For>
            </select>
          </label>
          <Show when={form().isolateSource !== ''}>{text(t('mocks.llm.isolateName'), form().isolateName, (isolateName) => set({ isolateName }))}</Show>
        </div>
      </fieldset>

      <For each={form().turns}>
        {(x, index) => (
          <fieldset class="mock-section" aria-label={t('mocks.llm.turn', { n: index() + 1 })}>
            <legend>{t('mocks.llm.turn', { n: index() + 1 })}</legend>
            <p class="muted">{t('mocks.llm.matchNote')}</p>
            <div class="filter-row">
              {text(t('mocks.llm.turnIndex'), x.turnIndex, (turnIndex) => turn(index(), { turnIndex }), { inputMode: 'numeric', placeholder: t('mocks.llm.anyTurn') })}
              {text(t('mocks.llm.contains'), x.contains, (contains) => turn(index(), { contains }))}
              {text(t('mocks.llm.regex'), x.regex, (regex) => turn(index(), { regex }))}
            </div>
            <div class="filter-row">
              <label class="field">
                <span>{t('mocks.llm.role')}</span>
                <select value={x.role} onChange={(e) => turn(index(), { role: e.currentTarget.value as Turn['role'] })}>
                  <For each={ROLES}>{(r) => <option value={r}>{r === '' ? t('mocks.llm.anyRole') : r}</option>}</For>
                </select>
              </label>
              {text(t('mocks.llm.toolResult'), x.toolResult, (toolResult) => turn(index(), { toolResult }))}
            </div>
            <label class="field">
              <span>{t('mocks.llm.text')}</span>
              <textarea rows="3" value={x.text} onInput={(e) => turn(index(), { text: e.currentTarget.value })} />
            </label>
            <label class="field">
              <span>{t('mocks.llm.toolCalls')}</span>
              <textarea rows="2" class="code" spellcheck={false} placeholder={TOOL_CALLS_EXAMPLE} value={x.toolCalls} onInput={(e) => turn(index(), { toolCalls: e.currentTarget.value })} />
            </label>
            <div class="filter-row">
              {text(t('mocks.llm.stopReason'), x.stopReason, (stopReason) => turn(index(), { stopReason }))}
              <label class="field-inline">
                <input type="checkbox" checked={x.streaming} onChange={(e) => turn(index(), { streaming: e.currentTarget.checked })} />
                <span>{t('mocks.llm.streaming')}</span>
              </label>
            </div>
            <div class="filter-row">
              {text(t('mocks.chaos.status'), x.errorStatus, (errorStatus) => turn(index(), { errorStatus }), { inputMode: 'numeric', placeholder: t('mocks.llm.noError') })}
              <Show when={x.errorStatus !== ''}>
                {text(t('mocks.chaos.probability'), x.errorProbability, (errorProbability) => turn(index(), { errorProbability }), { inputMode: 'decimal' })}
                {text(t('mocks.chaos.retryAfter'), x.retryAfter, (retryAfter) => turn(index(), { retryAfter }))}
              </Show>
            </div>
            <button type="button" class="link-button" disabled={form().turns.length === 1} onClick={() => set({ turns: form().turns.filter((_, i) => i !== index()) })}>
              {t('mocks.extras.remove')}
            </button>
          </fieldset>
        )}
      </For>
      <div>
        <button type="button" class="button" onClick={() => set({ turns: [...form().turns, { ...EMPTY_TURN, turnIndex: String(form().turns.length) }] })}>
          {t('mocks.llm.addTurn')}
        </button>
      </div>

      <section class="mock-review" aria-label={t('mocks.review.title')}>
        <div class="tabs" role="tablist">
          <button type="button" role="tab" class="tab" aria-selected={code() === 'json'} onClick={() => setCode('json')}>
            {t('mocks.review.tab.json')}
          </button>
          <button type="button" role="tab" class="tab" aria-selected={code() === 'mcp'} onClick={() => setCode('mcp')}>
            {t('mocks.llm.tab.mcp')}
          </button>
        </div>
        <Show when={problem() === undefined} fallback={<p class="field-error">{t(problem()!)}</p>}>
          <pre class="part-json" role="tabpanel">
            {JSON.stringify(code() === 'json' ? args() : mcpRequest(args()), null, 2)}
          </pre>
        </Show>
      </section>
      <Show when={failure()}>{(f) => <p class="field-error" role="alert">{f()}</p>}</Show>
      <div class="detail-actions">
        <button type="button" class="button button-primary" disabled={busy() || problem() !== undefined} onClick={() => void register()}>
          {editing() === undefined ? t('mocks.register') : replacing() ? t('mocks.llm.replace', { count: form().turns.length }) : t('mocks.llm.update', { count: form().turns.length })}
        </button>
      </div>
    </div>
  );
}

/** A code sample, not translated. */
const TOOL_CALLS_EXAMPLE = '[{"name": "get_weather", "arguments": {"city": "Paris"}}]';
