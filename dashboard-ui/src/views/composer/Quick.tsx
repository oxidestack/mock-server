// The quick form: method (or any), path, status, content type and body of a plain response. A body served from a file
// is shown disabled; fields the form does not show are listed and kept.
import { For, Show } from 'solid-js';
import { t } from '../../i18n/index.ts';
import { METHODS, type QuickForm } from '../../lib/mockForm.ts';

const CONTENT_TYPES = ['application/json', 'text/plain', 'text/html', 'application/xml', 'text/csv'];

export function Quick(props: {
  form: QuickForm;
  set: (patch: Partial<QuickForm>) => void;
  fileBody: boolean;
  plainResponse: boolean;
  preserved: readonly string[];
  onRemove: (field: string) => void;
  onAdvanced?: () => void;
}) {
  return (
    <div class="mock-form">
      <div class="filter-row">
        <label class="field">
          <span>{t('mocks.method')}</span>
          <select value={props.form.method} onChange={(e) => props.set({ method: e.currentTarget.value })}>
            <option value="">{t('mocks.anyMethod')}</option>
            <For each={METHODS}>{(m) => <option value={m}>{m}</option>}</For>
          </select>
        </label>
        <label class="field field-grow">
          <span>{t('mocks.path')}</span>
          <input value={props.form.path} spellcheck={false} onInput={(e) => props.set({ path: e.currentTarget.value })} />
        </label>
      </div>
      <Show when={props.plainResponse} fallback={<p class="banner">{t('mocks.quick.otherAction')}</p>}>
        <div class="filter-row">
          <label class="field">
            <span>{t('mocks.status')}</span>
            <input inputMode="numeric" value={props.form.status} onInput={(e) => props.set({ status: e.currentTarget.value })} />
          </label>
          <label class="field field-grow">
            <span>{t('mocks.contentType')}</span>
            <input list="mock-content-types" value={props.form.contentType} onInput={(e) => props.set({ contentType: e.currentTarget.value })} />
            <datalist id="mock-content-types">
              <For each={CONTENT_TYPES}>{(type) => <option value={type} />}</For>
            </datalist>
          </label>
        </div>
        <label class="field">
          <span>{t('mocks.body')}</span>
          <textarea
            rows="8"
            spellcheck={false}
            class="code"
            data-language={/json/i.test(props.form.contentType) ? 'json' : /xml|html/i.test(props.form.contentType) ? 'xml' : 'text'}
            disabled={props.fileBody}
            value={props.form.body}
            onInput={(e) => props.set({ body: e.currentTarget.value })}
          />
        </label>
        <Show when={props.fileBody}>
          <p class="muted">{t('mocks.quick.fileBody')}</p>
        </Show>
      </Show>
      <Show when={props.preserved.length > 0}>
        <details class="preserved">
          <summary>{t('mocks.preserved', { count: props.preserved.length })}</summary>
          <ul>
            <For each={props.preserved}>
              {(field) => (
                <li>
                  <code>{field}</code>{' '}
                  <button type="button" class="link-button" aria-label={t('mocks.removeField', { field })} onClick={() => props.onRemove(field)}>
                    {t('mocks.remove')}
                  </button>
                </li>
              )}
            </For>
          </ul>
        </details>
      </Show>
      <Show when={props.onAdvanced}>
        {(toAdvanced) => (
          <p>
            <button type="button" class="link-button" onClick={() => toAdvanced()()}>
              {t('mocks.quick.toAdvanced')}
            </button>
          </p>
        )}
      </Show>
    </div>
  );
}
