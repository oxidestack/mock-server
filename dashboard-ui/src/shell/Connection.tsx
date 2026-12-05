// The connection's chip in the bar, and the banners under it: the connection lost for 8 s or more (dismissible for
// the length of the outage, back after the next loss), and the server wanting credentials.
import { createEffect, createSignal, onCleanup, Show } from 'solid-js';
import { t } from '../i18n/index.ts';
import { describeTarget } from '../lib/target.ts';
import type { Feed } from './feeds.ts';
import { activeTarget } from './target.ts';

export const LOSS_BANNER_AFTER_MS = 8000;

export function ConnectionChip(props: { feed: Feed }) {
  return (
    <span
      class={`chip connection connection-${props.feed.state()}`}
      role="status"
      title={t('shell.connection.tooltip', { url: props.feed.base })}
    >
      <span class="dot" aria-hidden="true" />
      {t(`shell.connection.${props.feed.state()}`)}
    </span>
  );
}

export function ConnectionBanners(props: { feed: Feed }) {
  const [now, setNow] = createSignal(performance.now());
  const [dismissedAt, setDismissedAt] = createSignal<number | undefined>();
  const timer = setInterval(() => setNow(performance.now()), 1000);
  onCleanup(() => clearInterval(timer));
  // a reconnect re-arms the banner
  createEffect(() => {
    if (props.feed.downSince() === undefined) setDismissedAt(undefined);
  });
  const lost = () => {
    const since = props.feed.downSince();
    return (
      since !== undefined &&
      props.feed.state() !== 'auth-required' &&
      now() - since >= LOSS_BANNER_AFTER_MS &&
      dismissedAt() !== since
    );
  };
  const target = () => describeTarget(activeTarget());
  const mixed = () => location.protocol === 'https:' && !activeTarget().secure;
  const crossOrigin = () => new URL(props.feed.base).origin !== location.origin;
  return (
    <>
      <Show when={props.feed.state() === 'auth-required'}>
        <div class="banner banner-warn" role="alert">
          <strong>{t('shell.auth.title', { target: target() })}</strong>
          <p>{t('shell.auth.body')}</p>
        </div>
      </Show>
      <Show when={lost()}>
        <div class="banner banner-bad" role="alert">
          <strong>{t('shell.lost.title', { target: target() })}</strong>
          <p>{t('shell.lost.body')}</p>
          <Show when={mixed()}>
            <p>{t('shell.lost.mixed')}</p>
          </Show>
          <Show when={!mixed() && crossOrigin()}>
            <p>{t('shell.lost.cors', { origin: location.origin })}</p>
          </Show>
          <div class="banner-actions">
            <button type="button" class="button" onClick={() => props.feed.retry()}>
              {t('shell.lost.retry')}
            </button>
            <button type="button" class="link-button" onClick={() => setDismissedAt(props.feed.downSince())}>
              {t('shell.lost.dismiss')}
            </button>
          </div>
        </div>
      </Show>
    </>
  );
}
