// Cassettes: files of recorded LLM traffic the server wrote or loaded. Record writes the recorded exchanges (optionally
// only one path or host) to a file through the record_llm_fixtures tool; Load replays a file's mocks through
// load_expectations_from_file; the list is the server's registry, with its metadata downloadable.
import { createSignal, For, onMount, Show } from 'solid-js';
import { t } from '../../i18n/index.ts';
import { toast } from '../../kit/toast.ts';
import { McpSession } from '../../lib/kinds.ts';
import { type Cassette, readCassettes, toolResult } from '../../lib/library.ts';
import { call, json } from '../../shell/api.ts';
import { reason, saveAs } from './shared.ts';

export function Cassettes(props: { base: string }) {
  const [list, setList] = createSignal<Cassette[]>([]);
  const [recordPath, setRecordPath] = createSignal('');
  const [requestPath, setRequestPath] = createSignal('');
  const [host, setHost] = createSignal('');
  const [loadPath, setLoadPath] = createSignal('');
  const [busy, setBusy] = createSignal(false);
  const session = new McpSession(async (body, id) => {
    const headers: Record<string, string> = { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' };
    if (id !== undefined) headers['Mcp-Session-Id'] = id;
    const answer = await call(props.base, 'mcp', { method: 'POST', headers, body: JSON.stringify(body) });
    return { status: answer.status, session: answer.headers.get('mcp-session-id'), json: json(answer) };
  });

  const refresh = async () => {
    const read = readCassettes(json(await call(props.base, 'cassettes')));
    if (read !== undefined) setList(read);
  };
  onMount(() => void refresh());

  const tool = async (name: string, args: Record<string, string>) => {
    setBusy(true);
    try {
      const result = toolResult(await session.call(name, args));
      const value = result.value as { status?: string; message?: string; count?: number } | string | undefined;
      const message = typeof value === 'string' ? value : (value?.message ?? '');
      if (result.error) toast(message || t('lib.cassette.failed'), 'error');
      return result.error ? undefined : value;
    } catch {
      toast(t('lib.unreachable'), 'error');
      return undefined;
    } finally {
      setBusy(false);
    }
  };
  const record = async () => {
    const args: Record<string, string> = { path: recordPath().trim() };
    if (requestPath().trim() !== '') args.requestPath = requestPath().trim();
    if (host().trim() !== '') args.host = host().trim();
    const value = await tool('record_llm_fixtures', args);
    if (typeof value === 'object' && value !== null) {
      if (value.status === 'written') toast(t('lib.cassette.recorded', { count: value.count ?? 0 }), 'success');
      else toast(value.message ?? t('lib.cassette.failed'), 'error');
    }
    await refresh();
  };
  const load = async () => {
    const path = loadPath().trim();
    const value = await tool('load_expectations_from_file', { path });
    if (typeof value === 'object' && value !== null && typeof value.count === 'number' && value.count > 0) {
      await call(props.base, 'cassettes', { method: 'PUT', body: JSON.stringify({ path, expectationCount: value.count, origin: 'loaded' }) });
      toast(t('lib.cassette.loaded', { count: value.count }), 'success');
    } else if (value !== undefined) toast((typeof value === 'object' && value?.message) || t('lib.cassette.failed'), 'error');
    await refresh();
  };
  const remove = async (path: string) => {
    const answer = await call(props.base, `cassettes?path=${encodeURIComponent(path)}`, { method: 'DELETE' });
    if (answer.status !== 200) toast(reason(answer, t('lib.unreachable')), 'error');
    await refresh();
  };

  return (
    <div class="mock-form">
      <p class="muted">{t('lib.cassette.about')}</p>
      <form
        class="filter-row"
        aria-label={t('lib.cassette.record')}
        onSubmit={(e) => {
          e.preventDefault();
          void record();
        }}
      >
        <label class="field field-grow">
          <span>{t('lib.cassette.file')}</span>
          <input spellcheck={false} value={recordPath()} placeholder={t('lib.cassette.filePlaceholder')} onInput={(e) => setRecordPath(e.currentTarget.value)} />
        </label>
        <label class="field">
          <span>{t('lib.cassette.requestPath')}</span>
          <input spellcheck={false} value={requestPath()} onInput={(e) => setRequestPath(e.currentTarget.value)} />
        </label>
        <label class="field">
          <span>{t('lib.cassette.host')}</span>
          <input spellcheck={false} value={host()} onInput={(e) => setHost(e.currentTarget.value)} />
        </label>
        <button type="submit" class="button button-primary" disabled={busy() || recordPath().trim() === ''}>
          {t('lib.cassette.record')}
        </button>
      </form>
      <form
        class="filter-row"
        aria-label={t('lib.cassette.load')}
        onSubmit={(e) => {
          e.preventDefault();
          void load();
        }}
      >
        <label class="field field-grow">
          <span>{t('lib.cassette.file')}</span>
          <input spellcheck={false} value={loadPath()} placeholder={t('lib.cassette.filePlaceholder')} onInput={(e) => setLoadPath(e.currentTarget.value)} />
        </label>
        <button type="submit" class="button" disabled={busy() || loadPath().trim() === ''}>
          {t('lib.cassette.load')}
        </button>
      </form>
      <div class="filter-row">
        <h3 class="section-title">{t('lib.cassette.list')}</h3>
        <button type="button" class="button" onClick={() => void refresh()}>
          {t('lib.refresh')}
        </button>
        <button type="button" class="button" disabled={list().length === 0} onClick={() => saveAs('cassettes.json', 'application/json', JSON.stringify({ cassettes: list() }, null, 2))}>
          {t('lib.cassette.exportMeta')}
        </button>
      </div>
      <Show when={list().length > 0} fallback={<p class="muted">{t('lib.cassette.empty')}</p>}>
        <table class="table" aria-label={t('lib.cassette.list')}>
          <thead>
            <tr>
              <th>{t('lib.cassette.col.file')}</th>
              <th>{t('lib.cassette.col.path')}</th>
              <th>{t('lib.cassette.col.count')}</th>
              <th>{t('lib.cassette.col.used')}</th>
              <th>{t('lib.cassette.col.origin')}</th>
              <th>
                <span class="visually-hidden">{t('lib.col.actions')}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            <For each={list()}>
              {(c) => (
                <tr aria-label={c.filename}>
                  <td>{c.filename}</td>
                  <td>
                    <code>{c.path}</code>
                  </td>
                  <td>{c.expectationCount < 0 ? '–' : c.expectationCount}</td>
                  <td>{new Date(c.lastUsed).toLocaleString()}</td>
                  <td>{t(`lib.cassette.origin.${c.origin === 'recorded' ? 'recorded' : 'loaded'}`)}</td>
                  <td>
                    <button type="button" class="link-button" aria-label={t('lib.cassette.remove', { name: c.filename })} onClick={() => void remove(c.path)}>
                      {t('lib.remove')}
                    </button>
                  </td>
                </tr>
              )}
            </For>
          </tbody>
        </table>
      </Show>
    </div>
  );
}
