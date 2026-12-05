// Chaos experiments: the one running or scheduled (stage, progress, loop, verdict, its stages), stopped or loaded into
// the editor to change and start again; the editor (name, loop, stages of one host with the common faults), which
// starts an experiment or saves it under its name; saved experiments applied or deleted; the history of runs. Read
// every 2 seconds while the card is open.
import { createSignal, For, Index, onCleanup, Show } from 'solid-js';
import { createStore, produce, reconcile } from 'solid-js/store';
import { language, t } from '../../i18n/index.ts';
import { countdown } from '../../lib/chaos.ts';
import {
  active,
  definitionOf,
  emptyExperiment,
  emptyStage,
  type ExperimentForm,
  experimentProblems,
  type ExperimentStatus,
  formOfDefinition,
  type HistoryEntry,
  readHistory,
  readSaved,
  readStatus,
  stageProgress,
  stageSummary,
} from '../../lib/experiment.ts';
import { htmlLang } from '../../lib/i18n/language.ts';
import { call, json, poll } from '../../shell/api.ts';
import '../../kit/chart.css';
import { serverError } from './errors.ts';

const STATES = ['none', 'running', 'scheduled', 'completed', 'stopped', 'halted_by_auto_halt', 'halted_by_slo_breach', 'aborted_baseline_unhealthy'];

export function Experiments(props: { base: string; host: string; onError: (m: string) => void }) {
  const [status, setStatus] = createSignal<ExperimentStatus | undefined>();
  const [saved, setSaved] = createSignal<string[]>([]);
  const [history, setHistory] = createSignal<HistoryEntry[]>([]);
  const [form, setForm] = createStore<ExperimentForm>(emptyExperiment(props.host));
  const problems = () => experimentProblems(form);
  const bad = (key: string, i: number) => problems().includes(`${key}:${i}`);
  const time = (at: number) => new Intl.DateTimeFormat(htmlLang(language()), { dateStyle: 'short', timeStyle: 'medium' }).format(at);
  const stateLabel = (s: string) => t(`chaos.exp.state.${STATES.includes(s) ? s : 'other'}`);

  const refresh = async () => {
    const [current, names, runs] = await Promise.all([
      call(props.base, 'chaosExperiment'),
      call(props.base, 'chaosExperiment/profiles'),
      call(props.base, 'chaosExperiment/history'),
    ]);
    if (current.status === 200) setStatus(readStatus(json(current)));
    if (names.status === 200) setSaved(readSaved(json(names)));
    if (runs.status === 200) setHistory(readHistory(json(runs)));
  };
  const act = async (path: string, init: RequestInit) => {
    const answer = await call(props.base, path, init);
    if (answer.status >= 300) props.onError(serverError(answer));
    await refresh();
    return answer.status < 300;
  };
  const start = () => act('chaosExperiment', { method: 'PUT', body: JSON.stringify(definitionOf(form)) });
  const save = () => {
    const { name, ...definition } = definitionOf(form);
    return act(`chaosExperiment/profiles/${encodeURIComponent(String(name))}`, { method: 'PUT', body: JSON.stringify(definition) });
  };
  const load = async (name: string) => {
    const answer = await call(props.base, `chaosExperiment/profiles/${encodeURIComponent(name)}`);
    const body = json<Record<string, unknown>>(answer);
    if (answer.status !== 200 || body === undefined) {
      props.onError(serverError(answer));
      return;
    }
    setForm(reconcile(formOfDefinition({ ...body, name })));
  };

  let stop: (() => void) | undefined;
  onCleanup(() => stop?.());

  return (
    <details
      class="chaos-card chaos-tool"
      aria-label={t('chaos.exp.title')}
      onToggle={(e) => {
        stop?.();
        stop = e.currentTarget.open ? poll(refresh, 2_000) : undefined;
      }}
    >
      <summary class="section-title">{t('chaos.exp.title')}</summary>
      <p class="muted">{t('chaos.exp.hint')}</p>

      <Show when={status()}>
        {(s) => (
          <section class="chaos-exp-status" aria-label={t('chaos.exp.current')}>
            <div class="chaos-card-head">
              <span class={`chip chaos-exp-state chaos-exp-${s().status}`}>
                <span class="dot" />
                {stateLabel(s().status)}
              </span>
              <Show when={s().name}>{(name) => <strong>{name()}</strong>}</Show>
              <Show when={s().stage !== undefined && s().stages !== undefined}>
                <span>{t('chaos.exp.stage', { current: s().stage! + 1, total: s().stages! })}</span>
              </Show>
              <Show when={(s().loopIteration ?? 0) > 0}>
                <span class="muted">{t('chaos.exp.loop', { count: s().loopIteration! })}</span>
              </Show>
              <Show when={s().totalElapsed !== undefined}>
                <span class="muted">{t('chaos.exp.elapsed', { time: countdown(s().totalElapsed!) })}</span>
              </Show>
              <Show when={s().startRemaining !== undefined}>
                <span class="muted">{t('chaos.exp.startsIn', { time: countdown(s().startRemaining!) })}</span>
              </Show>
              <Show when={s().verdict}>{(v) => <span class="chip">{t('chaos.exp.verdict', { verdict: v() })}</span>}</Show>
              <Show when={active(s())}>
                <button type="button" class="button button-danger" onClick={() => void act('chaosExperiment', { method: 'DELETE' })}>
                  {t('chaos.exp.stop')}
                </button>
              </Show>
              <Show when={s().definition}>
                {(definition) => (
                  <button type="button" class="button" onClick={() => setForm(reconcile(formOfDefinition(definition())))}>
                    {t('chaos.exp.editRestart')}
                  </button>
                )}
              </Show>
            </div>
            <Show when={stageProgress(s()) === undefined ? undefined : { value: stageProgress(s())! }}>
              {(progress) => {
                const part = () => progress().value;
                return (
                <div class="meter" role="progressbar" aria-label={t('chaos.exp.progress')} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(part() * 100)}>
                  <div class="meter-fill" style={{ width: `${(part() * 100).toFixed(1)}%` }} />
                </div>
                );
              }}
            </Show>
            <Show when={Array.isArray(s().definition?.stages)}>
              <ol class="chaos-exp-stages">
                <For each={s().definition!.stages as unknown[]}>
                  {(stage, i) => (
                    <li classList={{ 'chaos-exp-current': active(s()) && s().stage === i() }}>
                      {t('chaos.exp.stageLine', { seconds: Number((stage as { durationMillis?: number }).durationMillis ?? 0) / 1000, faults: stageSummary(stage) })}
                    </li>
                  )}
                </For>
              </ol>
            </Show>
          </section>
        )}
      </Show>

      <form
        class="chaos-form chaos-exp-editor"
        aria-label={t('chaos.exp.editor')}
        onSubmit={(e) => {
          e.preventDefault();
          if (problems().length === 0) void start();
        }}
      >
        <h3 class="section-title">{t('chaos.exp.editor')}</h3>
        <div class="chaos-row">
          <label class="field field-grow">
            <span>{t('chaos.exp.name')}</span>
            <input value={form.name} aria-invalid={problems().includes('name')} onInput={(e) => setForm('name', e.currentTarget.value)} />
          </label>
          <label class="field-inline">
            <input type="checkbox" checked={form.loop} onChange={(e) => setForm('loop', e.currentTarget.checked)} />
            <span>{t('chaos.exp.loopField')}</span>
          </label>
        </div>
        <table class="table chaos-exp-table">
          <thead>
            <tr>
              <th scope="col">{t('chaos.exp.col.stage')}</th>
              <th scope="col">{t('chaos.exp.col.duration')}</th>
              <th scope="col">{t('chaos.exp.col.host')}</th>
              <th scope="col">{t('chaos.exp.col.status')}</th>
              <th scope="col">{t('chaos.exp.col.probability')}</th>
              <th scope="col">{t('chaos.exp.col.drop')}</th>
              <th scope="col">{t('chaos.exp.col.latency')}</th>
              <th scope="col">
                <span class="visually-hidden">{t('chaos.remove')}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            <Index each={form.stages}>
              {(stage, i) => {
                const cell = (key: 'durationSeconds' | 'host' | 'errorStatus' | 'errorProbability' | 'dropProbability' | 'latencyMs', problem: string, label: string) => (
                  <td>
                    <input
                      type={key === 'host' ? 'text' : 'number'}
                      step="any"
                      aria-label={t('chaos.exp.cell', { field: label, stage: i + 1 })}
                      aria-invalid={bad(problem, i)}
                      value={stage()[key]}
                      onInput={(e) => setForm('stages', i, key, e.currentTarget.value)}
                    />
                  </td>
                );
                return (
                  <tr>
                    <td>{i + 1}</td>
                    {cell('durationSeconds', 'duration', t('chaos.exp.col.duration'))}
                    {cell('host', 'host', t('chaos.exp.col.host'))}
                    {cell('errorStatus', 'status', t('chaos.exp.col.status'))}
                    {cell('errorProbability', 'probability', t('chaos.exp.col.probability'))}
                    {cell('dropProbability', 'drop', t('chaos.exp.col.drop'))}
                    {cell('latencyMs', 'latency', t('chaos.exp.col.latency'))}
                    <td>
                      <button type="button" class="button" onClick={() => setForm('stages', produce((list) => void list.splice(i, 1)))}>
                        {t('chaos.remove')}
                      </button>
                    </td>
                  </tr>
                );
              }}
            </Index>
          </tbody>
        </table>
        <Show when={problems().some((p) => p !== 'name')}>
          <p class="field-error">{t('chaos.exp.problems')}</p>
        </Show>
        <div class="chaos-row">
          <button type="button" class="button" onClick={() => setForm('stages', form.stages.length, emptyStage(form.stages.at(-1)?.host ?? props.host))}>
            {t('chaos.exp.addStage')}
          </button>
          <button type="button" class="button" disabled={problems().length > 0} onClick={() => void save()}>
            {t('chaos.exp.save')}
          </button>
          <button type="submit" class="button button-primary" disabled={problems().length > 0}>
            {t('chaos.exp.start')}
          </button>
        </div>
      </form>

      <h3 class="section-title">{t('chaos.exp.saved')}</h3>
      <Show when={saved().length > 0} fallback={<p class="muted">{t('chaos.exp.noSaved')}</p>}>
        <table class="table">
          <tbody>
            <For each={saved()}>
              {(name) => (
                <tr>
                  <th scope="row">{name}</th>
                  <td class="chaos-buttons">
                    <button type="button" class="button button-primary" onClick={() => void act(`chaosExperiment/apply/${encodeURIComponent(name)}`, { method: 'POST' })}>
                      {t('chaos.exp.apply')}
                    </button>
                    <button type="button" class="button" onClick={() => void load(name)}>
                      {t('chaos.edit')}
                    </button>
                    <button type="button" class="button" onClick={() => void act(`chaosExperiment/profiles/${encodeURIComponent(name)}`, { method: 'DELETE' })}>
                      {t('chaos.remove')}
                    </button>
                  </td>
                </tr>
              )}
            </For>
          </tbody>
        </table>
      </Show>

      <h3 class="section-title">{t('chaos.exp.history')}</h3>
      <Show when={history().length > 0} fallback={<p class="muted">{t('chaos.exp.noHistory')}</p>}>
        <table class="table chaos-exp-history">
          <thead>
            <tr>
              <th scope="col">{t('chaos.exp.name')}</th>
              <th scope="col">{t('chaos.exp.col.state')}</th>
              <th scope="col">{t('chaos.exp.col.verdict')}</th>
              <th scope="col">{t('chaos.exp.col.ended')}</th>
            </tr>
          </thead>
          <tbody>
            <For each={history()}>
              {(entry) => (
                <tr>
                  <td>{entry.name}</td>
                  <td>{stateLabel(entry.status)}</td>
                  <td>{entry.verdict ?? '—'}</td>
                  <td>{entry.endedAt === undefined ? '—' : time(entry.endedAt)}</td>
                </tr>
              )}
            </For>
          </tbody>
        </table>
      </Show>
    </details>
  );
}
