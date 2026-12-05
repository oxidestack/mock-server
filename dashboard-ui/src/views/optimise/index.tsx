// LLM Optimise: the server's optimisation report on the LLM traffic it proxied, for all traffic or one session (the
// host the calls went to). The verdict (grade, recoverable spend, why), the run's totals, the opportunities by
// severity each with its saving and fix, and the calls. The brief (Markdown for an LLM to act on) and the report can
// be copied or downloaded. The report is read on open, on Refresh and when the session changes; a banner says when
// the live traffic has moved on since.
import { createMemo, createSignal, For, onMount, Show } from 'solid-js';
import { loadMessages, t } from '../../i18n/index.ts';
import { toast } from '../../kit/toast.ts';
import type { Messages } from '../../lib/i18n/catalogue.ts';
import { readReport, type Report, reportPath, sessionsOf, verdictText, windowSignature } from '../../lib/optimise.ts';
import { call, json } from '../../shell/api.ts';
import { useFeed } from '../../shell/feedContext.ts';
import './optimise.css';

await loadMessages(import.meta.glob<Messages>('./i18n/*.json', { import: 'default' }));

type Load = 'loading' | 'ok' | 'failed';

const usd = (v: number) => `$${v.toFixed(4)}`;
const percent = (v: number) => Math.round(v * 1000) / 10;

function download(name: string, type: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

export default function Optimise() {
  const feed = useFeed();
  const [report, setReport] = createSignal<Report | undefined>();
  const [load, setLoad] = createSignal<Load>('loading');
  const [session, setSession] = createSignal('');
  const [signature, setSignature] = createSignal('');
  const sessions = createMemo(() => sessionsOf(feed.data().proxiedRequests));
  const stale = () => load() === 'ok' && signature() !== windowSignature(feed.data().proxiedRequests);

  const refresh = async () => {
    setLoad('loading');
    const at = windowSignature(feed.data().proxiedRequests);
    const answer = await call(feed.base, reportPath('json', session()));
    const read = answer.status === 200 ? readReport(json(answer)) : undefined;
    if (read === undefined) {
      setLoad('failed');
      return;
    }
    setReport(read);
    setSignature(at);
    setLoad('ok');
  };
  onMount(() => void refresh());

  const brief = async (): Promise<string | undefined> => {
    const answer = await call(feed.base, reportPath('markdown', session()));
    if (answer.status === 200) return answer.text;
    toast(t('opt.briefFailed'), 'error');
    return undefined;
  };
  const copy = async (text: string | undefined, done: string) => {
    if (text === undefined) return;
    try {
      await navigator.clipboard.writeText(text);
      toast(done, 'success');
    } catch {
      toast(t('opt.copyFailed'), 'error');
    }
  };
  const downloadBundle = async () => {
    const r = await call(feed.base, reportPath('json', session()));
    const md = await brief();
    if (r.status !== 200 || md === undefined) return;
    const stem = `llm-optimisation-${session() === '' ? 'all' : session()}`;
    download(`${stem}.json`, 'application/json', r.text);
    download(`${stem}.md`, 'text/markdown', md);
  };

  return (
    <section class="page optimise">
      <h1>{t('view.optimise.title')}</h1>
      <div class="filter-row">
        <Show when={report()}>{(r) => <span class="chip">{t('opt.costChip', { cost: usd(r().totals.estimatedCostUsd) })}</span>}</Show>
        <label class="field">
          <span>{t('opt.session')}</span>
          <select
            value={session()}
            onChange={(e) => {
              setSession(e.currentTarget.value);
              void refresh();
            }}
          >
            <option value="">{t('opt.allTraffic')}</option>
            <For each={sessions()}>{(host) => <option value={host}>{host}</option>}</For>
          </select>
        </label>
        <button type="button" class="button" onClick={() => void refresh()}>
          {t('opt.refresh')}
        </button>
      </div>
      <Show when={stale()}>
        <div class="banner banner-warn" role="status">
          <p>{t('opt.stale')}</p>
          <div class="banner-actions">
            <button type="button" class="button" onClick={() => void refresh()}>
              {t('opt.refresh')}
            </button>
          </div>
        </div>
      </Show>
      <Show when={load() === 'loading' && report() === undefined}>
        <p class="muted">{t('opt.loading')}</p>
      </Show>
      <Show when={load() === 'failed'}>
        <div class="banner banner-bad" role="alert">
          <p>{t('opt.failed')}</p>
        </div>
      </Show>
      <Show when={report()}>
        {(r) => (
          <Show when={r().totals.callCount > 0} fallback={<p class="muted">{t('opt.empty')}</p>}>
            <div class={`banner opt-verdict opt-grade-${r().verdict.grade.toLowerCase()}`} role="status" aria-label={t('opt.verdict')}>
              <div class="opt-verdict-head">
                <span class="opt-grade">{r().verdict.grade}</span>
                <strong>{t('opt.recoverable', { saving: usd(r().verdict.savingUsd), percent: percent(r().verdict.savingFraction), tokens: r().verdict.wastedTokens })}</strong>
              </div>
              <p>{r().verdict.rationale}</p>
              <div class="banner-actions">
                <button type="button" class="button" onClick={() => void copy(verdictText(r()), t('opt.verdictCopied'))}>
                  {t('opt.copyVerdict')}
                </button>
                <button type="button" class="button" onClick={() => void brief().then((md) => copy(md, t('opt.briefCopied')))}>
                  {t('opt.copyBrief')}
                </button>
                <button type="button" class="button" onClick={() => void downloadBundle()}>
                  {t('opt.download')}
                </button>
              </div>
            </div>
            <dl class="perf-tiles opt-tiles">
              <div>
                <dt>{t('opt.tile.cost')}</dt>
                <dd>
                  {usd(r().totals.estimatedCostUsd)}
                  <Show when={r().totals.costIsEstimated}>
                    <span class="muted"> {t('opt.estimated')}</span>
                  </Show>
                </dd>
              </div>
              <div>
                <dt>{t('opt.tile.input')}</dt>
                <dd>{r().totals.inputTokens}</dd>
              </div>
              <div>
                <dt>{t('opt.tile.output')}</dt>
                <dd>{r().totals.outputTokens}</dd>
              </div>
              <div>
                <dt>{t('opt.tile.calls')}</dt>
                <dd>{r().totals.callCount}</dd>
              </div>
              <div>
                <dt>{t('opt.tile.latency')}</dt>
                <dd>{t('opt.ms', { value: r().totals.totalLatencyMs })}</dd>
              </div>
              <div>
                <dt>{t('opt.tile.cache')}</dt>
                <dd>{t('opt.percent', { value: percent(r().totals.cacheHitRatio) })}</dd>
              </div>
              <div>
                <dt>{t('opt.tile.oneShot')}</dt>
                <dd>{t('opt.percent', { value: percent(r().totals.oneShotRate) })}</dd>
              </div>
            </dl>
            <div class="filter-row">
              <For each={r().providers}>{(p) => <span class="chip">{t('opt.provider', { name: p })}</span>}</For>
              <For each={r().models}>{(m) => <span class="chip">{t('opt.model', { name: m })}</span>}</For>
            </div>
            <section aria-label={t('opt.opportunities')}>
              <h2 class="section-title">{t('opt.opportunities')}</h2>
              <Show when={r().signals.length > 0} fallback={<p class="muted">{t('opt.noOpportunities')}</p>}>
                <For each={r().signals}>
                  {(s) => (
                    <article class={`opt-signal opt-severity-${s.severity.toLowerCase()}`} aria-label={s.title}>
                      <header class="opt-signal-head">
                        <span class="chip">{t(`opt.severity.${s.severity}`)}</span>
                        <strong>{s.title}</strong>
                      </header>
                      <p class="muted">
                        {t('opt.signalFacts', { calls: s.affectedCalls, saving: s.savingUsd === undefined ? '–' : usd(s.savingUsd), tokens: s.wastedTokens ?? 0 })}
                      </p>
                      <Show when={s.detail}>
                        <p>{s.detail}</p>
                      </Show>
                      <Show when={s.recommendation}>
                        <p>{s.recommendation}</p>
                      </Show>
                      <Show when={s.fix}>
                        {(f) => (
                          <details>
                            <summary>{t('opt.fix', { summary: f().summary })}</summary>
                            <p>{f().action}</p>
                            <Show when={f().configSnippet}>{(c) => <pre class="perf-preview">{c()}</pre>}</Show>
                            <Show when={f().exampleExpectation}>
                              {(c) => (
                                <>
                                  <p class="muted">{t('opt.example')}</p>
                                  <pre class="perf-preview">{c()}</pre>
                                </>
                              )}
                            </Show>
                            <Show when={f().docsUrl}>
                              {(u) => (
                                <a href={u()} target="_blank" rel="noreferrer">
                                  {t('opt.docs')}
                                </a>
                              )}
                            </Show>
                          </details>
                        )}
                      </Show>
                    </article>
                  )}
                </For>
              </Show>
            </section>
            <section aria-label={t('opt.calls')}>
              <h2 class="section-title">{t('opt.calls')}</h2>
              <table class="table" aria-label={t('opt.calls')}>
                <thead>
                  <tr>
                    <th>{t('opt.col.index')}</th>
                    <th>{t('opt.col.provider')}</th>
                    <th>{t('opt.col.model')}</th>
                    <th>{t('opt.col.path')}</th>
                    <th>{t('opt.col.input')}</th>
                    <th>{t('opt.col.output')}</th>
                    <th>{t('opt.col.cached')}</th>
                    <th>{t('opt.col.cost')}</th>
                    <th>{t('opt.col.latency')}</th>
                    <th>{t('opt.col.finish')}</th>
                  </tr>
                </thead>
                <tbody>
                  <For each={r().calls}>
                    {(c) => (
                      <tr>
                        <td>{c.index + 1}</td>
                        <td>{c.provider}</td>
                        <td>{c.model ?? '–'}</td>
                        <td>
                          <code>{c.path}</code>
                        </td>
                        <td>{c.inputTokens}</td>
                        <td>{c.outputTokens}</td>
                        <td>{c.cachedInputTokens}</td>
                        <td>{usd(c.costUsd)}</td>
                        <td>{t('opt.ms', { value: c.latencyMs })}</td>
                        <td>{c.finishReason ?? '–'}</td>
                      </tr>
                    )}
                  </For>
                </tbody>
              </table>
            </section>
          </Show>
        )}
      </Show>
    </section>
  );
}
