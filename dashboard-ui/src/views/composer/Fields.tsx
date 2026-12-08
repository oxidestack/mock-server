// Renders a field schema (`lib/fields.ts`): the body matchers and the response action panels of the advanced form. A
// list field is a group per row with Add and Remove; an object field is a group of its own.
import { For, Index, type JSX, Show } from 'solid-js';
import { t } from '../../i18n/index.ts';
import { type FieldDef, fieldProblem, fieldsOf, newRow, type State } from '../../lib/fields.ts';
import { isRecord } from '../../lib/storage.ts';

function label(def: FieldDef): string {
  return t(def.label ?? `mocks.f.${def.key}`);
}

export function Fields(props: { defs: readonly FieldDef[]; state: State; set: (next: State) => void }): JSX.Element {
  const patch = (key: string, value: unknown) => props.set({ ...props.state, [key]: value });
  return (
    <For each={props.defs}>
      {(def) => {
        const value = () => props.state[def.key];
        const text = () => (typeof value() === 'string' ? (value() as string) : '');
        const problem = () => (def.kind === 'object' || def.kind === 'list' ? undefined : fieldProblem(def, value()));
        const error = () => <Show when={problem()}>{(key) => <span class="field-error">{t(key())}</span>}</Show>;
        switch (def.kind) {
          case 'bool':
            return (
              <label class="field-inline">
                <input type="checkbox" checked={value() === true} onChange={(e) => patch(def.key, e.currentTarget.checked)} />
                <span>{label(def)}</span>
              </label>
            );
          case 'select':
            return (
              <label class="field">
                <span>{label(def)}</span>
                <select value={text()} onChange={(e) => patch(def.key, e.currentTarget.value)}>
                  <option value="">{t('mocks.f.default')}</option>
                  <For each={def.options}>{(option) => <option value={option}>{option}</option>}</For>
                </select>
              </label>
            );
          case 'area':
          case 'body':
          case 'json':
          case 'lines':
            return (
              <div class="field-group">
              <label class="field">
                <span>{label(def)}</span>
                <textarea
                  rows={def.kind === 'area' || def.kind === 'body' ? 3 : 4}
                  class={def.kind === 'area' ? undefined : 'code'}
                  spellcheck={false}
                  placeholder={def.kind === 'lines' ? t(def.separator === '=' ? 'mocks.f.linesEquals' : 'mocks.adv.headersHint') : undefined}
                  value={text()}
                  onInput={(e) => patch(def.key, e.currentTarget.value)}
                />
              </label>
              {error()}
              </div>
            );
          case 'object':
            return (
              <fieldset class="mock-section">
                <legend>{label(def)}</legend>
                <Fields defs={fieldsOf(def, {})} state={isRecord(value()) ? (value() as State) : {}} set={(next) => patch(def.key, next)} />
              </fieldset>
            );
          case 'list': {
            const rows = () => (Array.isArray(value()) ? (value() as State[]) : []);
            return (
              <fieldset class="mock-section">
                <legend>{label(def)}</legend>
                <Index each={rows()}>
                  {(row, index) => (
                    <div class="mock-item" role="group" aria-label={t('mocks.f.row', { name: label(def), n: index + 1 })}>
                      <div class="filter-row">
                        <Fields defs={fieldsOf(def, row())} state={row()} set={(next) => patch(def.key, rows().map((r, i) => (i === index ? { ...next, _orig: r._orig } : r)))} />
                      </div>
                      <button type="button" class="link-button" onClick={() => patch(def.key, rows().filter((_, i) => i !== index))}>
                        {t('mocks.extras.remove')}
                      </button>
                    </div>
                  )}
                </Index>
                <Show when={def.required === true && rows().length === 0}>
                  <span class="field-error">{t('mocks.problem.field.required')}</span>
                </Show>
                <div>
                  <button type="button" class="button" onClick={() => patch(def.key, [...rows(), newRow(def)])}>
                    {t('mocks.f.add', { name: label(def) })}
                  </button>
                </div>
              </fieldset>
            );
          }
          default:
            return (
              <div class="field-group">
              <label class="field">
                <span>{label(def)}</span>
                <input
                  spellcheck={false}
                  inputMode={def.kind === 'number' || def.kind === 'delay' || def.kind === 'ints' ? 'numeric' : undefined}
                  value={text()}
                  onInput={(e) => patch(def.key, e.currentTarget.value)}
                />
              </label>
              {error()}
              </div>
            );
        }
      }}
    </For>
  );
}
