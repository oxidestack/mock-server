// Mocks: the existing mocks beside an editor. Picking one loads it (whole, when the live feed shortened it) and the
// editor updates it in place; New starts a fresh one. Other views hand an expectation over to edit or a draft to
// refine. Saving shows what was registered, with its lint warnings, or the server's error made readable. The Import tab
// (`#/composer?import=<format>`) imports into the server, and a mock its lint names opens here to edit. The Scenarios
// tab (`#/composer?scenarios`) is the Scenarios view in place.
import { createEffect, createSignal, For, lazy, on, onMount, Show } from 'solid-js';
import { loadMessages, t } from '../../i18n/index.ts';
import { toast } from '../../kit/toast.ts';
import type { Messages } from '../../lib/i18n/catalogue.ts';
import {
  advancedProblem,
  type AdvancedForm,
  EMPTY_ADVANCED,
  EMPTY_QUICK,
  type QuickForm,
  quickProblem,
  readAdvanced,
  readQuick,
  withoutField,
  writeAdvanced,
  writeQuick,
} from '../../lib/mockForm.ts';
import { EMPTY_EXTRAS, type Extras as ExtrasForm, extrasProblem, readExtras, writeExtras } from '../../lib/mockExtras.ts';
import { dnsProblem, type DnsForm, grpcPath, type Kind, KINDS, kindOf, readDns, writeDns } from '../../lib/kinds.ts';
import type { ExpectationFacts } from '../../lib/rows.ts';
import { readFormat } from '../../lib/importing.ts';
import { type ReadableError, readableError } from '../../lib/serverError.ts';
import { call, json } from '../../shell/api.ts';
import { useFeed } from '../../shell/feedContext.ts';
import { pendingHandOff, takeHandOff } from '../../shell/handoff.ts';
import { navigate, query } from '../../shell/router.ts';
import { KEYS } from '../../lib/storage.ts';
import { session } from '../../shell/store.ts';
import { Advanced } from './Advanced.tsx';
import { Extras } from './Extras.tsx';
import { Playground, TryIt } from './MatcherTools.tsx';
import { DnsEditor, GrpcPanel, McpTools } from './Kinds.tsx';
import { LlmConversations } from './Llm.tsx';
import { Picker } from './Picker.tsx';
import { Quick } from './Quick.tsx';
import { Review } from './Review.tsx';

await loadMessages(import.meta.glob<Messages>('./i18n/*.json', { import: 'default' }));

const LintDialog = lazy(() => import('../../tools/lint/index.tsx'));
const Scenarios = lazy(() => import('../scenarios/index.tsx'));
const ImportForm = lazy(() => import('../../tools/import/index.tsx').then((module) => ({ default: module.ImportForm })));

type Json = Record<string, unknown>;

type Mode = 'quick' | 'advanced';

function storedMode(): Mode {
  return session.getItem(KEYS.composerMode) === 'advanced' ? 'advanced' : 'quick';
}

interface Saved {
  label: string;
  lintWarnings: number;
}

export default function Mocks() {
  const feed = useFeed();
  /** the expectation being edited as the server has it; undefined for a new one */
  const [original, setOriginal] = createSignal<Json | undefined>();
  /** what the form output is merged onto: the original, then the draft as it was when the mode last changed */
  const [mergeBase, setMergeBase] = createSignal<Json | undefined>();
  const [mode, setModeSignal] = createSignal<Mode>(storedMode());
  const [quick, setQuick] = createSignal<QuickForm>({ ...EMPTY_QUICK });
  const [advanced, setAdvanced] = createSignal<AdvancedForm>({ ...EMPTY_ADVANCED });
  const [extras, setExtras] = createSignal<ExtrasForm>(structuredClone(EMPTY_EXTRAS));
  const [kind, setKindSignal] = createSignal<Kind>('http');
  const [dns, setDns] = createSignal<DnsForm>(readDns(undefined));
  const [saved, setSaved] = createSignal<Saved | undefined>();
  const [error, setError] = createSignal<ReadableError | undefined>();
  const [busy, setBusy] = createSignal(false);
  const [lint, setLint] = createSignal(false);
  const [tool, setTool] = createSignal<'try' | 'play' | undefined>();
  let picking = 0;

  const editingId = () => {
    const id = original()?.id;
    return typeof id === 'string' ? id : undefined;
  };
  const read = () => readQuick(mergeBase());
  const readAdv = () => readAdvanced(mergeBase());
  const load = (expectation: Json | undefined, server: Json | undefined = expectation) => {
    setOriginal(server);
    setMergeBase(expectation);
    setQuick(readQuick(expectation).form);
    setAdvanced(readAdvanced(expectation).form);
    setExtras(readExtras(expectation).extras);
    setDns(readDns(expectation));
    // MCP is the HTTP form with the tools beside it: it stays chosen while HTTP mocks are picked
    const loaded = kindOf(expectation);
    setKindSignal((current) => (current === 'mcp' && loaded === 'http' ? 'mcp' : loaded));
    setError(undefined);
  };
  /** Choosing gRPC presets POST and a method path when there is none; leaving it undoes that. */
  const setKind = (next: Kind) => {
    const previous = kind();
    if (next === previous) return;
    if (next === 'dns' || previous === 'dns' || next === 'llm' || previous === 'llm') {
      // a DNS mock and an HTTP one share nothing but their id and limits
      const keep: Json = {};
      for (const key of ['id', 'priority', 'times', 'timeToLive']) if (mergeBase()?.[key] !== undefined) keep[key] = mergeBase()![key];
      setMergeBase(Object.keys(keep).length === 0 ? undefined : keep);
      setAdvanced(readAdvanced(undefined).form);
      setExtras(readExtras(undefined).extras);
      setDns(readDns(undefined));
    } else if (next === 'grpc' && grpcPath(advanced().path) === undefined) setAdvanced((form) => ({ ...form, method: 'POST', path: '/package.Service/Method' }));
    else if (previous === 'grpc' && grpcPath(advanced().path) !== undefined) setAdvanced((form) => ({ ...form, method: 'GET', path: '/' }));
    setKindSignal(next);
  };
  /** Switching keeps every value: the draft so far becomes what the other form starts from. */
  const setMode = (next: Mode) => {
    if (next === mode()) return;
    const current = draft();
    setMergeBase(current);
    setQuick(readQuick(current).form);
    setAdvanced(readAdvanced(current).form);
    setExtras(readExtras(current).extras);
    setModeSignal(next);
    session.setItem(KEYS.composerMode, next);
  };
  const startNew = () => {
    picking++;
    load(undefined);
    setSaved(undefined);
  };
  /** A later pick cancels an earlier one still loading. */
  const pick = async (facts: Pick<ExpectationFacts, 'id' | 'truncated'> & { value?: Json }) => {
    const ask = ++picking;
    let value: Json | undefined = facts.value;
    if (facts.truncated || value === undefined) {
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
    // an edit opens in the advanced form, which shows the whole matcher
    if (handOff.kind === 'edit') {
      setModeSignal('advanced');
      session.setItem(KEYS.composerMode, 'advanced');
      load(handOff.expectation);
    } else {
      // a draft is new: no id, so saving cannot overwrite another expectation
      const { id: _id, ...fresh } = handOff.expectation;
      load(fresh, undefined);
    }
    setSaved(undefined);
  };
  onMount(takeOver);
  createEffect(on(pendingHandOff, (next) => next !== undefined && takeOver(), { defer: true }));

  /** The tab shown is the URL's: `?import` opens Import, with the format it names. */
  const importing = () => query().has('import');
  const scenarios = () => !importing() && query().has('scenarios');
  const showPane = (pane: 'compose' | 'import' | 'scenarios') => navigate('composer', pane === 'compose' ? new URLSearchParams() : new URLSearchParams({ [pane]: '' }), true);
  const editImported = (id: string) => {
    showPane('compose');
    setModeSignal('advanced');
    session.setItem(KEYS.composerMode, 'advanced');
    void pick({ id, truncated: true });
  };

  const stepsKept = () => readExtras(mergeBase()).stepsKept;
  const draft = (): Json =>
    mode() === 'quick' ? writeQuick(quick(), mergeBase()) : kind() === 'dns' ? writeDns(dns(), mergeBase()) : writeExtras(extras(), writeAdvanced(advanced(), mergeBase()), stepsKept());
  const problem = () => (mode() === 'quick' ? quickProblem(quick()) : kind() === 'dns' ? dnsProblem(dns()) : extras().steps.length > 0 ? extrasProblem(extras()) : (advancedProblem(advanced()) ?? extrasProblem(extras())));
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
        <Picker kind={kind()} editing={editingId()} onPick={(facts) => void pick(facts)} onNew={startNew} />
        <div class="mocks-editor">
          <div class="tabs" role="tablist" aria-label={t('mocks.pane')}>
            <button type="button" role="tab" class="tab" aria-selected={!importing() && !scenarios()} onClick={() => showPane('compose')}>
              {t('mocks.pane.compose')}
            </button>
            <button type="button" role="tab" class="tab" aria-selected={importing()} onClick={() => showPane('import')}>
              {t('mocks.pane.import')}
            </button>
            <button type="button" role="tab" class="tab" aria-selected={scenarios()} onClick={() => showPane('scenarios')}>
              {t('mocks.pane.scenarios')}
            </button>
          </div>
          <Show when={scenarios()}>
            <Scenarios embedded />
          </Show>
          <Show when={importing()}>
            <Show when={readFormat(query().get('import'))} keyed fallback={<ImportForm base={feed.base} onEdit={editImported} />}>
              {(format) => <ImportForm base={feed.base} format={format} onEdit={editImported} />}
            </Show>
          </Show>
          <div class="mocks-compose" hidden={importing() || scenarios()}>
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
          <div class="tabs" role="tablist" aria-label={t('mocks.mode')}>
            <button type="button" role="tab" class="tab" aria-selected={mode() === 'quick'} disabled={kind() === 'dns' || kind() === 'llm'} title={kind() === 'dns' || kind() === 'llm' ? t('mocks.kind.quickHttpOnly') : undefined} onClick={() => setMode('quick')}>
              {t('mocks.mode.quick')}
            </button>
            <button type="button" role="tab" class="tab" aria-selected={mode() === 'advanced'} onClick={() => setMode('advanced')}>
              {t('mocks.mode.advanced')}
            </button>
          </div>
          <Show
            when={mode() === 'advanced'}
            fallback={
              <Quick
                form={quick()}
                set={(patch) => setQuick((form) => ({ ...form, ...patch }))}
                fileBody={read().fileBody}
                plainResponse={read().plainResponse}
                preserved={read().preserved}
                onRemove={(field) => {
                  const current = mergeBase();
                  if (current !== undefined) setMergeBase(withoutField(current, field));
                }}
                onAdvanced={() => setMode('advanced')}
              />
            }
          >
            <div class="field-inline" role="radiogroup" aria-label={t('mocks.kind')}>
              <span>{t('mocks.kind')}</span>
              <For each={KINDS}>
                {(k) => (
                  <label class="field-inline">
                    <input type="radio" name="mock-kind" checked={kind() === k} onChange={() => setKind(k)} />
                    <span>{t(`mocks.kind.${k}`)}</span>
                  </label>
                )}
              </For>
              <button type="button" class="link-button" onClick={() => showPane('import')}>
                {t('mocks.kind.import')}
              </button>
            </div>
            <Show
              when={kind() !== 'dns' && kind() !== 'llm'}
              fallback={kind() === 'llm' ? <LlmConversations base={feed.base} select={typeof original()?.scenarioName === 'string' ? (original()!.scenarioName as string) : undefined} /> : <DnsEditor form={dns()} set={(patch) => setDns((form) => ({ ...form, ...patch }))} />}
            >
              <Show when={kind() === 'grpc'}>
                <GrpcPanel base={feed.base} path={advanced().path} onPick={(m) => setAdvanced((form) => ({ ...form, method: 'POST', path: `/${m.service}/${m.method}` }))} />
              </Show>
              <Show when={kind() === 'mcp'}>
                <McpTools base={feed.base} editing={editingId()} onEdit={(id) => void pick({ id, truncated: true })} />
              </Show>
              <Advanced form={advanced()} set={(patch) => setAdvanced((form) => ({ ...form, ...patch }))} base={feed.base} stepsReplace={extras().steps.length > 0 || stepsKept()} />
              <Extras extras={extras()} set={(patch) => setExtras((form) => ({ ...form, ...patch }))} stepsKept={stepsKept()} />
            </Show>
            <Show when={kind() !== 'dns' && readAdv().preserved.length > 0}>
              <details class="preserved">
                <summary>{t('mocks.adv.cannotExpress', { count: readAdv().preserved.length })}</summary>
                <ul>
                  <For each={readAdv().preserved}>
                    {(field) => (
                      <li>
                        <code>{field}</code>
                      </li>
                    )}
                  </For>
                </ul>
              </details>
            </Show>
          </Show>
          <Show when={!(mode() === 'advanced' && kind() === 'llm')}>
          <Review draft={draft()} original={original()} editing={editingId() !== undefined} base={feed.base} />
          <div class="detail-actions">
            <button type="button" class="button button-primary" disabled={busy() || problem() !== undefined} title={problem() === undefined ? undefined : t(problem()!)} onClick={() => void save()}>
              {editingId() === undefined ? t('mocks.register') : t('mocks.update')}
            </button>
            <Show when={kind() !== 'dns'}>
            <button type="button" class="button" onClick={() => setTool('try')}>
              {t('mocks.try.open')}
            </button>
            <button type="button" class="button" onClick={() => setTool('play')}>
              {t('mocks.play.open')}
            </button>
            </Show>
            <Show when={problem()}>{(key) => <span class="field-error">{t(key())}</span>}</Show>
          </div>
          <Show when={tool() === 'try'}>
            <TryIt draft={draft()} base={feed.base} onClose={() => setTool(undefined)} />
          </Show>
          <Show when={tool() === 'play'}>
            <Playground draft={draft()} onClose={() => setTool(undefined)} />
          </Show>
          </Show>
          </div>
        </div>
      </div>
      <Show when={lint()}>
        <LintDialog base={feed.base} onClose={() => setLint(false)} />
      </Show>
    </section>
  );
}
