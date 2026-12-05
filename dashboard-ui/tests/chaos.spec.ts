// Chaos against a real server: the quick strip registering and reading back a host profile, a full profile registered
// from the form and read back from the server, edited keeping its time to live, removed and cleared, the auto-halt
// breaker saved to the configuration, a hand-off filling the host, and the view in Chinese.
import type { Page } from '@playwright/test';
import { expect, test } from './server.ts';

const open = (page: Page, origin: string, hash = '#/chaos', lang = 'en') => page.goto(`${origin}/mockserver/dashboard/?lang=${lang}${hash}`);
const get = async (origin: string, path: string) => (await (await fetch(`${origin}/mockserver/${path}`)).json()) as Record<string, any>;

test('the quick strip registers a host profile and follows the server', async ({ page, ownServer }) => {
  await open(page, ownServer.origin);
  const strip = page.getByRole('region', { name: 'Quick chaos' });
  await strip.getByLabel('Target host').fill('quick.test');
  await strip.getByLabel('Connection resets').check();
  await strip.getByRole('switch').check();
  await expect.poll(async () => (await get(ownServer.origin, 'serviceChaos')).services['quick.test']).toEqual({
    errorStatus: 500,
    errorProbability: 0.5,
    dropConnectionProbability: 0.5,
  });
  await strip.getByLabel('+3 s latency').check();
  await expect.poll(async () => (await get(ownServer.origin, 'serviceChaos')).services['quick.test'].latency).toEqual({ timeUnit: 'MILLISECONDS', value: 3000 });
  const hosts = page.getByRole('region', { name: 'Hosts with chaos' });
  await expect(hosts.getByRole('row', { name: /quick\.test/ })).toContainText('latency');
  await strip.getByRole('switch').uncheck();
  await expect.poll(async () => Object.keys((await get(ownServer.origin, 'serviceChaos')).services)).toEqual([]);

  // a profile registered elsewhere shows on the strip
  await fetch(`${ownServer.origin}/mockserver/serviceChaos`, { method: 'PUT', body: JSON.stringify({ host: 'other.test', chaos: { errorStatus: 500, errorProbability: 0.2 } }) });
  await page.getByRole('button', { name: 'Refresh' }).click();
  await expect(strip.getByLabel('Target host')).toHaveValue('other.test');
  await expect(strip.getByRole('switch')).toBeChecked();
  await expect(strip.getByText('Requests affected: 20 %')).toBeVisible();
});

test('registers a profile from the form, then edits it keeping its time to live and removes it', async ({ page, ownServer }) => {
  await open(page, ownServer.origin);
  const form = page.getByRole('form', { name: 'HTTP service chaos' });
  await expect(form.getByRole('button', { name: 'Start chaos' })).toBeDisabled();
  await form.getByLabel('Host', { exact: true }).fill('inventory.svc');
  await form.getByLabel('Error status').fill('99');
  await expect(form.getByText('A status from 100 to 599.')).toBeVisible();
  await form.getByLabel('Error status').fill('503');
  await form.getByLabel('Error probability').fill('1');
  await form.getByLabel('Retry-After').fill('5');
  await form.getByLabel('Time to live, seconds').fill('600');
  await form.getByRole('button', { name: 'Start chaos' }).click();
  const row = page.getByRole('region', { name: 'Hosts with chaos' }).getByRole('row', { name: /inventory\.svc/ });
  await expect(row).toContainText('errors');
  await expect(row).toContainText(/^.*(9:5\d|10:00).*$/);
  const listed = await get(ownServer.origin, 'serviceChaos');
  expect(listed.services['inventory.svc']).toEqual({ errorStatus: 503, errorProbability: 1, retryAfter: '5' });

  await row.getByRole('button', { name: 'Edit' }).click();
  await expect(page.getByRole('heading', { name: 'Change the profile of inventory.svc' })).toBeVisible();
  await expect(form.getByLabel('Error status')).toHaveValue('503');
  await form.getByLabel('Latency, ms').fill('10');
  await form.getByRole('button', { name: 'Save' }).click();
  await expect(row).toContainText('latency');
  const edited = await get(ownServer.origin, 'serviceChaos');
  expect(edited.ttlRemainingMillis['inventory.svc']).toBeGreaterThan(500_000);
  expect(edited.ttlRemainingMillis['inventory.svc']).toBeLessThanOrEqual(600_000);

  await row.getByRole('button', { name: 'Remove' }).click();
  await expect(page.getByText('No host has chaos now.')).toBeVisible();
  await fetch(`${ownServer.origin}/mockserver/serviceChaos`, { method: 'PUT', body: JSON.stringify({ host: 'a.test', chaos: { latency: { timeUnit: 'MILLISECONDS', value: 1 } } }) });
  await fetch(`${ownServer.origin}/mockserver/serviceChaos`, { method: 'PUT', body: JSON.stringify({ host: 'b.test', chaos: { malformedBody: true } }) });
  await page.getByRole('button', { name: 'Refresh' }).click();
  await expect(page.getByText('2 hosts')).toBeVisible();
  await page.getByRole('button', { name: 'Remove all' }).click();
  await expect(page.getByText('No host has chaos now.')).toBeVisible();
});

test('saves the auto-halt breaker and fills the host from a hand-off', async ({ page, ownServer }) => {
  await open(page, ownServer.origin, '#/chaos?host=handed.test');
  await expect(page.getByRole('region', { name: 'Quick chaos' }).getByLabel('Target host')).toHaveValue('handed.test');
  await expect(page.getByRole('form', { name: 'HTTP service chaos' }).getByLabel('Host', { exact: true })).toHaveValue('handed.test');
  const halt = page.getByRole('region', { name: 'Auto-halt' });
  await halt.getByLabel('Error threshold, %').fill('25');
  await halt.getByLabel('Error threshold, %').blur();
  await halt.getByRole('switch').check();
  await expect.poll(async () => {
    const c = await get(ownServer.origin, 'configuration');
    return [c.chaosAutoHaltEnabled, c.chaosAutoHaltErrorThreshold];
  }).toEqual([true, 25]);
  await expect(halt.getByText('Armed')).toBeVisible();
});

test('registers TCP chaos from a preset and gRPC chaos with trailers, then removes them', async ({ page, ownServer }) => {
  await open(page, ownServer.origin);
  const tcp = page.getByRole('group', { name: 'TCP chaos' });
  await tcp.locator('summary').click();
  await tcp.getByRole('button', { name: 'Satellite' }).click();
  await expect(tcp.getByLabel('Latency, ms')).toHaveValue('700');
  await tcp.getByLabel('Host', { exact: true }).fill('link.test');
  await tcp.getByLabel('Reset after the answer').check();
  await tcp.getByRole('button', { name: 'Start TCP chaos' }).click();
  await expect.poll(async () => (await get(ownServer.origin, 'tcpChaos')).hosts['link.test']).toEqual({
    latencyMs: 700,
    bandwidthBytesPerSec: 250000,
    resetMidResponse: true,
  });
  const tcpRow = tcp.getByRole('row', { name: /link\.test/ });
  await expect(tcpRow).toContainText('latencyMs 700');
  await tcpRow.getByRole('button', { name: 'Remove' }).click();
  await expect(tcp.getByText('No host has TCP chaos now.')).toBeVisible();

  const grpc = page.getByRole('group', { name: 'gRPC chaos' });
  await grpc.locator('summary').click();
  await grpc.getByLabel('Service', { exact: true }).fill('inventory.v1.Stock');
  await grpc.getByRole('combobox', { name: 'Status' }).selectOption('UNAVAILABLE');
  await grpc.getByLabel('Probability').fill('0.3');
  await grpc.getByLabel('Extra trailers').fill('x-ratelimit-remaining: 0');
  await grpc.getByRole('button', { name: 'Start gRPC chaos' }).click();
  await expect.poll(async () => (await get(ownServer.origin, 'grpcChaos')).services['inventory.v1.stock']).toEqual({
    errorStatusCode: 'UNAVAILABLE',
    errorProbability: 0.3,
    customTrailers: { 'x-ratelimit-remaining': '0' },
  });
  await grpc.getByRole('button', { name: 'Remove all' }).click();
  await expect(grpc.getByText('No gRPC service has chaos now.')).toBeVisible();
});

test('overrides gRPC health and drains the server as a preempted node', async ({ page, ownServer }) => {
  await open(page, ownServer.origin);
  const health = page.getByRole('group', { name: 'gRPC health' });
  await health.locator('summary').click();
  await health.getByLabel('Service', { exact: true }).fill('inventory.v1.Stock');
  await health.getByRole('button', { name: 'Set' }).click();
  const row = health.getByRole('row', { name: /inventory\.v1\.Stock/ });
  await expect(row).toContainText('NOT_SERVING');
  await row.getByRole('button', { name: 'Reset' }).click();
  await expect(row).toHaveCount(0);

  const preemption = page.getByRole('group', { name: 'Preemption' });
  await preemption.locator('summary').click();
  await expect(preemption.locator('.chaos-preemption')).toContainText('inactive');
  await preemption.getByLabel('Mode').selectOption('reject503');
  await preemption.getByRole('button', { name: 'Start draining' }).click();
  await expect(preemption.locator('.chaos-preemption')).toContainText('draining');
  await expect(preemption.locator('.chaos-preemption')).toContainText('503 only');
  expect((await fetch(`${ownServer.origin}/anything`)).status).toBe(503);
  await preemption.getByRole('button', { name: 'Stop' }).click();
  await expect(preemption.locator('.chaos-preemption')).toContainText('inactive');
});

test('Chaos speaks Chinese', async ({ page, server }) => {
  await open(page, server.origin, '#/chaos', 'zh');
  await expect(page.getByRole('heading', { name: '快速混沌' })).toBeVisible();
  await expect(page.getByText('当前没有主机启用混沌。')).toBeVisible();
});
