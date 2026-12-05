import { For } from 'solid-js';
import { t } from '../i18n/index.ts';
import { dismissToast, toasts } from '../kit/toast.ts';

export function Toasts() {
  return (
    <div class="toasts" role="status" aria-live="polite">
      <For each={toasts()}>
        {(item) => (
          <div class={`toast toast-${item.tone}`}>
            <span>{item.text}</span>
            <button type="button" class="link-button" onClick={() => dismissToast(item.id)}>
              {t('kit.dismiss')}
            </button>
          </div>
        )}
      </For>
    </div>
  );
}
