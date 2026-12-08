// Copy text to the clipboard and say whether it worked.
import { t } from '../../i18n/index.ts';
import { toast } from '../../kit/toast.ts';

export function copy(text: string): void {
  void navigator.clipboard.writeText(text).then(
    () => toast(t('live.copied'), 'success'),
    () => toast(t('live.copyFailed'), 'error'),
  );
}

export function pretty(value: unknown): string {
  return typeof value === 'string' ? value : JSON.stringify(value, null, 2);
}
