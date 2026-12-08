// What every view on the live feed shows above its rows: the request filter's button (and the panel it opens), the
// frame-limit notice, a refused filter and the log-pressure banner. The live view, Traffic and Trace share it.
import { createSignal, type JSX, onCleanup, Show } from 'solid-js';
import { loadMessages, t } from '../../i18n/index.ts';
import type { Messages } from '../../lib/i18n/catalogue.ts';
import { useFeed } from '../../shell/feedContext.ts';
import { shellEvents } from '../../shell/store.ts';
import { FilterBar } from './FilterBar.tsx';
import { PressureBanner } from './Pressure.tsx';

await loadMessages(import.meta.glob<Messages>('./i18n/*.json', { import: 'default' }));

/** Whether the filter panel is open; the shortcut for it (Ctrl/Cmd+Shift+F) toggles it while the view is shown. */
export function createFilterPanel(): { open: () => boolean; toggle: () => void } {
  const [open, setOpen] = createSignal(false);
  const toggle = () => setOpen((on) => !on);
  shellEvents.addEventListener('toggle-filters', toggle);
  onCleanup(() => shellEvents.removeEventListener('toggle-filters', toggle));
  return { open, toggle };
}

/**
 * The button and the notices, in one row. `logs` says the view shows log messages, so a feed that left old ones out
 * of its last frame is worth a notice there; the rows' limit is told in every view.
 */
export function LiveNotices(props: { panel: { open: () => boolean; toggle: () => void }; logs?: boolean }): JSX.Element {
  const feed = useFeed();
  const data = feed.data;
  return (
    <div class="live-toolbar">
      <button type="button" class="button" aria-expanded={props.panel.open()} onClick={props.panel.toggle}>
        {t('live.filter.title')}
      </button>
      <Show when={data().frameLimitReached || (props.logs === true && data().logMessagesLimitReached)}>
        <p class="banner live-banner" role="status">
          {props.logs === true && data().logMessagesLimitReached ? t('live.limit.logs') : t('live.limit.rows')}
        </p>
      </Show>
      <Show when={data().error}>{(error) => <p class="banner banner-bad live-banner" role="alert">{t('live.filterRefused', { error: error() })}</p>}</Show>
      <PressureBanner base={feed.base} />
    </div>
  );
}

/** The filter panel when it is open. */
export function LiveFilter(props: { panel: { open: () => boolean }; showForwarded?: (() => boolean) | undefined; setShowForwarded?: ((on: boolean) => void) | undefined }): JSX.Element {
  return (
    <Show when={props.panel.open()}>
      <FilterBar showForwarded={props.showForwarded} setShowForwarded={props.setShowForwarded} />
    </Show>
  );
}
