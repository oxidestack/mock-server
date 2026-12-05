// The live connection to one server's `/_mockserver_ui_websocket`. It sends the request filter on open and 300 ms
// after the last change, receives full-state frames (at most one a second), and reconnects for ever with exponential
// backoff and jitter: 0.5 s doubling to 15 s, at once when the browser comes back online or the tab is shown again.
// A socket that fails is told apart from a server that wants credentials by `GET /mockserver/dashboard` (401 or 403).
// While the tab is hidden the newest frame is kept as its text and parsed only when the tab is shown: hidden tabs
// parse nothing.
import { type Frame, parseFrame } from './frame.ts';

export type LiveState = 'connecting' | 'open' | 'closed' | 'auth-required' | 'error';

/** The part of `WebSocket` the connection uses. */
export interface SocketLike {
  onopen: ((event: Event) => void) | null;
  onmessage: ((event: MessageEvent) => void) | null;
  onclose: ((event: CloseEvent) => void) | null;
  onerror: ((event: Event) => void) | null;
  send(data: string): void;
  close(): void;
  readonly readyState: number;
}

export interface LiveEnvironment {
  socket(url: string): SocketLike;
  setTimeout(callback: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
  random(): number;
  /** the tab is hidden */
  hidden(): boolean;
  /** subscribes to the tab being shown or hidden, and to the browser coming back online */
  watch(onVisible: () => void, onOnline: () => void): () => void;
  /** `GET /mockserver/dashboard`: its status, or 0 when nothing answered */
  probe(url: string): Promise<number>;
}

export interface LiveHandlers {
  state(state: LiveState): void;
  frame(frame: Frame): void;
}

export const FIRST_DELAY_MS = 500;
export const MAX_DELAY_MS = 15_000;
export const FILTER_DELAY_MS = 300;

/** The wait before reconnect attempt `attempt` (0-based): 0.5 s doubling to 15 s, the upper half of it jittered. */
export function backoff(attempt: number, random: number): number {
  const ceiling = Math.min(MAX_DELAY_MS, FIRST_DELAY_MS * 2 ** Math.min(attempt, 30));
  return Math.round(ceiling / 2 + (ceiling / 2) * random);
}

/** The server's URLs from its base: `http://host:port/prefix` → the live socket and the auth probe. */
export function liveUrls(base: string): { socket: string; probe: string } {
  const url = new URL(base);
  const prefix = url.pathname.replace(/\/+$/, '');
  const scheme = url.protocol === 'https:' ? 'wss:' : 'ws:';
  return {
    socket: `${scheme}//${url.host}${prefix}/_mockserver_ui_websocket`,
    probe: `${url.protocol}//${url.host}${prefix}/mockserver/dashboard`,
  };
}

const OPEN = 1;

export class LiveConnection {
  private socket: SocketLike | undefined;
  private attempt = 0;
  private retryTimer: unknown;
  private filterTimer: unknown;
  private filter: string = '{}';
  private pending: string | undefined;
  private stopped = true;
  private unwatch: (() => void) | undefined;
  private current: LiveState = 'connecting';

  constructor(
    private readonly base: string,
    private readonly env: LiveEnvironment,
    private readonly handlers: LiveHandlers,
  ) {}

  get state(): LiveState {
    return this.current;
  }

  start(): void {
    if (!this.stopped) return;
    this.stopped = false;
    this.unwatch = this.env.watch(
      () => this.visible(),
      () => this.retryNow(),
    );
    this.connect();
  }

  stop(): void {
    this.stopped = true;
    this.unwatch?.();
    this.env.clearTimeout(this.retryTimer);
    this.env.clearTimeout(this.filterTimer);
    const socket = this.socket;
    this.socket = undefined;
    if (socket !== undefined) {
      socket.onclose = null;
      socket.onmessage = null;
      socket.close();
    }
  }

  /** The request filter (a request matcher; `{}` is everything), sent 300 ms after the last change. */
  setFilter(matcher: object): void {
    this.filter = JSON.stringify(matcher);
    this.env.clearTimeout(this.filterTimer);
    this.filterTimer = this.env.setTimeout(() => this.sendFilter(), FILTER_DELAY_MS);
  }

  /** Reconnects at once if the connection is down. */
  retryNow(): void {
    if (this.stopped || this.socket !== undefined) return;
    this.env.clearTimeout(this.retryTimer);
    this.connect();
  }

  private setState(state: LiveState): void {
    if (state === this.current) return;
    this.current = state;
    this.handlers.state(state);
  }

  private sendFilter(): void {
    if (this.socket?.readyState === OPEN) this.socket.send(this.filter);
  }

  private connect(): void {
    if (this.current !== 'auth-required' && this.current !== 'closed') this.setState('connecting');
    const { socket: url } = liveUrls(this.base);
    let socket: SocketLike;
    try {
      socket = this.env.socket(url);
    } catch {
      // refused before any network (a secure page and a plain ws: URL, a malformed host)
      this.setState('error');
      this.schedule();
      return;
    }
    this.socket = socket;
    socket.onopen = () => {
      this.attempt = 0;
      this.setState('open');
      this.sendFilter();
    };
    socket.onmessage = (event) => {
      if (typeof event.data !== 'string') return;
      if (this.env.hidden()) this.pending = event.data;
      else this.deliver(event.data);
    };
    socket.onerror = () => {
      // onclose follows and handles it
    };
    socket.onclose = () => {
      if (this.socket !== socket) return;
      this.socket = undefined;
      if (this.stopped) return;
      if (this.current !== 'auth-required') this.setState('closed');
      void this.env.probe(liveUrls(this.base).probe).then((status) => {
        if (this.stopped || this.socket !== undefined) return;
        if (status === 401 || status === 403) this.setState('auth-required');
        else if (this.current === 'auth-required') this.setState('closed');
      });
      this.schedule();
    };
  }

  private schedule(): void {
    this.env.clearTimeout(this.retryTimer);
    const delay = backoff(this.attempt++, this.env.random());
    this.retryTimer = this.env.setTimeout(() => {
      if (!this.stopped && this.socket === undefined) this.connect();
    }, delay);
  }

  private deliver(text: string): void {
    const frame = parseFrame(text);
    if (frame !== undefined) this.handlers.frame(frame);
  }

  private visible(): void {
    if (this.env.hidden()) return;
    const text = this.pending;
    this.pending = undefined;
    if (text !== undefined) this.deliver(text);
    this.retryNow();
  }
}

/** The browser's environment for a connection. */
export function browserEnvironment(): LiveEnvironment {
  return {
    socket: (url) => new WebSocket(url),
    setTimeout: (callback, ms) => window.setTimeout(callback, ms),
    clearTimeout: (handle) => window.clearTimeout(handle as number | undefined),
    random: Math.random,
    hidden: () => document.visibilityState === 'hidden',
    watch(onVisible, onOnline) {
      document.addEventListener('visibilitychange', onVisible);
      window.addEventListener('online', onOnline);
      return () => {
        document.removeEventListener('visibilitychange', onVisible);
        window.removeEventListener('online', onOnline);
      };
    },
    async probe(url) {
      try {
        const response = await fetch(url, { method: 'GET', cache: 'no-store' });
        return response.status;
      } catch {
        return 0;
      }
    },
  };
}
