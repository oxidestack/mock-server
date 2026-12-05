// Explain one request, by its correlation id (`PUT /mockserver/explain`): what happened when it arrived and what would
// happen now, whether the expectations changed since, a failed forward, then the expectation that matches now, each
// one passed over on the way (with the reason and the fix) and the ones it shadows. Read only: nothing is consumed.
import { createResource, For, Show } from 'solid-js';
import { t } from '../../i18n/index.ts';
import { Dialog } from '../../kit/Dialog.tsx';
import { call, json } from '../../shell/api.ts';

/** One expectation as the explain answer compares it with the request. */
interface Compared {
  position?: number;
  priority?: number;
  reason?: string;
  explanation?: string;
  expectationId?: string;
  matches?: boolean;
  differences?: Record<string, string[]>;
  remediation?: Record<string, string>;
  expectationMethod?: string;
  expectationPath?: string;
}
interface ForwardFailure {
  statusCode?: number;
  reason?: string;
  hint?: string;
  forwardLoopSuspected?: boolean;
}
export interface Explanation {
  error?: string;
  request?: { method?: string; path?: string; timestamp?: string; bodyTruncated?: boolean };
  atArrival?: { outcome?: string; expectationId?: string; expectationStillStored?: boolean; forwardFailure?: ForwardFailure };
  expectationsChangedSince?: boolean;
  expectationsLastChanged?: string;
  sameOutcomeAsAtArrival?: boolean;
  matchedExpectation?: Compared;
  closestExpectationId?: string;
  skippedExpectations?: Compared[];
  shadowedExpectations?: Compared[];
  totalExpectations?: number;
  evaluatedExpectations?: number;
  truncated?: boolean;
}

const OUTCOMES = new Set(['MATCHED', 'NO_MATCH', 'FORWARDED_WITHOUT_EXPECTATION', 'RESPONDED_WITHOUT_EXPECTATION']);
const REASONS = new Set(['NAMESPACE', 'INACTIVE', 'NOT_OPERATOR', 'FIELDS_DIFFER', 'CONVERSATION', 'SCENARIO_STATE', 'PERCENTAGE', 'LOWER_PRIORITY']);

function outcome(value: string | undefined): string {
  return value !== undefined && OUTCOMES.has(value) ? t(`live.explain.outcome.${value}`) : t('live.explain.outcome.UNKNOWN');
}

function label(e: Compared): string {
  return `${e.expectationMethod ?? ''} ${e.expectationPath ?? ''}`.trim() || (e.expectationId ?? '').slice(0, 8);
}

function ExpectationCard(props: { e: Compared; closest: boolean }) {
  return (
    <article class="mismatch">
      <h3>
        <span class="muted">#{props.e.position}</span> <code>{label(props.e)}</code> <span class="muted">{(props.e.expectationId ?? '').slice(0, 8)}</span>
        <Show when={props.e.reason}>
          {(reason) => <span class="chip">{REASONS.has(reason()) ? t(`live.explain.reason.${reason()}`) : reason()}</span>}
        </Show>
        <Show when={props.closest}>
          <span class="chip">{t('live.mismatch.closest')}</span>
        </Show>
      </h3>
      <Show when={props.e.explanation}>
        <p>{props.e.explanation}</p>
      </Show>
      <dl class="differences">
        <For each={Object.entries(props.e.differences ?? {})}>
          {([field, lines]) => (
            <>
              <dt>
                <code>{field}</code>
              </dt>
              <dd>
                <pre>{lines.join('\n').trim()}</pre>
                <Show when={props.e.remediation?.[field]}>{(fix) => <p class="muted">{t('live.explain.fix', { fix: fix() })}</p>}</Show>
              </dd>
            </>
          )}
        </For>
      </dl>
    </article>
  );
}

export function ExplainDialog(props: { base: string; correlationId: string; onClose: () => void }) {
  const [answer, { refetch }] = createResource(async () => {
    const reply = await call(props.base, `explain?correlationId=${encodeURIComponent(props.correlationId)}`, { method: 'PUT' });
    const body = json<Explanation>(reply);
    if (reply.status === 200 && body !== undefined) return body;
    return { error: body?.error ?? `HTTP ${reply.status}` } satisfies Explanation;
  });
  return (
    <Dialog
      open
      size="wide"
      title={t('live.explain.title')}
      onClose={props.onClose}
      footer={
        <button type="button" class="button" onClick={() => void refetch()}>
          {t('live.explain.refresh')}
        </button>
      }
    >
      <Show when={answer()} fallback={<p class="muted">{t('shell.loading')}</p>}>
        {(value) => (
          <Show when={value().error === undefined} fallback={<p role="alert">{t('live.explain.failed', { error: value().error ?? '' })}</p>}>
            <p>
              <code>
                {value().request?.method ?? ''} {value().request?.path ?? ''}
              </code>{' '}
              <span class="muted">{value().request?.timestamp}</span>
            </p>
            <dl class="facts">
              <dt>{t('live.explain.atArrival')}</dt>
              <dd>
                {outcome(value().atArrival?.outcome)}
                <Show when={value().atArrival?.expectationId}>
                  {(id) => (
                    <>
                      {' '}
                      <code>{id().slice(0, 8)}</code>
                      <Show when={value().atArrival?.expectationStillStored === false}> {t('live.explain.gone')}</Show>
                    </>
                  )}
                </Show>
              </dd>
              <dt>{t('live.explain.now')}</dt>
              <dd>
                {value().matchedExpectation === undefined
                  ? t('live.explain.nowNoMatch')
                  : t('live.explain.nowMatches', { expectation: label(value().matchedExpectation!) })}{' '}
                <span class="muted">{value().sameOutcomeAsAtArrival ? t('live.explain.same') : t('live.explain.different')}</span>
              </dd>
              <dt>{t('live.explain.changed')}</dt>
              <dd>{value().expectationsChangedSince ? t('live.explain.changedYes', { at: value().expectationsLastChanged ?? '' }) : t('live.explain.changedNo')}</dd>
            </dl>
            <Show when={value().atArrival?.forwardFailure}>
              {(failure) => (
                <div class="banner banner-bad" role="note">
                  <p>
                    {t('live.explain.forwardFailed', { status: failure().statusCode ?? 0 })} {failure().reason}
                  </p>
                  <Show when={failure().forwardLoopSuspected}>
                    <p>{t('live.explain.loop')}</p>
                  </Show>
                  <Show when={failure().hint}>
                    <p class="muted">{failure().hint}</p>
                  </Show>
                </div>
              )}
            </Show>
            <p class="muted">
              {t('live.explain.evaluated', { evaluated: value().evaluatedExpectations ?? 0, total: value().totalExpectations ?? 0 })}
              <Show when={value().truncated}> {t('live.explain.truncated')}</Show>
            </p>
            <Show when={value().matchedExpectation}>
              {(e) => (
                <section>
                  <h3 class="section-title">{t('live.explain.matched')}</h3>
                  <ExpectationCard e={e()} closest={false} />
                </section>
              )}
            </Show>
            <Show when={(value().skippedExpectations ?? []).length > 0}>
              <section>
                <h3 class="section-title">{t('live.explain.skipped', { count: value().skippedExpectations!.length })}</h3>
                <For each={value().skippedExpectations}>{(e) => <ExpectationCard e={e} closest={e.expectationId === value().closestExpectationId} />}</For>
              </section>
            </Show>
            <Show when={(value().shadowedExpectations ?? []).length > 0}>
              <section>
                <h3 class="section-title">{t('live.explain.shadowed', { count: value().shadowedExpectations!.length })}</h3>
                <For each={value().shadowedExpectations}>{(e) => <ExpectationCard e={e} closest={false} />}</For>
              </section>
            </Show>
          </Show>
        )}
      </Show>
    </Dialog>
  );
}
