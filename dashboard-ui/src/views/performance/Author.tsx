// Create or edit a load scenario: a form for the fields of a definition (steps with their names, labels, captures and
// checks, a load profile or explicit stages, pacing, a feeder, labels, thresholds), or the whole definition as JSON. The
// code tab shows the definition as the program or command that registers it (nine forms, Java among them). Load
// registers it; Load and run starts it too.
import { createMemo, createSignal, For, Index, Show } from 'solid-js';
import { t } from '../../i18n/index.ts';
import { asCurl, asJavaCall, asJson, asProgram, REST_LANGUAGES, type RestLanguage } from '../../lib/codegen.ts';
import {
  blankCapture,
  blankCheck,
  blankForm,
  blankLabel,
  blankStage,
  blankStep,
  CAPTURE_SOURCES,
  CHECK_COMPARATORS,
  CHECK_SOURCES,
  COMPARATORS,
  CURVES,
  definitionOf,
  ENGINES,
  FEEDER_FORMATS,
  FEEDER_STRATEGIES,
  formProblem,
  type LabelForm,
  METHODS,
  PACING_MODES,
  PROFILES,
  type ScenarioForm,
  STAGE_TYPES,
  THRESHOLD_METRICS,
} from '../../lib/load.ts';

type Mode = 'form' | 'json';
type Code = 'json' | 'curl' | 'java' | RestLanguage;
const CODES: readonly Code[] = ['json', 'curl', 'java', ...REST_LANGUAGES];

const patchAt = <T,>(list: readonly T[], i: number, patch: Partial<T>): T[] => list.map((x, j) => (j === i ? { ...x, ...patch } : x));
const without = <T,>(list: readonly T[], i: number): T[] => list.filter((_, j) => j !== i);

/** Name and value rows: the labels of a scenario or of a step. */
function Labels(props: { rows: readonly LabelForm[]; legend: string; onChange: (rows: LabelForm[]) => void }) {
  return (
    <div class="perf-labels" role="group" aria-label={props.legend}>
      <Index each={props.rows}>
        {(row, i) => (
          <div class="filter-row">
            <label class="field">
              <span>{t('perf.label.name')}</span>
              <input spellcheck={false} value={row().name} onInput={(e) => props.onChange(patchAt(props.rows, i, { name: e.currentTarget.value }))} />
            </label>
            <label class="field">
              <span>{t('perf.label.value')}</span>
              <input spellcheck={false} value={row().value} onInput={(e) => props.onChange(patchAt(props.rows, i, { value: e.currentTarget.value }))} />
            </label>
            <button type="button" class="link-button" aria-label={t('perf.label.remove', { n: i + 1 })} onClick={() => props.onChange(without(props.rows, i))}>
              {t('perf.remove')}
            </button>
          </div>
        )}
      </Index>
      <button type="button" class="button" onClick={() => props.onChange([...props.rows, blankLabel()])}>
        {t('perf.label.add')}
      </button>
    </div>
  );
}

export interface AuthorProps {
  base: string;
  /** the definition to edit as JSON, when editing a registered scenario */
  editing?: string;
  busy: boolean;
  onSubmit: (definition: unknown, run: boolean) => void;
}

export function Author(props: AuthorProps) {
  const origin = new URL(props.base, location.href).href.replace(/\/$/, '');
  const [mode, setMode] = createSignal<Mode>(props.editing === undefined ? 'form' : 'json');
  const [form, setForm] = createSignal<ScenarioForm>(blankForm(location.host));
  const [text, setText] = createSignal(props.editing ?? '');
  const [code, setCode] = createSignal<Code>('json');

  const update = (patch: Partial<ScenarioForm>) => setForm((f) => ({ ...f, ...patch }));
  const updateStep = (i: number, patch: Partial<ScenarioForm['steps'][number]>) => update({ steps: patchAt(form().steps, i, patch) });
  const updateThreshold = (i: number, patch: Partial<ScenarioForm['thresholds'][number]>) =>
    update({ thresholds: form().thresholds.map((s, j) => (j === i ? { ...s, ...patch } : s)) });

  const parsed = createMemo((): { value?: unknown; error?: string } => {
    if (mode() === 'form') return formProblem(form()) === undefined ? { value: definitionOf(form()) } : {};
    try {
      const value: unknown = JSON.parse(text());
      return typeof value === 'object' && value !== null && !Array.isArray(value) ? { value } : { error: t('perf.json.notObject') };
    } catch (e) {
      return { error: t('perf.json.invalid', { reason: e instanceof Error ? e.message : String(e) }) };
    }
  });
  const problem = () => {
    if (mode() === 'form') {
      const p = formProblem(form());
      return p === undefined ? undefined : t(p.key, p.args);
    }
    return parsed().error;
  };
  const preview = () => {
    const value = parsed().value;
    if (value === undefined) return '';
    const c = code();
    if (c === 'json') return asJson(value);
    if (c === 'curl') return asCurl(value, origin, 'loadScenario');
    if (c === 'java') return asJavaCall(value, origin, 'loadScenario');
    return asProgram(c, value, origin, 'loadScenario');
  };
  const toJson = () => {
    const value = parsed().value;
    if (value !== undefined) setText(JSON.stringify(value, null, 2));
    setMode('json');
  };

  return (
    <div class="perf-author">
      <form
        class="mock-form"
        aria-label={t('perf.author.label')}
        onSubmit={(event) => {
          event.preventDefault();
          const value = parsed().value;
          const run = (event.submitter as HTMLButtonElement | null)?.value === 'run';
          if (value !== undefined) props.onSubmit(value, run);
        }}
      >
        <div class="tabs" role="tablist">
          <button type="button" role="tab" class="tab" aria-selected={mode() === 'form'} onClick={() => setMode('form')}>
            {t('perf.author.form')}
          </button>
          <button type="button" role="tab" class="tab" aria-selected={mode() === 'json'} onClick={toJson}>
            {t('perf.author.json')}
          </button>
        </div>
        <Show
          when={mode() === 'form'}
          fallback={
            <label class="field">
              <span>{t('perf.json.label')}</span>
              <textarea class="perf-json" rows={18} spellcheck={false} value={text()} onInput={(e) => setText(e.currentTarget.value)} />
              <span class="muted">{t('perf.json.hint')}</span>
            </label>
          }
        >
          <section class="mock-section">
            <div class="filter-row">
              <label class="field">
                <span>{t('perf.field.name')}</span>
                <input spellcheck={false} value={form().name} onInput={(e) => update({ name: e.currentTarget.value })} />
              </label>
              <label class="field">
                <span>{t('perf.field.target')}</span>
                <input spellcheck={false} value={form().target} placeholder={t('perf.field.targetPlaceholder')} onInput={(e) => update({ target: e.currentTarget.value })} />
              </label>
              <label class="field-inline">
                <input type="checkbox" checked={form().secure} onChange={(e) => update({ secure: e.currentTarget.checked })} />
                {t('perf.field.secure')}
              </label>
              <label class="field">
                <span>{t('perf.field.engine')}</span>
                <select value={form().engine} onChange={(e) => update({ engine: e.currentTarget.value })}>
                  <For each={ENGINES}>{(engine) => <option value={engine}>{engine}</option>}</For>
                </select>
              </label>
            </div>
          </section>
          <section class="mock-section" aria-label={t('perf.steps')}>
            <h3 class="section-title">{t('perf.steps')}</h3>
            <label class="field-inline">
              <input type="checkbox" checked={form().weighted} onChange={(e) => update({ weighted: e.currentTarget.checked })} />
              {t('perf.field.weighted')}
            </label>
            <Index each={form().steps}>
              {(step, i) => (
                <div class="perf-step-block" role="group" aria-label={t('perf.step', { n: i + 1 })}>
                <div class="filter-row perf-step">
                  <label class="field">
                    <span>{t('perf.field.method')}</span>
                    <select value={step().method} onChange={(e) => updateStep(i, { method: e.currentTarget.value })}>
                      <For each={METHODS}>{(m) => <option value={m}>{m}</option>}</For>
                    </select>
                  </label>
                  <label class="field field-grow">
                    <span>{t('perf.field.path')}</span>
                    <input spellcheck={false} value={step().path} onInput={(e) => updateStep(i, { path: e.currentTarget.value })} />
                  </label>
                  <label class="field field-grow">
                    <span>{t('perf.field.body')}</span>
                    <input spellcheck={false} value={step().body} onInput={(e) => updateStep(i, { body: e.currentTarget.value })} />
                  </label>
                  <label class="field">
                    <span>{t('perf.field.think')}</span>
                    <input inputMode="numeric" value={step().thinkMs} onInput={(e) => updateStep(i, { thinkMs: e.currentTarget.value })} />
                  </label>
                  <Show when={form().weighted}>
                    <label class="field">
                      <span>{t('perf.field.weight')}</span>
                      <input inputMode="decimal" value={step().weight} placeholder="1" onInput={(e) => updateStep(i, { weight: e.currentTarget.value })} />
                    </label>
                  </Show>
                  <button
                    type="button"
                    class="link-button"
                    disabled={form().steps.length === 1}
                    aria-label={t('perf.step.remove', { n: i + 1 })}
                    onClick={() => update({ steps: form().steps.filter((_, j) => j !== i) })}
                  >
                    {t('perf.remove')}
                  </button>
                </div>
                <details class="perf-more">
                  <summary>{t('perf.step.more')}</summary>
                  <label class="field">
                    <span>{t('perf.field.stepName')}</span>
                    <input spellcheck={false} value={step().name} onInput={(e) => updateStep(i, { name: e.currentTarget.value })} />
                  </label>
                  <h4 class="section-title">{t('perf.labels')}</h4>
                  <Labels rows={step().labels} legend={t('perf.step.labels', { n: i + 1 })} onChange={(rows) => updateStep(i, { labels: rows })} />
                  <h4 class="section-title">{t('perf.captures')}</h4>
                  <p class="muted">{t('perf.captures.hint')}</p>
                  <Index each={step().captures}>
                    {(c, k) => (
                      <div class="filter-row" role="group" aria-label={t('perf.capture', { n: k + 1 })}>
                        <label class="field">
                          <span>{t('perf.capture.name')}</span>
                          <input spellcheck={false} value={c().name} onInput={(e) => updateStep(i, { captures: patchAt(step().captures, k, { name: e.currentTarget.value }) })} />
                        </label>
                        <label class="field">
                          <span>{t('perf.capture.source')}</span>
                          <select value={c().source} onChange={(e) => updateStep(i, { captures: patchAt(step().captures, k, { source: e.currentTarget.value }) })}>
                            <For each={CAPTURE_SOURCES}>{(src) => <option value={src}>{t(`perf.capture.source.${src}`)}</option>}</For>
                          </select>
                        </label>
                        <label class="field field-grow">
                          <span>{t(`perf.capture.expression.${c().source}`)}</span>
                          <input spellcheck={false} value={c().expression} onInput={(e) => updateStep(i, { captures: patchAt(step().captures, k, { expression: e.currentTarget.value }) })} />
                        </label>
                        <label class="field">
                          <span>{t('perf.capture.default')}</span>
                          <input spellcheck={false} value={c().defaultValue} onInput={(e) => updateStep(i, { captures: patchAt(step().captures, k, { defaultValue: e.currentTarget.value }) })} />
                        </label>
                        <button type="button" class="link-button" aria-label={t('perf.capture.remove', { n: k + 1 })} onClick={() => updateStep(i, { captures: without(step().captures, k) })}>
                          {t('perf.remove')}
                        </button>
                      </div>
                    )}
                  </Index>
                  <button type="button" class="button" onClick={() => updateStep(i, { captures: [...step().captures, blankCapture()] })}>
                    {t('perf.capture.add')}
                  </button>
                  <h4 class="section-title">{t('perf.checks')}</h4>
                  <p class="muted">{t('perf.checks.hint')}</p>
                  <Index each={step().checks}>
                    {(c, k) => (
                      <div class="filter-row" role="group" aria-label={t('perf.check', { n: k + 1 })}>
                        <label class="field">
                          <span>{t('perf.check.source')}</span>
                          <select value={c().source} onChange={(e) => updateStep(i, { checks: patchAt(step().checks, k, { source: e.currentTarget.value }) })}>
                            <For each={CHECK_SOURCES}>{(src) => <option value={src}>{t(`perf.check.source.${src}`)}</option>}</For>
                          </select>
                        </label>
                        <Show when={c().source !== 'STATUS'}>
                          <label class="field">
                            <span>{t(`perf.check.detail.${c().source}`)}</span>
                            <input spellcheck={false} value={c().detail} onInput={(e) => updateStep(i, { checks: patchAt(step().checks, k, { detail: e.currentTarget.value }) })} />
                          </label>
                        </Show>
                        <label class="field">
                          <span>{t('perf.check.comparator')}</span>
                          <select value={c().comparator} onChange={(e) => updateStep(i, { checks: patchAt(step().checks, k, { comparator: e.currentTarget.value }) })}>
                            <For each={CHECK_COMPARATORS}>{(cmp) => <option value={cmp}>{t(`perf.check.comparator.${cmp}`)}</option>}</For>
                          </select>
                        </label>
                        <label class="field">
                          <span>{t('perf.check.value')}</span>
                          <input spellcheck={false} value={c().value} onInput={(e) => updateStep(i, { checks: patchAt(step().checks, k, { value: e.currentTarget.value }) })} />
                        </label>
                        <button type="button" class="link-button" aria-label={t('perf.check.remove', { n: k + 1 })} onClick={() => updateStep(i, { checks: without(step().checks, k) })}>
                          {t('perf.remove')}
                        </button>
                      </div>
                    )}
                  </Index>
                  <button type="button" class="button" onClick={() => updateStep(i, { checks: [...step().checks, blankCheck()] })}>
                    {t('perf.check.add')}
                  </button>
                </details>
                </div>
              )}
            </Index>
            <button type="button" class="button" onClick={() => update({ steps: [...form().steps, blankStep()] })}>
              {t('perf.step.add')}
            </button>
          </section>
          <section class="mock-section" aria-label={t('perf.profile')}>
            <h3 class="section-title">{t('perf.profile')}</h3>
            <div class="filter-row">
              <label class="field">
                <span>{t('perf.field.profile')}</span>
                <select value={form().profile} onChange={(e) => update({ profile: e.currentTarget.value as ScenarioForm['profile'] })}>
                  <For each={PROFILES}>{(p) => <option value={p}>{t(`perf.profile.${p}`)}</option>}</For>
                </select>
              </label>
              <Show when={form().profile !== 'stages'}>
              <Show when={form().profile === 'ramp' || form().profile === 'spike' || form().profile === 'stairs'}>
                <label class="field">
                  <span>{t(`perf.level.from.${form().profile}`)}</span>
                  <input inputMode="decimal" value={form().from} onInput={(e) => update({ from: e.currentTarget.value })} />
                </label>
              </Show>
              <label class="field">
                <span>{t(`perf.level.${form().profile}`)}</span>
                <input inputMode="decimal" value={form().level} onInput={(e) => update({ level: e.currentTarget.value })} />
              </label>
              <label class="field">
                <span>{t('perf.field.duration')}</span>
                <input inputMode="numeric" value={form().durationMs} onInput={(e) => update({ durationMs: e.currentTarget.value })} />
              </label>
              </Show>
              <label class="field">
                <span>{t('perf.field.maxRequests')}</span>
                <input inputMode="numeric" value={form().maxRequests} placeholder={t('perf.field.unlimited')} onInput={(e) => update({ maxRequests: e.currentTarget.value })} />
              </label>
              <label class="field">
                <span>{t('perf.field.startDelay')}</span>
                <input inputMode="numeric" value={form().startDelayMs} placeholder="0" onInput={(e) => update({ startDelayMs: e.currentTarget.value })} />
              </label>
            </div>
            <p class="muted">{t(`perf.profile.${form().profile}.hint`)}</p>
            <Show when={form().profile === 'stages'}>
              <Index each={form().stages}>
                {(st, i) => (
                  <div class="filter-row" role="group" aria-label={t('perf.stage.group', { n: i + 1 })}>
                    <label class="field">
                      <span>{t('perf.stage.type')}</span>
                      <select value={st().type} onChange={(e) => update({ stages: patchAt(form().stages, i, { type: e.currentTarget.value }) })}>
                        <For each={STAGE_TYPES}>{(type) => <option value={type}>{t(`perf.stage.type.${type}`)}</option>}</For>
                      </select>
                    </label>
                    <Show when={st().type !== 'PAUSE'}>
                      <label class="field-inline">
                        <input type="checkbox" checked={st().ramp} onChange={(e) => update({ stages: patchAt(form().stages, i, { ramp: e.currentTarget.checked }) })} />
                        {t('perf.stage.ramp')}
                      </label>
                      <Show when={st().ramp}>
                        <label class="field">
                          <span>{t(`perf.stage.from.${st().type}`)}</span>
                          <input inputMode="decimal" value={st().from} onInput={(e) => update({ stages: patchAt(form().stages, i, { from: e.currentTarget.value }) })} />
                        </label>
                      </Show>
                      <label class="field">
                        <span>{t(`perf.stage.${st().ramp ? 'to' : 'level'}.${st().type}`)}</span>
                        <input inputMode="decimal" value={st().value} onInput={(e) => update({ stages: patchAt(form().stages, i, { value: e.currentTarget.value }) })} />
                      </label>
                      <Show when={st().ramp}>
                        <label class="field">
                          <span>{t('perf.stage.curve')}</span>
                          <select value={st().curve} onChange={(e) => update({ stages: patchAt(form().stages, i, { curve: e.currentTarget.value }) })}>
                            <For each={CURVES}>{(c) => <option value={c}>{t(`perf.curve.${c}`)}</option>}</For>
                          </select>
                        </label>
                      </Show>
                      <Show when={st().type === 'RATE'}>
                        <label class="field">
                          <span>{t('perf.stage.maxVus')}</span>
                          <input inputMode="numeric" value={st().maxVus} placeholder={t('perf.field.serverLimit')} onInput={(e) => update({ stages: patchAt(form().stages, i, { maxVus: e.currentTarget.value }) })} />
                        </label>
                      </Show>
                    </Show>
                    <label class="field">
                      <span>{t('perf.field.duration')}</span>
                      <input inputMode="numeric" value={st().durationMs} onInput={(e) => update({ stages: patchAt(form().stages, i, { durationMs: e.currentTarget.value }) })} />
                    </label>
                    <button type="button" class="link-button" aria-label={t('perf.stage.remove', { n: i + 1 })} onClick={() => update({ stages: without(form().stages, i) })}>
                      {t('perf.remove')}
                    </button>
                  </div>
                )}
              </Index>
              <button type="button" class="button" onClick={() => update({ stages: [...form().stages, blankStage()] })}>
                {t('perf.stage.add')}
              </button>
            </Show>
          </section>
          <section class="mock-section" aria-label={t('perf.pacing')}>
            <h3 class="section-title">{t('perf.pacing')}</h3>
            <div class="filter-row">
              <label class="field">
                <span>{t('perf.pacing.mode')}</span>
                <select value={form().pacingMode} onChange={(e) => update({ pacingMode: e.currentTarget.value })}>
                  <For each={PACING_MODES}>{(m) => <option value={m}>{t(`perf.pacing.mode.${m}`)}</option>}</For>
                </select>
              </label>
              <Show when={form().pacingMode !== 'NONE'}>
                <label class="field">
                  <span>{t(`perf.pacing.value.${form().pacingMode}`)}</span>
                  <input inputMode="decimal" value={form().pacingValue} onInput={(e) => update({ pacingValue: e.currentTarget.value })} />
                </label>
              </Show>
            </div>
            <p class="muted">{t('perf.pacing.hint')}</p>
          </section>
          <section class="mock-section" aria-label={t('perf.feeder')}>
            <h3 class="section-title">{t('perf.feeder')}</h3>
            <label class="field-inline">
              <input type="checkbox" checked={form().feeder} onChange={(e) => update({ feeder: e.currentTarget.checked })} />
              {t('perf.feeder.use')}
            </label>
            <Show when={form().feeder}>
              <div class="filter-row">
                <label class="field">
                  <span>{t('perf.feeder.strategy')}</span>
                  <select value={form().feederStrategy} onChange={(e) => update({ feederStrategy: e.currentTarget.value })}>
                    <For each={FEEDER_STRATEGIES}>{(x) => <option value={x}>{t(`perf.feeder.strategy.${x}`)}</option>}</For>
                  </select>
                </label>
                <label class="field">
                  <span>{t('perf.feeder.format')}</span>
                  <select value={form().feederFormat} onChange={(e) => update({ feederFormat: e.currentTarget.value })}>
                    <For each={FEEDER_FORMATS}>{(x) => <option value={x}>{x}</option>}</For>
                  </select>
                </label>
              </div>
              <label class="field">
                <span>{t('perf.feeder.data')}</span>
                <textarea class="perf-json" rows={5} spellcheck={false} value={form().feederData} onInput={(e) => update({ feederData: e.currentTarget.value })} />
                <span class="muted">{t(`perf.feeder.hint.${form().feederFormat}`)}</span>
              </label>
            </Show>
          </section>
          <section class="mock-section" aria-label={t('perf.labels')}>
            <h3 class="section-title">{t('perf.labels')}</h3>
            <p class="muted">{t('perf.labels.hint')}</p>
            <Labels rows={form().labels} legend={t('perf.labels.scenario')} onChange={(rows) => update({ labels: rows })} />
          </section>
          <section class="mock-section" aria-label={t('perf.thresholds')}>
            <h3 class="section-title">{t('perf.thresholds')}</h3>
            <Index each={form().thresholds}>
              {(th, i) => (
                <div class="filter-row" role="group" aria-label={t('perf.threshold', { n: i + 1 })}>
                  <label class="field">
                    <span>{t('perf.field.metric')}</span>
                    <select value={th().metric} onChange={(e) => updateThreshold(i, { metric: e.currentTarget.value })}>
                      <For each={THRESHOLD_METRICS}>{(m) => <option value={m}>{t(`perf.metric.${m}`)}</option>}</For>
                    </select>
                  </label>
                  <label class="field">
                    <span>{t('perf.field.comparator')}</span>
                    <select value={th().comparator} onChange={(e) => updateThreshold(i, { comparator: e.currentTarget.value })}>
                      <For each={COMPARATORS}>{(c) => <option value={c}>{t(`perf.comparator.${c}`)}</option>}</For>
                    </select>
                  </label>
                  <label class="field">
                    <span>{t('perf.field.limit')}</span>
                    <input inputMode="decimal" value={th().threshold} onInput={(e) => updateThreshold(i, { threshold: e.currentTarget.value })} />
                  </label>
                  <button type="button" class="link-button" aria-label={t('perf.threshold.remove', { n: i + 1 })} onClick={() => update({ thresholds: form().thresholds.filter((_, j) => j !== i) })}>
                    {t('perf.remove')}
                  </button>
                </div>
              )}
            </Index>
            <div class="filter-row">
              <button type="button" class="button" onClick={() => update({ thresholds: [...form().thresholds, { metric: 'LATENCY_P95', comparator: 'LESS_THAN', threshold: '' }] })}>
                {t('perf.threshold.add')}
              </button>
              <Show when={form().thresholds.length > 0}>
                <label class="field-inline">
                  <input type="checkbox" checked={form().abortOnFail} onChange={(e) => update({ abortOnFail: e.currentTarget.checked })} />
                  {t('perf.field.abortOnFail')}
                </label>
              </Show>
            </div>
          </section>
        </Show>
        <Show when={problem()}>{(p) => <p class="field-error">{p()}</p>}</Show>
        <div class="filter-row">
          <button type="submit" class="button" value="load" disabled={problem() !== undefined || props.busy}>
            {t('perf.load')}
          </button>
          <button type="submit" class="button button-primary" value="run" disabled={problem() !== undefined || props.busy}>
            {t('perf.loadRun')}
          </button>
        </div>
      </form>
      <section class="perf-code" aria-label={t('perf.code')}>
        <div class="tabs" role="tablist">
          <For each={CODES}>
            {(c) => (
              <button type="button" role="tab" class="tab" aria-selected={code() === c} onClick={() => setCode(c)}>
                {t(`perf.code.${c}`)}
              </button>
            )}
          </For>
        </div>
        <pre class="perf-preview">{preview()}</pre>
      </section>
    </div>
  );
}
