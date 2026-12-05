import { describe, expect, it } from 'vitest';
import { backoff, FILTER_DELAY_MS, LiveConnection, type LiveEnvironment, type LiveState, liveUrls, type SocketLike } from './live.ts';
import type { Frame } from './frame.ts';

class FakeSocket implements SocketLike {
  onopen: ((event: Event) => void) | null = null;
  onmessage: ((event: MessageEvent) => void) | null = null;
  onclose: ((event: CloseEvent) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  readyState = 0;
  sent: string[] = [];
  closed = false;
  constructor(readonly url: string) {}
  send(data: string) {
    this.sent.push(data);
  }
  close() {
    this.closed = true;
  }
  open() {
    this.readyState = 1;
    this.onopen?.(new Event('open'));
  }
  message(data: string) {
    this.onmessage?.({ data } as MessageEvent);
  }
  drop() {
    this.readyState = 3;
    this.onclose?.({} as CloseEvent);
  }
}

/** A fake clock, sockets, visibility and probe. */
function setup(probeStatus = 0) {
  const timers: { at: number; callback: () => void; id: number }[] = [];
  let now = 0;
  let nextId = 1;
  let hidden = false;
  let onVisible = () => {};
  let onOnline = () => {};
  const sockets: FakeSocket[] = [];
  const states: LiveState[] = [];
  const frames: Frame[] = [];
  let parses = 0;
  const env: LiveEnvironment = {
    socket(url) {
      const socket = new FakeSocket(url);
      sockets.push(socket);
      return socket;
    },
    setTimeout(callback, ms) {
      const id = nextId++;
      timers.push({ at: now + ms, callback, id });
      return id;
    },
    clearTimeout(handle) {
      const at = timers.findIndex((timer) => timer.id === handle);
      if (at >= 0) timers.splice(at, 1);
    },
    random: () => 0,
    hidden: () => hidden,
    watch(visible, online) {
      onVisible = visible;
      onOnline = online;
      return () => {};
    },
    probe: async () => probeStatus,
  };
  const connection = new LiveConnection('http://127.0.0.1:1080/prefix/', env, {
    state: (state) => states.push(state),
    frame: (frame) => {
      parses++;
      frames.push(frame);
    },
  });
  const advance = async (ms: number) => {
    now += ms;
    for (;;) {
      timers.sort((a, b) => a.at - b.at);
      const due = timers[0];
      if (due === undefined || due.at > now) break;
      timers.shift();
      due.callback();
    }
    await Promise.resolve();
    await Promise.resolve();
  };
  return {
    connection,
    sockets,
    states,
    frames,
    advance,
    parses: () => parses,
    hide: (value: boolean) => {
      hidden = value;
      onVisible();
    },
    online: () => onOnline(),
    pendingTimers: () => timers.length,
  };
}

describe('the reconnect schedule', () => {
  it('starts at 0.5 s, doubles, stops at 15 s, and jitters the upper half', () => {
    expect([0, 1, 2, 3, 4, 5, 6, 10, 100].map((n) => backoff(n, 1))).toEqual([500, 1000, 2000, 4000, 8000, 15000, 15000, 15000, 15000]);
    expect(backoff(0, 0)).toBe(250);
    expect(backoff(5, 0.5)).toBe(11250);
  });
});

describe('the server URLs', () => {
  it('follow the scheme, host and prefix', () => {
    expect(liveUrls('http://h:1/')).toEqual({ socket: 'ws://h:1/_mockserver_ui_websocket', probe: 'http://h:1/mockserver/dashboard' });
    expect(liveUrls('https://[::1]:8443/a/b/')).toEqual({
      socket: 'wss://[::1]:8443/a/b/_mockserver_ui_websocket',
      probe: 'https://[::1]:8443/a/b/mockserver/dashboard',
    });
  });
});

describe('the live connection', () => {
  it('opens, sends the filter on open and 300 ms after the last change, and delivers frames', async () => {
    const live = setup();
    live.connection.start();
    expect(live.sockets[0]!.url).toBe('ws://127.0.0.1:1080/prefix/_mockserver_ui_websocket');
    live.sockets[0]!.open();
    expect(live.states).toEqual(['open']);
    expect(live.sockets[0]!.sent).toEqual(['{}']);
    live.connection.setFilter({ method: 'GET' });
    await live.advance(100);
    live.connection.setFilter({ method: 'POST' });
    await live.advance(FILTER_DELAY_MS - 1);
    expect(live.sockets[0]!.sent).toEqual(['{}']);
    await live.advance(1);
    expect(live.sockets[0]!.sent).toEqual(['{}', '{"method":"POST"}']);
    live.sockets[0]!.message('{"logMessages":[{"key":"a"}]}');
    live.sockets[0]!.message('not json');
    expect(live.frames).toEqual([{ logMessages: [{ key: 'a' }] }]);
  });

  it('reconnects with backoff after a loss, and sends the current filter again', async () => {
    const live = setup();
    live.connection.start();
    live.sockets[0]!.open();
    live.connection.setFilter({ path: '/a' });
    await live.advance(FILTER_DELAY_MS);
    live.sockets[0]!.drop();
    expect(live.states).toEqual(['open', 'closed']);
    await live.advance(249);
    expect(live.sockets).toHaveLength(1);
    await live.advance(1);
    expect(live.sockets).toHaveLength(2);
    live.sockets[1]!.drop();
    await live.advance(499);
    expect(live.sockets).toHaveLength(2);
    await live.advance(1);
    expect(live.sockets).toHaveLength(3);
    live.sockets[2]!.open();
    expect(live.states.at(-1)).toBe('open');
    expect(live.sockets[2]!.sent).toEqual(['{"path":"/a"}']);
    // the schedule starts again after a success
    live.sockets[2]!.drop();
    await live.advance(250);
    expect(live.sockets).toHaveLength(4);
  });

  it('retries at once when the browser comes back online or the tab is shown', async () => {
    const live = setup();
    live.connection.start();
    live.sockets[0]!.drop();
    live.online();
    expect(live.sockets).toHaveLength(2);
    live.sockets[1]!.drop();
    live.hide(false);
    expect(live.sockets).toHaveLength(3);
  });

  it('says credentials are wanted when the probe answers 401 or 403', async () => {
    const live = setup(401);
    live.connection.start();
    live.sockets[0]!.drop();
    await live.advance(0);
    expect(live.states).toEqual(['closed', 'auth-required']);
  });

  it('parses nothing while the tab is hidden, then only the newest frame', async () => {
    const live = setup();
    live.connection.start();
    live.sockets[0]!.open();
    live.hide(true);
    for (let i = 0; i < 5; i++) live.sockets[0]!.message(`{"activeExpectationsTotal":${i}}`);
    expect(live.parses()).toBe(0);
    live.hide(false);
    expect(live.parses()).toBe(1);
    expect(live.frames).toEqual([{ activeExpectationsTotal: 4 }]);
  });

  it('stops: closes the socket and schedules nothing more', async () => {
    const live = setup();
    live.connection.start();
    live.sockets[0]!.open();
    live.connection.stop();
    expect(live.sockets[0]!.closed).toBe(true);
    await live.advance(60_000);
    expect(live.sockets).toHaveLength(1);
    expect(live.pendingTimers()).toBe(0);
  });

  it('reports an error when the socket cannot even be created, and keeps retrying', async () => {
    const live = setup();
    let fail = true;
    const env = (live.connection as unknown as { env: LiveEnvironment }).env;
    const real = env.socket.bind(env);
    env.socket = (url) => {
      if (fail) throw new DOMException('insecure', 'SecurityError');
      return real(url);
    };
    live.connection.start();
    expect(live.states).toEqual(['error']);
    fail = false;
    await live.advance(250);
    expect(live.sockets).toHaveLength(1);
  });
});
