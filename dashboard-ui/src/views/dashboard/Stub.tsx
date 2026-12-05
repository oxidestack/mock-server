// A stub for a request nothing matched: the server suggests expectations (`PUT /mockserver/generateExpectation` in
// preview), with how confident it is; the person registers one as it is (`PUT /mockserver/expectation`, its lint
// warnings counted) or refines it in Mocks.
import { createResource, createSignal, For, lazy, Show } from 'solid-js';
import { t } from '../../i18n/index.ts';
import { Dialog } from '../../kit/Dialog.tsx';
import { toast } from '../../kit/toast.ts';
import { call, json } from '../../shell/api.ts';
import { handToMocks } from '../../shell/handoff.ts';

const LintDialog = lazy(() => import('../../tools/lint/index.tsx'));

interface Suggested {
  suggestions?: Record<string, unknown>[];
  confidence?: number;
  explanation?: string;
}

/** A suggestion without the id and defaults the server filled in: registering it makes a new expectation. */
function fresh(expectation: Record<string, unknown>): Record<string, unknown> {
  const { id: _id, ...rest } = expectation;
  return rest;
}

export function StubDialog(props: { base: string; request: Record<string, unknown>; onClose: () => void }) {
  const [answer] = createResource(async () => {
    const reply = await call(props.base, 'generateExpectation', { method: 'PUT', body: JSON.stringify({ request: props.request, preview: true }) });
    return reply.status === 200 ? (json<Suggested>(reply) ?? {}) : { failed: reply.status, text: reply.text };
  });
  const [registered, setRegistered] = createSignal<number | undefined>();
  const [lint, setLint] = createSignal(false);
  const value = () => answer() as Suggested & { failed?: number; text?: string };
  const register = async (expectation: Record<string, unknown>) => {
    const reply = await call(props.base, 'expectation', { method: 'PUT', body: JSON.stringify(fresh(expectation)) });
    if (reply.status !== 201) {
      toast(t('live.stub.registerFailed', { status: reply.status }), 'error');
      return;
    }
    const warnings = Number(reply.headers.get('x-mockserver-lint-warnings') ?? 0);
    setRegistered(warnings);
    toast(t('live.stub.registered'), 'success');
  };
  return (
    <Dialog open size="wide" title={t('live.stub.title')} onClose={props.onClose}>
      <p class="muted">
        <code>
          {String(props.request.method ?? '')} {String(props.request.path ?? '')}
        </code>
      </p>
      <Show when={answer()} fallback={<p class="muted">{t('shell.loading')}</p>}>
        <Show when={value().failed === undefined} fallback={<p role="alert">{t('live.stub.failed', { status: value().failed ?? 0 })}</p>}>
          <p>{t('live.stub.confidence', { percent: Math.round((value().confidence ?? 0) * 100) })}</p>
          <Show when={value().explanation}>
            <p class="muted">{value().explanation}</p>
          </Show>
          <Show when={registered() !== undefined}>
            <p class="banner" role="status">
              {t('live.stub.done')}{' '}
              <Show when={registered()! > 0}>
                <button type="button" class="chip chip-button severity-warning" onClick={() => setLint(true)}>
                  {t('live.lintWarnings', { count: registered()! })}
                </button>
              </Show>
            </p>
          </Show>
          <For each={value().suggestions ?? []}>
            {(suggestion, index) => (
              <article class="mismatch">
                <h3>{t('live.stub.suggestion', { n: index() + 1 })}</h3>
                <pre class="part-json">{JSON.stringify(fresh(suggestion), null, 2)}</pre>
                <div class="detail-actions">
                  <button type="button" class="button button-primary" onClick={() => void register(suggestion)}>
                    {t('live.stub.register')}
                  </button>
                  <button
                    type="button"
                    class="button"
                    onClick={() => {
                      props.onClose();
                      handToMocks({ expectation: fresh(suggestion), kind: 'draft' });
                    }}
                  >
                    {t('live.refine')}
                  </button>
                </div>
              </article>
            )}
          </For>
        </Show>
      </Show>
      <Show when={lint()}>
        <LintDialog base={props.base} onClose={() => setLint(false)} />
      </Show>
    </Dialog>
  );
}
