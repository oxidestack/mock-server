// Workspaces: independent investigation contexts, each with its own view, its own search terms per panel and,
// optionally, its own target server. Kept under `mockserver-workspaces` and shared by the browser's tabs.
import { isRecord, readJson, readSearch } from './storage.ts';
import { baseUrl, readTarget, sameTarget, type Target } from './target.ts';
import { readView, type ViewId } from './views.ts';

export interface Workspace {
  id: string;
  name: string;
  view: ViewId;
  search: Record<string, string>;
  /** a server of its own; none follows the page URL */
  target?: Target;
}

export interface Workspaces {
  list: Workspace[];
  activeId: string;
}

export const NAME_LIMIT = 40;
/** The most workspaces kept. */
export const WORKSPACE_LIMIT = 20;

function readWorkspace(value: unknown): Workspace | undefined {
  if (!isRecord(value) || typeof value.id !== 'string' || value.id === '' || typeof value.name !== 'string') return undefined;
  const view = readView(typeof value.view === 'string' ? value.view : undefined) ?? 'dashboard';
  const workspace: Workspace = { id: value.id, name: value.name.slice(0, NAME_LIMIT), view, search: readSearch(value.search) };
  const target = readTarget(value.target);
  if (target !== undefined) workspace.target = target;
  return workspace;
}

/** The stored workspaces, or undefined when there are none or the value does not parse. */
export function readWorkspaces(value: string | null): Workspaces | undefined {
  const raw = readJson(value);
  if (!isRecord(raw) || !Array.isArray(raw.workspaces)) return undefined;
  const list: Workspace[] = [];
  const ids = new Set<string>();
  for (const item of raw.workspaces.slice(0, WORKSPACE_LIMIT)) {
    const workspace = readWorkspace(item);
    if (workspace !== undefined && !ids.has(workspace.id)) {
      ids.add(workspace.id);
      list.push(workspace);
    }
  }
  if (list.length === 0) return undefined;
  const activeId = typeof raw.activeId === 'string' && ids.has(raw.activeId) ? raw.activeId : list[0]!.id;
  return { list, activeId };
}

export function writeWorkspaces(workspaces: Workspaces): string {
  return JSON.stringify({ workspaces: workspaces.list, activeId: workspaces.activeId });
}

/**
 * Another tab's workspaces adopted here: its list and their state, except this tab's active workspace, which keeps
 * this tab's state (and stays active, unless the other tab closed it).
 */
export function adopt(mine: Workspaces, theirs: Workspaces): Workspaces {
  const active = mine.list.find((workspace) => workspace.id === mine.activeId);
  const kept = theirs.list.some((workspace) => workspace.id === mine.activeId);
  const list = theirs.list.map((workspace) => (workspace.id === mine.activeId && active !== undefined ? active : workspace));
  return { list, activeId: kept ? mine.activeId : list[0]!.id };
}

/** A new workspace's name: the first free "<base> N". */
export function nextName(list: readonly Workspace[], base: (n: number) => string): string {
  const names = new Set(list.map((workspace) => workspace.name));
  for (let n = list.length + 1; ; n++) if (!names.has(base(n))) return base(n);
}

/** A rename: trimmed, at most 40 characters; an empty name keeps the old one. */
export function cleanName(next: string, old: string): string {
  const name = next.trim().slice(0, NAME_LIMIT);
  return name === '' ? old : name;
}

/** The base URLs of the servers the workspaces talk to: each one's own target, else the page URL's. */
export function basesInUse(list: readonly Workspace[], fallback: Target): Set<string> {
  return new Set(list.map((workspace) => baseUrl(workspace.target ?? fallback)));
}

/**
 * The workspaces for a page opened by a link that names a server (`?host=`, `?port=`, `?secure=`, `?basePath=`). A
 * workspace without a server of its own follows the link, so when the active one is such a workspace, or already has
 * the link's server, nothing changes. Otherwise the link opens in a workspace that follows it, an existing free one
 * or a new one made by `fresh`, and the active workspace keeps its server, view and searches. With every slot
 * taken by a workspace of its own, the link cannot open anywhere new and the workspaces stay as they are.
 */
export function openLink(all: Workspaces, link: { target: Target; named: boolean }, fresh: () => Workspace): Workspaces {
  if (!link.named) return all;
  const current = all.list.find((workspace) => workspace.id === all.activeId);
  if (current === undefined || current.target === undefined || sameTarget(current.target, link.target)) return all;
  const free = all.list.find((workspace) => workspace.target === undefined);
  if (free !== undefined) return { ...all, activeId: free.id };
  if (all.list.length >= WORKSPACE_LIMIT) return all;
  const made = fresh();
  return { list: [...all.list, made], activeId: made.id };
}
