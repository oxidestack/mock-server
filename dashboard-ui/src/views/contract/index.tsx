// Contract: an OpenAPI spec against a live service (an example request per operation, each response validated) or
// against the traffic the server recorded (each request and its response validated). The spec is a URL, a file path
// on the server, or the document itself, typed or read from a file.
import { createSignal, For, Show } from 'solid-js';
import { loadMessages, t } from '../../i18n/index.ts';
import {
  type ContractForm,
  type ContractMode,
  contractBody,
  contractPath,
  contractProblem,
  errorMessage,
  type LiveResult,
  readReport,
  type Report,
  type TrafficResult,
} from '../../lib/contract.ts';
import type { Messages } from '../../lib/i18n/catalogue.ts';
import { call, json } from '../../shell/api.ts';
import { useFeed } from '../../shell/feedContext.ts';
import './contract.css';

await loadMessages(import.meta.glob<Messages>('./i18n/*.json', { import: 'default' }));

function Verdict(props: { passed: boolean }) {
  return <span class={`chip contract-${props.passed ? 'pass' : 'fail'}`}>{props.passed ? t('contract.pass') : t('contract.fail')}</span>;
}

function Errors(props: { list: string[] }) {
  return (
    <Show when={props.list.length > 0} fallback={<span class="muted">{t('contract.noErrors')}</span>}>
      <ul class="contract-errors">
        <For each={props.list}>{(error) => <li>{error}</li>}</For>
      </ul>
    </Show>
  );
}

function LiveTable(props: { results: LiveResult[] }) {
  return (
    <table class="table">
      <thead>
        <tr>
          <th scope="col">{t('contract.col.result')}</th>
          <th scope="col">{t('contract.col.operation')}</th>
          <th scope="col">{t('contract.col.method')}</th>
          <th scope="col">{t('contract.col.path')}</th>
          <th scope="col">{t('contract.col.status')}</th>
          <th scope="col">{t('contract.col.errors')}</th>
        </tr>
      </thead>
      <tbody>
        <For each={props.results}>
          {(row) => (
            <tr>
              <td>
                <Verdict passed={row.passed} />
              </td>
              <td>
                <code>{row.operationId}</code>
              </td>
              <td>{row.method}</td>
              <td>
                <code>{row.path}</code>
              </td>
              <td>{row.status ?? <span class="muted">{t('contract.noStatus')}</span>}</td>
              <td>
                <Errors list={row.errors} />
              </td>
            </tr>
          )}
        </For>
      </tbody>
    </table>
  );
}

function TrafficTable(props: { results: TrafficResult[] }) {
  return (
    <table class="table">
      <thead>
        <tr>
          <th scope="col">{t('contract.col.result')}</th>
          <th scope="col">{t('contract.col.method')}</th>
          <th scope="col">{t('contract.col.path')}</th>
          <th scope="col">{t('contract.col.operation')}</th>
          <th scope="col">{t('contract.col.requestErrors')}</th>
          <th scope="col">{t('contract.col.responseErrors')}</th>
        </tr>
      </thead>
      <tbody>
        <For each={props.results}>
          {(row) => (
            <tr>
              <td>
                <Verdict passed={row.passed} />
              </td>
              <td>{row.method}</td>
              <td>
                <code>{row.path}</code>
              </td>
              <td>{row.operation === undefined ? <span class="muted">{t('contract.noOperation')}</span> : <code>{row.operation}</code>}</td>
              <td>
                <Errors list={row.requestErrors} />
              </td>
              <td>
                <Errors list={row.responseErrors} />
              </td>
            </tr>
          )}
        </For>
      </tbody>
    </table>
  );
}

export default function Contract() {
  const feed = useFeed();
  const [mode, setMode] = createSignal<ContractMode>('live');
  const [form, setForm] = createSignal<ContractForm>({ spec: '', baseUrl: '', operationId: '' });
  const [running, setRunning] = createSignal(false);
  const [report, setReport] = createSignal<Report | undefined>();
  const [failure, setFailure] = createSignal<string | undefined>();
  const set = (field: keyof ContractForm, value: string) => setForm((previous) => ({ ...previous, [field]: value }));
  const problem = () => contractProblem(mode(), form());

  const run = async () => {
    if (problem() !== undefined) return;
    const asked = mode();
    setRunning(true);
    setFailure(undefined);
    const answer = await call(feed.base, contractPath(asked), { method: 'PUT', body: JSON.stringify(contractBody(asked, form())) });
    setRunning(false);
    const read = answer.status === 200 ? readReport(asked, json(answer)) : undefined;
    if (read === undefined) {
      setReport(undefined);
      setFailure(answer.status === 0 ? t('contract.unreachable') : errorMessage(answer.text) || `HTTP ${answer.status}`);
      return;
    }
    setReport(read);
  };

  const readFile = async (file: File | undefined) => {
    if (file !== undefined) set('spec', await file.text());
  };

  return (
    <section class="page contract">
      <h1>{t('view.contract.title')}</h1>
      <div class="tabs" role="tablist" aria-label={t('contract.mode')}>
        <button type="button" role="tab" class="tab" aria-selected={mode() === 'live'} onClick={() => setMode('live')}>
          {t('contract.mode.live')}
        </button>
        <button type="button" role="tab" class="tab" aria-selected={mode() === 'traffic'} onClick={() => setMode('traffic')}>
          {t('contract.mode.traffic')}
        </button>
      </div>
      <p class="muted">{mode() === 'live' ? t('contract.liveNote') : t('contract.trafficNote')}</p>
      <form
        class="contract-form"
        onSubmit={(e) => {
          e.preventDefault();
          void run();
        }}
      >
        <label class="field">
          <span>{t('contract.spec')}</span>
          <textarea rows="5" value={form().spec} placeholder={t('contract.specHint')} onInput={(e) => set('spec', e.currentTarget.value)} />
        </label>
        <label class="field-inline">
          <span>{t('contract.file')}</span>
          <input type="file" accept=".json,.yaml,.yml,application/json,application/yaml" onChange={(e) => void readFile(e.currentTarget.files?.[0])} />
        </label>
        <Show when={mode() === 'live'}>
          <div class="contract-row">
            <label class="field contract-grow">
              <span>{t('contract.baseUrl')}</span>
              <input type="url" value={form().baseUrl} placeholder={t('contract.baseUrlHint')} onInput={(e) => set('baseUrl', e.currentTarget.value)} />
            </label>
            <label class="field">
              <span>{t('contract.operationId')}</span>
              <input value={form().operationId} placeholder={t('contract.operationIdHint')} onInput={(e) => set('operationId', e.currentTarget.value)} />
            </label>
          </div>
        </Show>
        <div class="contract-actions">
          <button type="submit" class="button button-primary" disabled={problem() !== undefined || running()} aria-busy={running()}>
            {running() ? t('contract.running') : mode() === 'live' ? t('contract.runLive') : t('contract.runTraffic')}
          </button>
          <Show when={problem()}>{(why) => <span class="muted">{t(why())}</span>}</Show>
        </div>
      </form>
      <Show when={failure()}>
        {(message) => (
          <div class="banner banner-bad" role="alert">
            <p>{t('contract.failed')}</p>
            <pre>{message()}</pre>
          </div>
        )}
      </Show>
      <Show when={report()} keyed>
        {(result) => (
          <section class="contract-report" aria-label={t('contract.report')}>
            <div class="contract-totals" role="status">
              <Verdict passed={result.failed === 0} />
              <span>
                {result.mode === 'live'
                  ? t('contract.totalsLive', { total: result.total, passed: result.passed, failed: result.failed })
                  : t('contract.totalsTraffic', { total: result.total, passed: result.passed, failed: result.failed })}
              </span>
              <Show when={result.mode === 'live' && result.baseUrl}>
                {(base) => <code>{base()}</code>}
              </Show>
            </div>
            <Show when={result.results.length === 0}>
              <p class="muted">{result.mode === 'live' ? t('contract.emptyLive') : t('contract.emptyTraffic')}</p>
            </Show>
            <Show when={result.results.length > 0}>
              <div class="contract-scroll">{result.mode === 'live' ? <LiveTable results={result.results} /> : <TrafficTable results={result.results} />}</div>
            </Show>
          </section>
        )}
      </Show>
    </section>
  );
}
