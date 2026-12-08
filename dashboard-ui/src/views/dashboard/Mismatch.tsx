// Why a request did not match: the server's `PUT /mockserver/debugMismatch` for one request, per expectation the
// fields that differ, the closest first.
import { createResource, For, Show } from 'solid-js';
import { t } from '../../i18n/index.ts';
import { Dialog } from '../../kit/Dialog.tsx';
import { type AnyOf, anyOfOf, fieldDiff, hint, type Marked, mockFor } from '../../lib/mismatch.ts';
import { call, json } from '../../shell/api.ts';
import { handToMocks } from '../../shell/handoff.ts';

interface Result {
  expectationId?: string;
  expectationMethod?: string;
  expectationPath?: string;
  matches?: boolean;
  matchedFieldCount?: number;
  totalFieldCount?: number;
  differences?: Record<string, string[]>;
  anyOf?: unknown;
}
interface Answer {
  totalExpectations?: number;
  evaluatedExpectations?: number;
  truncated?: boolean;
  maxExpectationsEvaluated?: number;
  closestMatch?: { expectationId?: string };
  results?: Result[];
}

function Marks(props: { value: Marked; kind: 'expected' | 'actual' }) {
  return (
    <code class={`diff-${props.kind}`}>
      {props.value.before}
      <mark>{props.value.changed}</mark>
      {props.value.after}
    </code>
  );
}

function Branches(props: { anyOf: AnyOf }) {
  return (
    <div class="any-of">
      <p>{t('live.mismatch.anyOf', { closest: props.anyOf.closestBranch + 1 })}</p>
      <ul>
        <For each={props.anyOf.branches}>
          {(b) => (
            <li classList={{ closest: b.branch === props.anyOf.closestBranch }}>
              {t('live.mismatch.branch', { n: b.branch + 1 })}:{' '}
              {b.matches ? t('live.mismatch.matches') : t('live.mismatch.branchDiffers', { count: b.differingFieldCount, fields: b.differingFields.join(', ') })}
              <Show when={b.branch === props.anyOf.closestBranch}>
                <span class="chip">{t('live.mismatch.closest')}</span>
              </Show>
            </li>
          )}
        </For>
      </ul>
    </div>
  );
}

export function MismatchDialog(props: { base: string; request: Record<string, unknown>; onClose: () => void }) {
  const [answer] = createResource(async () => {
    const reply = await call(props.base, 'debugMismatch', { method: 'PUT', body: JSON.stringify(props.request) });
    return reply.status === 200 ? (json<Answer>(reply) ?? {}) : { error: reply.status };
  });
  const results = () => {
    const value = answer();
    if (value === undefined || 'error' in value) return [];
    const closest = value.closestMatch?.expectationId;
    return [...(value.results ?? [])].sort((a, b) => Number(b.expectationId === closest) - Number(a.expectationId === closest));
  };
  return (
    <Dialog
      open
      size="wide"
      title={t('live.mismatch.title')}
      onClose={props.onClose}
      footer={
        <button
          type="button"
          class="button button-primary"
          onClick={() => {
            props.onClose();
            handToMocks({ expectation: mockFor(props.request), kind: 'draft' });
          }}
        >
          {t('live.mismatch.create')}
        </button>
      }
    >
      <p class="muted">
        <code>
          {String(props.request.method ?? '')} {String(props.request.path ?? '')}
        </code>
      </p>
      <Show when={answer()} fallback={<p class="muted">{t('shell.loading')}</p>}>
        {(value) => (
          <Show when={!('error' in value())} fallback={<p role="alert">{t('live.mismatch.failed', { status: (value() as { error: number }).error })}</p>}>
            <p>{t('live.mismatch.summary', { count: (value() as Answer).totalExpectations ?? 0 })}</p>
            <Show when={(value() as Answer).truncated}>
              <p class="muted">{t('live.mismatch.truncated', { max: (value() as Answer).maxExpectationsEvaluated ?? 0, total: (value() as Answer).totalExpectations ?? 0 })}</p>
            </Show>
            <For each={results()}>
              {(result) => (
                <article class="mismatch">
                  <h3>
                    <code>
                      {result.expectationMethod ?? ''} {result.expectationPath ?? ''}
                    </code>{' '}
                    <span class="muted">{(result.expectationId ?? '').slice(0, 8)}</span>
                    <Show when={result.expectationId === (value() as Answer).closestMatch?.expectationId}>
                      <span class="chip">{t('live.mismatch.closest')}</span>
                    </Show>
                  </h3>
                  <p>
                    {result.matches
                      ? t('live.mismatch.matches')
                      : t('live.mismatch.differs', {
                          count: Object.keys(result.differences ?? {}).length,
                          matched: result.matchedFieldCount ?? 0,
                          total: result.totalFieldCount ?? 0,
                        })}
                  </p>
                  <Show when={anyOfOf(result.anyOf)}>{(any) => <Branches anyOf={any()} />}</Show>
                  <dl class="differences">
                    <For each={Object.entries(result.differences ?? {})}>
                      {([field, lines]) => (
                        <>
                          <dt>
                            <code>{field}</code>
                          </dt>
                          <dd>
                            <Show when={fieldDiff(lines)} fallback={<pre>{lines.join('\n').trim()}</pre>}>
                              {(diff) => (
                                <div class="visual-diff">
                                  <span class="muted">{t('live.mismatch.expected')}</span> <Marks value={diff().expected} kind="expected" />
                                  <span class="muted">{t('live.mismatch.actual')}</span> <Marks value={diff().actual} kind="actual" />
                                  <details>
                                    <summary>{t('live.mismatch.raw')}</summary>
                                    <pre>{lines.join('\n').trim()}</pre>
                                  </details>
                                </div>
                              )}
                            </Show>
                            <Show when={hint(field, lines)}>{(text) => <p class="hint">{t('live.mismatch.hint', { hint: text() })}</p>}</Show>
                          </dd>
                        </>
                      )}
                    </For>
                  </dl>
                </article>
              )}
            </For>
          </Show>
        )}
      </Show>
    </Dialog>
  );
}
