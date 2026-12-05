// Generate a load scenario, registered at once: from an OpenAPI document (one step per operation, sent to the
// document's first server unless a target is given), or from the traffic the server recorded (one step per request,
// as sent or with values turned into templates).
import { createSignal, For, Show } from 'solid-js';
import { t } from '../../i18n/index.ts';
import { Dialog } from '../../kit/Dialog.tsx';
import { openApiBody, recordingBody } from '../../lib/load.ts';
import { readableError } from '../../lib/serverError.ts';
import { call, json } from '../../shell/api.ts';

export type Source = 'openapi' | 'recording';

export function Generate(props: { base: string; source: Source | undefined; onClose: () => void; onDone: (name: string) => void }) {
  const [name, setName] = createSignal('');
  const [spec, setSpec] = createSignal('');
  const [templatized, setTemplatized] = createSignal(false);
  const [maxSteps, setMaxSteps] = createSignal('');
  const [host, setHost] = createSignal('');
  const [port, setPort] = createSignal('');
  const [scheme, setScheme] = createSignal('http');
  const [error, setError] = createSignal<string | undefined>();
  const [busy, setBusy] = createSignal(false);

  const blocked = () => busy() || name().trim() === '' || (props.source === 'openapi' && spec().trim() === '');
  const run = async () => {
    const target = { host: host(), port: port(), scheme: scheme() };
    const openapi = props.source === 'openapi';
    const body = openapi ? openApiBody(name(), spec(), target) : recordingBody(name(), templatized(), maxSteps(), target);
    setBusy(true);
    setError(undefined);
    const answer = await call(props.base, openapi ? 'loadScenario/generateFromOpenAPI' : 'loadScenario/generateFromRecording', { method: 'PUT', body: JSON.stringify(body) });
    setBusy(false);
    if (answer.status === 200) {
      props.onDone(json<{ name?: string }>(answer)?.name ?? name().trim());
      return;
    }
    if (answer.status === 0) setError(t('perf.unreachable'));
    else setError(json<{ error?: string }>(answer)?.error ?? readableError(answer.text).points[0] ?? `HTTP ${answer.status}`);
  };

  return (
    <Dialog open={props.source !== undefined} title={t(`perf.generate.${props.source ?? 'openapi'}`)} onClose={props.onClose} size="wide">
      <form
        class="mock-form"
        onSubmit={(event) => {
          event.preventDefault();
          if (!blocked()) void run();
        }}
      >
        <p class="muted">{t(`perf.generate.${props.source ?? 'openapi'}.hint`)}</p>
        <label class="field">
          <span>{t('perf.field.name')}</span>
          <input spellcheck={false} value={name()} onInput={(e) => setName(e.currentTarget.value)} />
        </label>
        <Show
          when={props.source === 'openapi'}
          fallback={
            <div class="filter-row">
              <label class="field-inline">
                <input type="checkbox" checked={templatized()} onChange={(e) => setTemplatized(e.currentTarget.checked)} />
                {t('perf.generate.templatized')}
              </label>
              <label class="field">
                <span>{t('perf.generate.maxSteps')}</span>
                <input inputMode="numeric" value={maxSteps()} placeholder={t('perf.field.serverLimit')} onInput={(e) => setMaxSteps(e.currentTarget.value)} />
              </label>
            </div>
          }
        >
          <label class="field">
            <span>{t('perf.generate.spec')}</span>
            <textarea rows={10} spellcheck={false} value={spec()} placeholder={t('perf.generate.specPlaceholder')} onInput={(e) => setSpec(e.currentTarget.value)} />
          </label>
        </Show>
        <fieldset class="mock-section">
          <legend>{t('perf.generate.target')}</legend>
          <div class="filter-row">
            <label class="field">
              <span>{t('perf.generate.scheme')}</span>
              <select value={scheme()} onChange={(e) => setScheme(e.currentTarget.value)}>
                <For each={['http', 'https']}>{(s) => <option value={s}>{s}</option>}</For>
              </select>
            </label>
            <label class="field">
              <span>{t('perf.generate.host')}</span>
              <input spellcheck={false} value={host()} onInput={(e) => setHost(e.currentTarget.value)} />
            </label>
            <label class="field">
              <span>{t('perf.generate.port')}</span>
              <input inputMode="numeric" value={port()} onInput={(e) => setPort(e.currentTarget.value)} />
            </label>
          </div>
          <p class="muted">{t(`perf.generate.target.${props.source ?? 'openapi'}`)}</p>
        </fieldset>
        <Show when={error()}>
          {(e) => (
            <p class="field-error" role="alert">
              {e()}
            </p>
          )}
        </Show>
        <button type="submit" class="button button-primary" disabled={blocked()}>
          {t('perf.generate.run')}
        </button>
      </form>
    </Dialog>
  );
}
