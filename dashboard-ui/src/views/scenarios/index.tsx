// Scenarios: every scenario the server knows with its current state; for the one chosen, its states in order with the
// mocks bound to each, a diagram of the transitions, setting a state (now, or for a while and then the next), and
// triggering a transition. The server lists names and states only: the transitions come from the mocks and from the
// changes this view sees while it polls. Mocks also embeds this view as its Scenarios tab (`embedded`).
import { createEffect, createMemo, createSignal, For, on, onCleanup, Show } from 'solid-js';
import { loadMessages, t } from '../../i18n/index.ts';
import { Confirm } from '../../kit/Dialog.tsx';
import { toast } from '../../kit/toast.ts';
import type { Messages } from '../../lib/i18n/catalogue.ts';
import { expectationFacts } from '../../lib/rows.ts';
import {
  type BoundMock,
  boundMocks,
  cleanName,
  layout,
  type Pending,
  scenarioPath,
  secondsLeft,
  setStateBody,
  statesOf,
  type Transition,
  transitionsOf,
} from '../../lib/scenarios.ts';
import { readableError } from '../../lib/serverError.ts';
import { call, json, poll } from '../../shell/api.ts';
import { useFeed } from '../../shell/feedContext.ts';
import { handToMocks } from '../../shell/handoff.ts';
import { Diagram } from './Diagram.tsx';
import './scenarios.css';

await loadMessages(import.meta.glob<Messages>('./i18n/*.json', { import: 'default' }));

interface Scenario {
  scenarioName: string;
  currentState: string;
}

/** Transitions remembered per scenario: enough for a diagram, bounded. */
const SEEN_LIMIT = 50;
const POLL_MS = 5_000;
const TICK_MS = 250;

export default function Scenarios(props: { embedded?: boolean }) {
  const feed = useFeed();
  const [scenarios, setScenarios] = createSignal<Scenario[]>([]);
  const [failed, setFailed] = createSignal(false);
  const [selected, setSelected] = createSignal<string | undefined>();
  const [nameField, setNameField] = createSignal('');
  /** the selected scenario's state when the server was last asked by name (it may not be in the list yet) */
  const [named, setNamed] = createSignal<Scenario | undefined>();
  const [seen, setSeen] = createSignal<ReadonlyMap<string, readonly Transition[]>>(new Map());
  const [pending, setPending] = createSignal<ReadonlyMap<string, Pending>>(new Map());
  const [now, setNow] = createSignal(Date.now());
  const [stateField, setStateField] = createSignal('');
  const [delayField, setDelayField] = createSignal('');
  const [nextField, setNextField] = createSignal('');
  const [triggerField, setTriggerField] = createSignal('');
  const [confirming, setConfirming] = createSignal(false);
  const [held, setHeld] = createSignal<BoundMock[]>([]);

  const remember = (name: string, from: string, to: string) => {
    if (from === to) return;
    setSeen((map) => {
      const next = new Map(map);
      next.set(name, [...(map.get(name) ?? []), { from, to }].slice(-SEEN_LIMIT));
      return next;
    });
  };
  const known = new Map<string, string>();
  const observe = (scenario: Scenario) => {
    const before = known.get(scenario.scenarioName);
    if (before !== undefined) remember(scenario.scenarioName, before, scenario.currentState);
    known.set(scenario.scenarioName, scenario.currentState);
  };

  const refresh = async () => {
    const answer = await call(feed.base, 'scenario');
    const list = json<{ scenarios?: Scenario[] }>(answer)?.scenarios;
    if (answer.status !== 200 || !Array.isArray(list)) {
      setFailed(true);
      return;
    }
    setFailed(false);
    list.forEach(observe);
    setScenarios(list);
    const name = selected();
    if (name !== undefined && !list.some((s) => s.scenarioName === name)) await lookUp(name);
  };
  const lookUp = async (name: string) => {
    const answer = await call(feed.base, scenarioPath(name));
    const one = json<Scenario>(answer);
    if (answer.status === 200 && one !== undefined && typeof one.currentState === 'string') {
      observe(one);
      setNamed(one);
    }
  };
  onCleanup(poll(refresh, POLL_MS));

  // the countdown ticks only while a timed transition is pending; when one is due, the state is read again
  createEffect(() => {
    if (pending().size === 0) return;
    const timer = window.setInterval(() => {
      const at = Date.now();
      setNow(at);
      const due = [...pending()].filter(([, p]) => p.at <= at);
      if (due.length > 0) {
        setPending((map) => {
          const next = new Map(map);
          for (const [name] of due) next.delete(name);
          return next;
        });
        void refresh();
      }
    }, TICK_MS);
    onCleanup(() => window.clearInterval(timer));
  });

  const choose = (name: string) => {
    // cleared first: choosing fills it again from the live feed
    setHeld([]);
    setNamed(undefined);
    setNameField(name);
    setSelected(name);
    if (!scenarios().some((s) => s.scenarioName === name)) void lookUp(name);
  };

  const current = createMemo(() => {
    const name = selected();
    if (name === undefined) return undefined;
    return scenarios().find((s) => s.scenarioName === name) ?? (named()?.scenarioName === name ? named() : undefined);
  });

  const allBound = createMemo(() =>
    boundMocks(
      feed
        .data()
        .activeExpectations.map(expectationFacts)
        .filter((f) => f !== undefined)
        .map((f) => ({ id: f.id, value: f.value, truncated: f.truncated })),
    ),
  );
  // the chosen scenario's mocks stay listed while it is chosen, even when the live feed's window moves past them
  createEffect(
    on([selected, allBound], ([name, all]) => {
      if (name === undefined) return;
      const live = all.get(name) ?? [];
      setHeld((before) => [...live, ...before.filter((m) => !live.some((l) => l.id === m.id))]);
    }),
  );

  const states = createMemo(() => {
    const scenario = current();
    if (scenario === undefined) return [];
    return statesOf(scenario.currentState, held(), seen().get(scenario.scenarioName));
  });
  const graph = createMemo(() => {
    const scenario = current();
    if (scenario === undefined) return undefined;
    return layout(
      states().map((s) => s.state),
      transitionsOf(held(), seen().get(scenario.scenarioName)),
    );
  });

  const edit = async (mock: BoundMock) => {
    let value = mock.value;
    if (mock.truncated) {
      const answer = await call(feed.base, 'retrieve?type=active_expectations&format=json', { method: 'PUT', body: JSON.stringify({ id: mock.id }) });
      const whole = json<Record<string, unknown>[]>(answer)?.[0];
      if (whole === undefined) {
        toast(t('scen.loadFailed'), 'error');
        return;
      }
      value = whole;
    }
    handToMocks({ expectation: value, kind: 'edit' });
  };

  const failure = (text: string, status: number) => toast(readableError(text || `HTTP ${status}`).points[0] ?? t('scen.failed'), 'error');

  const setState = async () => {
    const scenario = current();
    if (scenario === undefined) return;
    const body = setStateBody(stateField(), delayField(), nextField());
    const answer = await call(feed.base, scenarioPath(scenario.scenarioName), { method: 'PUT', body: JSON.stringify(body) });
    if (answer.status !== 200) {
      failure(answer.text, answer.status);
      return;
    }
    remember(scenario.scenarioName, scenario.currentState, String(body.state));
    setPending((map) => {
      const next = new Map(map);
      if (typeof body.transitionAfterMs === 'number') {
        next.set(scenario.scenarioName, { next: String(body.nextState), at: Date.now() + body.transitionAfterMs });
        setNow(Date.now());
      } else next.delete(scenario.scenarioName);
      return next;
    });
    toast(t('scen.setDone', { state: String(body.state) }), 'success');
    await refresh();
  };

  const trigger = async () => {
    const scenario = current();
    if (scenario === undefined) return;
    const target = triggerField().trim();
    const answer = await call(feed.base, scenarioPath(scenario.scenarioName, true), { method: 'PUT', body: JSON.stringify({ newState: target }) });
    if (answer.status !== 200) {
      failure(answer.text, answer.status);
      return;
    }
    remember(scenario.scenarioName, scenario.currentState, target);
    toast(t('scen.triggered', { state: target }), 'success');
    await refresh();
  };

  const delayProblem = () => {
    const delay = delayField().trim();
    if (delay === '') return undefined;
    if (!/^\d+$/.test(delay) || Number(delay) === 0) return 'scen.problem.delay';
    if (nextField().trim() === '') return 'scen.problem.next';
    return undefined;
  };

  return (
    <section class={props.embedded ? 'scenarios' : 'page scenarios'}>
      <Show when={!props.embedded}>
        <h1>{t('view.scenarios.title')}</h1>
      </Show>
      <div class="scenario-toolbar">
        <form
          class="filter-row"
          onSubmit={(event) => {
            event.preventDefault();
            const name = nameField().trim();
            if (name !== '') choose(name);
          }}
        >
          <label class="field">
            <span>{t('scen.name')}</span>
            <input spellcheck={false} value={nameField()} placeholder={t('scen.namePlaceholder')} onInput={(e) => setNameField(e.currentTarget.value)} />
          </label>
          <button type="submit" class="button" disabled={nameField().trim() === ''}>
            {t('scen.show')}
          </button>
        </form>
        <button type="button" class="button" onClick={() => void refresh()}>
          {t('scen.refresh')}
        </button>
      </div>
      <Show when={failed()}>
        <div class="banner banner-bad" role="alert">
          <p>{t('scen.listFailed')}</p>
        </div>
      </Show>
      <Show when={scenarios().length > 0} fallback={<p class="muted">{t('scen.empty')}</p>}>
        <ul class="scenario-chips" aria-label={t('scen.list')}>
          <For each={scenarios()}>
            {(scenario) => {
              const name = () => cleanName(scenario.scenarioName);
              return (
                <li>
                  <button
                    type="button"
                    class="chip chip-button"
                    aria-pressed={selected() === scenario.scenarioName}
                    title={scenario.scenarioName}
                    onClick={() => choose(scenario.scenarioName)}
                  >
                    <Show when={name().llm}>
                      <span class="chip-llm">{t('scen.llm')}</span>
                    </Show>
                    {t('scen.chip', { name: name().label, state: scenario.currentState })}
                  </button>
                </li>
              );
            }}
          </For>
        </ul>
      </Show>
      <Show when={current()} keyed>
        {(scenario) => {
          const name = cleanName(scenario.scenarioName);
          const waiting = () => pending().get(scenario.scenarioName);
          return (
            <article class="scenario-card" aria-label={t('scen.card', { name: name.label })}>
              <header class="scenario-card-head">
                <h2 class="section-title">{name.llm ? t('scen.llmName', { id: name.label }) : name.label}</h2>
                <span class="chip scenario-current">{t('scen.current', { state: current()?.currentState ?? scenario.currentState })}</span>
                <span class="muted">{t('scen.mockCount', { count: held().length })}</span>
                <Show when={name.isolatedBy}>{(by) => <span class="muted">{t('scen.isolated', { by: by() })}</span>}</Show>
                <Show when={waiting()}>
                  {(p) => (
                    <span class="chip scenario-countdown" role="timer">
                      {t('scen.countdown', { state: p().next, seconds: secondsLeft(p(), now()) })}
                    </span>
                  )}
                </Show>
              </header>
              <Show when={graph()}>{(g) => <Diagram graph={g()} current={current()?.currentState ?? ''} />}</Show>
              <ol class="scenario-states">
                <For each={states()}>
                  {(entry) => (
                    <li class={entry.state === current()?.currentState ? 'scenario-state scenario-state-current' : 'scenario-state'}>
                      <div class="scenario-state-head">
                        <code>{entry.state}</code>
                        <span class="muted">{t('scen.mockCount', { count: entry.mocks.length })}</span>
                      </div>
                      <Show when={entry.mocks.length > 0}>
                        <ul class="scenario-mocks">
                          <For each={entry.mocks}>
                            {(mock) => (
                              <li>
                                <code>{mock.label || mock.id}</code>
                                <span class="muted">{mock.state === undefined ? t('scen.anyState') : mock.next === undefined ? t('scen.stays') : t('scen.movesTo', { state: mock.next })}</span>
                                <button type="button" class="link-button" aria-label={t('scen.editMock', { id: mock.id })} onClick={() => void edit(mock)}>
                                  {t('scen.edit')}
                                </button>
                              </li>
                            )}
                          </For>
                        </ul>
                      </Show>
                    </li>
                  )}
                </For>
              </ol>
              <div class="scenario-forms">
                <form
                  class="mock-section"
                  aria-label={t('scen.set')}
                  onSubmit={(event) => {
                    event.preventDefault();
                    void setState();
                  }}
                >
                  <h3 class="section-title">{t('scen.set')}</h3>
                  <div class="filter-row">
                    <label class="field">
                      <span>{t('scen.state')}</span>
                      <input spellcheck={false} list="scenario-known-states" value={stateField()} onInput={(e) => setStateField(e.currentTarget.value)} />
                    </label>
                    <label class="field">
                      <span>{t('scen.delay')}</span>
                      <input inputMode="numeric" value={delayField()} placeholder={t('scen.delayPlaceholder')} onInput={(e) => setDelayField(e.currentTarget.value)} />
                    </label>
                    <label class="field">
                      <span>{t('scen.next')}</span>
                      <input spellcheck={false} list="scenario-known-states" value={nextField()} onInput={(e) => setNextField(e.currentTarget.value)} />
                    </label>
                  </div>
                  <p class="muted">{t('scen.setHint')}</p>
                  <Show when={delayProblem()}>{(key) => <p class="field-error">{t(key())}</p>}</Show>
                  <button type="submit" class="button button-primary" disabled={stateField().trim() === '' || delayProblem() !== undefined}>
                    {t('scen.setButton')}
                  </button>
                </form>
                <form
                  class="mock-section"
                  aria-label={t('scen.trigger')}
                  onSubmit={(event) => {
                    event.preventDefault();
                    setConfirming(true);
                  }}
                >
                  <h3 class="section-title">{t('scen.trigger')}</h3>
                  <label class="field">
                    <span>{t('scen.newState')}</span>
                    <input spellcheck={false} list="scenario-known-states" value={triggerField()} onInput={(e) => setTriggerField(e.currentTarget.value)} />
                  </label>
                  <p class="muted">{t('scen.triggerHint')}</p>
                  <button type="submit" class="button" disabled={triggerField().trim() === ''}>
                    {t('scen.triggerButton')}
                  </button>
                </form>
              </div>
              <datalist id="scenario-known-states">
                <For each={states()}>{(entry) => <option value={entry.state} />}</For>
              </datalist>
              <Confirm
                open={confirming()}
                title={t('scen.trigger')}
                message={t('scen.confirm', { name: name.label, state: triggerField().trim() })}
                confirm={t('scen.triggerButton')}
                onConfirm={() => void trigger()}
                onClose={() => setConfirming(false)}
              />
            </article>
          );
        }}
      </Show>
    </section>
  );
}
