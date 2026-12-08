// Performance: the server's own load generator. The registered scenarios with their state and latest figures (select,
// start, stop, edit, delete, clear all); a card per running scenario with its stage, progress, figures, thresholds
// and a live chart; the reports of a finished run as JSON or JUnit; and the author tab that registers a scenario from
// a form, from JSON, or generated from an OpenAPI document or the recorded traffic. The list is read every second
// while a run is active and every five seconds otherwise; whether load generation is on, every five seconds.
import { createMemo, createSignal, For, onCleanup, Show } from 'solid-js';
import { loadMessages, t } from '../../i18n/index.ts';
import { Confirm } from '../../kit/Dialog.tsx';
import { toast } from '../../kit/toast.ts';
import type { Messages } from '../../lib/i18n/catalogue.ts';
import {
  appendSample,
  editableDefinition,
  errorRate,
  hasRun,
  inflightByScenario,
  isActive,
  type LoadStatus,
  namesBody,
  progress,
  readScenarios,
  reportPath,
  type Sample,
  sampleOf,
  scenarioPath,
  totalSample,
} from '../../lib/load.ts';
import { parsePrometheus } from '../../lib/prometheus.ts';
import { readableError } from '../../lib/serverError.ts';
import { type Answer, call, json, poll } from '../../shell/api.ts';
import { useFeed } from '../../shell/feedContext.ts';
import { Author } from './Author.tsx';
import { Chart, type Metric, METRICS } from './Chart.tsx';
import { Generate, type Source } from './Generate.tsx';
import './performance.css';

await loadMessages(import.meta.glob<Messages>('./i18n/*.json', { import: 'default' }));

const ACTIVE_MS = 1_000;
const IDLE_MS = 5_000;
const CONFIG_MS = 5_000;

type Tab = 'run' | 'author';

const round = (v: number | undefined, places = 0) => (v === undefined ? '–' : String(Math.round(v * 10 ** places) / 10 ** places));

export default function Performance() {
  const feed = useFeed();
  const [scenarios, setScenarios] = createSignal<LoadStatus[]>([]);
  const [failed, setFailed] = createSignal(false);
  const [enabled, setEnabled] = createSignal<boolean | undefined>();
  const [selected, setSelected] = createSignal<ReadonlySet<string>>(new Set());
  const [samples, setSamples] = createSignal<ReadonlyMap<string, Sample[]>>(new Map());
  const [totals, setTotals] = createSignal<Sample[]>([]);
  /** whether the server's metrics answered, which the in-flight series needs */
  const [inflightOn, setInflightOn] = createSignal(true);
  const [metric, setMetric] = createSignal<Metric>('rps');
  const [tab, setTab] = createSignal<Tab>('run');
  const [editing, setEditing] = createSignal<{ text: string } | undefined>();
  const [busy, setBusy] = createSignal(false);
  const [deleting, setDeleting] = createSignal<string | undefined>();
  const [clearing, setClearing] = createSignal(false);
  const [generating, setGenerating] = createSignal<Source | undefined>();
  /** the last poll's sent count per run, for requests per second */
  const last = new Map<string, { at: number; sent: number; runId: string | undefined }>();

  const active = createMemo(() => scenarios().filter(isActive));
  /** finished runs this page saw running: their summary stays shown until the scenario runs again or goes */
  const [finished, setFinished] = createSignal<ReadonlySet<string>>(new Set());

  const refresh = async () => {
    const answer = await call(feed.base, 'loadScenario');
    const list = readScenarios(json(answer));
    if (answer.status !== 200 || list === undefined) {
      setFailed(true);
      return;
    }
    setFailed(false);
    let inflight = new Map<string, number>();
    if (list.some(isActive)) {
      const metrics = await call(feed.base, 'metrics');
      setInflightOn(metrics.status === 200);
      if (metrics.status === 200) inflight = inflightByScenario(parsePrometheus(metrics.text));
    }
    const at = Date.now();
    const wasActive = new Set(active().map((s) => s.name));
    const parts: { sample: Sample; status: LoadStatus }[] = [];
    setSamples((before) => {
      const next = new Map<string, Sample[]>();
      for (const s of list) {
        if (!hasRun(s)) continue;
        const prev = last.get(s.name);
        const sameRun = prev?.runId === s.runId;
        const series = sameRun ? (before.get(s.name) ?? []) : [];
        if (isActive(s)) {
          const sample = sampleOf(sameRun ? prev : undefined, s, at, inflight.get(s.name) ?? 0);
          parts.push({ sample, status: s });
          next.set(s.name, appendSample(series, sample));
          last.set(s.name, { at, sent: s.requestsSent ?? 0, runId: s.runId });
        } else if (series.length > 0) next.set(s.name, series);
      }
      return next;
    });
    setTotals((before) => (parts.length === 0 ? [] : appendSample(before, totalSample(parts, at))));
    setFinished((before) => {
      const next = new Set([...before].filter((name) => list.some((s) => s.name === name && !isActive(s))));
      for (const s of list) if (wasActive.has(s.name) && !isActive(s)) next.add(s.name);
      return next;
    });
    setSelected((before) => new Set([...before].filter((name) => list.some((s) => s.name === name))));
    setScenarios(list);
  };
  // the pace follows the runs: every second while one is active
  let stopList = poll(refresh, IDLE_MS);
  let fast = false;
  const repace = () => {
    const want = active().length > 0;
    if (want === fast) return;
    fast = want;
    stopList();
    stopList = poll(refresh, want ? ACTIVE_MS : IDLE_MS);
  };
  const refreshAndRepace = async () => {
    await refresh();
    repace();
  };
  const stopConfig = poll(async () => {
    const value = json<{ loadGenerationEnabled?: boolean }>(await call(feed.base, 'configuration'));
    if (typeof value?.loadGenerationEnabled === 'boolean') setEnabled(value.loadGenerationEnabled);
  }, CONFIG_MS);
  const stopPace = window.setInterval(repace, ACTIVE_MS);
  onCleanup(() => {
    stopList();
    stopConfig();
    window.clearInterval(stopPace);
  });

  const failure = (answer: Answer) =>
    toast(answer.status === 0 ? t('perf.unreachable') : (json<{ error?: string }>(answer)?.error ?? readableError(answer.text).points[0] ?? `HTTP ${answer.status}`), 'error');

  const switchOn = async () => {
    const answer = await call(feed.base, 'configuration', { method: 'PUT', body: JSON.stringify({ loadGenerationEnabled: true }) });
    if (answer.status === 200) {
      setEnabled(true);
      toast(t('perf.enabledNow'), 'success');
    } else failure(answer);
  };

  const start = async (names: string[]) => {
    const answer = await call(feed.base, 'loadScenario/start', { method: 'PUT', body: namesBody(names) });
    if (answer.status !== 200) failure(answer);
    else toast(t('perf.started', { count: names.length, name: names[0] ?? '' }), 'success');
    await refreshAndRepace();
  };
  const stop = async (names: string[]) => {
    const answer = await call(feed.base, 'loadScenario/stop', { method: 'PUT', body: namesBody(names) });
    if (answer.status !== 200) failure(answer);
    else toast(t('perf.stopped', { count: names.length, name: names[0] ?? '' }), 'success');
    await refreshAndRepace();
  };
  const remove = async (name: string) => {
    const answer = await call(feed.base, scenarioPath(name), { method: 'DELETE' });
    if (answer.status !== 200) failure(answer);
    else toast(t('perf.deleted', { name }), 'success');
    await refreshAndRepace();
  };
  const clearAll = async () => {
    const answer = await call(feed.base, 'loadScenario', { method: 'DELETE' });
    if (answer.status !== 200) failure(answer);
    else toast(t('perf.cleared'), 'success');
    await refreshAndRepace();
  };
  const register = async (definition: unknown, run: boolean) => {
    setBusy(true);
    try {
      const answer = await call(feed.base, 'loadScenario', { method: 'PUT', body: JSON.stringify(definition) });
      if (answer.status !== 200) {
        failure(answer);
        return;
      }
      const name = json<{ name?: string }>(answer)?.name ?? '';
      toast(t('perf.registered', { name }), 'success');
      setEditing(undefined);
      setTab('run');
      if (run) await start([name]);
      else await refreshAndRepace();
    } finally {
      setBusy(false);
    }
  };

  const toggle = (name: string, on: boolean) =>
    setSelected((before) => {
      const next = new Set(before);
      if (on) next.add(name);
      else next.delete(name);
      return next;
    });
  const reportHref = (name: string, junit = false) => `${feed.base}mockserver/${reportPath(name, junit)}`;
  const edit = (s: LoadStatus) => {
    setEditing({ text: editableDefinition(s) });
    setTab('author');
  };

  const ReportLinks = (props: { name: string }) => (
    <span class="perf-reports">
      <a class="button" href={reportHref(props.name)} download={`${props.name}-report.json`}>
        {t('perf.report.json')}
      </a>
      <a class="button" href={reportHref(props.name, true)} download={`${props.name}-junit.xml`}>
        {t('perf.report.junit')}
      </a>
    </span>
  );

  const Figures = (props: { s: LoadStatus }) => (
    <dl class="perf-tiles">
      <div>
        <dt>{t('perf.tile.vus')}</dt>
        <dd>{round(props.s.currentVus)}</dd>
      </div>
      <div>
        <dt>{t('perf.tile.sent')}</dt>
        <dd>{round(props.s.requestsSent)}</dd>
      </div>
      <div>
        <dt>{t('perf.tile.ok')}</dt>
        <dd>{round(props.s.succeeded)}</dd>
      </div>
      <div>
        <dt>{t('perf.tile.failed')}</dt>
        <dd>{round(props.s.failed)}</dd>
      </div>
      <div>
        <dt>{t('perf.tile.errorRate')}</dt>
        <dd>{t('perf.percent', { value: round((errorRate(props.s) ?? 0) * 100, 2) })}</dd>
      </div>
      <div>
        <dt>{t('perf.tile.p95')}</dt>
        <dd>{t('perf.ms', { value: round(props.s.p95Millis) })}</dd>
      </div>
      <div>
        <dt>{t('perf.tile.p999')}</dt>
        <dd>{t('perf.ms', { value: round(props.s.p999Millis) })}</dd>
      </div>
      <div>
        <dt>{t('perf.tile.dropped')}</dt>
        <dd>{round(props.s.droppedIterations)}</dd>
      </div>
    </dl>
  );

  const Thresholds = (props: { s: LoadStatus }) => (
    <Show when={props.s.thresholdResults.length > 0}>
      <ul class="perf-thresholds" aria-label={t('perf.thresholds')}>
        <For each={props.s.thresholdResults}>
          {(th) => (
            <li class={th.satisfied ? 'severity-ok' : 'severity-error'}>
              {t('perf.thresholdResult', {
                metric: t(`perf.metric.${th.metric}`),
                comparator: t(`perf.comparator.${th.comparator}`),
                threshold: th.threshold,
                observed: round(th.observed, 2),
                ok: th.satisfied ? 'yes' : 'no',
              })}
            </li>
          )}
        </For>
      </ul>
    </Show>
  );

  const Verdict = (props: { s: LoadStatus }) => (
    <Show when={props.s.verdict}>
      {(v) => <span class={`chip perf-verdict perf-verdict-${v().toLowerCase()}`}>{t('perf.verdict', { verdict: v() })}</span>}
    </Show>
  );

  return (
    <section class="page performance">
      <h1>{t('view.performance.title')}</h1>
      <div class="perf-toolbar">
        <span class="chip">
          <span class={active().length > 0 ? 'dot perf-dot-running' : 'dot'} />
          {t('perf.runningCount', { count: active().length })}
        </span>
        <button type="button" class="button" onClick={() => void refreshAndRepace()}>
          {t('perf.refresh')}
        </button>
      </div>
      <Show when={enabled() === false}>
        <div class="banner banner-warn" role="status">
          <strong>{t('perf.disabled.title')}</strong>
          <p>{t('perf.disabled.body')}</p>
          <div class="banner-actions">
            <button type="button" class="button" onClick={() => void switchOn()}>
              {t('perf.disabled.switchOn')}
            </button>
          </div>
        </div>
      </Show>
      <Show when={failed()}>
        <div class="banner banner-bad" role="alert">
          <p>{t('perf.listFailed')}</p>
        </div>
      </Show>

      <section aria-label={t('perf.registeredList')}>
        <div class="perf-toolbar">
          <h2 class="section-title">{t('perf.registeredList')}</h2>
          <button type="button" class="button button-primary" disabled={selected().size === 0} onClick={() => void start([...selected()])}>
            {t('perf.startSelected', { count: selected().size })}
          </button>
          <button type="button" class="button button-danger" disabled={scenarios().length === 0} onClick={() => setClearing(true)}>
            {t('perf.clearAll')}
          </button>
        </div>
        <Show when={scenarios().length > 0} fallback={<p class="muted">{t('perf.empty')}</p>}>
          <table class="table perf-table">
            <thead>
              <tr>
                <th>
                  <span class="visually-hidden">{t('perf.col.select')}</span>
                </th>
                <th>{t('perf.col.name')}</th>
                <th>{t('perf.col.state')}</th>
                <th>{t('perf.col.sent')}</th>
                <th>{t('perf.col.failed')}</th>
                <th>{t('perf.col.p95')}</th>
                <th>{t('perf.col.verdict')}</th>
                <th>
                  <span class="visually-hidden">{t('perf.col.actions')}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              <For each={scenarios()}>
                {(s) => (
                  <tr aria-label={s.name}>
                    <td>
                      <input type="checkbox" aria-label={t('perf.select', { name: s.name })} checked={selected().has(s.name)} onChange={(e) => toggle(s.name, e.currentTarget.checked)} />
                    </td>
                    <td>
                      <code>{s.name}</code>
                    </td>
                    <td>
                      <span class={`chip perf-state perf-state-${s.state.toLowerCase()}`}>{t(`perf.state.${s.state}`)}</span>
                    </td>
                    <td>{round(s.requestsSent)}</td>
                    <td>{round(s.failed)}</td>
                    <td>{s.p95Millis === undefined ? '–' : t('perf.ms', { value: s.p95Millis })}</td>
                    <td>
                      <Verdict s={s} />
                    </td>
                    <td class="perf-actions">
                      <Show
                        when={isActive(s)}
                        fallback={
                          <button type="button" class="link-button" aria-label={t('perf.startOne', { name: s.name })} onClick={() => void start([s.name])}>
                            {t('perf.start')}
                          </button>
                        }
                      >
                        <button type="button" class="link-button" aria-label={t('perf.stopOne', { name: s.name })} onClick={() => void stop([s.name])}>
                          {t('perf.stop')}
                        </button>
                      </Show>
                      <button type="button" class="link-button" aria-label={t('perf.editOne', { name: s.name })} onClick={() => edit(s)}>
                        {t('perf.edit')}
                      </button>
                      <button type="button" class="link-button" aria-label={t('perf.deleteOne', { name: s.name })} onClick={() => setDeleting(s.name)}>
                        {t('perf.delete')}
                      </button>
                    </td>
                  </tr>
                )}
              </For>
            </tbody>
          </table>
        </Show>
      </section>

      <div class="tabs" role="tablist">
        <button type="button" role="tab" class="tab" aria-selected={tab() === 'run'} onClick={() => setTab('run')}>
          {t('perf.tab.run')}
        </button>
        <button type="button" role="tab" class="tab" aria-selected={tab() === 'author'} onClick={() => setTab('author')}>
          {editing() === undefined ? t('perf.tab.create') : t('perf.tab.edit')}
        </button>
      </div>

      <Show
        when={tab() === 'run'}
        fallback={
          <div role="tabpanel">
            <div class="filter-row">
              <button type="button" class="button" onClick={() => setGenerating('openapi')}>
                {t('perf.generate.openapi')}
              </button>
              <button type="button" class="button" onClick={() => setGenerating('recording')}>
                {t('perf.generate.recording')}
              </button>
              <Show when={editing()}>
                <button type="button" class="button" onClick={() => setEditing(undefined)}>
                  {t('perf.author.new')}
                </button>
              </Show>
            </div>
            <Show when={editing()} keyed fallback={<Author base={feed.base} busy={busy()} onSubmit={(d, run) => void register(d, run)} />}>
              {(e) => <Author base={feed.base} editing={e.text} busy={busy()} onSubmit={(d, run) => void register(d, run)} />}
            </Show>
          </div>
        }
      >
        <div role="tabpanel">
          <Show when={active().length > 0 || finished().size > 0} fallback={<p class="muted">{t('perf.nothingRunning')}</p>}>
            <div class="filter-row" role="radiogroup" aria-label={t('perf.chart.metric')}>
              <For each={METRICS}>
                {(m) => (
                  <button type="button" role="radio" class="chip chip-button" aria-checked={metric() === m} onClick={() => setMetric(m)}>
                    {t(`perf.chart.${m}`)}
                  </button>
                )}
              </For>
            </div>
          </Show>
          <Show when={active().length > 1 && totals().length > 0}>
            <article class="perf-card" aria-label={t('perf.totalCard')}>
              <header class="perf-card-head">
                <h3 class="section-title">{t('perf.total', { count: active().length })}</h3>
              </header>
              <Chart samples={totals()} metric={metric()} label={t('perf.chart.label', { name: t('perf.totalName'), metric: t(`perf.chart.${metric()}`) })} />
              <Show when={metric() === 'inflight' && !inflightOn()}>
                <p class="muted">{t('perf.chart.inflightOff')}</p>
              </Show>
            </article>
          </Show>
          <For each={active()}>
            {(s) => {
              const live = () => scenarios().find((x) => x.name === s.name) ?? s;
              const done = () => progress(live());
              return (
                <article class="perf-card" aria-label={t('perf.runningCard', { name: s.name })}>
                  <header class="perf-card-head">
                    <h3 class="section-title">{s.name}</h3>
                    <span class={`chip perf-state perf-state-${live().state.toLowerCase()}`}>{t(`perf.state.${live().state}`)}</span>
                    <span class="muted">{t('perf.elapsed', { seconds: round((live().elapsedMillis ?? 0) / 1000, 1) })}</span>
                    <Show when={live().stageType}>
                      <span class="muted">{t('perf.stage', { n: (live().stageIndex ?? 0) + 1, type: live().stageType ?? '', target: round(live().currentTarget, 1) })}</span>
                    </Show>
                    <Verdict s={live()} />
                    <button type="button" class="button" onClick={() => void stop([s.name])}>
                      {t('perf.stop')}
                    </button>
                  </header>
                  <Show when={done()}>
                    {(p) => <progress class="perf-progress" max={1} value={p()} aria-label={t('perf.progress', { percent: Math.round(p() * 100) })} />}
                  </Show>
                  <Figures s={live()} />
                  <Thresholds s={live()} />
                  <Chart samples={samples().get(s.name) ?? []} metric={metric()} label={t('perf.chart.label', { name: s.name, metric: t(`perf.chart.${metric()}`) })} />
                  <Show when={metric() === 'inflight' && !inflightOn() && active().length === 1}>
                    <p class="muted">{t('perf.chart.inflightOff')}</p>
                  </Show>
                </article>
              );
            }}
          </For>
          <For each={scenarios().filter((s) => finished().has(s.name))}>
            {(s) => (
              <article class="perf-card perf-summary" aria-label={t('perf.summaryCard', { name: s.name })}>
                <header class="perf-card-head">
                  <h3 class="section-title">{t('perf.summary', { name: s.name })}</h3>
                  <span class={`chip perf-state perf-state-${s.state.toLowerCase()}`}>{t(`perf.state.${s.state}`)}</span>
                  <span class="muted">{t('perf.elapsed', { seconds: round((s.elapsedMillis ?? 0) / 1000, 1) })}</span>
                  <Verdict s={s} />
                  <Show when={s.abortedByThreshold}>
                    <span class="chip severity-error">{t('perf.aborted')}</span>
                  </Show>
                  <ReportLinks name={s.name} />
                </header>
                <Figures s={s} />
                <Thresholds s={s} />
                <Show when={(samples().get(s.name)?.length ?? 0) > 1}>
                  <Chart samples={samples().get(s.name) ?? []} metric={metric()} label={t('perf.chart.label', { name: s.name, metric: t(`perf.chart.${metric()}`) })} />
                </Show>
              </article>
            )}
          </For>
          <Show when={scenarios().some((s) => hasRun(s) && !isActive(s) && !finished().has(s.name))}>
            <section class="mock-section" aria-label={t('perf.earlier')}>
              <h3 class="section-title">{t('perf.earlier')}</h3>
              <ul class="perf-earlier">
                <For each={scenarios().filter((s) => hasRun(s) && !isActive(s) && !finished().has(s.name))}>
                  {(s) => (
                    <li>
                      <code>{s.name}</code>
                      <Verdict s={s} />
                      <ReportLinks name={s.name} />
                    </li>
                  )}
                </For>
              </ul>
            </section>
          </Show>
        </div>
      </Show>

      <Generate
        base={feed.base}
        source={generating()}
        onClose={() => setGenerating(undefined)}
        onDone={(name) => {
          setGenerating(undefined);
          toast(t('perf.generated', { name }), 'success');
          void refreshAndRepace();
        }}
      />
      <Confirm
        open={deleting() !== undefined}
        title={t('perf.delete')}
        message={t('perf.deleteConfirm', { name: deleting() ?? '' })}
        confirm={t('perf.delete')}
        danger
        onConfirm={() => {
          const name = deleting();
          if (name !== undefined) void remove(name);
        }}
        onClose={() => setDeleting(undefined)}
      />
      <Confirm
        open={clearing()}
        title={t('perf.clearAll')}
        message={t('perf.clearConfirm', { count: scenarios().length })}
        confirm={t('perf.clearAll')}
        danger
        onConfirm={() => void clearAll()}
        onClose={() => setClearing(false)}
      />
    </section>
  );
}
