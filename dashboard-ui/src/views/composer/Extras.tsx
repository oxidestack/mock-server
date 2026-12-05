// The advanced form's further parts, each behind its own switch or list: a JWT matcher, a chaos profile, webhooks
// before and after the action, a steps pipeline (which replaces the action), values captured into scenario state, and
// the scenario binding.
import { For, type JSX, Show } from 'solid-js';
import { t } from '../../i18n/index.ts';
import {
  CAPTURE_SOURCES,
  type Capture,
  type Chaos,
  EMPTY_CAPTURE,
  EMPTY_STEP,
  EMPTY_WEBHOOK,
  type Extras as ExtrasForm,
  FAILURE_POLICIES,
  type Jwt,
  type Step,
  STEP_TYPES,
  TEMPLATE_TYPES,
  type Timing,
  type Webhook,
} from '../../lib/mockExtras.ts';

/** The API's words, shown as they are. */
/** A code sample, not translated. */
const CLAIMS_EXAMPLE = 'sub: user-1\nrole: {"not": true, "value": "guest"}';

const API_WORDS: Readonly<Record<string, string>> = { VELOCITY: 'Velocity', MUSTACHE: 'Mustache', JAVASCRIPT: 'JavaScript' };

export function Extras(props: { extras: ExtrasForm; set: (patch: Partial<ExtrasForm>) => void; stepsKept: boolean }) {
  const jwt = (patch: Partial<Jwt>) => props.set({ jwt: { ...props.extras.jwt, ...patch } });
  const chaos = (patch: Partial<Chaos>) => props.set({ chaos: { ...props.extras.chaos, ...patch } });
  const webhook = (index: number, patch: Partial<Webhook>) => props.set({ webhooks: props.extras.webhooks.map((hook, i) => (i === index ? { ...hook, ...patch } : hook)) });
  const step = (index: number, patch: Partial<Step>) => props.set({ steps: props.extras.steps.map((s, i) => (i === index ? { ...s, ...patch } : patch.responder === true ? { ...s, responder: false } : s)) });
  const capture = (index: number, patch: Partial<Capture>) => props.set({ capture: props.extras.capture.map((rule, i) => (i === index ? { ...rule, ...patch } : rule)) });
  const moveStep = (index: number, by: number) => {
    const steps = [...props.extras.steps];
    const [moved] = steps.splice(index, 1);
    steps.splice(index + by, 0, moved!);
    props.set({ steps });
  };

  const input = (label: string, value: string, onInput: (value: string) => void, extra: JSX.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <label class="field">
      <span>{label}</span>
      <input {...extra} spellcheck={false} value={value} onInput={(e) => onInput(e.currentTarget.value)} />
    </label>
  );
  const toggle = (label: string, checked: boolean, onChange: (checked: boolean) => void) => (
    <label class="field-inline">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.currentTarget.checked)} />
      <span>{label}</span>
    </label>
  );
  /** delay, and for blocking items the timeout and the failure policy */
  const timing = (item: Timing, set: (patch: Partial<Timing>) => void, blocking: boolean) => (
    <div class="filter-row">
      {input(t('mocks.extras.delay'), item.delayMs, (delayMs) => set({ delayMs }), { inputMode: 'numeric' })}
      <Show when={blocking}>
        {toggle(t('mocks.extras.blocking'), item.blocking, (b) => set({ blocking: b }))}
        <Show when={item.blocking}>
          {input(t('mocks.extras.timeout'), item.timeoutMs, (timeoutMs) => set({ timeoutMs }), { inputMode: 'numeric', placeholder: t('mocks.extras.serverDefault') })}
          <label class="field">
            <span>{t('mocks.extras.failurePolicy')}</span>
            <select value={item.failurePolicy} onChange={(e) => set({ failurePolicy: e.currentTarget.value as Timing['failurePolicy'] })}>
              <For each={FAILURE_POLICIES}>{(policy) => <option value={policy}>{t(`mocks.extras.policy.${policy === '' ? 'default' : policy}`)}</option>}</For>
            </select>
          </label>
        </Show>
      </Show>
    </div>
  );

  return (
    <>
      <fieldset class="mock-section" aria-label={t('mocks.jwt.title')}>
        <legend>{toggle(t('mocks.jwt.title'), props.extras.jwt.on, (on) => jwt({ on }))}</legend>
        <Show when={props.extras.jwt.on} fallback={<p class="muted">{t('mocks.jwt.off')}</p>}>
          <div class="filter-row">
            {input(t('mocks.jwt.header'), props.extras.jwt.header, (header) => jwt({ header }), { placeholder: 'Authorization' })}
            {input(t('mocks.jwt.scheme'), props.extras.jwt.scheme, (scheme) => jwt({ scheme }), { placeholder: 'Bearer' })}
          </div>
          <div class="filter-row">
            {input(t('mocks.jwt.issuer'), props.extras.jwt.issuer, (issuer) => jwt({ issuer }))}
            {input(t('mocks.jwt.audience'), props.extras.jwt.audience, (audience) => jwt({ audience }))}
            {input(t('mocks.jwt.algorithm'), props.extras.jwt.algorithm, (algorithm) => jwt({ algorithm }), { placeholder: 'RS256' })}
          </div>
          <label class="field">
            <span>{t('mocks.jwt.claims')}</span>
            <textarea rows="3" class="code" spellcheck={false} placeholder={CLAIMS_EXAMPLE} value={props.extras.jwt.claims} onInput={(e) => jwt({ claims: e.currentTarget.value })} />
          </label>
          <p class="muted">{t('mocks.jwt.note')}</p>
        </Show>
      </fieldset>

      <fieldset class="mock-section" aria-label={t('mocks.chaos.title')}>
        <legend>{toggle(t('mocks.chaos.title'), props.extras.chaos.on, (on) => chaos({ on }))}</legend>
        <Show when={props.extras.chaos.on} fallback={<p class="muted">{t('mocks.chaos.off')}</p>}>
          <div class="filter-row">
            {input(t('mocks.chaos.status'), props.extras.chaos.errorStatus, (errorStatus) => chaos({ errorStatus }), { inputMode: 'numeric' })}
            {input(t('mocks.chaos.probability'), props.extras.chaos.probability, (probability) => chaos({ probability }), { inputMode: 'decimal' })}
            {input(t('mocks.chaos.retryAfter'), props.extras.chaos.retryAfter, (retryAfter) => chaos({ retryAfter }))}
          </div>
          <div class="filter-row">
            {input(t('mocks.chaos.latency'), props.extras.chaos.latencyMs, (latencyMs) => chaos({ latencyMs }), { inputMode: 'numeric' })}
            {input(t('mocks.chaos.seed'), props.extras.chaos.seed, (seed) => chaos({ seed }), { inputMode: 'numeric' })}
            {input(t('mocks.chaos.succeedFirst'), props.extras.chaos.succeedFirst, (succeedFirst) => chaos({ succeedFirst }), { inputMode: 'numeric' })}
            {input(t('mocks.chaos.failCount'), props.extras.chaos.failCount, (failCount) => chaos({ failCount }), { inputMode: 'numeric', placeholder: t('mocks.adv.unlimited') })}
          </div>
        </Show>
      </fieldset>

      <fieldset class="mock-section" aria-label={t('mocks.webhooks.title')}>
        <legend>{t('mocks.webhooks.title')}</legend>
        <p class="muted">{t('mocks.webhooks.note')}</p>
        <For each={props.extras.webhooks}>
          {(hook, index) => (
            <div class="mock-item" role="group" aria-label={t('mocks.webhooks.item', { n: index() + 1 })}>
              <div class="filter-row">
                <label class="field">
                  <span>{t('mocks.webhooks.position')}</span>
                  <select value={hook.position} onChange={(e) => webhook(index(), { position: e.currentTarget.value as Webhook['position'] })}>
                    <option value="before">{t('mocks.webhooks.before')}</option>
                    <option value="after">{t('mocks.webhooks.after')}</option>
                  </select>
                </label>
                <label class="field">
                  <span>{t('mocks.webhooks.kind')}</span>
                  <select value={hook.kind} onChange={(e) => webhook(index(), { kind: e.currentTarget.value as Webhook['kind'] })}>
                    <option value="request">{t('mocks.webhooks.kind.request')}</option>
                    <option value="template">{t('mocks.webhooks.kind.template')}</option>
                    <option value="json">{t('mocks.webhooks.kind.json')}</option>
                  </select>
                </label>
                <Show when={hook.kind === 'template'}>
                  <label class="field">
                    <span>{t('mocks.template.engine')}</span>
                    <select value={hook.templateType} onChange={(e) => webhook(index(), { templateType: e.currentTarget.value as Webhook['templateType'] })}>
                      <For each={TEMPLATE_TYPES}>{(type) => <option value={type}>{API_WORDS[type]}</option>}</For>
                    </select>
                  </label>
                </Show>
                <button type="button" class="link-button" onClick={() => props.set({ webhooks: props.extras.webhooks.filter((_, i) => i !== index()) })}>
                  {t('mocks.extras.remove')}
                </button>
              </div>
              <label class="field">
                <span>{hook.kind === 'template' ? t('mocks.webhooks.template') : hook.kind === 'json' ? t('mocks.webhooks.json') : t('mocks.webhooks.request')}</span>
                <textarea
                  rows="4"
                  class="code"
                  spellcheck={false}
                  value={hook.kind === 'template' ? hook.template : hook.json}
                  onInput={(e) => webhook(index(), hook.kind === 'template' ? { template: e.currentTarget.value } : { json: e.currentTarget.value })}
                />
              </label>
              <Show when={hook.kind !== 'json'}>{timing(hook, (patch) => webhook(index(), patch), hook.position === 'before')}</Show>
            </div>
          )}
        </For>
        <button type="button" class="button" onClick={() => props.set({ webhooks: [...props.extras.webhooks, { ...EMPTY_WEBHOOK }] })}>
          {t('mocks.webhooks.add')}
        </button>
      </fieldset>

      <fieldset class="mock-section" aria-label={t('mocks.steps.title')}>
        <legend>{t('mocks.steps.title')}</legend>
        <Show when={props.stepsKept} fallback={<p class="muted">{t('mocks.steps.note')}</p>}>
          <p class="muted">{t('mocks.steps.kept')}</p>
        </Show>
        <Show when={!props.stepsKept}>
          <ol class="mock-steps">
            <For each={props.extras.steps}>
              {(s, index) => (
                <li>
                 <div class="mock-item" role="group" aria-label={t('mocks.steps.item', { n: index() + 1 })}>
                  <div class="filter-row">
                    <label class="field">
                      <span>{t('mocks.steps.type')}</span>
                      <select value={s.type} onChange={(e) => step(index(), { type: e.currentTarget.value as Step['type'] })}>
                        <For each={STEP_TYPES}>{(type) => <option value={type}>{t(`mocks.steps.type.${type}`)}</option>}</For>
                      </select>
                    </label>
                    <label class="field-inline">
                      <input type="radio" name="mock-responder" checked={s.responder} disabled={s.type === 'httpRequest'} onChange={() => step(index(), { responder: true })} />
                      <span>{t('mocks.steps.responder')}</span>
                    </label>
                    <button type="button" class="link-button" disabled={index() === 0} onClick={() => moveStep(index(), -1)}>
                      {t('mocks.steps.up')}
                    </button>
                    <button type="button" class="link-button" disabled={index() === props.extras.steps.length - 1} onClick={() => moveStep(index(), 1)}>
                      {t('mocks.steps.down')}
                    </button>
                    <button type="button" class="link-button" onClick={() => props.set({ steps: props.extras.steps.filter((_, i) => i !== index()) })}>
                      {t('mocks.extras.remove')}
                    </button>
                  </div>
                  <label class="field">
                    <span>{t('mocks.steps.payload')}</span>
                    <textarea rows="4" class="code" spellcheck={false} value={s.json} onInput={(e) => step(index(), { json: e.currentTarget.value })} />
                  </label>
                  {timing(s, (patch) => step(index(), patch), true)}
                 </div>
                </li>
              )}
            </For>
          </ol>
          <button type="button" class="button" onClick={() => props.set({ steps: [...props.extras.steps, { ...EMPTY_STEP, responder: props.extras.steps.length === 0 }] })}>
            {t('mocks.steps.add')}
          </button>
        </Show>
      </fieldset>

      <fieldset class="mock-section" aria-label={t('mocks.scenario.title')}>
        <legend>{t('mocks.scenario.title')}</legend>
        <div class="filter-row">
          {input(t('mocks.scenario.name'), props.extras.scenarioName, (scenarioName) => props.set({ scenarioName }))}
          {input(t('mocks.scenario.state'), props.extras.scenarioState, (scenarioState) => props.set({ scenarioState }), { placeholder: 'Started', disabled: props.extras.scenarioName.trim() === '' })}
          {input(t('mocks.scenario.next'), props.extras.newScenarioState, (newScenarioState) => props.set({ newScenarioState }), { disabled: props.extras.scenarioName.trim() === '' })}
        </div>
        <h3 class="section-title">{t('mocks.capture.title')}</h3>
        <p class="muted">{t('mocks.capture.note')}</p>
        <For each={props.extras.capture}>
          {(rule, index) => (
            <div class="filter-row" role="group" aria-label={t('mocks.capture.item', { n: index() + 1 })}>
              <label class="field">
                <span>{t('mocks.capture.source')}</span>
                <select value={rule.source} onChange={(e) => capture(index(), { source: e.currentTarget.value as Capture['source'] })}>
                  <For each={CAPTURE_SOURCES}>{(source) => <option value={source}>{t(`mocks.capture.source.${source}`)}</option>}</For>
                </select>
              </label>
              {input(t('mocks.capture.expression'), rule.expression, (expression) => capture(index(), { expression }), { placeholder: rule.source === 'jsonPath' ? '$.id' : rule.source === 'xpath' ? '/order/@id' : 'X-Request-Id' })}
              {input(t('mocks.capture.into'), rule.into, (into) => capture(index(), { into }))}
              <button type="button" class="link-button" onClick={() => props.set({ capture: props.extras.capture.filter((_, i) => i !== index()) })}>
                {t('mocks.extras.remove')}
              </button>
            </div>
          )}
        </For>
        <button type="button" class="button" onClick={() => props.set({ capture: [...props.extras.capture, { ...EMPTY_CAPTURE }] })}>
          {t('mocks.capture.add')}
        </button>
      </fieldset>
    </>
  );
}
