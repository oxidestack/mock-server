// Explain unmatched: the latest requests no mock answered, newest first, each with the mocks that came closest, what
// differed, and a fix for the mock's request matcher that is shown as a patch and applied on request. The request
// that came last is the first to look at; a mock changed since the fix was written refuses it.
import { createSignal, For, onMount, Show } from 'solid-js';
import { loadMessages, t } from '../../i18n/index.ts';
import { Dialog } from '../../kit/Dialog.tsx';
import { toast } from '../../kit/toast.ts';
import type { Messages } from '../../lib/i18n/catalogue.ts';
import { isRecord } from '../../lib/storage.ts';
import { applyPatch, changes, type Closest, readUnmatched, type UnmatchedAnswer } from '../../lib/unmatched.ts';
import { call, json } from '../../shell/api.ts';
import type { ToolProps } from '../../shell/ToolsMenu.tsx';

await loadMessages(import.meta.glob<Messages>('./i18n/*.json', { import: 'default' }));

const LIMITS = [5, 10, 25, 50] as const;

export default function UnmatchedDialog(props: ToolProps) {
  const [limit, setLimit] = createSignal<number>(10);
  const [answer, setAnswer] = createSignal<UnmatchedAnswer | undefined>();
  const [error, setError] = createSignal<string | undefined>();
  const [busy, setBusy] = createSignal(false);
  const [applying, setApplying] = createSignal<string | undefined>();

  const refresh = async () => {
    setBusy(true);
    const reply = await call(props.base, 'explainUnmatched', { method: 'PUT', body: JSON.stringify({ limit: limit(), suggestFixes: true }) });
    setBusy(false);
    const read = reply.status === 200 ? readUnmatched(json(reply)) : undefined;
    if (read === undefined) setError(reply.status === 0 ? t('unmatched.unreachable') : t('unmatched.failed', { error: reply.text.trim() || `HTTP ${reply.status}` }));
    else setError(undefined);
    setAnswer(read);
  };
  onMount(() => void refresh());

  /** Applies the fix to the mock as the server holds it now. */
  const apply = async (closest: Closest) => {
    if (closest.fix === undefined) return;
    setApplying(closest.id);
    try {
      const list = json<unknown>(await call(props.base, 'retrieve?type=active_expectations&format=json', { method: 'PUT' }));
      const current = Array.isArray(list) ? list.find((e) => isRecord(e) && e.id === closest.id) : undefined;
      if (!isRecord(current)) {
        toast(t('unmatched.gone'), 'error');
        return;
      }
      const patched = applyPatch(current, closest.fix.patch);
      if (patched.value === undefined) {
        toast(t('unmatched.stale'), 'error');
        return;
      }
      const reply = await call(props.base, 'expectation', { method: 'PUT', body: JSON.stringify(patched.value) });
      if (reply.status >= 200 && reply.status < 300) {
        toast(t('unmatched.applied'), 'success');
        await refresh();
      } else toast(reply.status === 0 ? t('unmatched.unreachable') : reply.text.trim() || `HTTP ${reply.status}`, 'error');
    } finally {
      setApplying(undefined);
    }
  };

  return (
    <Dialog
      open
      size="wide"
      title={t('unmatched.title')}
      onClose={props.onClose}
      footer={
        <button type="button" class="button" disabled={busy()} onClick={() => void refresh()}>
          {t('unmatched.refresh')}
        </button>
      }
    >
      <div class="mock-form">
        <p class="muted">{t('unmatched.about')}</p>
        <label class="field">
          <span>{t('unmatched.limit')}</span>
          <select
            value={limit()}
            onChange={(e) => {
              setLimit(Number(e.currentTarget.value));
              void refresh();
            }}
          >
            <For each={LIMITS}>{(n) => <option value={n}>{n}</option>}</For>
          </select>
        </label>
        <Show when={error()}>
          {(e) => (
            <p class="field-error" role="alert">
              {e()}
            </p>
          )}
        </Show>
        <Show when={answer()}>
          {(a) => (
            <Show when={a().requests.length > 0} fallback={<p class="muted">{t('unmatched.none')}</p>}>
              <Show when={a().truncated}>
                <p class="muted">{t('unmatched.truncated')}</p>
              </Show>
              <For each={a().requests}>
                {(request) => (
                  <section class="mismatch" aria-label={`${request.method} ${request.path}`}>
                    <h3>
                      <code>
                        {request.method} {request.path}
                      </code>{' '}
                      <span class="muted">{request.timestamp}</span>
                    </h3>
                    <Show when={request.closest.length > 0} fallback={<p class="muted">{t('unmatched.noMocks')}</p>}>
                      <For each={request.closest.slice(0, 3)}>
                        {(c, index) => (
                          <article class="mismatch">
                            <h4>
                              <code>{c.label}</code> <span class="muted">{c.id.slice(0, 8)}</span>
                              <Show when={index() === 0}>
                                <span class="chip">{t('unmatched.closest')}</span>
                              </Show>
                              <span class="chip">{t('unmatched.differing', { count: c.differing })}</span>
                            </h4>
                            <dl class="differences">
                              <For each={c.differences}>
                                {([field, text]) => (
                                  <>
                                    <dt>
                                      <code>{field}</code>
                                    </dt>
                                    <dd>
                                      <pre>{text}</pre>
                                      <Show when={c.remediation[field]}>{(hint) => <p class="muted">{hint()}</p>}</Show>
                                    </dd>
                                  </>
                                )}
                              </For>
                            </dl>
                            <Show when={c.fix}>
                              {(fix) => (
                                <div class="unmatched-fix">
                                  <Show
                                    when={changes(fix().patch).length > 0}
                                    fallback={
                                      <p class="muted">
                                        {t('unmatched.noFix')}
                                        <For each={fix().unpatched}>{(u) => <span> {u.field}: {u.reason}</span>}</For>
                                      </p>
                                    }
                                  >
                                    <p>
                                      <strong>{t('unmatched.fix')}</strong>{' '}
                                      <span class="muted">{fix().matchesAfterPatch ? t('unmatched.fixMatches') : t('unmatched.fixPartial')}</span>
                                    </p>
                                    <pre class="part-json">{changes(fix().patch).map((o) => `${o.op} ${o.path}${o.value === undefined ? '' : ` ${JSON.stringify(o.value)}`}`).join('\n')}</pre>
                                    <Show when={fix().unpatched.length > 0}>
                                      <p class="muted">
                                        {t('unmatched.unpatched')}
                                        <For each={fix().unpatched}>{(u) => <span> {u.field}: {u.reason}</span>}</For>
                                      </p>
                                    </Show>
                                    <button type="button" class="button button-primary" disabled={applying() !== undefined} onClick={() => void apply(c)}>
                                      {t('unmatched.apply')}
                                    </button>
                                  </Show>
                                </div>
                              )}
                            </Show>
                          </article>
                        )}
                      </For>
                    </Show>
                  </section>
                )}
              </For>
            </Show>
          )}
        </Show>
      </div>
    </Dialog>
  );
}
