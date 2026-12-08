// Export: what the server holds (active or recorded mocks, received requests, request-response pairs, the log) in a
// format the scope offers, shown, copied or downloaded. Formats that keep only part of a mock say so.
import { createSignal, For, Show } from 'solid-js';
import { t } from '../../i18n/index.ts';
import { toast } from '../../kit/toast.ts';
import { BINARY, exportFileName, exportPath, FORMATS, LOSSY, type Scope, SCOPES, sourcePath, verificationCode, verifyLanguage } from '../../lib/library.ts';
import { reason, saveAs } from './shared.ts';

export function Export(props: { base: string }) {
  const [scope, setScope] = createSignal<Scope>('active_expectations');
  const [format, setFormat] = createSignal('json');
  const [text, setText] = createSignal<string | undefined>();
  const [busy, setBusy] = createSignal(false);

  const chooseScope = (next: Scope) => {
    setScope(next);
    if (!FORMATS[next].includes(format())) setFormat(FORMATS[next][0] ?? 'json');
    setText(undefined);
  };
  const fetchIt = async (): Promise<Response | undefined> => {
    try {
      const response = await fetch(`${props.base}mockserver/${verifyLanguage(format()) === undefined ? exportPath(scope(), format()) : sourcePath(scope())}`, { method: 'PUT', cache: 'no-store' });
      if (!response.ok) {
        const body = await response.text();
        toast(reason({ status: response.status, text: body, headers: response.headers }, t('lib.unreachable')), 'error');
        return undefined;
      }
      return response;
    } catch {
      toast(t('lib.unreachable'), 'error');
      return undefined;
    }
  };
  /** The exported text: the server's, or for verification code the code written from the scope's JSON. */
  const exported = async (response: Response): Promise<string | undefined> => {
    const language = verifyLanguage(format());
    if (language === undefined) return response.text();
    let retrieved: unknown;
    try {
      retrieved = JSON.parse(await response.text());
    } catch {
      retrieved = undefined;
    }
    const code = verificationCode(language, retrieved, new URL(props.base, window.location.href).href.replace(/\/$/, ''));
    if (code === undefined) toast(t('lib.export.noRequests'), 'error');
    return code;
  };
  const show = async () => {
    setBusy(true);
    const response = await fetchIt();
    const value = response === undefined ? undefined : await exported(response);
    setBusy(false);
    if (value !== undefined) setText(value);
  };
  const download = async () => {
    setBusy(true);
    const response = await fetchIt();
    const value = response !== undefined && verifyLanguage(format()) !== undefined ? await exported(response) : undefined;
    setBusy(false);
    if (response === undefined) return;
    if (verifyLanguage(format()) !== undefined) {
      if (value !== undefined) saveAs(exportFileName(scope(), format()), 'text/plain', value);
      return;
    }
    saveAs(exportFileName(scope(), format()), response.headers.get('content-type') ?? 'application/octet-stream', await response.arrayBuffer());
  };
  const copy = async () => {
    const value = text();
    if (value === undefined) return;
    try {
      await navigator.clipboard.writeText(value);
      toast(t('lib.copied'), 'success');
    } catch {
      toast(t('lib.copyFailed'), 'error');
    }
  };
  return (
    <div class="mock-form">
      <div class="filter-row">
        <label class="field">
          <span>{t('lib.export.scope')}</span>
          <select value={scope()} onChange={(e) => chooseScope(e.currentTarget.value as Scope)}>
            <For each={SCOPES}>{(s) => <option value={s}>{t(`lib.scope.${s}`)}</option>}</For>
          </select>
        </label>
        <label class="field">
          <span>{t('lib.export.format')}</span>
          <select
            value={format()}
            onChange={(e) => {
              setFormat(e.currentTarget.value);
              setText(undefined);
            }}
          >
            <For each={FORMATS[scope()]}>{(f) => <option value={f}>{t(`lib.format.${f}`)}</option>}</For>
          </select>
        </label>
        <Show when={!BINARY.has(format())}>
          <button type="button" class="button" disabled={busy()} onClick={() => void show()}>
            {t('lib.export.show')}
          </button>
        </Show>
        <button type="button" class="button button-primary" disabled={busy()} onClick={() => void download()}>
          {t('lib.export.download')}
        </button>
        <Show when={text() !== undefined}>
          <button type="button" class="button" onClick={() => void copy()}>
            {t('lib.export.copy')}
          </button>
        </Show>
      </div>
      <Show when={LOSSY.has(format())}>
        <p class="muted">{t('lib.export.lossy')}</p>
      </Show>
      <Show when={verifyLanguage(format())}>
        <p class="muted">{t('lib.export.verifyNote')}</p>
      </Show>
      <Show when={text()}>{(value) => <pre class="lib-output" aria-label={t('lib.export.output')}>{value()}</pre>}</Show>
    </div>
  );
}
