// HTTP service chaos: the quick strip, the auto-halt breaker, the register form for a host profile, and the hosts with
// a profile now, each with its faults, a countdown to its removal, an edit that keeps the time left, and remove.
import { createEffect, createSignal, For, on, onCleanup, Show } from 'solid-js';
import { createStore, reconcile } from 'solid-js/store';
import { t } from '../../i18n/index.ts';
import {
  chaosProblems,
  type ChaosForm,
  countdown,
  emptyChaosForm,
  faultsOf,
  FIELDS,
  formOf,
  GROUPS,
  type HostProfile,
  type Quick,
  quickProfile,
  readQuick,
  registerBody,
} from '../../lib/chaos.ts';
import { call } from '../../shell/api.ts';
import { serverError } from './errors.ts';

export interface AutoHalt {
  enabled: boolean;
  threshold: number;
  windowMillis: number;
}

export function QuickStrip(props: { base: string; profiles: HostProfile[]; host: string; onChange: () => void; onError: (m: string) => void }) {
  const [draft, setDraft] = createStore<Quick>(readQuick(props.profiles, props.host));
  const [touched, setTouched] = createSignal(false);
  // the strip follows the server until it is edited here
  createEffect(
    on(
      () => props.profiles,
      (profiles) => {
        if (!touched()) setDraft(reconcile(readQuick(profiles, draft.host || props.host)));
      },
      { defer: true },
    ),
  );
  const apply = async (next: Quick) => {
    const profile = quickProfile(next);
    const body = next.on && Object.keys(profile).length > 0 ? { host: next.host.trim(), chaos: profile } : { host: next.host.trim(), remove: true };
    const answer = await call(props.base, 'serviceChaos', { method: 'PUT', body: JSON.stringify(body) });
    if (answer.status >= 300 && !(answer.status === 404 && 'remove' in body)) props.onError(serverError(answer));
    setTouched(false);
    props.onChange();
  };
  const change = (patch: Partial<Quick>) => {
    setTouched(true);
    setDraft(patch);
    if (draft.on && draft.host.trim() !== '') void apply({ ...draft });
  };
  return (
    <section class="chaos-card chaos-quick" aria-label={t('chaos.quick')}>
      <h2 class="section-title">{t('chaos.quick')}</h2>
      <div class="chaos-row">
        <label class="field-inline chaos-switch">
          <input
            type="checkbox"
            role="switch"
            checked={draft.on}
            disabled={draft.host.trim() === ''}
            onChange={(e) => {
              setTouched(true);
              setDraft('on', e.currentTarget.checked);
              void apply({ ...draft });
            }}
          />
          <span>{draft.on ? t('chaos.quick.on') : t('chaos.quick.off')}</span>
        </label>
        <label class="field">
          <span>{t('chaos.quick.host')}</span>
          <input value={draft.host} placeholder={t('chaos.hostPlaceholder')} disabled={draft.on} onInput={(e) => (setTouched(true), setDraft('host', e.currentTarget.value))} />
        </label>
        <label class="field-inline">
          <input type="checkbox" checked={draft.errors} onChange={(e) => change({ errors: e.currentTarget.checked })} />
          <span>{t('chaos.quick.errors')}</span>
        </label>
        <label class="field-inline">
          <input type="checkbox" checked={draft.resets} onChange={(e) => change({ resets: e.currentTarget.checked })} />
          <span>{t('chaos.quick.resets')}</span>
        </label>
        <label class="field-inline">
          <input type="checkbox" checked={draft.latency} onChange={(e) => change({ latency: e.currentTarget.checked })} />
          <span>{t('chaos.quick.latency')}</span>
        </label>
        <label class="field chaos-percent">
          <span>{t('chaos.quick.percent', { percent: draft.percent })}</span>
          <input type="range" min="1" max="100" value={draft.percent} onChange={(e) => change({ percent: Number(e.currentTarget.value) })} />
        </label>
      </div>
    </section>
  );
}

export function AutoHaltRow(props: { base: string; value: AutoHalt | undefined; onChange: () => void; onError: (m: string) => void }) {
  // shown from the page's own copy while a save is under way, so a reading taken before it lands cannot undo a click
  const [local, setLocal] = createSignal<AutoHalt | undefined>(props.value);
  let pending = 0;
  createEffect(
    on(
      () => props.value,
      (value) => {
        if (pending === 0 && value !== undefined) setLocal(value);
      },
    ),
  );
  const save = async (patch: Partial<AutoHalt>) => {
    const next = { ...local()!, ...patch };
    setLocal(next);
    pending++;
    const answer = await call(props.base, 'configuration', {
      method: 'PUT',
      body: JSON.stringify({ chaosAutoHaltEnabled: next.enabled, chaosAutoHaltErrorThreshold: next.threshold, chaosAutoHaltWindowMillis: next.windowMillis }),
    });
    pending--;
    if (answer.status !== 200) props.onError(serverError(answer));
    if (pending === 0) props.onChange();
  };
  return (
    <Show when={local()}>
      {(halt) => (
        <section class="chaos-card chaos-halt" aria-label={t('chaos.halt')}>
          <h2 class="section-title">{t('chaos.halt')}</h2>
          <p class="muted">{t('chaos.halt.hint')}</p>
          <div class="chaos-row">
            <label class="field-inline chaos-switch">
              <input type="checkbox" role="switch" checked={halt().enabled} onChange={(e) => void save({ enabled: e.currentTarget.checked })} />
              <span>{halt().enabled ? t('chaos.halt.armed') : t('chaos.halt.disarmed')}</span>
            </label>
            <label class="field">
              <span>{t('chaos.halt.threshold')}</span>
              <input type="number" min="1" max="100" value={halt().threshold} onChange={(e) => Number(e.currentTarget.value) > 0 && void save({ threshold: Number(e.currentTarget.value) })} />
            </label>
            <label class="field">
              <span>{t('chaos.halt.window')}</span>
              <input
                type="number"
                min="1"
                value={halt().windowMillis / 1000}
                onChange={(e) => Number(e.currentTarget.value) > 0 && void save({ windowMillis: Math.round(Number(e.currentTarget.value) * 1000) })}
              />
            </label>
          </div>
        </section>
      )}
    </Show>
  );
}

export function HttpChaos(props: {
  base: string;
  profiles: HostProfile[];
  fetchedAt: number;
  host: string;
  onChange: () => void;
  onError: (m: string) => void;
}) {
  const [form, setForm] = createStore<ChaosForm>(emptyChaosForm(props.host));
  const [editing, setEditing] = createSignal<string | undefined>();
  const [now, setNow] = createSignal(Date.now());
  const tick = window.setInterval(() => setNow(Date.now()), 1000);
  onCleanup(() => window.clearInterval(tick));
  const problems = () => chaosProblems(form);
  const fieldBad = (key: string) => problems().includes(key);

  const register = async () => {
    const answer = await call(props.base, 'serviceChaos', { method: 'PUT', body: JSON.stringify(registerBody(form)) });
    if (answer.status >= 300) {
      props.onError(serverError(answer));
      return;
    }
    setForm(reconcile(emptyChaosForm()));
    setEditing(undefined);
    props.onChange();
  };
  const remove = async (host: string) => {
    const answer = await call(props.base, 'serviceChaos', { method: 'PUT', body: JSON.stringify({ host, remove: true }) });
    if (answer.status >= 300) props.onError(serverError(answer));
    props.onChange();
  };
  const clear = async () => {
    await call(props.base, 'serviceChaos', { method: 'PUT', body: JSON.stringify({ clear: true }) });
    props.onChange();
  };
  const left = (p: HostProfile) => (p.ttlRemainingMillis === undefined ? undefined : p.ttlRemainingMillis - (now() - props.fetchedAt));

  return (
    <>
      <section class="chaos-card" aria-label={t('chaos.http.active')}>
        <div class="chaos-card-head">
          <h2 class="section-title">{t('chaos.http.active')}</h2>
          <span class="chip">{t('chaos.http.count', { count: props.profiles.length })}</span>
          <button type="button" class="button button-danger" disabled={props.profiles.length === 0} onClick={() => void clear()}>
            {t('chaos.clearAll')}
          </button>
        </div>
        <Show when={props.profiles.length > 0} fallback={<p class="muted">{t('chaos.http.none')}</p>}>
          <table class="table chaos-hosts">
            <thead>
              <tr>
                <th scope="col">{t('chaos.col.host')}</th>
                <th scope="col">{t('chaos.col.faults')}</th>
                <th scope="col">{t('chaos.col.ttl')}</th>
                <th scope="col">
                  <span class="visually-hidden">{t('chaos.col.actions')}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              <For each={props.profiles}>
                {(p) => (
                  <tr>
                    <td>
                      <code>{p.host}</code>
                    </td>
                    <td class="chaos-chips">
                      <For each={faultsOf(p.profile)}>{(fault) => <span class="chip">{t(`chaos.fault.${fault}`)}</span>}</For>
                    </td>
                    <td>{left(p) === undefined ? t('chaos.ttl.none') : countdown(left(p)!)}</td>
                    <td class="chaos-buttons">
                      <button
                        type="button"
                        class="button"
                        onClick={() => {
                          setForm(reconcile(formOf(p.host, p.profile, left(p))));
                          setEditing(p.host);
                        }}
                      >
                        {t('chaos.edit')}
                      </button>
                      <button type="button" class="button" onClick={() => void remove(p.host)}>
                        {t('chaos.remove')}
                      </button>
                    </td>
                  </tr>
                )}
              </For>
            </tbody>
          </table>
        </Show>
      </section>

      <form
        class="chaos-card chaos-form"
        aria-label={t('chaos.http.register')}
        onSubmit={(e) => {
          e.preventDefault();
          if (problems().length === 0) void register();
        }}
      >
        <h2 class="section-title">{editing() === undefined ? t('chaos.http.register') : t('chaos.http.editing', { host: editing()! })}</h2>
        <p class="muted">{t('chaos.http.hint')}</p>
        <div class="chaos-row">
          <label class="field field-grow">
            <span>{t('chaos.host')}</span>
            <input value={form.host} placeholder={t('chaos.hostPlaceholder')} aria-invalid={fieldBad('host')} disabled={editing() !== undefined} onInput={(e) => setForm('host', e.currentTarget.value)} />
          </label>
          <label class="field">
            <span>{t('chaos.ttl')}</span>
            <input type="number" min="1" value={form.ttlSeconds} placeholder={t('chaos.ttlPlaceholder')} aria-invalid={fieldBad('ttl')} onInput={(e) => setForm('ttlSeconds', e.currentTarget.value)} />
          </label>
        </div>
        <For each={GROUPS}>
          {(group) => (
            <fieldset class="chaos-group">
              <legend>{t(`chaos.group.${group}`)}</legend>
              <For each={FIELDS.filter((f) => f.group === group)}>
                {(field) => (
                  <Show
                    when={field.kind !== 'flag'}
                    fallback={
                      <label class="field-inline" title={t(`chaos.hint.${field.key}`)}>
                        <input type="checkbox" checked={form.values[field.key] === 'true'} onChange={(e) => setForm('values', field.key, e.currentTarget.checked ? 'true' : '')} />
                        <span>{t(`chaos.field.${field.key}`)}</span>
                      </label>
                    }
                  >
                    <label class="field" title={t(`chaos.hint.${field.key}`)}>
                      <span>{t(`chaos.field.${field.key}`)}</span>
                      <input
                        type={field.kind === 'text' ? 'text' : 'number'}
                        step={field.kind === 'fraction' ? '0.01' : field.kind === 'ms' ? 'any' : '1'}
                        value={form.values[field.key] ?? ''}
                        aria-invalid={fieldBad(field.key)}
                        onInput={(e) => setForm('values', field.key, e.currentTarget.value)}
                      />
                      <Show when={fieldBad(field.key)}>
                        <span class="field-error">{t(`chaos.problem.${field.kind}`)}</span>
                      </Show>
                    </label>
                  </Show>
                )}
              </For>
            </fieldset>
          )}
        </For>
        <Show when={fieldBad('empty')}>
          <p class="muted">{t('chaos.problem.empty')}</p>
        </Show>
        <div class="chaos-row">
          <button type="submit" class="button button-primary" disabled={problems().length > 0}>
            {editing() === undefined ? t('chaos.http.registerButton') : t('chaos.http.save')}
          </button>
          <Show when={editing() !== undefined}>
            <button
              type="button"
              class="button"
              onClick={() => {
                setEditing(undefined);
                setForm(reconcile(emptyChaosForm()));
              }}
            >
              {t('chaos.cancel')}
            </button>
          </Show>
        </div>
      </form>
    </>
  );
}
