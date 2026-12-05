// Cluster: what `GET /mockserver/cluster` reports, read every 5 seconds while shown (the reading can be paused):
// whether this server shares state with others, this node, the coordinator, the cluster's name from the
// configuration, and every member with its role.
import { createSignal, For, onCleanup, Show } from 'solid-js';
import { loadMessages, t } from '../../i18n/index.ts';
import { type Cluster as ClusterState, readCluster, sortMembers } from '../../lib/cluster.ts';
import type { Messages } from '../../lib/i18n/catalogue.ts';
import { call, json, poll } from '../../shell/api.ts';
import { useFeed } from '../../shell/feedContext.ts';
import './cluster.css';

await loadMessages(import.meta.glob<Messages>('./i18n/*.json', { import: 'default' }));

const POLL_MS = 5_000;

export default function Cluster() {
  const feed = useFeed();
  const [cluster, setCluster] = createSignal<ClusterState | undefined>();
  const [name, setName] = createSignal<string | undefined>();
  const [error, setError] = createSignal<string | undefined>();
  const [missing, setMissing] = createSignal(false);
  const [auto, setAuto] = createSignal(true);

  const refresh = async () => {
    const [answer, configuration] = await Promise.all([call(feed.base, 'cluster'), call(feed.base, 'configuration')]);
    setMissing(answer.status === 404 || answer.status === 501);
    if (missing()) return;
    const read = answer.status === 200 ? readCluster(json(answer)) : undefined;
    if (read === undefined) {
      setError(answer.status === 0 ? t('cluster.unreachable') : answer.text.trim() || `HTTP ${answer.status}`);
      return;
    }
    setError(undefined);
    setCluster(read);
    const settings = json<Record<string, unknown>>(configuration);
    setName(read.name ?? (typeof settings?.clusterName === 'string' ? settings.clusterName : undefined));
  };
  let stop: (() => void) | undefined;
  const startPolling = () => {
    stop?.();
    stop = auto() ? poll(refresh, POLL_MS) : undefined;
    if (!auto()) void refresh();
  };
  startPolling();
  onCleanup(() => stop?.());

  return (
    <section class="page cluster">
      <h1>{t('view.cluster.title')}</h1>
      <div class="cluster-head">
        <Show when={cluster()}>
          {(c) => (
            <>
              <span class={`chip cluster-mode ${c().clustered ? 'cluster-on' : ''}`}>
                <span class="dot" />
                {c().clustered ? t('cluster.clustered') : t('cluster.single')}
              </span>
              <span class="chip">{t('cluster.members', { count: c().memberCount })}</span>
            </>
          )}
        </Show>
        <button type="button" class="button" onClick={() => void refresh()}>
          {t('cluster.refresh')}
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
          <span>{t('cluster.auto')}</span>
        </label>
      </div>
      <Show when={missing()}>
        <div class="banner banner-warn" role="status">
          <p>{t('cluster.missing')}</p>
        </div>
      </Show>
      <Show when={error()}>
        {(message) => (
          <div class="banner banner-bad" role="alert">
            <p>{t('cluster.failed')}</p>
            <pre>{message()}</pre>
          </div>
        )}
      </Show>
      <Show when={!missing() && cluster()}>
        {(c) => (
          <>
            <Show when={!c().clustered}>
              <p class="muted">{t('cluster.singleHint', { setting: 'clusterEnabled=true' })}</p>
            </Show>
            <dl class="facts cluster-facts">
              <dt>{t('cluster.node')}</dt>
              <dd>
                <code>{c().nodeId}</code>
              </dd>
              <dt>{t('cluster.coordinator')}</dt>
              <dd>
                <code>{c().coordinator}</code>
                <Show when={c().coordinator === c().nodeId}>
                  <span class="muted"> {t('cluster.thisNode')}</span>
                </Show>
              </dd>
              <Show when={name()}>
                {(n) => (
                  <>
                    <dt>{t('cluster.name')}</dt>
                    <dd>{n()}</dd>
                  </>
                )}
              </Show>
            </dl>
            <table class="table cluster-members">
              <thead>
                <tr>
                  <th scope="col">{t('cluster.col.id')}</th>
                  <th scope="col">{t('cluster.col.role')}</th>
                  <th scope="col">{t('cluster.col.self')}</th>
                </tr>
              </thead>
              <tbody>
                <For each={sortMembers(c().members)}>
                  {(member) => (
                    <tr classList={{ 'cluster-self': member.self }}>
                      <td>
                        <code>{member.id}</code>
                      </td>
                      <td>{member.coordinator ? t('cluster.role.coordinator') : t('cluster.role.member')}</td>
                      <td>{member.self ? t('cluster.yes') : ''}</td>
                    </tr>
                  )}
                </For>
              </tbody>
            </table>
          </>
        )}
      </Show>
    </section>
  );
}
