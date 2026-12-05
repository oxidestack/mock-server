// A failed control-plane answer as one line for a banner: the server's `error` field when it sends one.
import { t } from '../../i18n/index.ts';
import { type Answer, json } from '../../shell/api.ts';

export function serverError(answer: Answer): string {
  if (answer.status === 0) return t('chaos.unreachable');
  const body = json<{ error?: unknown }>(answer);
  return typeof body?.error === 'string' ? body.error : answer.text.trim() || `HTTP ${answer.status}`;
}
