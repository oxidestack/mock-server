// A mock identity provider (OIDC, SAML or SCIM): a form for the provider's settings, then the endpoints the server
// serves for it. The three share this dialog, told which provider to start with.
import { createSignal, For, Show } from 'solid-js';
import { loadMessages, t } from '../../i18n/index.ts';
import { Dialog } from '../../kit/Dialog.tsx';
import { toast } from '../../kit/toast.ts';
import type { Messages } from '../../lib/i18n/catalogue.ts';
import { emptyForm, type Field, FIELDS, type Form, type Generated, PROVIDERS, type ProviderKind, providerBody, readGenerated } from '../../lib/providers.ts';
import { call } from '../../shell/api.ts';
import type { ToolProps } from '../../shell/ToolsMenu.tsx';
import './provider.css';

await loadMessages(import.meta.glob<Messages>('./i18n/*.json', { import: 'default' }));

function FieldInput(props: { field: Field; form: Form; set: (name: string, value: string | boolean) => void }) {
  const f = props.field;
  const label = () => t(`provider.field.${f.name}`);
  const text = () => String(props.form[f.name] ?? '');
  return (
    <>
      {f.kind === 'bool' ? (
        <label class="field-inline">
          <input type="checkbox" checked={props.form[f.name] === true} onChange={(e) => props.set(f.name, e.currentTarget.checked)} />
          <span>{label()}</span>
        </label>
      ) : f.kind === 'select' ? (
        <label class="field">
          <span>{label()}</span>
          <select value={text()} onChange={(e) => props.set(f.name, e.currentTarget.value)}>
            <option value="">{t('provider.default')}</option>
            <For each={f.options}>{(o) => <option value={o}>{o}</option>}</For>
          </select>
        </label>
      ) : f.kind === 'text' || f.kind === 'number' || f.kind === 'list' ? (
        <label class="field">
          <span>{label()}</span>
          <input spellcheck={false} value={text()} placeholder={f.hint ?? ''} onInput={(e) => props.set(f.name, e.currentTarget.value)} />
        </label>
      ) : (
        <label class="field">
          <span>{label()}</span>
          <textarea rows={3} class="code" spellcheck={false} value={text()} placeholder={f.hint ?? ''} onInput={(e) => props.set(f.name, e.currentTarget.value)} />
        </label>
      )}
    </>
  );
}

export default function ProviderDialog(props: ToolProps) {
  const [kind, setKind] = createSignal<ProviderKind>((PROVIDERS as readonly string[]).includes(props.format ?? '') ? (props.format as ProviderKind) : 'oidc');
  const forms = Object.fromEntries(PROVIDERS.map((k) => [k, createSignal<Form>(emptyForm(k))])) as Record<ProviderKind, ReturnType<typeof createSignal<Form>>>;
  const [generated, setGenerated] = createSignal<Generated[] | undefined>();
  const [error, setError] = createSignal<string | undefined>();
  const [busy, setBusy] = createSignal(false);

  const form = () => forms[kind()][0]();
  const set = (name: string, value: string | boolean) => forms[kind()][1]((previous) => ({ ...previous, [name]: value }));
  const built = () => providerBody(kind(), form());
  const problem = () => {
    const b = built();
    return b.problem === undefined ? undefined : t(`provider.problem.${b.problem.reason}`, { field: t(`provider.field.${b.problem.field}`) });
  };
  const choose = (next: ProviderKind) => {
    setKind(next);
    setGenerated(undefined);
    setError(undefined);
  };
  const plain = () => FIELDS[kind()].filter((f) => f.more !== true && f.fault !== true);
  const more = () => FIELDS[kind()].filter((f) => f.more === true);
  const faults = () => FIELDS[kind()].filter((f) => f.fault === true);

  const generate = async () => {
    const b = built();
    if (b.body === undefined) return;
    setBusy(true);
    setError(undefined);
    setGenerated(undefined);
    const answer = await call(props.base, kind(), { method: 'PUT', body: JSON.stringify(b.body) });
    setBusy(false);
    if (answer.status >= 200 && answer.status < 300) {
      setGenerated(readGenerated(answer.text));
      toast(t('provider.created'), 'success');
    } else setError(answer.status === 0 ? t('provider.unreachable') : answer.text.trim() || `HTTP ${answer.status}`);
  };

  return (
    <Dialog open size="wide" title={t('provider.title')} onClose={props.onClose}>
      <form
        class="mock-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (problem() === undefined && !busy()) void generate();
        }}
      >
        <div class="tabs" role="tablist">
          <For each={PROVIDERS}>
            {(k) => (
              <button type="button" role="tab" class="tab" aria-selected={kind() === k} onClick={() => choose(k)}>
                {t(`provider.kind.${k}`)}
              </button>
            )}
          </For>
        </div>
        <p class="muted">{t(`provider.about.${kind()}`)}</p>
        <div class="provider-fields">
          <For each={plain()}>{(f) => <FieldInput field={f} form={form()} set={set} />}</For>
        </div>
        <details>
          <summary>{t('provider.more')}</summary>
          <div class="provider-fields">
            <For each={more()}>{(f) => <FieldInput field={f} form={form()} set={set} />}</For>
          </div>
        </details>
        <fieldset class="provider-faults">
          <legend>{t('provider.faults')}</legend>
          <p class="muted">{t('provider.faultsNote')}</p>
          <For each={faults()}>{(f) => <FieldInput field={f} form={form()} set={set} />}</For>
        </fieldset>
        <Show when={problem()}>{(p) => <p class="field-error">{p()}</p>}</Show>
        <Show when={error()}>
          {(e) => (
            <p class="field-error" role="alert">
              {e()}
            </p>
          )}
        </Show>
        <div class="detail-actions">
          <button type="submit" class="button button-primary" disabled={problem() !== undefined || busy()}>
            {t('provider.generate')}
          </button>
        </div>
        <Show when={generated()}>
          {(items) => (
            <section aria-label={t('provider.result')}>
              <p role="status">{t('provider.done', { count: items().length })}</p>
              <table class="table">
                <thead>
                  <tr>
                    <th>{t('provider.col.method')}</th>
                    <th>{t('provider.col.path')}</th>
                    <th>{t('provider.col.id')}</th>
                  </tr>
                </thead>
                <tbody>
                  <For each={items()}>
                    {(g) => (
                      <tr>
                        <td>{g.method}</td>
                        <td>
                          <code>{g.path}</code>
                        </td>
                        <td class="muted">{g.id}</td>
                      </tr>
                    )}
                  </For>
                </tbody>
              </table>
            </section>
          )}
        </Show>
      </form>
    </Dialog>
  );
}
