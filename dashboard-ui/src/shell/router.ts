// The view shown is the URL's hash, `#/<view>[?query]`: links and bookmarks open it, back and forward move between
// views, a hand-edited hash navigates. The last view is kept for the next visit.
import { createRoot, createSignal } from 'solid-js';
import { KEYS } from '../lib/storage.ts';
import { hashFor, pageUrlWith, parseHash, startView, type ViewId } from '../lib/views.ts';
import { local } from './store.ts';

const [view, setViewSignal] = createSignal<ViewId>(startView(location.hash, local.getItem(KEYS.view)));
const [query, setQuery] = createSignal<URLSearchParams>(parseHash(location.hash).query);

export { query, view };

/** The href of a link to `view`: the page's own path and query, then the view's hash. */
export function viewHref(target: ViewId): string {
  return pageUrlWith(hashFor(target), location);
}

/** Listeners told when the view changes, whoever changed it (the workspaces keep it per workspace). */
const listeners = new Set<(view: ViewId) => void>();
export function onViewChange(listener: (view: ViewId) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function show(next: ViewId, nextQuery: URLSearchParams): void {
  setQuery(nextQuery);
  if (next !== view()) {
    setViewSignal(next);
    for (const listener of listeners) listener(next);
  }
  local.setItem(KEYS.view, next);
}

/** Opens `next`: a new history entry, unless `replace`. */
export function navigate(next: ViewId, nextQuery = new URLSearchParams(), replace = false): void {
  const hash = hashFor(next, nextQuery);
  if (location.hash !== hash) {
    if (replace) history.replaceState(history.state, '', pageUrlWith(hash, location));
    else history.pushState(history.state, '', pageUrlWith(hash, location));
  }
  show(next, nextQuery);
}

createRoot(() => {
  // The start view's hash, so a reload and a copied link keep it.
  if (location.hash !== hashFor(view(), query())) history.replaceState(history.state, '', pageUrlWith(hashFor(view(), query()), location));
  local.setItem(KEYS.view, view());
  window.addEventListener('hashchange', () => {
    const route = parseHash(location.hash);
    if (route.view === undefined) history.replaceState(history.state, '', pageUrlWith(hashFor(view(), query()), location));
    else show(route.view, route.query);
  });
  window.addEventListener('popstate', () => {
    const route = parseHash(location.hash);
    if (route.view !== undefined) show(route.view, route.query);
  });
});
