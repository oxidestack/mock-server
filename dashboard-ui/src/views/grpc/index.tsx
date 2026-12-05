// gRPC: the services the uploaded descriptors define, with their methods and kinds, and the health the server reports
// for each, read every 5 seconds while the view is shown. Read-only: descriptors are uploaded through Import, and
// health is overridden from Chaos.
import { createSignal, For, onCleanup, Show } from 'solid-js';
import { loadMessages, t } from '../../i18n/index.ts';
import type { Messages } from '../../lib/i18n/catalogue.ts';
import { type GrpcService, type HealthMap, healthOf, methodCount, readHealth, readServices, tone } from '../../lib/grpc.ts';
import { call, json, poll } from '../../shell/api.ts';
import { useFeed } from '../../shell/feedContext.ts';
import { hashFor, pageUrlWith } from '../../lib/views.ts';
import './grpc.css';

await loadMessages(import.meta.glob<Messages>('./i18n/*.json', { import: 'default' }));

const POLL_MS = 5_000;

function HealthChip(props: { health: string | undefined; label: string }) {
  return (
    <span class={`chip grpc-health grpc-${tone(props.health)}`} title={props.label}>
      <span class="dot" />
      {props.health === undefined ? t('grpc.health.none') : props.health}
    </span>
  );
}

export default function Grpc() {
  const feed = useFeed();
  const [services, setServices] = createSignal<GrpcService[] | undefined>();
  const [health, setHealth] = createSignal<HealthMap>(readHealth(undefined));
  const [error, setError] = createSignal<string | undefined>();
  const [auto, setAuto] = createSignal(true);

  const refresh = async () => {
    const [list, status] = await Promise.all([call(feed.base, 'grpc/services', { method: 'PUT' }), call(feed.base, 'grpc/health')]);
    const read = list.status === 200 ? readServices(json(list)) : undefined;
    if (read === undefined) {
      setError(list.status === 0 ? t('grpc.unreachable') : list.text.trim() || `HTTP ${list.status}`);
      return;
    }
    setError(undefined);
    setServices(read);
    if (status.status === 200) setHealth(readHealth(json(status)));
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
    <section class="page grpc">
      <h1>{t('view.grpc.title')}</h1>
      <div class="grpc-head">
        <Show when={services()}>
          {(list) => <span>{t('grpc.counts', { services: list().length, methods: methodCount(list()) })}</span>}
        </Show>
        <HealthChip health={health().overall} label={t('grpc.health.overall')} />
        <button type="button" class="button" onClick={() => void refresh()}>
          {t('grpc.refresh')}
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
          <span>{t('grpc.auto')}</span>
        </label>
      </div>
      <Show when={error()}>
        {(message) => (
          <div class="banner banner-bad" role="alert">
            <p>{t('grpc.failed')}</p>
            <pre>{message()}</pre>
          </div>
        )}
      </Show>
      <Show when={services()?.length === 0}>
        <div class="panel-empty grpc-empty">
          <p>{t('grpc.empty')}</p>
          <a class="button" href={pageUrlWith(hashFor('composer', new URLSearchParams({ import: 'grpc' })), location)}>
            {t('grpc.upload')}
          </a>
        </div>
      </Show>
      <For each={services()}>
        {(service) => (
          <article class="grpc-service" aria-label={service.name}>
            <header class="grpc-service-head">
              <h2 class="section-title">
                <code>{service.name}</code>
              </h2>
              <HealthChip health={healthOf(health(), service.name)} label={t('grpc.health.service')} />
              <span class="muted">{t('grpc.methodCount', { count: service.methods.length })}</span>
            </header>
            <table class="table">
              <thead>
                <tr>
                  <th scope="col">{t('grpc.col.method')}</th>
                  <th scope="col">{t('grpc.col.input')}</th>
                  <th scope="col">{t('grpc.col.output')}</th>
                  <th scope="col">{t('grpc.col.kind')}</th>
                </tr>
              </thead>
              <tbody>
                <For each={service.methods}>
                  {(method) => (
                    <tr>
                      <td>
                        <code>{method.name}</code>
                      </td>
                      <td>
                        <code>{method.inputType}</code>
                      </td>
                      <td>
                        <code>{method.outputType}</code>
                      </td>
                      <td>{t(`grpc.kind.${method.kind}`)}</td>
                    </tr>
                  )}
                </For>
              </tbody>
            </table>
          </article>
        )}
      </For>
    </section>
  );
}
