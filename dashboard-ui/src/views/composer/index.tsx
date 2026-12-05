// Mocks: the existing mocks beside an editor. Picking one loads it (whole, when the live feed shortened it) and the
// editor updates it in place; New starts a fresh one. Other views hand an expectation over to edit or a draft to
// refine. Saving shows what was registered, with its lint warnings, or the server's error made readable.
import { createEffect, createSignal, For, lazy, on, onMount, Show } from 'solid-js';
import { loadMessages, t } from '../../i18n/index.ts';
import { toast } from '../../kit/toast.ts';
import type { Messages } from '../../lib/i18n/catalogue.ts';
import { EMPTY_QUICK, type QuickForm, quickProblem, readQuick, withoutField, writeQuick } from '../../lib/mockForm.ts';
import type { ExpectationFacts } from '../../lib/rows.ts';
import { type ReadableError, readableError } from '../../lib/serverError.ts';
import { call, json } from '../../shell/api.ts';
import { useFeed } from '../../shell/feedContext.ts';
import { pendingHandOff, takeHandOff } from '../../shell/handoff.ts';
import { navigate } from '../../shell/router.ts';
import { Picker } from './Picker.tsx';
import { Quick } from './Quick.tsx';

await loadMessages(import.meta.glob<Messages>('./i18n/*.json', { import: 'default' }));

const LintDialog = lazy(() => import('../../tools/lint/index.tsx'));

type Json = Record<string, unknown>;

interface Saved {
  label: string;
  lintWarnings: number;
}

export default function Mocks() {
  const feed = useFeed();
  /** the expectation being edited as the server has it; undefined for a new one */
  const [original, setOriginal] = createSignal<Json | undefined>();
  const [quick, setQuick] = createSignal<QuickForm>({ ...EMPTY_QUICK });
  const [saved, setSaved] = createSignal<Saved | undefined>();
  const [error, setError] = createSignal<ReadableError | undefined>();
  const [busy, setBusy] = createSignal(false);
  const [lint, setLint] = createSignal(false);
  let picking = 0;

  const editingId = () => {
    const id = original()?.id;
    return typeof id === 'string' ? id : undefined;
  };
  const read = () => readQuick(original());
  const load = (expectation: Json | undefined) => {
    setOriginal(expectation);
    setQuick(readQuick(expectation).form);
    setError(undefined);
  };
  const startNew = () => {
    picking++;
    load(undefined);
    setSaved(undefined);
  };
  /** A later pick cancels an earlier one still loading. */
  const pick = async (facts: ExpectationFacts) => {
    const ask = ++picking;
    let value: Json | undefined = facts.value;
    if (facts.truncated) {
      const answer = await call(feed.base, 'retrieve?type=active_expectations&format=json', { method: 'PUT', body: JSON.stringify({ id: facts.id }) });
      value = json<Json[]>(answer)?.[0];
      if (value === undefined) {
        if (ask === picking) toast(t('mocks.loadFailed'), 'error');
        return;
      }
    }
    if (ask !== picking) return;
    load(value);
    setSaved(undefined);
  };

  const takeOver = () => {
    const handOff = takeHandOff();
    if (handOff === undefined) return;
    picking++;
    if (handOff.kind === 'edit') load(handOff.expectation);
    else {
      // a draft is new: no id, so saving cannot overwrite another expectation
      const { id: _id, ...draft } = handOff.expectation;
      setOriginal(draft);
      setQuick(readQuick(draft).form);
      setError(undefined);
    }
    setSaved(undefined);
  };
  onMount(takeOver);
  createEffect(on(pendingHandOff, (next) => next !== undefined && takeOver(), { defer: true }));

  const draft = () => writeQuick(quick(), original());
  const problem = () => quickProblem(quick());
  const save = async () => {
    setBusy(true);
    setError(undefined);
    const expectation = draft();
    const answer = await call(feed.base, 'expectation', { method: 'PUT', body: JSON.stringify(expectation) });
    setBusy(false);
    if (answer.status !== 201 && answer.status !== 200) {
      setError(readableError(answer.text || `HTTP ${answer.status}`));
      return;
    }
    const stored = json<Json[]>(answer)?.[0] ?? expectation;
    const request = (stored.httpRequest ?? {}) as Json;
    setSaved({ label: `${String(request.method ?? t('mocks.anyMethod'))} ${String(request.path ?? '')}`, lintWarnings: Number(answer.headers.get('x-mockserver-lint-warnings') ?? 0) || 0 });
    toast(editingId() === undefined ? t('mocks.created') : t('mocks.updated'), 'success');
    load(stored);
  };

  return (
    <section class="page mocks">
      <h1>{t('view.composer.title')}</h1>
      <div class="mocks-layout">
        <Picker editing={editingId()} onPick={(facts) => void pick(facts)} onNew={startNew} />
        <div class="mocks-editor">
          <Show when={saved()}>
            {(s) => (
              <div class="banner" role="status">
                <p>
                  {t('mocks.saved', { label: s().label })}{' '}
                  <Show when={s().lintWarnings > 0}>
                    <button type="button" class="chip chip-button severity-warning" onClick={() => setLint(true)}>
                      {t('mocks.lintWarnings', { count: s().lintWarnings })}
                    </button>
                  </Show>
                </p>
                <div class="banner-actions">
                  <button type="button" class="button" onClick={() => navigate('dashboard')}>
                    {t('mocks.toLive')}
                  </button>
                  <button type="button" class="button" onClick={startNew}>
                    {t('mocks.another')}
                  </button>
                  <button type="button" class="link-button" onClick={() => setSaved(undefined)}>
                    {t('mocks.dismiss')}
                  </button>
                </div>
              </div>
            )}
          </Show>
          <Show when={error()}>
            {(e) => (
              <div class="banner banner-bad" role="alert">
                <p>{t('mocks.failed')}</p>
                <ul>
                  <For each={e().points}>{(point) => <li>{point}</li>}</For>
                </ul>
                <details>
                  <summary>{t('mocks.details')}</summary>
                  <pre>{e().raw}</pre>
                </details>
              </div>
            )}
          </Show>
          <p class="muted">
            {editingId() === undefined ? t('mocks.creating') : t('mocks.editing', { id: editingId()! })}
          </p>
          <Quick
            form={quick()}
            set={(patch) => setQuick((form) => ({ ...form, ...patch }))}
            fileBody={read().fileBody}
            plainResponse={read().plainResponse}
            preserved={read().preserved}
            onRemove={(field) => {
              const current = original();
              if (current !== undefined) setOriginal(withoutField(current, field));
            }}
          />
          <div class="detail-actions">
            <button type="button" class="button button-primary" disabled={busy() || problem() !== undefined} title={problem() === undefined ? undefined : t(problem()!)} onClick={() => void save()}>
              {editingId() === undefined ? t('mocks.register') : t('mocks.update')}
            </button>
            <Show when={problem()}>{(key) => <span class="field-error">{t(key())}</span>}</Show>
          </div>
        </div>
      </div>
      <Show when={lint()}>
        <LintDialog base={feed.base} onClose={() => setLint(false)} />
      </Show>
    </section>
  );
}
