// The kinds of mock the advanced form edits besides plain HTTP: gRPC (a method of a loaded descriptor set, picked from
// the server's services, matched on its path with the message as JSON), DNS (a question and the records that answer
// it), and MCP (the HTTP form, beside the MCP tools the server derives from the mocks, refreshed every 5 s).
import { createSignal, For, onCleanup, onMount, Show } from 'solid-js';
import { t } from '../../i18n/index.ts';
import { DNS_CLASSES, DNS_CODES, DNS_TYPES, type DnsForm, grpcMethods, type GrpcMethod, grpcPath, McpSession, type McpTool, mcpTools, parseRecords } from '../../lib/kinds.ts';
import { call, json, poll } from '../../shell/api.ts';
import { navigate } from '../../shell/router.ts';

/** A DNS name as an example, not translated. */
const DNS_EXAMPLE = 'api.example.test';

export function GrpcPanel(props: { base: string; path: string; onPick: (method: GrpcMethod) => void }) {
  const [methods, setMethods] = createSignal<GrpcMethod[] | undefined>();
  onMount(async () => setMethods(grpcMethods(json(await call(props.base, 'grpc/services', { method: 'PUT' })))));
  const current = () => grpcPath(props.path);
  const selected = () => {
    const c = current();
    return c === undefined ? '' : `${c.service}/${c.method}`;
  };
  return (
    <section class="mock-section" aria-label={t('mocks.grpc.title')}>
      <Show when={methods()} fallback={<p class="muted">{t('mocks.grpc.loading')}</p>}>
        {(list) => (
          <Show
            when={list().length > 0}
            fallback={
              <p class="muted">
                {t('mocks.grpc.none')}{' '}
                <button type="button" class="link-button" onClick={() => navigate('composer', new URLSearchParams({ import: 'grpc' }), true)}>
                  {t('mocks.grpc.upload')}
                </button>
              </p>
            }
          >
            <label class="field">
              <span>{t('mocks.grpc.method')}</span>
              <select
                value={selected()}
                onChange={(e) => {
                  const picked = list().find((m) => `${m.service}/${m.method}` === e.currentTarget.value);
                  if (picked !== undefined) props.onPick(picked);
                }}
              >
                <option value="">{t('mocks.grpc.choose')}</option>
                <For each={list()}>{(m) => <option value={`${m.service}/${m.method}`}>{`${m.service}/${m.method}`}</option>}</For>
              </select>
            </label>
            <Show when={list().find((m) => `${m.service}/${m.method}` === selected())}>
              {(m) => <p class="muted">{t('mocks.grpc.types', { input: m().inputType, output: m().outputType, kind: t(`mocks.grpc.kind.${m().streaming}`) })}</p>}
            </Show>
          </Show>
        )}
      </Show>
      <p class="muted">{t('mocks.grpc.note')}</p>
    </section>
  );
}

export function DnsEditor(props: { form: DnsForm; set: (patch: Partial<DnsForm>) => void }) {
  const bad = (text: string) => parseRecords(text, props.form.name).bad;
  return (
    <div class="mock-form">
      <fieldset class="mock-section">
        <legend>{t('mocks.dns.question')}</legend>
        <div class="filter-row">
          <label class="field field-grow">
            <span>{t('mocks.dns.name')}</span>
            <input spellcheck={false} value={props.form.name} placeholder={DNS_EXAMPLE} onInput={(e) => props.set({ name: e.currentTarget.value })} />
          </label>
          <label class="field">
            <span>{t('mocks.dns.type')}</span>
            <select value={props.form.type} onChange={(e) => props.set({ type: e.currentTarget.value as DnsForm['type'] })}>
              <option value="">{t('mocks.dns.any')}</option>
              <For each={DNS_TYPES}>{(type) => <option value={type}>{type}</option>}</For>
            </select>
          </label>
          <label class="field">
            <span>{t('mocks.dns.class')}</span>
            <select value={props.form.dnsClass} onChange={(e) => props.set({ dnsClass: e.currentTarget.value as DnsForm['dnsClass'] })}>
              <option value="">{t('mocks.dns.any')}</option>
              <For each={DNS_CLASSES}>{(c) => <option value={c}>{c}</option>}</For>
            </select>
          </label>
        </div>
      </fieldset>
      <fieldset class="mock-section">
        <legend>{t('mocks.dns.answer')}</legend>
        <div class="filter-row">
          <label class="field">
            <span>{t('mocks.dns.code')}</span>
            <select value={props.form.code} onChange={(e) => props.set({ code: e.currentTarget.value as DnsForm['code'] })}>
              <For each={DNS_CODES}>{(code) => <option value={code}>{code}</option>}</For>
            </select>
          </label>
          <label class="field">
            <span>{t('mocks.adv.delay')}</span>
            <input inputMode="numeric" value={props.form.delayMs} onInput={(e) => props.set({ delayMs: e.currentTarget.value })} />
          </label>
        </div>
        <For
          each={[
            ['records', 'mocks.dns.records'],
            ['authority', 'mocks.dns.authority'],
            ['additional', 'mocks.dns.additional'],
          ] as const}
        >
          {([key, label]) => (
            <label class="field">
              <span>{t(label)}</span>
              <textarea rows={key === 'records' ? 4 : 2} class="code" spellcheck={false} value={props.form[key]} onInput={(e) => props.set({ [key]: e.currentTarget.value })} />
              <Show when={bad(props.form[key]).length > 0}>
                <span class="field-error">{t('mocks.dns.badLines', { lines: bad(props.form[key]).join(', ') })}</span>
              </Show>
            </label>
          )}
        </For>
        <p class="muted">{t('mocks.dns.recordsHint')}</p>
      </fieldset>
    </div>
  );
}

export function McpTools(props: { base: string; editing: string | undefined; onEdit: (id: string) => void }) {
  const [tools, setTools] = createSignal<McpTool[] | undefined>();
  const [failed, setFailed] = createSignal(false);
  const session = new McpSession(async (body, id) => {
    const headers: Record<string, string> = { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' };
    if (id !== undefined) headers['Mcp-Session-Id'] = id;
    const answer = await call(props.base, 'mcp', { method: 'POST', headers, body: JSON.stringify(body) });
    return { status: answer.status, session: answer.headers.get('mcp-session-id'), json: json(answer) };
  });
  const stop = poll(async () => {
    try {
      setTools(mcpTools(await session.call('list_mock_tools')));
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, 5000);
  onCleanup(stop);
  return (
    <section class="mock-section" aria-label={t('mocks.mcp.title')}>
      <h2 class="section-title">{t('mocks.mcp.title')}</h2>
      <p class="muted">{t('mocks.mcp.note')}</p>
      <Show when={failed()}>
        <p class="field-error" role="alert">
          {t('mocks.mcp.failed')}
        </p>
      </Show>
      <Show when={tools()} fallback={<p class="muted">{t('mocks.grpc.loading')}</p>}>
        {(list) => (
          <Show when={list().length > 0} fallback={<p class="muted">{t('mocks.mcp.none')}</p>}>
            <table class="table">
              <thead>
                <tr>
                  <th>{t('mocks.mcp.tool')}</th>
                  <th>{t('mocks.mcp.request')}</th>
                  <th>{t('mocks.mcp.description')}</th>
                </tr>
              </thead>
              <tbody>
                <For each={list()}>
                  {(tool) => (
                    <tr classList={{ 'row-selected': tool.expectationId !== '' && tool.expectationId === props.editing }}>
                      <td>
                        <button type="button" class="link-button" onClick={() => props.onEdit(tool.expectationId)} disabled={tool.expectationId === ''}>
                          <code>{tool.name}</code>
                        </button>
                      </td>
                      <td>
                        <code>{`${tool.method || '*'} ${tool.path}`}</code>
                      </td>
                      <td>{tool.description}</td>
                    </tr>
                  )}
                </For>
              </tbody>
            </table>
          </Show>
        )}
      </Show>
    </section>
  );
}
