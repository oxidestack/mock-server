// Async: the loaded AsyncAPI spec and its channels, the broker connections, and the messages the subscribers recorded
// (checked against their channel's schema), read every 5 seconds while the view is shown. Loading a spec is in Import;
// verifying messages is in the AsyncAPI tool.
import { createMemo, createSignal, For, onCleanup, Show } from 'solid-js';
import { loadMessages, t } from '../../i18n/index.ts';
import { type AsyncStatus, filterMessages, readStatus, shorten, stateOf } from '../../lib/asyncapi.ts';
import type { Messages } from '../../lib/i18n/catalogue.ts';
import { hashFor, pageUrlWith } from '../../lib/views.ts';
import { call, json, poll } from '../../shell/api.ts';
import { useFeed } from '../../shell/feedContext.ts';
import './async.css';

await loadMessages(import.meta.glob<Messages>('./i18n/*.json', { import: 'default' }));

const POLL_MS = 5_000;

export default function Async() {
  const feed = useFeed();
  const [status, setStatus] = createSignal<AsyncStatus | undefined>();
  const [httpStatus, setHttpStatus] = createSignal(0);
  const [error, setError] = createSignal<string | undefined>();
  const [auto, setAuto] = createSignal(true);
  const [filter, setFilter] = createSignal('');

  const refresh = async () => {
    const answer = await call(feed.base, 'asyncapi');
    setHttpStatus(answer.status);
    if (answer.status === 501) {
      setError(undefined);
      setStatus(undefined);
      return;
    }
    const read = answer.status === 200 ? readStatus(json(answer)) : undefined;
    if (read === undefined) {
      setError(answer.status === 0 ? t('async.unreachable') : answer.text.trim() || `HTTP ${answer.status}`);
      return;
    }
    setError(undefined);
    setStatus(read);
  };
  let stop: (() => void) | undefined;
  const startPolling = () => {
    stop?.();
    stop = auto() ? poll(refresh, POLL_MS) : undefined;
    if (!auto()) void refresh();
  };
  startPolling();
  onCleanup(() => stop?.());

  const state = () => stateOf(httpStatus(), status());
  const shown = createMemo(() => filterMessages(status()?.recorded ?? [], filter()));
  const importHref = () => pageUrlWith(hashFor('composer', new URLSearchParams({ import: 'asyncapi' })), location);

  return (
    <section class="page async">
      <h1>{t('view.async.title')}</h1>
      <div class="async-head">
        <span class={`chip async-state async-${state()}`}>
          <span class="dot" />
          {t(`async.state.${state()}`)}
        </span>
        <Show when={status()?.loaded}>
          <span class="chip" title={t('async.specChip')}>
            {t('async.spec', { title: status()!.title, version: status()!.version })}
          </span>
        </Show>
        <button type="button" class="button" onClick={() => void refresh()}>
          {t('async.refresh')}
        </button>
        <label class="field-inline">
          <input
            type="checkbox"
            checked={auto()}
            onChange={(e) => {
              setAuto(e.currentTarget.checked);
              startPolling();
            }}
          />
          <span>{t('async.auto')}</span>
        </label>
      </div>
      <Show when={state() === 'unavailable'}>
        <div class="banner banner-warn" role="status">
          <p>{t('async.unavailable')}</p>
        </div>
      </Show>
      <Show when={error()}>
        {(message) => (
          <div class="banner banner-bad" role="alert">
            <p>{t('async.failed')}</p>
            <pre>{message()}</pre>
            <div class="banner-actions">
              <button type="button" class="button" onClick={() => void refresh()}>
                {t('async.retry')}
              </button>
            </div>
          </div>
        )}
      </Show>
      <Show when={status()?.lastPublishFailure}>
        {(failure) => (
          <div class="banner banner-warn" role="status">
            <p>{t('async.publishFailed')}</p>
            <pre>{failure()}</pre>
          </div>
        )}
      </Show>
      <Show when={status() !== undefined && !status()!.loaded}>
        <div class="panel-empty async-empty">
          <p>{t('async.empty')}</p>
          <a class="button" href={importHref()}>
            {t('async.load')}
          </a>
        </div>
      </Show>
      <Show when={status()?.loaded}>
        <h2 class="section-title">{t('async.channels', { count: status()!.channels.length })}</h2>
        <table class="table" aria-label={t('async.channelsTable')}>
          <thead>
            <tr>
              <th scope="col">{t('async.col.channel')}</th>
              <th scope="col">{t('async.col.schema')}</th>
              <th scope="col">{t('async.col.examples')}</th>
            </tr>
          </thead>
          <tbody>
            <For each={status()!.channels}>
              {(channel) => (
                <tr>
                  <td>
                    <code>{channel.name}</code>
                  </td>
                  <td>{channel.hasSchema ? t('async.yes') : t('async.no')}</td>
                  <td>{channel.examples}</td>
                </tr>
              )}
            </For>
          </tbody>
        </table>
        <div class="async-counts">
          <span>{t('async.publishers', { count: status()!.publishers })}</span>
          <span>{t('async.subscribers', { count: status()!.subscribers })}</span>
          <span>{t('async.recorded', { count: status()!.recorded.length })}</span>
        </div>
        <h2 class="section-title">{t('async.messages')}</h2>
        <label class="field async-filter">
          <span>{t('async.filter')}</span>
          <input type="search" spellcheck={false} value={filter()} placeholder={t('async.filterPlaceholder')} onInput={(e) => setFilter(e.currentTarget.value)} />
        </label>
        <Show
          when={shown().length > 0}
          fallback={<p class="muted">{status()!.recorded.length === 0 ? t('async.noMessages') : t('async.noMatch')}</p>}
        >
          <table class="table" aria-label={t('async.messagesTable')}>
            <thead>
              <tr>
                <th scope="col">{t('async.col.channel')}</th>
                <th scope="col">{t('async.col.key')}</th>
                <th scope="col">{t('async.col.payload')}</th>
                <th scope="col">{t('async.col.valid')}</th>
                <th scope="col">{t('async.col.time')}</th>
              </tr>
            </thead>
            <tbody>
              <For each={shown()}>
                {(message) => (
                  <tr>
                    <td>
                      <code>{message.channel}</code>
                    </td>
                    <td>{message.key === undefined ? '' : <code>{message.key}</code>}</td>
                    <td>
                      <code title={message.payload ?? ''}>{shorten(message.payload ?? '')}</code>
                    </td>
                    <td title={message.errors ?? ''}>{message.valid === undefined ? t('async.noSchema') : message.valid ? t('async.yes') : t('async.no')}</td>
                    <td>{message.timestamp}</td>
                  </tr>
                )}
              </For>
            </tbody>
          </table>
        </Show>
      </Show>
    </section>
  );
}
