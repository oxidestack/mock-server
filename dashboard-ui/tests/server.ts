// The fixtures every browser spec uses: `server`, a mock-server process of the worker's own on a free port, and
// `prefixProxy`, a reverse proxy in front of it that serves everything under a path prefix, as a proxy that mounts the
// server at `/team/mocks/` would.
import { type ChildProcess, spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { createServer, request, type Server } from 'node:http';
import { type AddressInfo, connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test as base } from '@playwright/test';

// The variables through which the server finds an LLM backend by itself (OLLAMA_HOST, a provider's API key). The
// developer's own must not reach a test server: it would call the real provider, slowly and at their cost, and a
// test would pass or fail with the network. A test that wants a backend passes it in `env`.
const LLM_ENV = ['OLLAMA_HOST', 'OPENAI_API_KEY', 'ANTHROPIC_API_KEY', 'GEMINI_API_KEY'];

function serverEnv(env: Record<string, string>): NodeJS.ProcessEnv {
  const out: NodeJS.ProcessEnv = { ...process.env };
  for (const name of LLM_ENV) delete out[name];
  return { ...out, ...env };
}

const DEFAULT_BIN = fileURLToPath(new URL('../../target/release/mock-server', import.meta.url));

export interface MockServer {
  /** `http://127.0.0.1:<port>` */
  origin: string;
}

export interface PrefixProxy {
  /** The proxy's origin followed by the prefix, without a trailing slash: `http://127.0.0.1:<port>/team/mocks` */
  base: string;
  prefix: string;
}

// The ports a worker hands out: a slice of its own, below every ephemeral range (Linux starts at 32768, macOS at
// 49152). A port the kernel picks for `listen(0)` is an ephemeral one, so once the probe released it any outbound
// connection (a fetch, Chromium, another worker's server) could take it before the server bound it, and a server
// that cannot bind its port exits at start with 1. The probe binds where the server does, the dual-stack wildcard: a
// port free on 127.0.0.1 alone can still be held on another address.
const PORTS_FROM = 20_000;
const PORTS_PER_WORKER = 1_000;
let nextPort = 0;

/** Whether `port` can be bound on `host` (`undefined`: the host has no such address family). */
async function probe(port: number, host: string): Promise<boolean | undefined> {
  const server = createServer();
  const bound = await new Promise<boolean | undefined>((resolve) => {
    server.once('error', (e: NodeJS.ErrnoException) => resolve(e.code === 'EAFNOSUPPORT' || e.code === 'EADDRNOTAVAIL' ? undefined : false));
    server.listen({ port, host, ipv6Only: false }, () => resolve(true));
  });
  if (bound) await new Promise((resolve) => server.close(resolve));
  return bound;
}

async function freePort(): Promise<number> {
  const worker = Number(process.env.TEST_PARALLEL_INDEX ?? 0);
  const first = PORTS_FROM + (worker % 12) * PORTS_PER_WORKER;
  for (let tried = 0; tried < PORTS_PER_WORKER; tried++) {
    const port = first + (nextPort++ % PORTS_PER_WORKER);
    // a host without IPv6 has the server bind 0.0.0.0, as the probe does then
    if ((await probe(port, '::')) ?? (await probe(port, '0.0.0.0'))) return port;
  }
  throw new Error(`no free port in ${first}-${first + PORTS_PER_WORKER - 1}`);
}

async function untilReady(origin: string, child: ChildProcess, output: () => string): Promise<void> {
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`mock-server exited with ${child.exitCode}:\n${output()}`);
    try {
      const response = await fetch(`${origin}/mockserver/status`, { method: 'PUT' });
      if (response.ok) return;
    } catch {
      // not listening yet
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`mock-server did not answer at ${origin} within 20 s`);
}

function startProxy(target: string, prefix: string): Promise<Server> {
  const proxy = createServer((incoming, outgoing) => {
    const url = incoming.url ?? '/';
    if (!url.startsWith(prefix + '/')) {
      outgoing.writeHead(404).end();
      return;
    }
    const upstream = request(
      `${target}${url.slice(prefix.length)}`,
      { method: incoming.method ?? 'GET', headers: { ...incoming.headers, host: new URL(target).host } },
      (answer) => {
        outgoing.writeHead(answer.statusCode ?? 502, answer.headers);
        answer.pipe(outgoing);
      },
    );
    upstream.on('error', () => outgoing.writeHead(502).end());
    incoming.pipe(upstream);
  });
  // WebSocket upgrades: the prefix stripped, then the bytes piped both ways.
  const upgraded = new Set<{ destroy(): void }>();
  proxy.on('close', () => upgraded.forEach((socket) => socket.destroy()));
  proxy.on('upgrade', (incoming, socket, head) => {
    upgraded.add(socket);
    const url = incoming.url ?? '/';
    if (!url.startsWith(prefix + '/')) {
      socket.destroy();
      return;
    }
    const { hostname, port } = new URL(target);
    const upstream = connect(Number(port), hostname, () => {
      const lines = [`${incoming.method} ${url.slice(prefix.length)} HTTP/1.1`];
      for (let i = 0; i < incoming.rawHeaders.length; i += 2) lines.push(`${incoming.rawHeaders[i]}: ${incoming.rawHeaders[i + 1]}`);
      upstream.write(lines.join('\r\n') + '\r\n\r\n');
      upstream.write(head);
      upstream.pipe(socket);
      socket.pipe(upstream);
    });
    upgraded.add(upstream);
    upstream.on('error', () => socket.destroy());
    socket.on('error', () => upstream.destroy());
  });
  return new Promise((resolve) => proxy.listen(0, '127.0.0.1', () => resolve(proxy)));
}

export interface OwnServer extends MockServer {
  /** stops the process; the port stays the server's */
  stop(): Promise<void>;
  /** starts it again on the same port, with a fresh state */
  start(): Promise<void>;
  cwd: string;
}

/**
 * A mock-server process on a free port, in a working directory of its own (it writes its CA certificate there).
 * `env` adds environment variables, for settings a server takes only at start (`MOCKSERVER_…`).
 */
export async function startServer(env: Record<string, string> = {}): Promise<OwnServer> {
  const port = await freePort();
  const origin = `http://127.0.0.1:${port}`;
  const cwd = mkdtempSync(join(tmpdir(), 'mock-server-dashboard-'));
  // MOCK_SERVER_DASHBOARD_DIST=<dir>: a binary built without an embedded dashboard serves <dir> from its working
  // directory, so trying a change to the UI takes `npm run build`, not a cargo build.
  const dist = process.env.MOCK_SERVER_DASHBOARD_DIST;
  if (dist) {
    mkdirSync(join(cwd, 'org', 'mockserver'), { recursive: true });
    symlinkSync(resolve(dist), join(cwd, 'org', 'mockserver', 'dashboard'));
  }
  let child: ChildProcess | undefined;
  const server: OwnServer = {
    origin,
    cwd,
    async start() {
      child = spawn(process.env.MOCK_SERVER_BIN || DEFAULT_BIN, ['-serverPort', String(port)], {
        cwd,
        env: serverEnv(env),
        stdio: ['ignore', 'pipe', 'inherit'],
      });
      // The console's last lines, for a server that exits at start: why it did is on stdout.
      let tail = '';
      child.stdout?.setEncoding('utf8').on('data', (text: string) => {
        tail = (tail + text).slice(-4096);
      });
      await untilReady(origin, child, () => tail);
    },
    async stop() {
      const running = child;
      child = undefined;
      if (running === undefined || running.exitCode !== null) return;
      const exited = new Promise((done) => running.once('exit', done));
      running.kill();
      await exited;
    },
  };
  await server.start();
  return server;
}

/** Stops `server` and removes its working directory. */
export async function dispose(server: OwnServer): Promise<void> {
  await server.stop();
  rmSync(server.cwd, { recursive: true, force: true });
}

export const test = base.extend<{ prefixProxy: PrefixProxy; ownServer: OwnServer }, { server: MockServer }>({
  ownServer: async ({}, use) => {
    const server = await startServer();
    try {
      await use(server);
    } finally {
      await dispose(server);
    }
  },
  server: [
    async ({}, use) => {
      const server = await startServer();
      try {
        await use({ origin: server.origin });
      } finally {
        await dispose(server);
      }
    },
    { scope: 'worker' },
  ],
  prefixProxy: async ({ server }, use) => {
    const prefix = '/team/mocks';
    const proxy = await startProxy(server.origin, prefix);
    const { port } = proxy.address() as AddressInfo;
    await use({ base: `http://127.0.0.1:${port}${prefix}`, prefix });
    const closed = new Promise((resolve) => proxy.close(resolve));
    proxy.closeAllConnections();
    proxy.emit('close');
    await closed;
  },
});

export { expect } from '@playwright/test';
