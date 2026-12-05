// Register a CRUD resource: a REST collection at a base path that answers list, get, create, update and delete, and
// keeps what is sent to it. The id field, how new ids are made, and the items it starts with.
import { createSignal, Show } from 'solid-js';
import { loadMessages, t } from '../../i18n/index.ts';
import { Dialog } from '../../kit/Dialog.tsx';
import { toast } from '../../kit/toast.ts';
import type { Messages } from '../../lib/i18n/catalogue.ts';
import { call, json } from '../../shell/api.ts';
import type { ToolProps } from '../../shell/ToolsMenu.tsx';

await loadMessages(import.meta.glob<Messages>('./i18n/*.json', { import: 'default' }));

export default function CrudDialog(props: ToolProps) {
  const [path, setPath] = createSignal('/items');
  const [idField, setIdField] = createSignal('id');
  const [strategy, setStrategy] = createSignal('AUTO_INCREMENT');
  const [seed, setSeed] = createSignal('[]');
  const [error, setError] = createSignal<string | undefined>();
  const [done, setDone] = createSignal<string | undefined>();

  const seedProblem = () => {
    try {
      return Array.isArray(JSON.parse(seed())) ? undefined : t('crud.problem.seed');
    } catch {
      return t('crud.problem.seed');
    }
  };
  const problem = () => (!path().startsWith('/') ? t('crud.problem.path') : idField().trim() === '' ? t('crud.problem.idField') : seedProblem());

  const register = async () => {
    setError(undefined);
    const body = { basePath: path().trim(), idField: idField().trim(), idStrategy: strategy(), initialData: JSON.parse(seed()) as unknown[] };
    const answer = await call(props.base, 'crud', { method: 'PUT', body: JSON.stringify(body) });
    const value = json<{ basePath?: string; itemCount?: number }>(answer);
    if (answer.status >= 200 && answer.status < 300 && value?.basePath !== undefined) {
      setDone(t('crud.done', { path: value.basePath, count: value.itemCount ?? 0 }));
      toast(t('crud.registered'), 'success');
    } else setError(answer.status === 0 ? t('crud.unreachable') : answer.text.trim() || `HTTP ${answer.status}`);
  };

  return (
    <Dialog open title={t('crud.title')} onClose={props.onClose}>
      <form
        class="mock-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (problem() === undefined) void register();
        }}
      >
        <p class="muted">{t('crud.about')}</p>
        <div class="filter-row">
          <label class="field field-grow">
            <span>{t('crud.path')}</span>
            <input spellcheck={false} value={path()} onInput={(e) => setPath(e.currentTarget.value)} />
          </label>
          <label class="field">
            <span>{t('crud.idField')}</span>
            <input spellcheck={false} value={idField()} onInput={(e) => setIdField(e.currentTarget.value)} />
          </label>
          <label class="field">
            <span>{t('crud.strategy')}</span>
            <select value={strategy()} onChange={(e) => setStrategy(e.currentTarget.value)}>
              <option value="AUTO_INCREMENT">{t('crud.strategy.AUTO_INCREMENT')}</option>
              <option value="UUID">{t('crud.strategy.UUID')}</option>
            </select>
          </label>
        </div>
        <label class="field">
          <span>{t('crud.seed')}</span>
          <textarea rows={6} spellcheck={false} value={seed()} onInput={(e) => setSeed(e.currentTarget.value)} />
          <span class="muted">{t('crud.seedHint')}</span>
        </label>
        <Show when={problem()}>{(p) => <p class="field-error">{p()}</p>}</Show>
        <Show when={error()}>
          {(e) => (
            <p class="field-error" role="alert">
              {e()}
            </p>
          )}
        </Show>
        <Show when={done()}>{(d) => <p role="status">{d()}</p>}</Show>
        <button type="submit" class="button button-primary" disabled={problem() !== undefined}>
          {t('crud.register')}
        </button>
      </form>
    </Dialog>
  );
}
