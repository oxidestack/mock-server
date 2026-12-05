// The lint report: the server's advisory checks over its stored expectations (`PUT /mockserver/lint`): counts by
// severity, then each issue with its rule, the expectation it is about and the one it relates to. Lint never changes
// an expectation; an id opens it in Mocks.
import { createResource, For, Show } from 'solid-js';
import { loadMessages, t } from '../../i18n/index.ts';
import { Dialog } from '../../kit/Dialog.tsx';
import type { Messages } from '../../lib/i18n/catalogue.ts';
import { call, json } from '../../shell/api.ts';

await loadMessages(import.meta.glob<Messages>('./i18n/*.json', { import: 'default' }));

interface Issue {
  rule?: string;
  severity?: string;
  expectationId?: string;
  position?: number;
  summary?: string;
  message?: string;
  relatedExpectationId?: string;
  relatedSummary?: string;
}
interface Report {
  expectationsChecked?: number;
  errorCount?: number;
  warningCount?: number;
  infoCount?: number;
  issuesTruncated?: boolean;
  issues?: Issue[];
}

export default function LintDialog(props: { base: string; onClose: () => void; onEdit?: (id: string) => void }) {
  const [report, { refetch }] = createResource(async () => {
    const answer = await call(props.base, 'lint', { method: 'PUT' });
    return answer.status === 200 ? (json<Report>(answer) ?? {}) : { failed: answer.status };
  });
  const value = () => report() as Report & { failed?: number };
  const idButton = (id: string | undefined, summary: string | undefined) => (
    <Show when={id} fallback={summary}>
      {(shown) => (
        <Show when={props.onEdit} fallback={<code>{shown().slice(0, 8)}</code>}>
          <button type="button" class="link-button" title={t('lint.edit')} onClick={() => props.onEdit?.(shown())}>
            <code>{shown().slice(0, 8)}</code>
          </button>
        </Show>
      )}
    </Show>
  );
  return (
    <Dialog
      open
      size="wide"
      title={t('lint.title')}
      onClose={props.onClose}
      footer={
        <button type="button" class="button" onClick={() => void refetch()}>
          {t('lint.refresh')}
        </button>
      }
    >
      <Show when={report()} fallback={<p class="muted">{t('shell.loading')}</p>}>
        <Show when={value().failed === undefined} fallback={<p role="alert">{t('lint.failed', { status: value().failed ?? 0 })}</p>}>
          <p>
            {t('lint.summary', {
              checked: value().expectationsChecked ?? 0,
              errors: value().errorCount ?? 0,
              warnings: value().warningCount ?? 0,
              infos: value().infoCount ?? 0,
            })}
          </p>
          <Show when={value().issuesTruncated}>
            <p class="muted">{t('lint.truncated')}</p>
          </Show>
          <Show when={(value().issues ?? []).length > 0} fallback={<p>{t('lint.clean')}</p>}>
            <table class="table">
              <thead>
                <tr>
                  <th>{t('lint.severity')}</th>
                  <th>{t('lint.rule')}</th>
                  <th>{t('lint.expectation')}</th>
                  <th>{t('lint.message')}</th>
                  <th>{t('lint.related')}</th>
                </tr>
              </thead>
              <tbody>
                <For each={value().issues}>
                  {(issue) => (
                    <tr>
                      <td>
                        <span class={`chip severity-${(issue.severity ?? '').toLowerCase()}`}>{issue.severity}</span>
                      </td>
                      <td>
                        <code>{issue.rule}</code>
                      </td>
                      <td>
                        {idButton(issue.expectationId, issue.summary)} <span class="muted">{issue.summary}</span>
                      </td>
                      <td>{issue.message}</td>
                      <td>{idButton(issue.relatedExpectationId, issue.relatedSummary)}</td>
                    </tr>
                  )}
                </For>
              </tbody>
            </table>
          </Show>
        </Show>
      </Show>
    </Dialog>
  );
}
