// The shell's own controls in the bar: the operating mode, the HTTP/3 chip, the Clear menu, the server configuration
// dialog's button; and the analytics notice.
import { createSignal, For, lazy, onCleanup, onMount, Show } from 'solid-js';
import { t } from '../i18n/index.ts';
import { Confirm } from '../kit/Dialog.tsx';
import { Icon } from '../kit/Icon.tsx';
import { Menu } from '../kit/Menu.tsx';
import { toast } from '../kit/toast.ts';
import { analyticsTarget } from '../lib/analytics.ts';
import { KEYS, readFlag } from '../lib/storage.ts';
import { call, json, poll } from './api.ts';
import { allFollowing, anyLivePanel, toggleAll } from './follow.ts';
import { onViewChange, view } from './router.ts';
import { local, shellEvents } from './store.ts';

const DOCS = 'https://oxidestack.github.io/mock-server/';

/** Our docs page on what the dashboard sends; it has no translations yet, so the English page serves every language. */
const PRIVACY_URL = `${DOCS}guide/dashboard-privacy/`;

const MODES = ['SIMULATE', 'SPY', 'CAPTURE'] as const;
type Mode = (typeof MODES)[number];

/** SIMULATE, SPY or CAPTURE; hidden when the server has no `/mockserver/mode`. */
export function ModeSelect(props: { base: string }) {
  const [mode, setMode] = createSignal<Mode | undefined>();
  onMount(async () => {
    const answer = await call(props.base, 'mode');
    const value = json<{ mode?: string }>(answer)?.mode;
    if (answer.status === 200 && MODES.includes(value as Mode)) setMode(value as Mode);
  });
  const change = async (next: Mode) => {
    const before = mode();
    setMode(next);
    const answer = await call(props.base, `mode?mode=${next}`, { method: 'PUT' });
    if (answer.status === 200) toast(t('shell.mode.changed', { mode: next }), 'success');
    else {
      setMode(before);
      toast(t('shell.mode.failed', { mode: next }), 'error');
    }
  };
  return (
    <Show when={mode()}>
      {(current) => (
        <label class="mode" title={t(`shell.mode.${current()}`)}>
          <span class="visually-hidden">{t('shell.mode.label')}</span>
          <select aria-label={t('shell.mode.label')} value={current()} onChange={(event) => void change(event.currentTarget.value as Mode)}>
            <For each={MODES}>
              {(value) => (
                <option value={value} title={t(`shell.mode.${value}`)}>
                  {value}
                </option>
              )}
            </For>
          </select>
        </label>
      )}
    </Show>
  );
}

/** Shown only while the server reports HTTP/3 on: its UDP port and open QUIC connections, polled every 5 s. */
export function Http3Chip(props: { base: string }) {
  const [status, setStatus] = createSignal<{ port: number; activeConnections: number } | undefined>();
  const stop = poll(async () => {
    const value = json<{ enabled?: boolean; port?: number; activeConnections?: number }>(await call(props.base, 'http3status'));
    setStatus(value?.enabled === true ? { port: value.port ?? 0, activeConnections: value.activeConnections ?? 0 } : undefined);
  }, 5000);
  onCleanup(stop);
  return (
    <Show when={status()}>
      {(value) => (
        <span class="chip" title={t('shell.http3.tooltip', { port: value().port, count: value().activeConnections })}>
          {t('shell.http3.chip', { count: value().activeConnections })}
        </span>
      )}
    </Show>
  );
}

/** One control for every live panel on screen: pauses them all, or makes them all follow; hidden when there is none. */
export function FollowControl() {
  // Kept in the bar when no panel is live, only invisible: the bar keeps its width, so switching views never wraps it
  // onto a second row and moves the page under the pointer.
  return (
    <button
      type="button"
      class="icon-button follow-all"
      style={{ visibility: anyLivePanel() ? 'visible' : 'hidden' }}
      disabled={!anyLivePanel()}
      aria-pressed={allFollowing()}
      aria-label={allFollowing() ? t('shell.follow.following') : t('shell.follow.paused')}
      title={allFollowing() ? t('shell.follow.on') : t('shell.follow.off')}
      onClick={toggleAll}
    >
      <Icon name={allFollowing() ? 'play' : 'pause'} />
    </button>
  );
}

type Clearing = 'logs' | 'expectations' | 'reset';

/** Clear the logs (with the recorded traffic), the expectations, or reset the server; each asks first. */
export function ClearMenu(props: { base: string }) {
  const [asking, setAsking] = createSignal<Clearing | undefined>();
  const ask = () => setAsking('logs');
  shellEvents.addEventListener('clear-logs', ask);
  onCleanup(() => shellEvents.removeEventListener('clear-logs', ask));
  const run = async (what: Clearing) => {
    const path = what === 'reset' ? 'reset' : `clear?type=${what === 'logs' ? 'log' : 'expectations'}`;
    const answer = await call(props.base, path, { method: 'PUT' });
    if (answer.status >= 200 && answer.status < 300) toast(t(`shell.clear.${what}.done`), 'success');
    else toast(t('shell.clear.failed', { status: answer.status }), 'error');
  };
  return (
    <>
      <Menu class="icon-button" ariaLabel={t('shell.clear.label')} label={<Icon name="trash" />}>
        <For each={['logs', 'expectations', 'reset'] as const}>
          {(what) => (
            <button type="button" role="menuitem" class="menu-item" onClick={() => setAsking(what)}>
              <span class="menu-item-title">{t(`shell.clear.${what}.item`)}</span>
              <span class="menu-item-note">{t(`shell.clear.${what}.note`)}</span>
            </button>
          )}
        </For>
      </Menu>
      <Show when={asking()} keyed>
        {(what) => (
          <Confirm
            open
            title={t(`shell.clear.${what}.item`)}
            message={t(`shell.clear.${what}.confirm`)}
            confirm={t(`shell.clear.${what}.action`)}
            danger
            onConfirm={() => void run(what)}
            onClose={() => setAsking(undefined)}
          />
        )}
      </Show>
    </>
  );
}

const ConfigurationDialog = lazy(() => import('../tools/configuration/index.tsx'));

export function ConfigButton(props: { base: string }) {
  const [open, setOpen] = createSignal(false);
  return (
    <>
      <button
        type="button"
        class="icon-button"
        aria-label={t('shell.configuration.open')}
        title={t('shell.configuration.open')}
        onClick={() => setOpen(true)}
      >
        <Icon name="gear" />
      </button>
      <Show when={open()}>
        <ConfigurationDialog base={props.base} onClose={() => setOpen(false)} />
      </Show>
    </>
  );
}

/**
 * The analytics notice, shown only when the server turns analytics on with an endpoint and a key and nothing in the
 * browser says no; its sender is a chunk of its own, loaded only then.
 */
export function AnalyticsNotice(props: { base: string }) {
  const [shown, setShown] = createSignal(false);
  onMount(async () => {
    const config = json<Record<string, unknown>>(await call(props.base, 'configuration'));
    if (config === undefined) return;
    const target = analyticsTarget({
      enabled: config.dashboardAnalyticsEnabled,
      endpoint: config.dashboardAnalyticsEndpoint,
      key: config.dashboardAnalyticsKey,
      doNotTrack: navigator.doNotTrack,
      globalPrivacyControl: (navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl,
      optedOut: readFlag(local.getItem(KEYS.analyticsOptOut)),
      online: navigator.onLine,
      automated: navigator.webdriver,
    });
    if (target === undefined) return;
    setShown(!readFlag(local.getItem(KEYS.analyticsBannerDismissed)));
    const { send } = await import('../tools/analytics/sender.ts');
    send(target, 'view', { view: view() });
    const unsubscribe = onViewChange((next) => {
      if (!readFlag(local.getItem(KEYS.analyticsOptOut))) send(target, 'view', { view: next });
    });
    onCleanup(unsubscribe);
  });
  const dismiss = () => {
    local.setItem(KEYS.analyticsBannerDismissed, 'true');
    setShown(false);
  };
  return (
    <Show when={shown()}>
      <div class="banner" role="status">
        <p>
          {t('shell.analytics.body')}{' '}
          <a href={PRIVACY_URL} target="_blank" rel="noopener">
            {t('shell.analytics.learnMore')}
          </a>
        </p>
        <div class="banner-actions">
          <button type="button" class="button" onClick={dismiss}>
            {t('shell.analytics.ok')}
          </button>
          <button
            type="button"
            class="button"
            onClick={() => {
              local.setItem(KEYS.analyticsOptOut, 'true');
              dismiss();
            }}
          >
            {t('shell.analytics.optOut')}
          </button>
        </div>
      </div>
    </Show>
  );
}
