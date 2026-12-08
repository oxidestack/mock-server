// The server configuration dialog. Settings: the log level, detailed match failures and metrics, then the settings
// worth changing while the server runs, in groups, each applied at once; then every other setting, read only. Server:
// the bound ports and the build, binding another port, the proxy setup with copyable snippets and the CA certificate,
// and the effective configuration with where each value came from.
import { createResource, createSignal, For, Show } from 'solid-js';
import { loadMessages, t } from '../../i18n/index.ts';
import type { Messages } from '../../lib/i18n/catalogue.ts';
import { Dialog } from '../../kit/Dialog.tsx';
import { toast } from '../../kit/toast.ts';
import { readPort } from '../../lib/target.ts';
import { call, json } from '../../shell/api.ts';

await loadMessages(import.meta.glob<Messages>('./i18n/*.json', { import: 'default' }));

type Kind = 'bool' | 'number' | 'text';
interface Setting {
  name: string;
  kind: Kind;
}

const LOG_LEVEL = 'logLevel';
const LOG_LEVELS = ['TRACE', 'DEBUG', 'INFO', 'WARN', 'ERROR', 'OFF'];
const PRIMARY: readonly Setting[] = [
  { name: 'detailedMatchFailures', kind: 'bool' },
  { name: 'metricsEnabled', kind: 'bool' },
];
/** The settings worth changing while the server runs, by group. */
const GROUPS: Readonly<Record<string, readonly Setting[]>> = {
  matching: [
    { name: 'closestMatchHintEnabled', kind: 'bool' },
    { name: 'attachMismatchDiagnosticToResponse', kind: 'bool' },
    { name: 'matchersFailFast', kind: 'bool' },
  ],
  proxy: [
    { name: 'attemptToProxyIfNoMatchingExpectation', kind: 'bool' },
    { name: 'validateProxyEnforce', kind: 'bool' },
    { name: 'validateProxyOpenAPISpec', kind: 'text' },
  ],
  verification: [
    { name: 'detailedVerificationFailures', kind: 'bool' },
    { name: 'maximumNumberOfRequestToReturnInVerificationFailure', kind: 'number' },
  ],
  chaos: [
    { name: 'chaosAutoHaltEnabled', kind: 'bool' },
    { name: 'chaosAutoHaltErrorThreshold', kind: 'number' },
    { name: 'chaosAutoHaltWindowMillis', kind: 'number' },
  ],
  logging: [
    { name: 'compactLogFormat', kind: 'bool' },
    { name: 'disableLogging', kind: 'bool' },
  ],
  cors: [
    { name: 'enableCORSForAllResponses', kind: 'bool' },
    { name: 'corsAllowOrigin', kind: 'text' },
  ],
  generatedExamples: [{ name: 'generateRealisticExampleValues', kind: 'bool' }],
  analytics: [{ name: 'dashboardAnalyticsEnabled', kind: 'bool' }],
};
const EDITABLE = new Set([LOG_LEVEL, ...PRIMARY.map((s) => s.name), ...Object.values(GROUPS).flat().map((s) => s.name)]);

type Config = Record<string, unknown>;

function show(value: unknown): string {
  return typeof value === 'string' ? value : JSON.stringify(value);
}

function SettingField(props: { setting: Setting; config: Config; apply: (name: string, value: unknown) => void }) {
  const value = () => props.config[props.setting.name];
  const label = () => t(`configuration.setting.${props.setting.name}`);
  return (
    <Show
      when={props.setting.kind === 'bool'}
      fallback={
        <label class="field">
          <span>
            {label()} <code class="muted">{props.setting.name}</code>
          </span>
          <input
            inputMode={props.setting.kind === 'number' ? 'numeric' : 'text'}
            value={show(value() ?? '')}
            onChange={(event) => {
              const raw = event.currentTarget.value.trim();
              if (props.setting.kind === 'number') {
                const n = Number(raw);
                if (raw === '' || !Number.isFinite(n)) {
                  toast(t('configuration.notANumber', { name: props.setting.name }), 'error');
                  return;
                }
                props.apply(props.setting.name, n);
              } else props.apply(props.setting.name, raw);
            }}
          />
        </label>
      }
    >
      <label class="field-inline setting-bool">
        <input type="checkbox" checked={value() === true} onChange={(event) => props.apply(props.setting.name, event.currentTarget.checked)} />
        <span>
          {label()} <code class="muted">{props.setting.name}</code>
        </span>
      </label>
    </Show>
  );
}

function SettingsTab(props: { base: string }) {
  const [config, { mutate, refetch }] = createResource(async () => json<Config>(await call(props.base, 'configuration')) ?? {});
  const [filter, setFilter] = createSignal('');
  const apply = async (name: string, value: unknown) => {
    const answer = await call(props.base, 'configuration', { method: 'PUT', body: JSON.stringify({ [name]: value }) });
    if (answer.status >= 200 && answer.status < 300) {
      mutate((previous) => ({ ...previous, [name]: value }));
      toast(t('configuration.applied', { name }), 'success');
    } else {
      toast(t('configuration.refused', { name, status: answer.status }), 'error');
      void refetch();
    }
  };
  const others = () =>
    Object.entries(config() ?? {})
      .filter(([name]) => !EDITABLE.has(name) && name.toLowerCase().includes(filter().toLowerCase()))
      .sort(([a], [b]) => a.localeCompare(b));
  return (
    <Show when={config()} fallback={<p class="muted">{t('shell.loading')}</p>}>
      {(current) => (
        <div class="settings">
          <label class="field">
            <span>
              {t('configuration.setting.logLevel')} <code class="muted">{LOG_LEVEL}</code>
            </span>
            <select value={show(current()[LOG_LEVEL])} onChange={(event) => void apply(LOG_LEVEL, event.currentTarget.value)}>
              <For each={LOG_LEVELS}>{(level) => <option value={level}>{level}</option>}</For>
            </select>
          </label>
          <For each={PRIMARY}>{(setting) => <SettingField setting={setting} config={current()} apply={(n, v) => void apply(n, v)} />}</For>
          <For each={Object.entries(GROUPS)}>
            {([group, settings]) => (
              <fieldset class="setting-group">
                <legend>{t(`configuration.group.${group}`)}</legend>
                <For each={settings.filter((s) => s.name in current())}>
                  {(setting) => <SettingField setting={setting} config={current()} apply={(n, v) => void apply(n, v)} />}
                </For>
              </fieldset>
            )}
          </For>
          <h3>{t('configuration.others')}</h3>
          <input
            type="search"
            class="settings-filter"
            placeholder={t('configuration.filter')}
            aria-label={t('configuration.filter')}
            value={filter()}
            onInput={(event) => setFilter(event.currentTarget.value)}
          />
          <table class="table">
            <tbody>
              <For each={others()}>
                {([name, value]) => (
                  <tr>
                    <th scope="row">
                      <code>{name}</code>
                    </th>
                    <td>
                      <code>{show(value)}</code>
                    </td>
                  </tr>
                )}
              </For>
            </tbody>
          </table>
        </div>
      )}
    </Show>
  );
}

interface Status {
  ports?: number[];
  version?: string;
  gitHash?: string;
}
interface ProxySetup {
  caCertificatePem?: string;
  caCertificatePath?: string;
  error?: string;
}

function Copyable(props: { text: string }) {
  return (
    <div class="copyable">
      <pre>{props.text}</pre>
      <button
        type="button"
        class="button"
        onClick={() =>
          void navigator.clipboard.writeText(props.text).then(
            () => toast(t('configuration.copied'), 'success'),
            () => toast(t('configuration.copyFailed'), 'error'),
          )
        }
      >
        {t('configuration.copy')}
      </button>
    </div>
  );
}

function ServerTab(props: { base: string }) {
  const [status, { refetch }] = createResource(async () => json<Status>(await call(props.base, 'status', { method: 'PUT' })) ?? {});
  const [proxy] = createResource(async () => {
    const answer = await call(props.base, 'proxyConfiguration');
    return answer.status === 200 ? (json<ProxySetup>(answer) ?? {}) : { error: json<ProxySetup>(answer)?.error ?? String(answer.status) };
  });
  const [effective] = createResource(async () => json<{ name: string; value: string; source: string }[]>(await call(props.base, 'config')) ?? []);
  const [port, setPort] = createSignal('');
  const proxyUrl = () => `${new URL(props.base).protocol}//${new URL(props.base).hostname}:${status()?.ports?.[0] ?? new URL(props.base).port}`;
  const bind = async () => {
    const n = port().trim() === '0' ? 0 : readPort(port().trim());
    if (n === undefined) {
      toast(t('shell.target.badPort'), 'error');
      return;
    }
    const answer = await call(props.base, 'bind', { method: 'PUT', body: JSON.stringify({ ports: [n] }) });
    if (answer.status === 200) {
      toast(t('configuration.bound', { ports: (json<Status>(answer)?.ports ?? []).join(', ') }), 'success');
      setPort('');
      void refetch();
    } else toast(t('configuration.bindFailed', { status: answer.status }), 'error');
  };
  const downloadCa = (pem: string) => {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([pem], { type: 'application/x-pem-file' }));
    link.download = 'mockserver-ca.pem';
    link.click();
    URL.revokeObjectURL(link.href);
  };
  return (
    <div class="server-info">
      <dl class="facts">
        <dt>{t('configuration.ports')}</dt>
        <dd>{(status()?.ports ?? []).join(', ')}</dd>
        <dt>{t('configuration.version')}</dt>
        <dd>
          {status()?.version ?? ''} <code class="muted">{status()?.gitHash ?? ''}</code>
        </dd>
      </dl>
      <form
        class="field-inline"
        onSubmit={(event) => {
          event.preventDefault();
          void bind();
        }}
      >
        <label class="field-inline">
          <span>{t('configuration.bind')}</span>
          <input inputMode="numeric" value={port()} placeholder={t('configuration.bindPlaceholder')} onInput={(event) => setPort(event.currentTarget.value)} />
        </label>
        <button type="submit" class="button">
          {t('configuration.bindAction')}
        </button>
      </form>
      <h3>{t('configuration.proxy')}</h3>
      <p class="muted">{t('configuration.proxyIntro', { url: proxyUrl() })}</p>
      <Copyable text={`curl -x ${proxyUrl()} -k https://example.com/`} />
      <Copyable text={`export HTTP_PROXY=${proxyUrl()}\nexport HTTPS_PROXY=${proxyUrl()}`} />
      <Copyable
        text={`-Dhttp.proxyHost=${new URL(proxyUrl()).hostname} -Dhttp.proxyPort=${new URL(proxyUrl()).port} -Dhttps.proxyHost=${new URL(proxyUrl()).hostname} -Dhttps.proxyPort=${new URL(proxyUrl()).port}`}
      />
      <Show when={proxy()?.caCertificatePem} fallback={<p class="muted">{t('configuration.noCa', { reason: proxy()?.error ?? '' })}</p>}>
        {(pem) => (
          <p>
            <button type="button" class="button" onClick={() => downloadCa(pem())}>
              {t('configuration.downloadCa')}
            </button>
          </p>
        )}
      </Show>
      <h3>{t('configuration.effective')}</h3>
      <table class="table">
        <thead>
          <tr>
            <th scope="col">{t('configuration.name')}</th>
            <th scope="col">{t('configuration.value')}</th>
            <th scope="col">{t('configuration.source')}</th>
          </tr>
        </thead>
        <tbody>
          <For each={effective() ?? []}>
            {(row) => (
              <tr>
                <td>
                  <code>{row.name}</code>
                </td>
                <td>
                  <code>{row.value}</code>
                </td>
                <td>{row.source}</td>
              </tr>
            )}
          </For>
        </tbody>
      </table>
    </div>
  );
}

export default function ConfigurationDialog(props: { base: string; onClose: () => void }) {
  const [tab, setTab] = createSignal<'settings' | 'server'>('settings');
  return (
    <Dialog open size="wide" title={t('configuration.title')} onClose={props.onClose}>
      <div class="tabs" role="tablist">
        <For each={['settings', 'server'] as const}>
          {(id) => (
            <button type="button" role="tab" class="tab" aria-selected={tab() === id} onClick={() => setTab(id)}>
              {t(`configuration.tab.${id}`)}
            </button>
          )}
        </For>
      </div>
      <div role="tabpanel">
        <Show when={tab() === 'settings'} fallback={<ServerTab base={props.base} />}>
          <SettingsTab base={props.base} />
        </Show>
      </div>
    </Dialog>
  );
}
