// Chaos: faults for the services the server forwards to, read every 4 seconds while shown. HTTP host profiles with a
// quick strip and the auto-halt breaker come first, then gRPC chaos and health, TCP chaos and preemption (Tools.tsx), and staged
// experiments (Experiments.tsx). `#/chaos?host=<host>` fills the host, for a hand-off from a
// traffic row.
import { createSignal, onCleanup, Show } from 'solid-js';
import { loadMessages, t } from '../../i18n/index.ts';
import { GRPC_FIELDS, GRPC_GROUPS, type HostProfile, readServiceChaos, TCP_FIELDS, TCP_GROUPS, TCP_PRESETS } from '../../lib/chaos.ts';
import type { Messages } from '../../lib/i18n/catalogue.ts';
import { call, json, poll } from '../../shell/api.ts';
import { useFeed } from '../../shell/feedContext.ts';
import { query } from '../../shell/router.ts';
import './chaos.css';
import { serverError } from './errors.ts';
import { type AutoHalt, AutoHaltRow, HttpChaos, QuickStrip } from './Http.tsx';
import { Experiments } from './Experiments.tsx';
import { HealthTool, PreemptionTool, ProfileTool } from './Tools.tsx';

await loadMessages(import.meta.glob<Messages>('./i18n/*.json', { import: 'default' }));

const POLL_MS = 4_000;

export default function Chaos() {
  const feed = useFeed();
  const host = query().get('host') ?? '';
  const [profiles, setProfiles] = createSignal<HostProfile[] | undefined>();
  const [fetchedAt, setFetchedAt] = createSignal(Date.now());
  const [halt, setHalt] = createSignal<AutoHalt | undefined>();
  const [loadError, setLoadError] = createSignal<string | undefined>();
  const [actionError, setActionError] = createSignal<string | undefined>();

  const refresh = async () => {
    const [answer, configuration] = await Promise.all([call(feed.base, 'serviceChaos'), call(feed.base, 'configuration')]);
    const list = answer.status === 200 ? readServiceChaos(json(answer)) : undefined;
    if (list === undefined) {
      setLoadError(answer.status === 404 ? t('chaos.tooOld') : serverError(answer));
      return;
    }
    setLoadError(undefined);
    setProfiles(list);
    setFetchedAt(Date.now());
    const settings = json<Record<string, unknown>>(configuration);
    if (settings !== undefined && typeof settings.chaosAutoHaltEnabled === 'boolean') {
      setHalt({
        enabled: settings.chaosAutoHaltEnabled,
        threshold: Number(settings.chaosAutoHaltErrorThreshold ?? 50),
        windowMillis: Number(settings.chaosAutoHaltWindowMillis ?? 60_000),
      });
    }
  };
  const stop = poll(refresh, POLL_MS);
  onCleanup(stop);
  const changed = () => void refresh();

  return (
    <section class="page chaos">
      <h1>{t('view.chaos.title')}</h1>
      <div class="chaos-head">
        <button type="button" class="button" onClick={changed}>
          {t('chaos.refresh')}
        </button>
      </div>
      <Show when={loadError()}>
        {(message) => (
          <div class="banner banner-bad" role="alert">
            <p>{t('chaos.loadFailed')}</p>
            <pre>{message()}</pre>
          </div>
        )}
      </Show>
      <Show when={actionError()}>
        {(message) => (
          <div class="banner banner-bad" role="alert">
            <p>{message()}</p>
            <div class="banner-actions">
              <button type="button" class="button" onClick={() => setActionError(undefined)}>
                {t('chaos.dismiss')}
              </button>
            </div>
          </div>
        )}
      </Show>
      <Show when={profiles()}>
        {(list) => (
          <>
            <QuickStrip base={feed.base} profiles={list()} host={host} onChange={changed} onError={setActionError} />
            <AutoHaltRow base={feed.base} value={halt()} onChange={changed} onError={setActionError} />
            <HttpChaos base={feed.base} profiles={list()} fetchedAt={fetchedAt()} host={host} onChange={changed} onError={setActionError} />
            <ProfileTool
              base={feed.base}
              id="grpc"
              endpoint="grpcChaos"
              listKey="services"
              keyName="service"
              fields={GRPC_FIELDS}
              groups={GRPC_GROUPS}
              onError={setActionError}
            />
            <HealthTool base={feed.base} onError={setActionError} />
            <ProfileTool
              base={feed.base}
              id="tcp"
              endpoint="tcpChaos"
              listKey="hosts"
              keyName="host"
              fields={TCP_FIELDS}
              groups={TCP_GROUPS}
              presets={TCP_PRESETS}
              onError={setActionError}
            />
            <PreemptionTool base={feed.base} onError={setActionError} />
            <Experiments base={feed.base} host={host} onError={setActionError} />
          </>
        )}
      </Show>
    </section>
  );
}
