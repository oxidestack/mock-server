// The workspaces of this browser: the active one's view follows the router, its target overrides the page URL's, and
// every change is stored and shared with the browser's other tabs (each keeps its own active workspace as it is).
import { createMemo, createRoot, createSignal } from 'solid-js';
import { t } from '../i18n/index.ts';
import { KEYS, readSearch } from '../lib/storage.ts';
import type { Target } from '../lib/target.ts';
import { adopt, cleanName, nextName, openLink, readWorkspaces, type Workspace, WORKSPACE_LIMIT, type Workspaces, writeWorkspaces } from '../lib/workspaces.ts';
import { navigate, onViewChange, view } from './router.ts';
import { local } from './store.ts';
import { fromUrl, useOverride } from './target.ts';

function newId(): string {
  return crypto.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

function initial(): Workspaces {
  const stored = readWorkspaces(local.getItem(KEYS.workspaces));
  if (stored !== undefined) return stored;
  const id = newId();
  const search = readSearch(local.getItem(KEYS.search));
  // nameless: shown as the first numbered name in the current language (the messages are not loaded yet here)
  return { list: [{ id, name: '', view: view(), search }], activeId: id };
}

const [workspaces, setWorkspaces] = createSignal<Workspaces>(initial());
export { workspaces };

export const active = createMemo<Workspace>(() => {
  const all = workspaces();
  return all.list.find((workspace) => workspace.id === all.activeId) ?? all.list[0]!;
});

/** The tab row is shown once there are two workspaces or one has a server of its own. */
export const tabsShown = createMemo(() => workspaces().list.length > 1 || workspaces().list.some((w) => w.target !== undefined));

function save(next: Workspaces): void {
  setWorkspaces(next);
  local.setItem(KEYS.workspaces, writeWorkspaces(next));
  const current = next.list.find((workspace) => workspace.id === next.activeId);
  if (current !== undefined) local.setItem(KEYS.search, JSON.stringify(current.search));
}

function update(id: string, change: (workspace: Workspace) => Workspace): void {
  const all = workspaces();
  save({ ...all, list: all.list.map((workspace) => (workspace.id === id ? change(workspace) : workspace)) });
}

/**
 * Applies a page URL that names a server (`?host=` and the rest): see `openLink`. Called once at start, after the
 * language is loaded (a new workspace is named in it) and before the first render; the followed workspace takes the
 * view the router opened on, which is the link's own when it has one.
 */
export function openLinkWorkspace(): void {
  const all = workspaces();
  const fresh = (): Workspace => {
    const names = all.list.map((w) => ({ ...w, name: displayName(w) }));
    return { id: newId(), name: nextName(names, (n) => t('shell.workspace.name', { n })), view: view(), search: {} };
  };
  const next = openLink(all, fromUrl, fresh);
  if (next === all) return;
  const followed = next.list.find((workspace) => workspace.id === next.activeId)!;
  save({ ...next, list: next.list.map((workspace) => (workspace === followed ? { ...workspace, view: view() } : workspace)) });
}

/** A workspace's name as shown: its own, or the first numbered name for the nameless first one. */
export function displayName(workspace: Workspace): string {
  return workspace.name === '' ? t('shell.workspace.name', { n: 1 }) : workspace.name;
}

/** A new workspace, on the live view, made active. */
export function newWorkspace(): void {
  const all = workspaces();
  if (all.list.length >= WORKSPACE_LIMIT) return;
  const id = newId();
  const name = nextName(all.list.map((w) => ({ ...w, name: displayName(w) })), (n) => t('shell.workspace.name', { n }));
  save({ list: [...all.list, { id, name, view: 'dashboard', search: {} }], activeId: id });
  navigate('dashboard');
}

export function switchTo(id: string): void {
  const target = workspaces().list.find((workspace) => workspace.id === id);
  if (target === undefined || id === workspaces().activeId) return;
  save({ ...workspaces(), activeId: id });
  navigate(target.view);
}

export function rename(id: string, name: string): void {
  update(id, (workspace) => ({ ...workspace, name: cleanName(name, displayName(workspace)) }));
}

/** Closes a workspace; never the last one. */
export function close(id: string): void {
  const all = workspaces();
  if (all.list.length <= 1) return;
  const at = all.list.findIndex((workspace) => workspace.id === id);
  const list = all.list.filter((workspace) => workspace.id !== id);
  const activeId = all.activeId === id ? list[Math.max(0, at - 1)]!.id : all.activeId;
  save({ list, activeId });
  if (all.activeId === id) navigate(list.find((workspace) => workspace.id === activeId)!.view);
}

/** Gives a workspace a server of its own, or (undefined) makes it follow the page URL again. */
export function setTarget(id: string, target: Target | undefined): void {
  update(id, (workspace) => {
    const { target: _old, ...rest } = workspace;
    return target === undefined ? rest : { ...rest, target };
  });
}

/** The active workspace's search terms per panel. */
export function setSearch(panel: string, text: string): void {
  update(workspaces().activeId, (workspace) => ({ ...workspace, search: { ...workspace.search, [panel]: text } }));
}

createRoot(() => {
  useOverride(() => active().target);
  onViewChange((next) => {
    if (active().view !== next) update(workspaces().activeId, (workspace) => ({ ...workspace, view: next }));
  });
  window.addEventListener('storage', (event) => {
    if (event.key !== KEYS.workspaces) return;
    const theirs = readWorkspaces(event.newValue);
    if (theirs === undefined) return;
    const mine = workspaces();
    const merged = adopt(mine, theirs);
    setWorkspaces(merged);
    if (merged.activeId !== mine.activeId) navigate(active().view);
  });
});
