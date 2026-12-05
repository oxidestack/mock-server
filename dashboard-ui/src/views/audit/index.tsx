// Audit: the control plane's audit trail, when the server keeps one (controlPlaneAuditEnabled, set at start). Who
// called which operation, from where, and whether it was allowed, newest first; a search over every column; the
// runtime switch that also records reads. Read on open and on Refresh only: the trail is for looking back.
import { createMemo, createSignal, For, onMount, Show } from 'solid-js';
import { loadMessages, t } from '../../i18n/index.ts';
import { toast } from '../../kit/toast.ts';
import { type AuditEntry, isDenied, matchesAudit, readAudit } from '../../lib/audit.ts';
import type { Messages } from '../../lib/i18n/catalogue.ts';
import { call, json } from '../../shell/api.ts';
import { useFeed } from '../../shell/feedContext.ts';
import './audit.css';

await loadMessages(import.meta.glob<Messages>('./i18n/*.json', { import: 'default' }));

type Load = 'loading' | 'ok' | 'missing' | 'failed';

export default function Audit() {
  const feed = useFeed();
  const [entries, setEntries] = createSignal<AuditEntry[]>([]);
  const [load, setLoad] = createSignal<Load>('loading');
  const [enabled, setEnabled] = createSignal<boolean | undefined>();
  const [reads, setReads] = createSignal<boolean | undefined>();
  const [query, setQuery] = createSignal('');

  const refresh = async () => {
    const [trail, config] = await Promise.all([call(feed.base, 'audit'), call(feed.base, 'configuration')]);
    const settings = json<{ controlPlaneAuditEnabled?: boolean; controlPlaneAuditReads?: boolean }>(config);
    if (typeof settings?.controlPlaneAuditEnabled === 'boolean') setEnabled(settings.controlPlaneAuditEnabled);
    if (typeof settings?.controlPlaneAuditReads === 'boolean') setReads(settings.controlPlaneAuditReads);
    if (trail.status === 404) {
      setLoad('missing');
      return;
    }
    const list = trail.status === 200 ? readAudit(json(trail)) : undefined;
    if (list === undefined) {
      setLoad('failed');
      return;
    }
    setEntries(list);
    setLoad('ok');
  };
  onMount(() => void refresh());

  const switchReads = async (on: boolean) => {
    const answer = await call(feed.base, 'configuration', { method: 'PUT', body: JSON.stringify({ controlPlaneAuditReads: on }) });
    if (answer.status === 200) {
      setReads(on);
      toast(t(on ? 'audit.reads.on' : 'audit.reads.off'), 'success');
    } else toast(t('audit.reads.failed'), 'error');
  };

  const shown = createMemo(() => entries().filter((e) => matchesAudit(e, query())));
  const time = (ms: number) => new Date(ms).toLocaleString();

  return (
    <section class="page audit">
      <h1>{t('view.audit.title')}</h1>
      <div class="filter-row">
        <Show when={enabled() !== undefined}>
          <span class="chip">
            <span class="dot" classList={{ 'audit-on': enabled() === true }} />
            {enabled() ? t('audit.on') : t('audit.off')}
          </span>
        </Show>
        <Show when={load() === 'ok'}>
          <span class="chip">{t('audit.count', { count: entries().length })}</span>
        </Show>
        <label class="field field-grow">
          <span class="visually-hidden">{t('audit.search')}</span>
          <input type="search" placeholder={t('audit.search')} aria-label={t('audit.search')} value={query()} onInput={(e) => setQuery(e.currentTarget.value)} />
        </label>
        <Show when={reads() !== undefined}>
          <label class="field-inline" title={t('audit.reads.hint')}>
            <input type="checkbox" checked={reads()} onChange={(e) => void switchReads(e.currentTarget.checked)} />
            {t('audit.reads')}
          </label>
        </Show>
        <button type="button" class="button" onClick={() => void refresh()}>
          {t('audit.refresh')}
        </button>
      </div>
      <p class="muted">{t('audit.about')}</p>
      <Show when={load() === 'missing'}>
        <div class="banner banner-warn" role="status">
          <p>{t('audit.missing')}</p>
        </div>
      </Show>
      <Show when={load() === 'failed'}>
        <div class="banner banner-bad" role="alert">
          <p>{t('audit.failed')}</p>
        </div>
      </Show>
      <Show when={load() === 'ok'}>
        <Show
          when={entries().length > 0}
          fallback={
            <div class="banner" role="status">
              <p>{enabled() === false ? t('audit.emptyOff') : t('audit.emptyOn')}</p>
            </div>
          }
        >
          <Show when={shown().length > 0} fallback={<p class="muted">{t('audit.noMatch')}</p>}>
            <table class="table" aria-label={t('audit.table')}>
              <thead>
                <tr>
                  <th>{t('audit.col.time')}</th>
                  <th>{t('audit.col.operation')}</th>
                  <th>{t('audit.col.method')}</th>
                  <th>{t('audit.col.path')}</th>
                  <th>{t('audit.col.source')}</th>
                  <th>{t('audit.col.principal')}</th>
                  <th>{t('audit.col.outcome')}</th>
                  <th>{t('audit.col.summary')}</th>
                </tr>
              </thead>
              <tbody>
                <For each={shown()}>
                  {(e) => (
                    <tr classList={{ 'severity-error': isDenied(e) }}>
                      <td>{time(e.epochTimeMs)}</td>
                      <td>
                        <code>{e.operation}</code>
                      </td>
                      <td>{e.method}</td>
                      <td>
                        <code>{e.path}</code>
                      </td>
                      <td>
                        <code>{e.sourceAddress}</code>
                      </td>
                      <td title={t('audit.principalSource', { source: e.principalSource })}>{e.principal}</td>
                      <td>{e.outcome}</td>
                      <td>{e.summary}</td>
                    </tr>
                  )}
                </For>
              </tbody>
            </table>
          </Show>
        </Show>
      </Show>
    </section>
  );
}
