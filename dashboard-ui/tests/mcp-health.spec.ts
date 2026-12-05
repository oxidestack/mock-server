// MCP Health against a real server: JSON-RPC calls to mocked MCP servers and through a forward show up as one row per
// server, worst first, with errors counted and latency read from the forwarded answers; and the view in Russian.
import { expect, test } from './server.ts';

const put = (origin: string, path: string, body: unknown) => fetch(`${origin}/mockserver/${path}`, { method: 'PUT', body: JSON.stringify(body) });
const rpc = (origin: string, path: string, method: string) =>
  fetch(`${origin}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method }) });

test('lists MCP servers from the live traffic, worst first', async ({ page, ownServer }) => {
  const origin = ownServer.origin;
  const port = Number(new URL(origin).port);
  await page.goto(`${origin}/mockserver/dashboard/?lang=en#/mcp-health`);
  await expect(page.getByText('No MCP traffic in the live feed yet', { exact: false })).toBeVisible();
  await expect(page.getByText(/p95 reaches 5 s is marked slow/)).toBeVisible();

  await put(origin, 'expectation', { httpRequest: { path: '/good-mcp' }, httpResponse: { body: { jsonrpc: '2.0', id: 1, result: { tools: [] } } } });
  await put(origin, 'expectation', { httpRequest: { path: '/bad-mcp' }, httpResponse: { body: { jsonrpc: '2.0', id: 1, error: { code: -32601, message: 'no such method' } } } });
  await put(origin, 'expectation', { httpRequest: { path: '/via' }, httpOverrideForwardedRequest: { requestOverride: { path: '/good-mcp', headers: { Host: [`127.0.0.1:${port}`] } } } });
  await rpc(origin, '/good-mcp', 'tools/list');
  await rpc(origin, '/good-mcp', 'tools/call');
  await rpc(origin, '/bad-mcp', 'resources/read');
  await rpc(origin, '/via', 'tools/list');
  await fetch(`${origin}/not-rpc`, { method: 'POST', body: 'plain' });

  const table = page.getByRole('table', { name: 'MCP servers' });
  const host = new URL(origin).host;
  const bad = table.getByRole('row', { name: `${host}/bad-mcp` });
  await expect(bad).toBeVisible();
  await expect(table.locator('tbody tr').first()).toHaveAttribute('aria-label', `${host}/bad-mcp`);
  await expect(bad).toHaveClass(/mcph-bad/);
  await expect(bad.getByText('100 % (1)')).toBeVisible();
  const good = table.getByRole('row', { name: `${host}/good-mcp` });
  // two direct calls, and the forward's own leg, which reached the same mock
  await expect(good.getByRole('cell').nth(1)).toHaveText('3');
  await expect(good.getByText('0 % (0)')).toBeVisible();
  const via = table.getByRole('row', { name: `${host}/via` });
  await expect(via.getByRole('cell').nth(4)).toHaveText(/\d+ ms/);
  await expect(via.getByText('tools/list')).toBeVisible();
  await expect(table.locator('tbody tr')).toHaveCount(3);
});

test('MCP Health speaks Russian', async ({ page, server }) => {
  await page.goto(`${server.origin}/mockserver/dashboard/?lang=ru#/mcp-health`);
  await expect(page.getByText('В живой ленте пока нет трафика MCP', { exact: false })).toBeVisible();
});
