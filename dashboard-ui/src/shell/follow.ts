// Follow state of the live panels. Each panel (the live view's three, Traffic's list) keeps its own flag, so scrolling
// or opening a row stops only that panel; all of them register here, and the bar's one control sets every registered
// panel at once. A panel leaves the registry when its view goes away.
import { type Accessor, createSignal, onCleanup } from 'solid-js';

export interface Follow {
  following: Accessor<boolean>;
  set: (on: boolean) => void;
}

const [registered, setRegistered] = createSignal<readonly Follow[]>([]);

/** True while there is a live panel to follow and every one of them follows. */
export const allFollowing = () => registered().length > 0 && registered().every((panel) => panel.following());

/** True while some live panel is on screen: the bar shows its control only then. */
export const anyLivePanel = () => registered().length > 0;

/** Pauses every registered panel when all follow, else makes every one follow. */
export function toggleAll(): void {
  const next = !allFollowing();
  for (const panel of registered()) panel.set(next);
}

/** A panel's follow flag, registered with the bar's control for the life of the calling component. */
export function createFollow(initial = true): Follow {
  const [following, set] = createSignal(initial);
  const panel: Follow = { following, set };
  setRegistered((all) => [...all, panel]);
  onCleanup(() => setRegistered((all) => all.filter((p) => p !== panel)));
  return panel;
}
