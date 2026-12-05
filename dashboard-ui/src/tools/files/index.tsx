// The mock file store: files the mocks can read and serve. List them, view one, delete one, add one (typed or from a
// file, sent as base64 when it is not text).
import { createSignal, For, onMount, Show } from 'solid-js';
import { loadMessages, t } from '../../i18n/index.ts';
import { Dialog } from '../../kit/Dialog.tsx';
import { toast } from '../../kit/toast.ts';
import type { Messages } from '../../lib/i18n/catalogue.ts';
import { call, json } from '../../shell/api.ts';
import type { ToolProps } from '../../shell/ToolsMenu.tsx';

import './files.css';

await loadMessages(import.meta.glob<Messages>('./i18n/*.json', { import: 'default' }));

function base64(bytes: ArrayBuffer): string {
  let text = '';
  const view = new Uint8Array(bytes);
  for (let i = 0; i < view.length; i += 0x8000) text += String.fromCharCode(...view.subarray(i, i + 0x8000));
  return btoa(text);
}

export default function FilesDialog(props: ToolProps) {
  const [names, setNames] = createSignal<string[]>([]);
  const [viewing, setViewing] = createSignal<{ name: string; content: string } | undefined>();
  const [name, setName] = createSignal('');
  const [content, setContent] = createSignal('');
  const [file, setFile] = createSignal<File | undefined>();

  const refresh = async () => {
    const value = json<unknown>(await call(props.base, 'files/list', { method: 'PUT' }));
    if (Array.isArray(value)) setNames(value.filter((v) => typeof v === 'string'));
  };
  onMount(() => void refresh());

  const view = async (n: string) => {
    const answer = await call(props.base, 'files/retrieve', { method: 'PUT', body: JSON.stringify({ name: n }) });
    if (answer.status === 200) setViewing({ name: n, content: answer.text });
    else toast(t('files.failed'), 'error');
  };
  const remove = async (n: string) => {
    const answer = await call(props.base, 'files/delete', { method: 'PUT', body: JSON.stringify({ name: n }) });
    if (answer.status >= 200 && answer.status < 300) toast(t('files.deleted', { name: n }), 'success');
    else toast(t('files.failed'), 'error');
    if (viewing()?.name === n) setViewing(undefined);
    await refresh();
  };
  const add = async () => {
    const chosen = file();
    const body = chosen === undefined ? { name: name().trim(), content: content() } : { name: name().trim(), content: base64(await chosen.arrayBuffer()), base64: true };
    const answer = await call(props.base, 'files/store', { method: 'PUT', body: JSON.stringify(body) });
    if (answer.status >= 200 && answer.status < 300) {
      toast(t('files.stored', { name: name().trim() }), 'success');
      setName('');
      setContent('');
      setFile(undefined);
    } else toast(answer.text.trim() || t('files.failed'), 'error');
    await refresh();
  };

  return (
    <Dialog open title={t('files.title')} size="wide" onClose={props.onClose}>
      <div class="mock-form">
        <Show when={names().length > 0} fallback={<p class="muted">{t('files.empty')}</p>}>
          <ul class="lib-list" aria-label={t('files.list')}>
            <For each={names()}>
              {(n) => (
                <li>
                  <code>{n}</code>
                  <button type="button" class="link-button" aria-label={t('files.viewOne', { name: n })} onClick={() => void view(n)}>
                    {t('files.view')}
                  </button>
                  <button type="button" class="link-button" aria-label={t('files.deleteOne', { name: n })} onClick={() => void remove(n)}>
                    {t('files.delete')}
                  </button>
                </li>
              )}
            </For>
          </ul>
        </Show>
        <Show when={viewing()}>
          {(v) => (
            <section aria-label={t('files.viewOne', { name: v().name })}>
              <h3 class="section-title">{v().name}</h3>
              <pre class="files-content">{v().content}</pre>
            </section>
          )}
        </Show>
        <form
          class="mock-section"
          aria-label={t('files.add')}
          onSubmit={(e) => {
            e.preventDefault();
            void add();
          }}
        >
          <h3 class="section-title">{t('files.add')}</h3>
          <label class="field">
            <span>{t('files.name')}</span>
            <input spellcheck={false} value={name()} onInput={(e) => setName(e.currentTarget.value)} />
          </label>
          <label class="field">
            <span>{t('files.content')}</span>
            <textarea rows={5} spellcheck={false} value={content()} disabled={file() !== undefined} onInput={(e) => setContent(e.currentTarget.value)} />
          </label>
          <label class="field">
            <span>{t('files.orFile')}</span>
            <input type="file" onChange={(e) => setFile(e.currentTarget.files?.[0])} />
          </label>
          <button type="submit" class="button button-primary" disabled={name().trim() === ''}>
            {t('files.store')}
          </button>
        </form>
      </div>
    </Dialog>
  );
}
