// Metrics: `GET /mockserver/metrics` read every 3 seconds while the view is shown, the last 60 readings kept for the
// charts. Totals, latency quantiles estimated from the duration histogram, throughput, chaos and its breakers, the
// actions that ran, the log and store against their caps, and the server process. A 404 means metrics are off: the
// view says how to turn them on, and can do it for the running server.
import { createMemo, createSignal, For, onCleanup, Show } from 'solid-js';
import { language, loadMessages, t } from '../../i18n/index.ts';
import { LineChart } from '../../kit/LineChart.tsx';
import type { Messages } from '../../lib/i18n/catalogue.ts';
import { htmlLang } from '../../lib/i18n/language.ts';
import {
  activity,
  formatBytes,
  p95Series,
  quantile,
  readMetrics,
  type Reading,
  remember,
  share,
  throughput,
} from '../../lib/metrics.ts';
import { parsePrometheus } from '../../lib/prometheus.ts';
import { call, poll } from '../../shell/api.ts';
import { useFeed } from '../../shell/feedContext.ts';
import './metrics.css';

await loadMessages(import.meta.glob<Messages>('./i18n/*.json', { import: 'default' }));

const POLL_MS = 3_000;

type Status = 'loading' | 'live' | 'disabled' | 'error';

function Stat(props: { label: string; value: string; hint?: string }) {
  return (
    <div class="metric-card" title={props.hint}>
      <span class="metric-label">{props.label}</span>
      <span class="metric-value">{props.value}</span>
    </div>
  );
}

function Breakdown(props: {
  title: string;
  values: Readonly<Record<string, number>>;
  label: (key: string) => string;
  format: (value: number) => string;
}) {
  const rows = () => Object.entries(props.values).sort((a, b) => b[1] - a[1]);
  return (
    <Show when={rows().length > 0}>
      <section class="metric-block">
        <h2 class="section-title">{props.title}</h2>
        <table class="table metric-table">
          <tbody>
            <For each={rows()}>
              {([key, value]) => (
                <tr>
                  <th scope="row">{props.label(key)}</th>
                  <td>{props.format(value)}</td>
                </tr>
              )}
            </For>
          </tbody>
        </table>
      </section>
    </Show>
  );
}

export default function Metrics() {
  const feed = useFeed();
  const [history, setHistory] = createSignal<Reading[]>([]);
  const [status, setStatus] = createSignal<Status>('loading');
  const [error, setError] = createSignal('');
  const [enabling, setEnabling] = createSignal(false);
  const locale = () => htmlLang(language());
  const number = (value: number, digits = 0) => new Intl.NumberFormat(locale(), { maximumFractionDigits: digits }).format(value);
  const ms = (seconds: number | undefined) => (seconds === undefined ? '—' : t('metrics.ms', { value: number(seconds * 1000, 1) }));
  const clock = (at: number) => new Intl.DateTimeFormat(locale(), { timeStyle: 'medium' }).format(at);

  const refresh = async () => {
    const answer = await call(feed.base, 'metrics');
    if (answer.status === 404) {
      setStatus('disabled');
      setHistory([]);
      return;
    }
    if (answer.status !== 200) {
      setStatus('error');
      setError(answer.status === 0 ? t('metrics.unreachable') : answer.text.trim() || `HTTP ${answer.status}`);
      return;
    }
    setHistory((h) => remember(h, readMetrics(parsePrometheus(answer.text), Date.now())));
    setStatus('live');
  };
  const stop = poll(refresh, POLL_MS);
  onCleanup(stop);

  const enable = async () => {
    setEnabling(true);
    const answer = await call(feed.base, 'configuration', { method: 'PUT', body: JSON.stringify({ metricsEnabled: true }) });
    setEnabling(false);
    if (answer.status !== 200) {
      setStatus('error');
      setError(answer.text.trim() || `HTTP ${answer.status}`);
      return;
    }
    await refresh();
  };

  const last = createMemo(() => history().at(-1));
  const rate = createMemo(() => throughput(history()));

  return (
    <section class="page metrics">
      <h1>{t('view.metrics.title')}</h1>
      <div class="metrics-head">
        <span class={`chip metrics-status metrics-${status()}`}>
          <span class="dot" />
          {t(`metrics.status.${status()}`)}
        </span>
        <Show when={last()?.version}>{(version) => <span class="chip">{t('metrics.version', { version: version() })}</span>}</Show>
        <Show when={last()}>{(reading) => <span class="muted">{t('metrics.updated', { time: clock(reading().at) })}</span>}</Show>
        <button type="button" class="button" onClick={() => void refresh()}>
          {t('metrics.refresh')}
        </button>
      </div>

      <Show when={status() === 'loading'}>
        <div class="metric-cards metrics-skeleton" aria-busy="true">
          <For each={[1, 2, 3, 4]}>{() => <div class="metric-card" />}</For>
        </div>
      </Show>

      <Show when={status() === 'disabled'}>
        <div class="banner banner-warn" role="status">
          <p>{t('metrics.disabled')}</p>
          <p>{t('metrics.disabledHow', { property: 'metricsEnabled=true', env: 'MOCKSERVER_METRICS_ENABLED=true' })}</p>
          <div class="banner-actions">
            <button type="button" class="button button-primary" disabled={enabling()} onClick={() => void enable()}>
              {t('metrics.enable')}
            </button>
          </div>
        </div>
      </Show>

      <Show when={status() === 'error'}>
        <div class="banner banner-bad" role="alert">
          <p>{t('metrics.failed')}</p>
          <pre>{error()}</pre>
          <div class="banner-actions">
            <button type="button" class="button" onClick={() => void refresh()}>
              {t('metrics.retry')}
            </button>
          </div>
        </div>
      </Show>

      <Show when={status() === 'live' && last()}>
        {(reading) => (
          <>
            <div class="metric-cards">
              <Stat label={t('metrics.received')} value={number(reading().received)} />
              <Stat label={t('metrics.matched')} value={number(reading().matched)} />
              <Stat label={t('metrics.notMatched')} value={number(reading().notMatched)} />
              <Stat label={t('metrics.forwarded')} value={number(reading().forwarded)} />
              <Stat label={t('metrics.p50')} value={ms(quantile(reading().buckets, 0.5))} hint={t('metrics.estimated')} />
              <Stat label={t('metrics.p95')} value={ms(quantile(reading().buckets, 0.95))} hint={t('metrics.estimated')} />
              <Stat label={t('metrics.p99')} value={ms(quantile(reading().buckets, 0.99))} hint={t('metrics.estimated')} />
              <Stat label={t('metrics.throughput')} value={t('metrics.rps', { value: number(rate().at(-1)?.value ?? 0, 1) })} />
            </div>

            <div class="metric-charts">
              <LineChart
                title={t('metrics.chart.throughput')}
                series={[{ label: t('metrics.throughput'), points: rate() }]}
                empty={t('metrics.chart.waiting')}
                format={(v) => number(v, 1)}
                time={clock}
              />
              <LineChart
                title={t('metrics.chart.p95')}
                series={[{ label: t('metrics.p95'), points: p95Series(history()), tone: 2 }]}
                empty={t('metrics.chart.waiting')}
                format={(v) => number(v, 1)}
                time={clock}
              />
              <LineChart
                title={t('metrics.chart.activity')}
                series={[
                  { label: t('metrics.matched'), points: activity(history(), (r) => r.matched), tone: 5 },
                  { label: t('metrics.notMatched'), points: activity(history(), (r) => r.notMatched), tone: 4 },
                  { label: t('metrics.forwarded'), points: activity(history(), (r) => r.forwarded), tone: 2 },
                ]}
                empty={t('metrics.chart.waiting')}
                format={(v) => number(v)}
                time={clock}
                integer
              />
            </div>

            <section class="metric-block">
              <h2 class="section-title">{t('metrics.chaos')}</h2>
              <div class="metric-cards">
                <Stat label={t('metrics.chaos.active')} value={number(Object.values(reading().serviceChaos).reduce((a, b) => a + b, 0))} />
                <Stat label={t('metrics.chaos.autoHalts')} value={number(reading().autoHalts)} hint={t('metrics.chaos.autoHaltsHint')} />
                <Stat label={t('metrics.chaos.llmBudget')} value={number(reading().llmBudgetTrips)} hint={t('metrics.chaos.llmBudgetHint')} />
                <Stat label={t('metrics.chaos.llm')} value={number(reading().llmChaos)} />
              </div>
            </section>
            <Breakdown title={t('metrics.chaos.byFault')} values={filled(reading().serviceChaos)} label={(k) => k} format={(v) => number(v)} />
            <Breakdown title={t('metrics.chaos.injected')} values={reading().chaosInjected} label={(k) => k} format={(v) => number(v)} />
            <Breakdown title={t('metrics.actions')} values={reading().actions} label={(k) => k.replaceAll('_', ' ')} format={(v) => number(v)} />
            <Breakdown title={t('metrics.mcp')} values={reading().mcpCalls} label={(k) => k} format={(v) => number(v)} />
            <Breakdown title={t('metrics.async')} values={reading().asyncMessages} label={(k) => k} format={(v) => number(v)} />

            <section class="metric-block">
              <h2 class="section-title">{t('metrics.capacity')}</h2>
              <table class="table metric-table">
                <tbody>
                  <For each={reading().capacity}>
                    {(capacity) => {
                      const amount = (v: number) => (capacity.bytes ? formatBytes(v, locale()) : number(v));
                      const part = () => share(capacity);
                      return (
                        <tr>
                          <th scope="row">{t(`metrics.capacity.${capacity.id}`)}</th>
                          <td class="metric-meter-cell">
                            <Show when={part() !== undefined} fallback={<span class="muted">{t('metrics.capacity.unlimited')}</span>}>
                              {(() => {
                                const p = () => part() ?? 0;
                                return (
                                <div
                                  class={`meter ${p() >= 0.9 ? 'meter-bad' : p() >= 0.7 ? 'meter-warn' : ''}`}
                                  role="meter"
                                  aria-valuemin={0}
                                  aria-valuemax={100}
                                  aria-valuenow={Math.round(p() * 100)}
                                  aria-label={t(`metrics.capacity.${capacity.id}`)}
                                >
                                  <div class="meter-fill" style={{ width: `${(p() * 100).toFixed(1)}%` }} />
                                </div>
                                );
                              })()}
                            </Show>
                          </td>
                          <td>
                            {part() === undefined
                              ? amount(capacity.used)
                              : t('metrics.capacity.of', { used: amount(capacity.used), limit: amount(capacity.limit!) })}
                          </td>
                        </tr>
                      );
                    }}
                  </For>
                  <Show when={reading().acceptBacklog}>
                    {(backlog) => (
                      <tr>
                        <th scope="row">{t('metrics.capacity.backlog')}</th>
                        <td />
                        <td>{number(backlog())}</td>
                      </tr>
                    )}
                  </Show>
                </tbody>
              </table>
            </section>

            <Show when={reading().process.memory !== undefined}>
              <section class="metric-block">
                <h2 class="section-title">{t('metrics.process')}</h2>
                <div class="metric-cards">
                  <Stat label={t('metrics.process.memory')} value={formatBytes(reading().process.memory ?? 0, locale())} />
                  <Show when={reading().process.cpuSeconds}>
                    {(cpu) => <Stat label={t('metrics.process.cpu')} value={t('metrics.seconds', { value: number(cpu(), 1) })} />}
                  </Show>
                  <Show when={reading().process.threads}>{(n) => <Stat label={t('metrics.process.threads')} value={number(n())} />}</Show>
                  <Show when={reading().process.openFds}>
                    {(n) => (
                      <Stat
                        label={t('metrics.process.files')}
                        value={
                          reading().process.maxFds === undefined
                            ? number(n())
                            : t('metrics.capacity.of', { used: number(n()), limit: number(reading().process.maxFds!) })
                        }
                      />
                    )}
                  </Show>
                  <Show when={reading().activeConnections}>
                    {(n) => <Stat label={t('metrics.process.connections')} value={number(n())} />}
                  </Show>
                </div>
              </section>
            </Show>
          </>
        )}
      </Show>
    </section>
  );
}

/** Only the fault types with an active rule. */
function filled(values: Readonly<Record<string, number>>): Record<string, number> {
  return Object.fromEntries(Object.entries(values).filter(([, v]) => v > 0));
}
