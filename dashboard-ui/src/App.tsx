import { createMemo, onCleanup, onMount, Show } from 'solid-js';
import { AppBar, ViewDescription } from './shell/AppBar.tsx';
import { ConnectionBanners, ConnectionChip } from './shell/Connection.tsx';
import { AnalyticsNotice, ClearMenu, ConfigButton, FollowControl, Http3Chip, ModeSelect } from './shell/Controls.tsx';
import { FeedContext } from './shell/feedContext.ts';
import { acquire, type Feed, release } from './shell/feeds.ts';
import { ShortcutsDialog } from './shell/ShortcutsDialog.tsx';
import { startShortcuts } from './shell/shortcuts.ts';
import { activeBase } from './shell/target.ts';
import { Toasts } from './shell/Toasts.tsx';
import { ToolsMenu } from './shell/ToolsMenu.tsx';
import { NewWorkspaceButton, UrlNotices, WorkspaceTabs } from './shell/Workspaces.tsx';
import { active } from './shell/workspaces.ts';
import { ViewHost } from './shell/ViewHost.tsx';

/** The app shell: the bar, the banners, the view area, the toasts and the dialogs mounted once. */
export function App() {
  // The active target's feed; everything under the bar is created anew when the target changes, so no state leaks
  // from one server to another.
  const feed = createMemo<Feed>((previous) => {
    const base = activeBase();
    if (previous?.base === base) return previous;
    const next = acquire(base);
    if (previous !== undefined) release(previous.base);
    return next;
  });
  onCleanup(() => release(feed().base));
  onMount(() => {
    startShortcuts();
    performance.mark('shell-ready');
  });
  return (
    <>
      <AppBar
        controls={
          <Show when={feed().base} keyed>
            {(base) => (
              <>
                <ModeSelect base={base} />
                <Http3Chip base={base} />
                <FollowControl />
                <ConnectionChip feed={feed()} />
                <ClearMenu base={base} />
                <ConfigButton base={base} />
                <ToolsMenu base={base} />
                <NewWorkspaceButton />
              </>
            )}
          </Show>
        }
      />
      <WorkspaceTabs />
      <ViewDescription />
      <UrlNotices />
      <Show when={`${active().id} ${feed().base}`} keyed>
        {(_key) => (
          <FeedContext.Provider value={feed()}>
            <ConnectionBanners feed={feed()} />
            <AnalyticsNotice base={feed().base} />
            <main class="view-area">
              <ViewHost />
            </main>
          </FeedContext.Provider>
        )}
      </Show>
      <Toasts />
      <ShortcutsDialog />
    </>
  );
}
