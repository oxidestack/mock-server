// WASM modules: request matchers and response shapers the server runs (wasmEnabled, set at start). Upload a module
// under a name, list them, try one against a sample request (and a response to shape), delete. Read every 8 s;
// while the server says WASM is off, it says so and stops asking.
import { createSignal, For, onCleanup, Show } from 'solid-js';
import { t } from '../../i18n/index.ts';
import { toast } from '../../kit/toast.ts';
import { readModules } from '../../lib/library.ts';
import { call, json, poll } from '../../shell/api.ts';
import { reason } from './shared.ts';

const POLL_MS = 8_000;

export function Wasm(props: { base: string }) {
  const [modules, setModules] = createSignal<string[]>([]);
  const [off, setOff] = createSignal(false);
  const [name, setName] = createSignal('');
  const [file, setFile] = createSignal<File | undefined>();
  const [testing, setTesting] = createSignal('');
  const [sample, setSample] = createSignal('{\n  "method": "GET",\n  "path": "/"\n}');
  const [response, setResponse] = createSignal('');
  const [result, setResult] = createSignal<string | undefined>();

  let stop: (() => void) | undefined;
  const refresh = async () => {
    const answer = await call(props.base, 'wasm/modules');
    if (answer.status === 403) {
      setOff(true);
      stop?.();
      return;
    }
    const read = answer.status === 200 ? readModules(json(answer)) : undefined;
    if (read !== undefined) {
      setOff(false);
      setModules(read);
      if (testing() === '' && read[0] !== undefined) setTesting(read[0]);
    }
  };
  stop = poll(refresh, POLL_MS);
  onCleanup(() => stop?.());

  const upload = async () => {
    const chosen = file();
    if (chosen === undefined) return;
    const answer = await call(props.base, `wasm/modules?name=${encodeURIComponent(name().trim())}`, { method: 'PUT', headers: { 'content-type': 'application/wasm' }, body: await chosen.arrayBuffer() });
    if (answer.status === 201) toast(t('lib.wasm.uploaded', { name: name().trim() }), 'success');
    else toast(reason(answer, t('lib.unreachable')), 'error');
    await refresh();
  };
  const remove = async (module: string) => {
    const answer = await call(props.base, `wasm/modules?name=${encodeURIComponent(module)}`, { method: 'DELETE' });
    if (answer.status !== 200) toast(reason(answer, t('lib.unreachable')), 'error');
    await refresh();
  };
  const test = async () => {
    let request: unknown;
    let shaped: unknown;
    try {
      request = JSON.parse(sample());
      shaped = response().trim() === '' ? undefined : JSON.parse(response());
    } catch {
      toast(t('lib.wasm.badJson'), 'error');
      return;
    }
    const body: Record<string, unknown> = { moduleName: testing(), request };
    if (shaped !== undefined) body.response = shaped;
    const answer = await call(props.base, 'wasm/test', { method: 'POST', body: JSON.stringify(body) });
    if (answer.status !== 200) {
      toast(reason(answer, t('lib.unreachable')), 'error');
      return;
    }
    const value = json<{ matched?: boolean; shaped?: unknown }>(answer);
    setResult(
      [value?.matched ? t('lib.wasm.matched') : t('lib.wasm.notMatched'), value?.shaped === undefined ? '' : `${t('lib.wasm.shaped')}\n${JSON.stringify(value.shaped, null, 2)}`]
        .filter((l) => l !== '')
        .join('\n'),
    );
  };

  return (
    <div class="mock-form">
      <Show
        when={!off()}
        fallback={
          <div class="banner banner-warn" role="status">
            <p>{t('lib.wasm.off')}</p>
          </div>
        }
      >
        <form
          class="filter-row"
          aria-label={t('lib.wasm.upload')}
          onSubmit={(e) => {
            e.preventDefault();
            void upload();
          }}
        >
          <label class="field">
            <span>{t('lib.wasm.name')}</span>
            <input spellcheck={false} value={name()} onInput={(e) => setName(e.currentTarget.value)} />
          </label>
          <label class="field">
            <span>{t('lib.wasm.file')}</span>
            <input type="file" accept=".wasm,application/wasm" onChange={(e) => setFile(e.currentTarget.files?.[0])} />
          </label>
          <button type="submit" class="button button-primary" disabled={name().trim() === '' || file() === undefined}>
            {t('lib.wasm.upload')}
          </button>
        </form>
        <Show when={modules().length > 0} fallback={<p class="muted">{t('lib.wasm.empty')}</p>}>
          <ul class="lib-list" aria-label={t('lib.wasm.list')}>
            <For each={modules()}>
              {(m) => (
                <li>
                  <code>{m}</code>
                  <button type="button" class="link-button" aria-label={t('lib.wasm.delete', { name: m })} onClick={() => void remove(m)}>
                    {t('lib.remove')}
                  </button>
                </li>
              )}
            </For>
          </ul>
          <form
            class="mock-section"
            aria-label={t('lib.wasm.test')}
            onSubmit={(e) => {
              e.preventDefault();
              void test();
            }}
          >
            <h3 class="section-title">{t('lib.wasm.test')}</h3>
            <label class="field">
              <span>{t('lib.wasm.module')}</span>
              <select value={testing()} onChange={(e) => setTesting(e.currentTarget.value)}>
                <For each={modules()}>{(m) => <option value={m}>{m}</option>}</For>
              </select>
            </label>
            <label class="field">
              <span>{t('lib.wasm.sample')}</span>
              <textarea rows={5} spellcheck={false} value={sample()} onInput={(e) => setSample(e.currentTarget.value)} />
            </label>
            <label class="field">
              <span>{t('lib.wasm.response')}</span>
              <textarea rows={4} spellcheck={false} value={response()} placeholder={t('lib.wasm.responsePlaceholder')} onInput={(e) => setResponse(e.currentTarget.value)} />
            </label>
            <button type="submit" class="button">
              {t('lib.wasm.run')}
            </button>
            <Show when={result()}>{(r) => <pre class="lib-output" aria-label={t('lib.wasm.result')}>{r()}</pre>}</Show>
          </form>
        </Show>
      </Show>
    </div>
  );
}
