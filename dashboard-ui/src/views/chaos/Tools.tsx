// The Chaos view's other tools, each a card that reads its endpoint every 4 seconds (health every 10) only while open:
// TCP chaos per host with network presets, gRPC chaos per service, gRPC health overrides, and the preemption
// simulation.
import { createSignal, For, type JSX, onCleanup, Show } from 'solid-js';
import { createStore, reconcile } from 'solid-js/store';
import { t } from '../../i18n/index.ts';
import {
  chaosProblems,
  type ChaosForm,
  countdown,
  summarize,
  emptyChaosForm,
  type Field,
  formOf,
  GRPC_STATUSES,
  type HostProfile,
  readServiceChaos,
  registerBody,
} from '../../lib/chaos.ts';
import { call, json, poll } from '../../shell/api.ts';
import { serverError } from './errors.ts';

/** A card that runs `refresh` every `ms` while it is open. */
function Card(props: { id: string; title: string; refresh: () => Promise<void>; ms?: number; children: JSX.Element }) {
  let stop: (() => void) | undefined;
  onCleanup(() => stop?.());
  return (
    <details
      class="chaos-card chaos-tool"
      aria-label={props.title}
      onToggle={(e) => {
        stop?.();
        stop = e.currentTarget.open ? poll(props.refresh, props.ms ?? 4_000) : undefined;
      }}
    >
      <summary class="section-title">{props.title}</summary>
      {props.children}
    </details>
  );
}

/** Profiles keyed by host or service, with a form for every field and a list with countdowns. */
export function ProfileTool(props: {
  base: string;
  id: 'tcp' | 'grpc';
  endpoint: string;
  listKey: string;
  keyName: string;
  fields: readonly Field[];
  groups: readonly string[];
  presets?: Readonly<Record<string, Readonly<Record<string, string>>>>;
  onError: (m: string) => void;
}) {
  const [profiles, setProfiles] = createSignal<HostProfile[]>([]);
  const [fetchedAt, setFetchedAt] = createSignal(Date.now());
  const [now, setNow] = createSignal(Date.now());
  const [form, setForm] = createStore<ChaosForm>(emptyChaosForm('', props.fields));
  const tick = window.setInterval(() => setNow(Date.now()), 1000);
  onCleanup(() => window.clearInterval(tick));
  const emptyKeyAllowed = props.id === 'grpc';
  const problems = () => chaosProblems(form, props.fields, emptyKeyAllowed);
  const p = (key: string) => `chaos.${props.id}.${key}`;

  const refresh = async () => {
    const answer = await call(props.base, props.endpoint);
    const list = answer.status === 200 ? readServiceChaos(json(answer), props.listKey) : undefined;
    if (list !== undefined) {
      setProfiles(list);
      setFetchedAt(Date.now());
    }
  };
  const send = async (body: object) => {
    const answer = await call(props.base, props.endpoint, { method: 'PUT', body: JSON.stringify(body) });
    if (answer.status >= 300) props.onError(serverError(answer));
    await refresh();
    return answer.status < 300;
  };
  const left = (profile: HostProfile) =>
    profile.ttlRemainingMillis === undefined ? undefined : profile.ttlRemainingMillis - (now() - fetchedAt());

  return (
    <Card id={props.id} title={t(p('title'))} refresh={refresh}>
      <p class="muted">{t(p('hint'))}</p>
      <Show when={props.presets}>
        {(presets) => (
          <div class="chaos-presets" role="group" aria-label={t('chaos.tcp.presets')}>
            <span class="muted">{t('chaos.tcp.presets')}</span>
            <For each={Object.entries(presets())}>
              {([name, values]) => (
                <button
                  type="button"
                  class="button"
                  title={Object.entries(values).map(([k, v]) => `${k}=${v}`).join(', ')}
                  onClick={() => setForm('values', reconcile({ ...emptyChaosForm('', props.fields).values, ...values }))}
                >
                  {t(`chaos.tcp.preset.${name}`)}
                </button>
              )}
            </For>
          </div>
        )}
      </Show>
      <form
        class="chaos-form"
        onSubmit={async (e) => {
          e.preventDefault();
          if (problems().length > 0) return;
          if (await send(registerBody(form, props.fields, props.keyName))) setForm(reconcile(emptyChaosForm('', props.fields)));
        }}
      >
        <div class="chaos-row">
          <label class="field field-grow">
            <span>{t(p('key'))}</span>
            <input value={form.host} placeholder={t(p('keyPlaceholder'))} aria-invalid={problems().includes('host')} onInput={(e) => setForm('host', e.currentTarget.value)} />
          </label>
          <label class="field">
            <span>{t('chaos.ttl')}</span>
            <input type="number" min="1" value={form.ttlSeconds} placeholder={t('chaos.ttlPlaceholder')} onInput={(e) => setForm('ttlSeconds', e.currentTarget.value)} />
          </label>
        </div>
        <For each={props.groups}>
          {(group) => (
            <fieldset class="chaos-group">
              <legend>{t(`chaos.${props.id}.group.${group}`)}</legend>
              <For each={props.fields.filter((f) => f.group === group)}>
                {(field) => {
                  const label = t(`chaos.${props.id}.field.${field.key}`);
                  const bad = () => problems().includes(field.key);
                  if (field.kind === 'flag')
                    return (
                      <label class="field-inline">
                        <input type="checkbox" checked={form.values[field.key] === 'true'} onChange={(e) => setForm('values', field.key, e.currentTarget.checked ? 'true' : '')} />
                        <span>{label}</span>
                      </label>
                    );
                  if (field.kind === 'grpcStatus')
                    return (
                      <label class="field">
                        <span>{label}</span>
                        <select value={form.values[field.key] ?? ''} onChange={(e) => setForm('values', field.key, e.currentTarget.value)}>
                          <option value="">{t('chaos.none')}</option>
                          <For each={GRPC_STATUSES}>{(status) => <option value={status}>{status}</option>}</For>
                        </select>
                      </label>
                    );
                  if (field.kind === 'trailers')
                    return (
                      <label class="field field-grow">
                        <span>{label}</span>
                        <textarea rows="2" value={form.values[field.key] ?? ''} placeholder={t('chaos.grpc.trailersPlaceholder')} aria-invalid={bad()} onInput={(e) => setForm('values', field.key, e.currentTarget.value)} />
                      </label>
                    );
                  return (
                    <label class="field">
                      <span>{label}</span>
                      <input
                        type={field.kind === 'text' ? 'text' : 'number'}
                        step={field.kind === 'fraction' ? '0.01' : 'any'}
                        value={form.values[field.key] ?? ''}
                        aria-invalid={bad()}
                        onInput={(e) => setForm('values', field.key, e.currentTarget.value)}
                      />
                      <Show when={bad()}>
                        <span class="field-error">{t(`chaos.problem.${field.kind}`)}</span>
                      </Show>
                    </label>
                  );
                }}
              </For>
            </fieldset>
          )}
        </For>
        <button type="submit" class="button button-primary" disabled={problems().length > 0}>
          {t(p('register'))}
        </button>
      </form>
      <div class="chaos-card-head">
        <h3 class="section-title">{t(p('active'))}</h3>
        <button type="button" class="button button-danger" disabled={profiles().length === 0} onClick={() => void send({ clear: true })}>
          {t('chaos.clearAll')}
        </button>
      </div>
      <Show when={profiles().length > 0} fallback={<p class="muted">{t(p('none'))}</p>}>
        <table class="table">
          <tbody>
            <For each={profiles()}>
              {(profile) => (
                <tr>
                  <th scope="row">
                    <code>{profile.host === '' ? t('chaos.grpc.everyService') : profile.host}</code>
                  </th>
                  <td class="chaos-chips">
                    <For each={summarize(profile.profile)}>{(item) => <code class="chip">{item}</code>}</For>
                  </td>
                  <td>{left(profile) === undefined ? t('chaos.ttl.none') : countdown(left(profile)!)}</td>
                  <td class="chaos-buttons">
                    <button type="button" class="button" onClick={() => setForm(reconcile(formOf(profile.host, profile.profile, left(profile), props.fields)))}>
                      {t('chaos.edit')}
                    </button>
                    <button type="button" class="button" onClick={() => void send({ [props.keyName]: profile.host, remove: true })}>
                      {t('chaos.remove')}
                    </button>
                  </td>
                </tr>
              )}
            </For>
          </tbody>
        </table>
      </Show>
    </Card>
  );
}

const HEALTH = ['SERVING', 'NOT_SERVING', 'SERVICE_UNKNOWN', 'UNKNOWN'] as const;

/** gRPC health: the status the health service answers per service, set or reset. */
export function HealthTool(props: { base: string; onError: (m: string) => void }) {
  const [statuses, setStatuses] = createSignal<[string, string][]>([]);
  const [service, setService] = createSignal('');
  const [status, setStatus] = createSignal<string>('NOT_SERVING');
  const refresh = async () => {
    const answer = await call(props.base, 'grpc/health');
    const body = json<Record<string, unknown>>(answer);
    if (answer.status === 200 && body !== undefined) setStatuses(Object.entries(body).map(([k, v]) => [k, String(v)]));
  };
  const send = async (body: object) => {
    const answer = await call(props.base, 'grpc/health', { method: 'PUT', body: JSON.stringify(body) });
    if (answer.status >= 300) props.onError(serverError(answer));
    await refresh();
  };
  return (
    <Card id="health" title={t('chaos.health.title')} refresh={refresh} ms={10_000}>
      <p class="muted">{t('chaos.health.hint')}</p>
      <form
        class="chaos-row"
        onSubmit={(e) => {
          e.preventDefault();
          void send({ service: service().trim(), status: status() });
        }}
      >
        <label class="field field-grow">
          <span>{t('chaos.health.service')}</span>
          <input value={service()} placeholder={t('chaos.health.servicePlaceholder')} onInput={(e) => setService(e.currentTarget.value)} />
        </label>
        <label class="field">
          <span>{t('chaos.health.status')}</span>
          <select value={status()} onChange={(e) => setStatus(e.currentTarget.value)}>
            <For each={HEALTH}>{(s) => <option value={s}>{s}</option>}</For>
          </select>
        </label>
        <button type="submit" class="button button-primary">
          {t('chaos.health.set')}
        </button>
      </form>
      <table class="table">
        <tbody>
          <For each={statuses()}>
            {([name, value]) => (
              <tr>
                <th scope="row">
                  <code>{name === '_default' ? t('chaos.health.default') : name}</code>
                </th>
                <td>{value}</td>
                <td>
                  <Show when={name !== '_default'}>
                    <button type="button" class="button" onClick={() => void send({ service: name, remove: true })}>
                      {t('chaos.health.reset')}
                    </button>
                  </Show>
                </td>
              </tr>
            )}
          </For>
        </tbody>
      </table>
    </Card>
  );
}

interface Preemption {
  state: string;
  mode: string | undefined;
  inFlight: number | undefined;
  drainRemainingMillis: number | undefined;
}

/** Preemption: the server drains as a node being shut down does, until it is cleared or its time runs out. */
export function PreemptionTool(props: { base: string; onError: (m: string) => void }) {
  const [state, setState] = createSignal<Preemption | undefined>();
  const [mode, setMode] = createSignal('both');
  const [drain, setDrain] = createSignal('30');
  const [ttl, setTtl] = createSignal('');
  const refresh = async () => {
    const answer = await call(props.base, 'preemption');
    const body = json<Record<string, unknown>>(answer);
    if (answer.status !== 200 || body === undefined) return;
    setState({
      state: String(body.state ?? 'inactive'),
      mode: typeof body.mode === 'string' ? body.mode : undefined,
      inFlight: typeof body.inFlight === 'number' ? body.inFlight : undefined,
      drainRemainingMillis: typeof body.drainRemainingMillis === 'number' ? body.drainRemainingMillis : undefined,
    });
  };
  const start = async () => {
    const body = {
      mode: mode(),
      ...(drain().trim() === '' ? {} : { drainMillis: Math.round(Number(drain()) * 1000) }),
      ...(ttl().trim() === '' ? {} : { ttlMillis: Math.round(Number(ttl()) * 1000) }),
    };
    const answer = await call(props.base, 'preemption', { method: 'PUT', body: JSON.stringify(body) });
    if (answer.status >= 300) props.onError(serverError(answer));
    await refresh();
  };
  const clear = async () => {
    await call(props.base, 'preemption', { method: 'DELETE' });
    await refresh();
  };
  const valid = () => (drain().trim() === '' || Number(drain()) >= 0) && (ttl().trim() === '' || Number(ttl()) > 0);
  return (
    <Card id="preemption" title={t('chaos.preemption.title')} refresh={refresh}>
      <p class="muted">{t('chaos.preemption.hint')}</p>
      <Show when={state()}>
        {(s) => (
          <dl class="facts chaos-preemption">
            <dt>{t('chaos.preemption.state')}</dt>
            <dd class={`chaos-state-${s().state}`}>{t(`chaos.preemption.state.${['inactive', 'draining', 'drained'].includes(s().state) ? s().state : 'other'}`)}</dd>
            <Show when={s().mode}>
              {(m) => (
                <>
                  <dt>{t('chaos.preemption.mode')}</dt>
                  <dd>{t(`chaos.preemption.mode.${m()}`)}</dd>
                </>
              )}
            </Show>
            <Show when={s().inFlight !== undefined}>
              <dt>{t('chaos.preemption.inFlight')}</dt>
              <dd>{s().inFlight}</dd>
            </Show>
            <Show when={s().state !== 'inactive' && s().drainRemainingMillis !== undefined}>
              <dt>{t('chaos.preemption.drainLeft')}</dt>
              <dd>{countdown(s().drainRemainingMillis!)}</dd>
            </Show>
          </dl>
        )}
      </Show>
      <form
        class="chaos-row"
        onSubmit={(e) => {
          e.preventDefault();
          if (valid()) void start();
        }}
      >
        <label class="field">
          <span>{t('chaos.preemption.mode')}</span>
          <select value={mode()} onChange={(e) => setMode(e.currentTarget.value)}>
            <For each={['both', 'reject503', 'goaway']}>{(m) => <option value={m}>{t(`chaos.preemption.mode.${m}`)}</option>}</For>
          </select>
        </label>
        <label class="field">
          <span>{t('chaos.preemption.drain')}</span>
          <input type="number" min="0" value={drain()} onInput={(e) => setDrain(e.currentTarget.value)} />
        </label>
        <label class="field">
          <span>{t('chaos.ttl')}</span>
          <input type="number" min="1" value={ttl()} placeholder={t('chaos.ttlPlaceholder')} onInput={(e) => setTtl(e.currentTarget.value)} />
        </label>
        <button type="submit" class="button button-primary" disabled={!valid()}>
          {t('chaos.preemption.start')}
        </button>
        <button type="button" class="button" disabled={state()?.state === 'inactive'} onClick={() => void clear()}>
          {t('chaos.preemption.clear')}
        </button>
      </form>
    </Card>
  );
}
