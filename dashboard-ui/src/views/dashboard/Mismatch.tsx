// Why a request did not match: the server's `PUT /mockserver/debugMismatch` for one request, per expectation the
// fields that differ, the closest first.
import { createResource, For, Show } from 'solid-js';
import { t } from '../../i18n/index.ts';
import { Dialog } from '../../kit/Dialog.tsx';
import { call, json } from '../../shell/api.ts';

interface Result {
  expectationId?: string;
  expectationMethod?: string;
  expectationPath?: string;
  matches?: boolean;
  matchedFieldCount?: number;
  totalFieldCount?: number;
  differences?: Record<string, string[]>;
}
interface Answer {
  totalExpectations?: number;
  evaluatedExpectations?: number;
  closestMatch?: { expectationId?: string };
  results?: Result[];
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
    <Dialog open size="wide" title={t('live.mismatch.title')} onClose={props.onClose}>
      <p class="muted">
        <code>
          {String(props.request.method ?? '')} {String(props.request.path ?? '')}
        </code>
      </p>
      <Show when={answer()} fallback={<p class="muted">{t('shell.loading')}</p>}>
        {(value) => (
          <Show when={!('error' in value())} fallback={<p role="alert">{t('live.mismatch.failed', { status: (value() as { error: number }).error })}</p>}>
            <p>{t('live.mismatch.summary', { count: (value() as Answer).totalExpectations ?? 0 })}</p>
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
                  <dl class="differences">
                    <For each={Object.entries(result.differences ?? {})}>
                      {([field, lines]) => (
                        <>
                          <dt>
                            <code>{field}</code>
                          </dt>
                          <dd>
                            <pre>{lines.join('\n').trim()}</pre>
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
