// MCP Health: how the MCP servers behind this mock are doing, from the JSON-RPC exchanges in the live feed. One row
// per server (host and path): calls, error share, median, p95 and slowest latency and the slowest method, worst first;
// rows with errors or a slow p95 are marked. Nothing is asked of the server: the feed's rows are enough.
import { createMemo, For, Show } from 'solid-js';
import { loadMessages, t } from '../../i18n/index.ts';
import type { Messages } from '../../lib/i18n/catalogue.ts';
import { mcpHealth, SLOW_MS } from '../../lib/mcpHealth.ts';
import { useFeed } from '../../shell/feedContext.ts';
import './mcp-health.css';

await loadMessages(import.meta.glob<Messages>('./i18n/*.json', { import: 'default' }));

const ms = (v: number | undefined) => (v === undefined ? '–' : t('mcph.ms', { value: v }));

export default function McpHealth() {
  const feed = useFeed();
  const health = createMemo(() => mcpHealth([...feed.data().proxiedRequests, ...feed.data().recordedRequests]));
  return (
    <section class="page mcp-health">
      <h1>{t('view.mcp-health.title')}</h1>
      <p class="muted">{t('mcph.about', { seconds: SLOW_MS / 1000 })}</p>
      <Show when={health().length > 0} fallback={<p class="muted">{t('mcph.empty')}</p>}>
        <table class="table" aria-label={t('mcph.table')}>
          <thead>
            <tr>
              <th>{t('mcph.col.server')}</th>
              <th>{t('mcph.col.calls')}</th>
              <th>{t('mcph.col.errors')}</th>
              <th>{t('mcph.col.median')}</th>
              <th>{t('mcph.col.p95')}</th>
              <th>{t('mcph.col.max')}</th>
              <th>{t('mcph.col.slowest')}</th>
            </tr>
          </thead>
          <tbody>
            <For each={health()}>
              {(h) => (
                <tr aria-label={h.server} classList={{ 'mcph-bad': h.errors > 0, 'mcph-slow': h.errors === 0 && h.slow }}>
                  <td>
                    <code>{h.server}</code>
                  </td>
                  <td>{h.calls}</td>
                  <td>{t('mcph.errorShare', { percent: Math.round(h.errorPct * 10) / 10, count: h.errors })}</td>
                  <td>{ms(h.medianMs)}</td>
                  <td>{ms(h.p95Ms)}</td>
                  <td>{ms(h.maxMs)}</td>
                  <td>
                    <Show when={h.slowestMethod} fallback="–">
                      {(m) => <code>{m()}</code>}
                    </Show>
                  </td>
                </tr>
              )}
            </For>
          </tbody>
        </table>
      </Show>
    </section>
  );
}
