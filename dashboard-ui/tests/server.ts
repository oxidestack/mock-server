// The fixtures every browser spec uses: `server`, a mock-server process of the worker's own on a free port, and
// `prefixProxy`, a reverse proxy in front of it that serves everything under a path prefix, as a proxy that mounts the
// server at `/team/mocks/` would.
import { type ChildProcess, spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { createServer, request, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test as base } from '@playwright/test';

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

async function freePort(): Promise<number> {
  const probe = createServer();
  await new Promise<void>((resolve) => probe.listen(0, '127.0.0.1', resolve));
  const { port } = probe.address() as AddressInfo;
  await new Promise((resolve) => probe.close(resolve));
  return port;
}

async function untilReady(origin: string, child: ChildProcess): Promise<void> {
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`mock-server exited with ${child.exitCode}`);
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
  return new Promise((resolve) => proxy.listen(0, '127.0.0.1', () => resolve(proxy)));
}

export const test = base.extend<{ prefixProxy: PrefixProxy }, { server: MockServer }>({
  server: [
    async ({}, use) => {
      const port = await freePort();
      const origin = `http://127.0.0.1:${port}`;
      // A working directory of its own: the server writes its CA certificate there.
      const cwd = mkdtempSync(join(tmpdir(), 'mock-server-dashboard-'));
      // MOCK_SERVER_DASHBOARD_DIST=<dir>: a binary built without an embedded dashboard serves <dir> from its working
      // directory, so trying a change to the UI takes `npm run build`, not a cargo build.
      const dist = process.env.MOCK_SERVER_DASHBOARD_DIST;
      if (dist) {
        mkdirSync(join(cwd, 'org', 'mockserver'), { recursive: true });
        symlinkSync(resolve(dist), join(cwd, 'org', 'mockserver', 'dashboard'));
      }
      const child = spawn(process.env.MOCK_SERVER_BIN || DEFAULT_BIN, ['-serverPort', String(port)], {
        cwd,
        stdio: ['ignore', 'ignore', 'inherit'],
      });
      try {
        await untilReady(origin, child);
        await use({ origin });
      } finally {
        child.kill();
        rmSync(cwd, { recursive: true, force: true });
      }
    },
    { scope: 'worker' },
  ],
  prefixProxy: async ({ server }, use) => {
    const prefix = '/team/mocks';
    const proxy = await startProxy(server.origin, prefix);
    const { port } = proxy.address() as AddressInfo;
    await use({ base: `http://127.0.0.1:${port}${prefix}`, prefix });
    await new Promise((resolve) => proxy.close(resolve));
  },
});

export { expect } from '@playwright/test';
