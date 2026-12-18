// The workspace tab row (shown once there are two workspaces or one has a server of its own) and the target dialog.
import { createMemo, createSignal, For, Show } from 'solid-js';
import { t } from '../i18n/index.ts';
import { Dialog } from '../kit/Dialog.tsx';
import { Icon } from '../kit/Icon.tsx';
import { pausedAt } from '../views/breakpoints/session.ts';
import {
  baseUrl,
  blockedBeforeSending,
  describeTarget,
  type ProbeOutcome,
  readBasePath,
  readPort,
  readProbeAnswer,
  type Target,
  validHost,
} from '../lib/target.ts';
import { NAME_LIMIT, type Workspace } from '../lib/workspaces.ts';
import { navigate } from './router.ts';
import { activeBase, fromUrl } from './target.ts';
import { close, displayName, newWorkspace, rename, setTarget, switchTo, tabsShown, workspaces } from './workspaces.ts';

const PROBE_TIMEOUT_MS = 5000;

/** `PUT /mockserver/status` on `target`, with a 5 s timeout, and what its answer says. */
export async function probe(target: Target): Promise<ProbeOutcome> {
  const blocked = blockedBeforeSending(target, location.protocol);
  if (blocked !== undefined) return blocked;
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), PROBE_TIMEOUT_MS);
  try {
    const response = await fetch(`${baseUrl(target)}mockserver/status`, { method: 'PUT', signal: abort.signal });
    return readProbeAnswer(response.status, await response.text());
  } catch {
    return { ok: false, reason: abort.signal.aborted ? 'timeout' : 'unreachable' };
  } finally {
    clearTimeout(timer);
  }
}

function Tab(props: { workspace: Workspace; onTarget: (workspace: Workspace) => void }) {
  const [editing, setEditing] = createSignal(false);
  const isActive = () => workspaces().activeId === props.workspace.id;
  const base = () => baseUrl(props.workspace.target ?? fromUrl.target);
  // held items matter on a tab out of sight whose server is not the one on screen; the tab of the server shown has the view
  const paused = () => (!isActive() && base() !== activeBase() ? pausedAt(base()) : 0);
  const showTargets = () => workspaces().list.some((w) => w.target !== undefined);
  return (
    <div class="workspace-tab" classList={{ active: isActive() }} role="presentation">
      <Show
        when={editing()}
        fallback={
          <button
            type="button"
            role="tab"
            class="workspace-name"
            aria-selected={isActive()}
            title={t('shell.workspace.renameHint')}
            onClick={() => switchTo(props.workspace.id)}
            onDblClick={() => setEditing(true)}
          >
            {displayName(props.workspace)}
            <Show when={showTargets()}>
              <span class="workspace-target">{describeTarget(props.workspace.target ?? fromUrl.target)}</span>
            </Show>
          </button>
        }
      >
        <input
          class="workspace-rename"
          aria-label={t('shell.workspace.rename')}
          maxLength={NAME_LIMIT}
          value={displayName(props.workspace)}
          ref={(input) => queueMicrotask(() => input.select())}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              rename(props.workspace.id, event.currentTarget.value);
              setEditing(false);
            } else if (event.key === 'Escape') {
              event.stopPropagation();
              setEditing(false);
            }
          }}
          onBlur={() => setEditing(false)}
        />
      </Show>
      <Show when={paused() > 0}>
        <button
          type="button"
          class="workspace-paused"
          aria-label={t('shell.workspace.paused', { count: paused(), name: displayName(props.workspace) })}
          title={t('shell.workspace.paused', { count: paused(), name: displayName(props.workspace) })}
          onClick={() => {
            switchTo(props.workspace.id);
            navigate('breakpoints', new URLSearchParams(), true);
          }}
        >
          {paused()}
        </button>
      </Show>
      <button
        type="button"
        class="icon-button small"
        aria-label={t('shell.workspace.target', { name: displayName(props.workspace) })}
        title={t('shell.workspace.target', { name: displayName(props.workspace) })}
        onClick={() => props.onTarget(props.workspace)}
      >
        <Icon name="server" />
      </button>
      <Show when={workspaces().list.length > 1}>
        <button
          type="button"
          class="icon-button small"
          aria-label={t('shell.workspace.close', { name: displayName(props.workspace) })}
          onClick={() => close(props.workspace.id)}
        >
          <svg viewBox="0 0 16 16" aria-hidden="true">
            <path d="M4 4l8 8M12 4l-8 8" />
          </svg>
        </button>
      </Show>
    </div>
  );
}

export function NewWorkspaceButton() {
  return (
    <button
      type="button"
      class="icon-button"
      aria-label={t('shell.workspace.new')}
      title={t('shell.workspace.new')}
      onClick={() => newWorkspace()}
    >
      <Icon name="plus" />
    </button>
  );
}

export function WorkspaceTabs() {
  const [editing, setEditing] = createSignal<Workspace | undefined>();
  const ids = createMemo(() => workspaces().list.map((workspace) => workspace.id));
  return (
    <>
      <Show when={tabsShown()}>
        <div class="workspace-tabs" role="tablist" aria-label={t('shell.workspace.list')}>
          {/* Keyed by id: every save makes new workspace objects, and a row made again between the two clicks of a
              double click would lose the rename. */}
          <For each={ids()}>
            {(id) => (
              <Show when={workspaces().list.find((workspace) => workspace.id === id)}>
                {(workspace) => <Tab workspace={workspace()} onTarget={setEditing} />}
              </Show>
            )}
          </For>
          <NewWorkspaceButton />
        </div>
      </Show>
      <Show when={editing()} keyed>
        {(workspace) => <TargetDialog workspace={workspace} onClose={() => setEditing(undefined)} />}
      </Show>
    </>
  );
}

export function TargetDialog(props: { workspace: Workspace; onClose: () => void }) {
  const start = props.workspace.target ?? fromUrl.target;
  const [host, setHost] = createSignal(start.host);
  const [port, setPort] = createSignal(String(start.port));
  const [basePath, setBasePath] = createSignal(start.basePath);
  const [secure, setSecure] = createSignal(start.secure);
  const [outcome, setOutcome] = createSignal<ProbeOutcome | undefined>();
  const [checking, setChecking] = createSignal(false);
  const hostError = () => (validHost(host().trim()) ? undefined : t('shell.target.badHost'));
  const portError = () => (readPort(port().trim()) === undefined ? t('shell.target.badPort') : undefined);
  const baseError = () => (readBasePath(basePath().trim()) === undefined ? t('shell.target.badBasePath') : undefined);
  const target = (): Target | undefined => {
    if (hostError() || portError() || baseError()) return undefined;
    return { host: host().trim(), port: readPort(port().trim())!, secure: secure(), basePath: readBasePath(basePath().trim())! };
  };
  const check = async () => {
    const candidate = target();
    if (candidate === undefined) return;
    setChecking(true);
    setOutcome(undefined);
    const result = await probe(candidate);
    setChecking(false);
    setOutcome(result);
    if (result.ok) {
      setTarget(props.workspace.id, candidate);
      props.onClose();
    }
  };
  const failure = () => {
    const result = outcome();
    return result !== undefined && !result.ok ? result : undefined;
  };
  return (
    <Dialog
      open
      onClose={props.onClose}
      title={t('shell.target.title', { name: displayName(props.workspace) })}
      footer={
        <>
          <Show when={props.workspace.target !== undefined}>
            <button
              type="button"
              class="button"
              onClick={() => {
                setTarget(props.workspace.id, undefined);
                props.onClose();
              }}
            >
              {t('shell.target.follow')}
            </button>
          </Show>
          <Show when={failure() !== undefined && target() !== undefined}>
            <button
              type="button"
              class="button"
              onClick={() => {
                setTarget(props.workspace.id, target());
                props.onClose();
              }}
            >
              {t('shell.target.useAnyway')}
            </button>
          </Show>
          <button type="button" class="button button-primary" disabled={target() === undefined || checking()} onClick={() => void check()}>
            {checking() ? t('shell.target.checking') : t('shell.target.check')}
          </button>
        </>
      }
    >
      <p class="muted">{t('shell.target.intro')}</p>
      <form
        class="target-form"
        onSubmit={(event) => {
          event.preventDefault();
          void check();
        }}
      >
        <label class="field">
          <span>{t('shell.target.host')}</span>
          <input value={host()} onInput={(event) => setHost(event.currentTarget.value)} aria-invalid={hostError() !== undefined} />
          <Show when={hostError()}>{(error) => <span class="field-error">{error()}</span>}</Show>
        </label>
        <label class="field">
          <span>{t('shell.target.port')}</span>
          <input inputMode="numeric" value={port()} onInput={(event) => setPort(event.currentTarget.value)} aria-invalid={portError() !== undefined} />
          <Show when={portError()}>{(error) => <span class="field-error">{error()}</span>}</Show>
        </label>
        <label class="field">
          <span>{t('shell.target.basePath')}</span>
          <input value={basePath()} onInput={(event) => setBasePath(event.currentTarget.value)} aria-invalid={baseError() !== undefined} />
          <Show when={baseError()}>{(error) => <span class="field-error">{error()}</span>}</Show>
        </label>
        <label class="field-inline">
          <input type="checkbox" checked={secure()} onChange={(event) => setSecure(event.currentTarget.checked)} />
          <span>{t('shell.target.secure')}</span>
        </label>
        <button type="submit" hidden />
      </form>
      <Show when={failure()}>
        {(result) => (
          <div class="banner banner-bad" role="alert">
            <strong>{t('shell.target.failed')}</strong>
            <p>{t(`shell.target.reason.${result().reason}`, { status: result().status ?? 0, origin: location.origin })}</p>
          </div>
        )}
      </Show>
    </Dialog>
  );
}

/** Notices about the page URL's target: another host than the page's, or parameters that were ignored. */
export function UrlNotices() {
  const [hidden, setHidden] = createSignal(false);
  const ownServer = () => {
    const url = new URL(location.href);
    for (const field of ['host', 'port', 'secure', 'basePath']) url.searchParams.delete(field);
    location.href = url.toString();
  };
  return (
    <>
      <Show when={fromUrl.foreign}>
        <div class="banner banner-warn" role="alert">
          <strong>{t('shell.url.foreign.title', { target: describeTarget(fromUrl.target) })}</strong>
          <p>{t('shell.url.foreign.body', { host: location.host })}</p>
          <div class="banner-actions">
            <button type="button" class="button" onClick={ownServer}>
              {t('shell.url.foreign.own')}
            </button>
          </div>
        </div>
      </Show>
      <Show when={fromUrl.invalid.length > 0 && !hidden()}>
        <div class="banner" role="status">
          <p>{t('shell.url.invalid', { fields: fromUrl.invalid.join(', '), count: fromUrl.invalid.length })}</p>
          <div class="banner-actions">
            <button type="button" class="link-button" onClick={() => setHidden(true)}>
              {t('kit.dismiss')}
            </button>
          </div>
        </div>
      </Show>
    </>
  );
}
