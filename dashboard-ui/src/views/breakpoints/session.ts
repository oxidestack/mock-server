// The Breakpoints view's callback WebSocket, one per server and kept open across view switches: the server removes a
// client's breakpoints when its socket closes, so leaving the view must not close it. Reconnects 3 s more after each
// failure, up to 15 s; the client id the server gives on open is what matchers are registered under.
import { type Accessor, createEffect, createRoot, createSignal, on } from 'solid-js';
import {
  type Exchange,
  hold,
  type Incoming,
  readIncoming,
  reconnectDelay,
  type StreamFrame,
} from '../../lib/breakpoints.ts';
import { liveUrls } from '../../lib/live.ts';
import { basesInUse } from '../../lib/workspaces.ts';
import { fromUrl } from '../../shell/target.ts';
import { workspaces } from '../../shell/workspaces.ts';

export type SocketState = 'connecting' | 'open' | 'closed';

export interface Notice {
  id: number;
  /** a message key suffix: `released.TIMEOUT`, `released.STREAM_ENDED`, `released.other`, `late` */
  key: string;
  message: string | undefined;
}

export interface Session {
  state: Accessor<SocketState>;
  clientId: Accessor<string | undefined>;
  exchanges: Accessor<Exchange[]>;
  frames: Accessor<StreamFrame[]>;
  notices: Accessor<Notice[]>;
  /** Sends a decision and forgets the item; false when the socket is not open (the decision was not sent). */
  decide: (correlationId: string, frame: string) => boolean;
  dismiss: (id: number) => void;
}

const sessions = new Map<string, Session>();
// the same map as a signal, for what shows the held items of a server whose view is not open (the workspace tabs)
const [known, setKnown] = createSignal<ReadonlyMap<string, Session>>(new Map());
const publish = () => setKnown(new Map(sessions));

/** How many requests, responses and stream frames are held at a breakpoint on the server at `base`, as far as this dashboard's socket to it knows. */
export function pausedAt(base: string): number {
  const session = known().get(base);
  return session === undefined ? 0 : session.exchanges().length + session.frames().length;
}

export function sessionFor(base: string): Session {
  let session = sessions.get(base);
  if (session === undefined) {
    session = createRoot((dispose) => open(base, dispose));
    sessions.set(base, session);
    publish();
  }
  return session;
}

/**
 * The socket outlives the Breakpoints view, but not the last workspace that targets its server: the server drops a
 * gone client's breakpoints with its socket, and nothing would be left to answer for them.
 */
function open(base: string, dispose: () => void): Session {
  const [state, setState] = createSignal<SocketState>('connecting');
  const [clientId, setClientId] = createSignal<string | undefined>();
  const [exchanges, setExchanges] = createSignal<Exchange[]>([]);
  const [frames, setFrames] = createSignal<StreamFrame[]>([]);
  const [notices, setNotices] = createSignal<Notice[]>([]);
  const decided = new Set<string>();
  let socket: WebSocket | undefined;
  let attempt = 0;
  let released = false;
  let timer: number | undefined;
  let noticeId = 0;
  const url = liveUrls(base).socket.replace(/_mockserver_ui_websocket$/, '_mockserver_callback_websocket?capabilities=breakpointReleased');

  const notify = (key: string, message?: string) => setNotices((list) => [...list.slice(-4), { id: ++noticeId, key, message }]);
  const forget = (correlationId: string) => {
    setExchanges((list) => list.filter((e) => e.correlationId !== correlationId));
    setFrames((list) => list.filter((f) => f.correlationId !== correlationId));
  };
  const receive = (incoming: Incoming) => {
    switch (incoming.kind) {
      case 'client':
        setClientId(incoming.clientId);
        setState('open');
        attempt = 0;
        return;
      case 'exchange':
        setExchanges((list) => hold(list, incoming.exchange));
        return;
      case 'frame':
        setFrames((list) => hold(list, incoming.frame));
        return;
      case 'released': {
        const held = [...exchanges(), ...frames()].some((i) => i.correlationId === incoming.correlationId);
        forget(incoming.correlationId);
        if (held) notify(['TIMEOUT', 'STREAM_ENDED'].includes(incoming.reason) ? `released.${incoming.reason}` : 'released.other', incoming.message);
        else if (decided.delete(incoming.correlationId)) notify('late', incoming.message);
      }
    }
  };
  const connect = () => {
    if (released) return;
    setState('connecting');
    try {
      socket = new WebSocket(url);
    } catch {
      retry();
      return;
    }
    socket.onmessage = (event) => {
      if (typeof event.data !== 'string') return;
      const incoming = readIncoming(event.data);
      if (incoming !== undefined) receive(incoming);
    };
    socket.onclose = () => {
      socket = undefined;
      if (released) return;
      setClientId(undefined);
      // what was held went on when the socket closed: the server lets a gone client's items go
      setExchanges([]);
      setFrames([]);
      retry();
    };
  };
  const retry = () => {
    setState('closed');
    attempt++;
    timer = window.setTimeout(connect, reconnectDelay(attempt));
  };
  connect();
  createEffect(
    on(
      workspaces,
      (current) => {
        if (basesInUse(current.list, fromUrl.target).has(base)) return;
        released = true;
        window.clearTimeout(timer);
        socket?.close();
        sessions.delete(base);
        publish();
        dispose();
      },
      { defer: true },
    ),
  );

  return {
    state,
    clientId,
    exchanges,
    frames,
    notices,
    decide(correlationId, frame) {
      if (socket === undefined || socket.readyState !== WebSocket.OPEN) return false;
      socket.send(frame);
      decided.add(correlationId);
      if (decided.size > 1000) decided.delete(decided.values().next().value!);
      forget(correlationId);
      return true;
    },
    dismiss(id) {
      setNotices((list) => list.filter((n) => n.id !== id));
    },
  };
}
