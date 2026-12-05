// The server the active workspace talks to: its own target if it has one, else the one the page URL names (by default
// the server that served the page).
import { createMemo } from 'solid-js';
import { baseUrl, type Target, urlTarget } from '../lib/target.ts';

/** The target the page URL names, read once: a new URL is a new page. */
export const fromUrl = urlTarget(location.search, location);

let override: () => Target | undefined = () => undefined;

/** Lets the workspaces supply the active workspace's own target. */
export function useOverride(source: () => Target | undefined): void {
  override = source;
}

export const activeTarget = createMemo<Target>(() => override() ?? fromUrl.target);
export const activeBase = createMemo(() => baseUrl(activeTarget()));
