// One live feed per target server, shared by every workspace and view that targets it: acquired when the first needs
// it, closed when the last lets go. A feed keeps the newest state of each panel (an absent array in a frame keeps the
// previous one); views reconcile it into the rows they hold.
import { type Accessor, createRoot, createSignal } from 'solid-js';
import { applyFrame, EMPTY_FEED, type FeedState } from '../lib/frame.ts';
import { browserEnvironment, LiveConnection, type LiveState } from '../lib/live.ts';

export interface Feed {
  base: string;
  state: Accessor<LiveState>;
  data: Accessor<FeedState>;
  /** when the connection was last lost (`performance.now()`), or undefined while it is open */
  downSince: Accessor<number | undefined>;
  /** the request filter, a request matcher; `{}` is everything */
  filter: Accessor<object>;
  setFilter(matcher: object): void;
  retry(): void;
}

interface Entry {
  feed: Feed;
  users: number;
  dispose: () => void;
}

const feeds = new Map<string, Entry>();

function open(base: string): Entry {
  return createRoot((dispose) => {
    const [state, setState] = createSignal<LiveState>('connecting');
    const [data, setData] = createSignal<FeedState>(EMPTY_FEED);
    const [downSince, setDownSince] = createSignal<number | undefined>(performance.now());
    const [filter, setFilterSignal] = createSignal<object>({});
    const connection = new LiveConnection(base, browserEnvironment(), {
      state(next) {
        setState(next);
        if (next === 'open') setDownSince(undefined);
        else if (downSince() === undefined) setDownSince(performance.now());
      },
      frame(frame) {
        const started = performance.now();
        setData((previous) => applyFrame(previous, frame));
        performance.measure('frame-applied', { start: started });
        if (data().frames === 1) performance.mark('first-frame');
      },
    });
    connection.start();
    const feed: Feed = {
      base,
      state,
      data,
      downSince,
      filter,
      setFilter(matcher) {
        setFilterSignal(matcher);
        connection.setFilter(matcher);
      },
      retry: () => connection.retryNow(),
    };
    return {
      feed,
      users: 0,
      dispose() {
        connection.stop();
        dispose();
      },
    };
  });
}

/** The feed of the server at `base`, kept open until every `acquire` is matched by a `release`. */
export function acquire(base: string): Feed {
  let entry = feeds.get(base);
  if (entry === undefined) {
    entry = open(base);
    feeds.set(base, entry);
  }
  entry.users++;
  return entry.feed;
}

export function release(base: string): void {
  const entry = feeds.get(base);
  if (entry === undefined) return;
  if (--entry.users > 0) return;
  feeds.delete(base);
  entry.dispose();
}
