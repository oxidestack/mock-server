// Pact: write the server's mocks as a contract (export), check that the mocks serve every interaction of a contract
// (verify), and load a contract as mocks (the importer's form).
import { createSignal, For, lazy, Match, Show, Suspense, Switch } from 'solid-js';
import { loadMessages, t } from '../../i18n/index.ts';
import { Dialog } from '../../kit/Dialog.tsx';
import { toast } from '../../kit/toast.ts';
import type { Messages } from '../../lib/i18n/catalogue.ts';
import { pactExportPath, type PactVerdict, readPactVerdict } from '../../lib/pact.ts';
import { call } from '../../shell/api.ts';
import type { ToolProps } from '../../shell/ToolsMenu.tsx';
import './pact.css';

await loadMessages(import.meta.glob<Messages>('./i18n/*.json', { import: 'default' }));

const ImportForm = lazy(() => import('../import/index.tsx').then((m) => ({ default: m.ImportForm })));

const CONSUMER = 'MockServerConsumer';
const PROVIDER = 'MockServerProvider';
const TABS = ['export', 'verify', 'import'] as const;
type Tab = (typeof TABS)[number];

function saveText(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

function Export(props: { base: string }) {
  const [consumer, setConsumer] = createSignal('');
  const [provider, setProvider] = createSignal('');
  const [text, setText] = createSignal<string | undefined>();
  const [busy, setBusy] = createSignal(false);
  const fetchPact = async (): Promise<string | undefined> => {
    setBusy(true);
    const answer = await call(props.base, pactExportPath(consumer(), provider()), { method: 'PUT' });
    setBusy(false);
    if (answer.status === 200) return answer.text;
    toast(answer.status === 0 ? t('pact.unreachable') : answer.text.trim() || `HTTP ${answer.status}`, 'error');
    return undefined;
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text() ?? '');
      toast(t('pact.copied'), 'success');
    } catch {
      toast(t('pact.copyFailed'), 'error');
    }
  };
  return (
    <div class="mock-form">
      <p class="muted">{t('pact.export.about')}</p>
      <div class="filter-row">
        <label class="field">
          <span>{t('pact.consumer')}</span>
          <input spellcheck={false} value={consumer()} placeholder={CONSUMER} onInput={(e) => setConsumer(e.currentTarget.value)} />
        </label>
        <label class="field">
          <span>{t('pact.provider')}</span>
          <input spellcheck={false} value={provider()} placeholder={PROVIDER} onInput={(e) => setProvider(e.currentTarget.value)} />
        </label>
        <button type="button" class="button" disabled={busy()} onClick={() => void fetchPact().then((v) => v !== undefined && setText(v))}>
          {t('pact.show')}
        </button>
        <button type="button" class="button button-primary" disabled={busy()} onClick={() => void fetchPact().then((v) => v !== undefined && saveText('pact.json', v))}>
          {t('pact.download')}
        </button>
        <Show when={text() !== undefined}>
          <button type="button" class="button" onClick={() => void copy()}>
            {t('pact.copy')}
          </button>
        </Show>
      </div>
      <Show when={text()}>{(value) => <pre class="pact-output" aria-label={t('pact.output')}>{value()}</pre>}</Show>
    </div>
  );
}

function Verify(props: { base: string }) {
  const [contract, setContract] = createSignal('');
  const [verdict, setVerdict] = createSignal<PactVerdict | undefined>();
  const [busy, setBusy] = createSignal(false);
  const run = async () => {
    setBusy(true);
    const answer = await call(props.base, 'pact/verify', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: contract() });
    setBusy(false);
    setVerdict(answer.status === 0 ? { kind: 'error', message: t('pact.unreachable') } : readPactVerdict(answer.status, answer.text));
  };
  const load = async (file: File | undefined) => {
    if (file !== undefined) setContract(await file.text());
  };
  return (
    <form
      class="mock-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (contract().trim() !== '' && !busy()) void run();
      }}
    >
      <p class="muted">{t('pact.verify.about')}</p>
      <label class="field">
        <span>{t('pact.contract')}</span>
        <textarea rows={10} class="code" spellcheck={false} value={contract()} onInput={(e) => setContract(e.currentTarget.value)} />
      </label>
      <div class="filter-row">
        <label class="field">
          <span>{t('pact.file')}</span>
          <input type="file" accept=".json,application/json" onChange={(e) => void load(e.currentTarget.files?.[0])} />
        </label>
        <button type="submit" class="button button-primary" disabled={contract().trim() === '' || busy()}>
          {t('pact.verify')}
        </button>
      </div>
      <Show when={verdict()}>
        {(v) => (
          <Show
            when={v().kind === 'result' && (v() as Extract<PactVerdict, { kind: 'result' }>)}
            fallback={
              <p class="field-error" role="alert">
                {(v() as Extract<PactVerdict, { kind: 'error' }>).message}
              </p>
            }
          >
            {(r) => (
              <section aria-label={t('pact.result')}>
                <p role="status" class={r().verified ? 'severity-ok' : 'severity-error'}>
                  {r().verified ? t('pact.verified') : t('pact.notVerified')}
                </p>
                <table class="table">
                  <thead>
                    <tr>
                      <th>{t('pact.col.interaction')}</th>
                      <th>{t('pact.col.result')}</th>
                      <th>{t('pact.col.reason')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    <For each={r().interactions}>
                      {(i) => (
                        <tr>
                          <td>{i.description}</td>
                          <td class={i.verified ? 'severity-ok' : 'severity-error'}>{i.verified ? t('pact.ok') : t('pact.failed')}</td>
                          <td class="muted">{i.reason ?? ''}</td>
                        </tr>
                      )}
                    </For>
                  </tbody>
                </table>
              </section>
            )}
          </Show>
        )}
      </Show>
    </form>
  );
}

export default function PactDialog(props: ToolProps) {
  const [tab, setTab] = createSignal<Tab>('export');
  return (
    <Dialog open size="wide" title={t('pact.title')} onClose={props.onClose}>
      <div class="tabs" role="tablist">
        <For each={TABS}>
          {(id) => (
            <button type="button" role="tab" class="tab" aria-selected={tab() === id} onClick={() => setTab(id)}>
              {t(`pact.tab.${id}`)}
            </button>
          )}
        </For>
      </div>
      <div role="tabpanel" aria-label={t(`pact.tab.${tab()}`)}>
        <Switch>
          <Match when={tab() === 'export'}>
            <Export base={props.base} />
          </Match>
          <Match when={tab() === 'verify'}>
            <Verify base={props.base} />
          </Match>
          <Match when={tab() === 'import'}>
            <Suspense fallback={<p class="muted">{t('shell.loading')}</p>}>
              <ImportForm base={props.base} format="pact" />
            </Suspense>
          </Match>
        </Switch>
      </div>
    </Dialog>
  );
}
