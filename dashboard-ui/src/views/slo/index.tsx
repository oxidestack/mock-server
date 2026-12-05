// SLO: objectives on latency quantiles and error rate checked against the forwarded traffic the server sampled, by
// `PUT /mockserver/verifySLO`. 200 and 406 are both verdicts (pass or inconclusive, and fail). A 403 means the server
// does not sample: the view says so and can turn sampling on for the running server.
import { createSignal, For, Index, Show } from 'solid-js';
import { createStore, produce } from 'solid-js/store';
import { language, loadMessages, t } from '../../i18n/index.ts';
import { Icon } from '../../kit/Icon.tsx';
import type { Messages } from '../../lib/i18n/catalogue.ts';
import { htmlLang } from '../../lib/i18n/language.ts';
import { COMPARATORS, criteria, emptyForm, type Evaluation, INDICATORS, problems, readEvaluation } from '../../lib/slo.ts';
import { call, json } from '../../shell/api.ts';
import { useFeed } from '../../shell/feedContext.ts';
import './slo.css';

await loadMessages(import.meta.glob<Messages>('./i18n/*.json', { import: 'default' }));

/** The server's English reasons for an inconclusive objective, in the page's language when known. */
const DETAILS: Record<string, string> = { 'no samples in window': 'slo.detail.noSamples', 'no requests in window': 'slo.detail.noRequests' };

function detail(text: string | undefined): string {
  if (text === undefined) return '—';
  const key = DETAILS[text];
  return key === undefined ? text : t(key);
}

const SYMBOL: Record<string, string> = { LESS_THAN: '<', LESS_THAN_OR_EQUAL: '≤', GREATER_THAN: '>', GREATER_THAN_OR_EQUAL: '≥' };

export default function Slo() {
  const feed = useFeed();
  const [form, setForm] = createStore(emptyForm());
  const [evaluation, setEvaluation] = createSignal<Evaluation | undefined>();
  const [error, setError] = createSignal<string | undefined>();
  const [off, setOff] = createSignal(false);
  const [busy, setBusy] = createSignal(false);
  const locale = () => htmlLang(language());
  const number = (value: number) => new Intl.NumberFormat(locale(), { maximumFractionDigits: 3 }).format(value);
  const time = (at: number) => new Intl.DateTimeFormat(locale(), { dateStyle: 'short', timeStyle: 'medium' }).format(at);
  const found = () => problems(form);
  const has = (key: string) => found().includes(key);
  const value = (indicator: string, v: number) =>
    indicator === 'ERROR_RATE' ? t('slo.percent', { value: number(v * 100) }) : t('slo.ms', { value: number(v) });

  const verify = async () => {
    setBusy(true);
    const answer = await call(feed.base, 'verifySLO', { method: 'PUT', body: JSON.stringify(criteria(form)) });
    setBusy(false);
    setOff(answer.status === 403);
    const read = answer.status === 200 || answer.status === 406 ? readEvaluation(json(answer)) : undefined;
    if (read !== undefined) {
      setError(undefined);
      setEvaluation(read);
      return;
    }
    setEvaluation(undefined);
    const body = json<{ error?: string }>(answer);
    setError(answer.status === 0 ? t('slo.unreachable') : (body?.error ?? (answer.text.trim() || `HTTP ${answer.status}`)));
  };

  const enable = async () => {
    const answer = await call(feed.base, 'configuration', { method: 'PUT', body: JSON.stringify({ sloTrackingEnabled: true }) });
    if (answer.status === 200) {
      setOff(false);
      setError(undefined);
    } else setError(answer.text.trim() || `HTTP ${answer.status}`);
  };

  return (
    <section class="page slo">
      <h1>{t('view.slo.title')}</h1>
      <p class="muted">{t('slo.intro', { setting: 'sloTrackingEnabled=true' })}</p>

      <Show when={off()}>
        <div class="banner banner-warn" role="status">
          <p>{t('slo.off')}</p>
          <div class="banner-actions">
            <button type="button" class="button button-primary" onClick={() => void enable()}>
              {t('slo.enable')}
            </button>
          </div>
        </div>
      </Show>

      <form
        class="slo-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (found().length === 0) void verify();
        }}
      >
        <h2 class="section-title">{t('slo.criteria')}</h2>
        <div class="slo-row">
          <label class="field field-grow">
            <span>{t('slo.name')}</span>
            <input value={form.name} placeholder={t('slo.namePlaceholder')} onInput={(e) => setForm('name', e.currentTarget.value)} />
          </label>
          <label class="field">
            <span>{t('slo.lookback')}</span>
            <input
              type="number"
              min="1"
              value={form.lookbackSeconds}
              aria-invalid={has('lookback')}
              onInput={(e) => setForm('lookbackSeconds', e.currentTarget.value)}
            />
            <Show when={has('lookback')}>
              <span class="field-error">{t('slo.problem.lookback')}</span>
            </Show>
          </label>
          <label class="field">
            <span>{t('slo.minimum')}</span>
            <input
              type="number"
              min="1"
              step="1"
              value={form.minimumSamples}
              aria-invalid={has('minimum')}
              onInput={(e) => setForm('minimumSamples', e.currentTarget.value)}
            />
            <Show when={has('minimum')}>
              <span class="field-error">{t('slo.problem.minimum')}</span>
            </Show>
          </label>
        </div>
        <label class="field">
          <span>{t('slo.hosts')}</span>
          <input value={form.hosts} placeholder={t('slo.hostsPlaceholder')} onInput={(e) => setForm('hosts', e.currentTarget.value)} />
        </label>

        <h2 class="section-title">{t('slo.objectives')}</h2>
        <table class="table slo-objectives">
          <thead>
            <tr>
              <th scope="col">{t('slo.col.indicator')}</th>
              <th scope="col">{t('slo.col.comparator')}</th>
              <th scope="col">{t('slo.col.threshold')}</th>
              <th scope="col">
                <span class="visually-hidden">{t('slo.remove')}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            <Index each={form.objectives}>
              {(objective, i) => (
                <tr>
                  <td>
                    <select
                      aria-label={t('slo.col.indicator')}
                      value={objective().indicator}
                      onChange={(e) => setForm('objectives', i, 'indicator', e.currentTarget.value as (typeof INDICATORS)[number])}
                    >
                      <For each={INDICATORS}>{(id) => <option value={id}>{t(`slo.indicator.${id}`)}</option>}</For>
                    </select>
                  </td>
                  <td>
                    <select
                      aria-label={t('slo.col.comparator')}
                      value={objective().comparator}
                      onChange={(e) => setForm('objectives', i, 'comparator', e.currentTarget.value as (typeof COMPARATORS)[number])}
                    >
                      <For each={COMPARATORS}>{(id) => <option value={id}>{SYMBOL[id]}</option>}</For>
                    </select>
                  </td>
                  <td>
                    <input
                      type="number"
                      min="0"
                      step="any"
                      aria-label={t('slo.col.threshold')}
                      aria-invalid={has(`threshold:${i}`) || has(`rate:${i}`)}
                      value={objective().threshold}
                      onInput={(e) => setForm('objectives', i, 'threshold', e.currentTarget.value)}
                    />
                    <span class="muted slo-unit">{objective().indicator === 'ERROR_RATE' ? t('slo.unit.rate') : t('slo.unit.ms')}</span>
                    <Show when={has(`threshold:${i}`)}>
                      <span class="field-error">{t('slo.problem.threshold')}</span>
                    </Show>
                    <Show when={has(`rate:${i}`)}>
                      <span class="field-error">{t('slo.problem.rate')}</span>
                    </Show>
                  </td>
                  <td>
                    <button
                      type="button"
                      class="icon-button"
                      aria-label={t('slo.remove')}
                      title={t('slo.remove')}
                      onClick={() => setForm('objectives', produce((list) => void list.splice(i, 1)))}
                    >
                      <Icon name="trash" />
                    </button>
                  </td>
                </tr>
              )}
            </Index>
          </tbody>
        </table>
        <Show when={has('noObjective')}>
          <p class="field-error">{t('slo.problem.noObjective')}</p>
        </Show>
        <div class="slo-actions">
          <button
            type="button"
            class="button"
            onClick={() => setForm('objectives', form.objectives.length, { indicator: 'ERROR_RATE', comparator: 'LESS_THAN', threshold: '0.01' })}
          >
            {t('slo.add')}
          </button>
          <button type="submit" class="button button-primary" disabled={found().length > 0 || busy()}>
            {t('slo.verify')}
          </button>
        </div>
      </form>

      <Show when={error()}>
        {(message) => (
          <div class="banner banner-bad" role="alert">
            <p>{t('slo.failed')}</p>
            <pre>{message()}</pre>
          </div>
        )}
      </Show>

      <Show when={evaluation()}>
        {(e) => (
          <section class={`slo-verdict slo-${e().result.toLowerCase()}`} aria-label={t('slo.verdict')}>
            <div class="slo-verdict-head">
              <span class="chip slo-result">
                <span class="dot" />
                {t(`slo.result.${e().result}`)}
              </span>
              <Show when={e().name}>{(name) => <strong>{name()}</strong>}</Show>
              <span class="muted">{t('slo.samples', { count: e().samples })}</span>
              <Show when={e().from !== undefined && e().to !== undefined}>
                <span class="muted">{t('slo.window', { from: time(e().from!), to: time(e().to!) })}</span>
              </Show>
            </div>
            <table class="table">
              <thead>
                <tr>
                  <th scope="col">{t('slo.col.indicator')}</th>
                  <th scope="col">{t('slo.col.objective')}</th>
                  <th scope="col">{t('slo.col.observed')}</th>
                  <th scope="col">{t('slo.col.result')}</th>
                </tr>
              </thead>
              <tbody>
                <For each={e().objectives}>
                  {(r) => (
                    <tr>
                      <td>{t(`slo.indicator.${r.indicator}`)}</td>
                      <td>
                        {SYMBOL[r.comparator] ?? r.comparator} {value(r.indicator, r.threshold)}
                      </td>
                      <td>{r.observed === undefined ? detail(r.detail) : value(r.indicator, r.observed)}</td>
                      <td class={`slo-cell-${r.result.toLowerCase()}`}>{t(`slo.result.${r.result}`)}</td>
                    </tr>
                  )}
                </For>
              </tbody>
            </table>
          </section>
        )}
      </Show>
    </section>
  );
}
