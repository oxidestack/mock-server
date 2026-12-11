// Breakpoints against a real server: a matcher registered from the form under the page's own callback client, a held
// request continued and its held response changed, a request aborted, SSE frames modified and dropped, the catch-all
// confirmation, the scope box, a release notice when the server times an item out, and the view in Russian.
import type { Page } from '@playwright/test';
import { expect, test } from './server.ts';

const open = (page: Page, origin: string, lang = 'en') => page.goto(`${origin}/mockserver/dashboard/?lang=${lang}#/breakpoints`);
const put = (origin: string, path: string, body: object) => fetch(`${origin}/mockserver/${path}`, { method: 'PUT', body: JSON.stringify(body) });

async function register(page: Page, path: string, phases: string[]) {
  await expect(page.locator('.bp-connection')).toHaveText('Connected');
  await page.getByLabel('Path (regular expression)').fill(path);
  for (const phase of ['request', 'response', 'response stream', 'inbound stream']) {
    const box = page.getByRole('checkbox', { name: phase, exact: true });
    if (phases.includes(phase)) await box.check();
    else await box.uncheck();
  }
  await page.getByRole('button', { name: 'Add breakpoint' }).click();
  await expect(page.getByRole('row', { name: new RegExp(path.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')) })).toContainText('this page');
}

test('holds a request and its response, then lets them go on changed', async ({ page, ownServer }) => {
  await put(ownServer.origin, 'expectation', { httpRequest: { path: '/bp' }, httpResponse: { statusCode: 200, body: 'fine' } });
  await open(page, ownServer.origin);
  await register(page, '/bp', ['request', 'response']);
  const answer = fetch(`${ownServer.origin}/bp`);
  await page.getByRole('tab', { name: /Live exchanges/ }).click();
  await expect(page.getByRole('tab', { name: 'Live exchanges (1)' })).toBeVisible();
  await expect(page.locator('.bp-head')).toContainText('1 held');
  const row = page.locator('.bp-exchanges tbody tr');
  await expect(row).toContainText('request');
  await expect(row).toContainText('GET');
  await row.getByRole('button', { name: 'Continue' }).click();
  await expect(row).toContainText('response');
  await expect(row).toContainText('200');
  await row.getByRole('button', { name: 'Modify' }).click();
  const editor = page.getByRole('dialog', { name: 'Change the response' }).getByLabel('Content');
  const response = JSON.parse(await editor.inputValue()) as Record<string, unknown>;
  await editor.fill(JSON.stringify({ ...response, statusCode: 418, body: 'changed' }));
  await page.getByRole('button', { name: 'Send' }).click();
  const got = await answer;
  expect(got.status).toBe(418);
  expect(await got.text()).toBe('changed');
  await expect(page.getByText(/^Nothing is held/)).toBeVisible();
});

test('aborts a held request with a 503', async ({ page, ownServer }) => {
  await open(page, ownServer.origin);
  await register(page, '/abort', ['request']);
  const answer = fetch(`${ownServer.origin}/abort`);
  await page.getByRole('tab', { name: /Live exchanges/ }).click();
  await page.locator('.bp-exchanges tbody tr').getByRole('button', { name: 'Abort' }).click();
  expect((await answer).status).toBe(503);
});

test('steps through SSE frames: modify one, drop one, continue the last', async ({ page, ownServer }) => {
  await put(ownServer.origin, 'expectation', {
    httpRequest: { path: '/events' },
    httpSseResponse: { statusCode: 200, events: [{ data: 'one' }, { data: 'two' }, { data: 'three' }], closeConnection: true },
  });
  await open(page, ownServer.origin);
  await register(page, '/events', ['response stream']);
  const answer = fetch(`${ownServer.origin}/events`).then((r) => r.text());
  await page.getByRole('tab', { name: /Live streams/ }).click();
  const first = page.locator('.bp-frames tbody tr').first();
  await expect(first).toContainText('one');
  await expect(first).toContainText('to the client');
  await first.getByRole('button', { name: 'Modify' }).click();
  await page.getByRole('dialog', { name: 'Change this frame' }).getByLabel('Content').fill('data: uno\n\n');
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(page.locator('.bp-frames tbody tr').first()).toContainText('two');
  await page.locator('.bp-frames tbody tr').first().getByRole('button', { name: 'Drop' }).click();
  await expect(page.locator('.bp-frames tbody tr').first()).toContainText('three');
  await page.locator('.bp-frames tbody tr').first().getByRole('button', { name: 'Continue' }).click();
  const body = await answer;
  expect(body).toContain('uno');
  expect(body).not.toContain('two');
  expect(body).toContain('three');
});

test('asks before a catch-all, applies the scope box, removes and clears', async ({ page, ownServer }) => {
  await open(page, ownServer.origin);
  await expect(page.locator('.bp-connection')).toHaveText('Connected');
  await page.getByRole('button', { name: 'Add breakpoint' }).click();
  const dialog = page.getByRole('dialog', { name: 'Pause every exchange?' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByText('No breakpoints yet.')).toBeVisible();

  await page.getByLabel('Scope').fill('method:post path:/orders/* status:5xx');
  await page.getByRole('button', { name: 'Apply scope' }).click();
  await expect(page.getByLabel('Method')).toHaveValue('POST');
  await expect(page.getByLabel('Path (regular expression)')).toHaveValue('/orders/.*');
  await expect(page.getByLabel('Min status')).toHaveValue('500');
  await expect(page.getByLabel('Max status')).toHaveValue('599');
  await expect(page.getByRole('checkbox', { name: 'response', exact: true })).toBeChecked();
  await expect(page.getByRole('checkbox', { name: 'request', exact: true })).not.toBeChecked();
  await page.getByRole('button', { name: 'Add breakpoint' }).click();
  const row = page.getByRole('row', { name: /POST \/orders/ });
  await expect(row).toContainText('status 500–599');
  await page.getByLabel('Min status').fill('600');
  await expect(page.getByText('A status is a number from 100 to 599.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add breakpoint' })).toBeDisabled();
  await page.getByLabel('Min status').fill('');

  await page.getByLabel('Path (regular expression)').fill('/second');
  await page.getByRole('button', { name: 'Add breakpoint' }).click();
  await expect(page.getByRole('tab', { name: 'Matchers (2)' })).toBeVisible();
  await row.getByRole('button', { name: 'Remove' }).click();
  await expect(page.getByRole('tab', { name: 'Matchers (1)' })).toBeVisible();
  await page.getByRole('button', { name: 'Remove all' }).click();
  await expect(page.getByText('No breakpoints yet.')).toBeVisible();
});

test('says when the server let a held item go on by itself', async ({ page, ownServer }) => {
  await put(ownServer.origin, 'configuration', { breakpointTimeoutMillis: 1000 });
  await put(ownServer.origin, 'expectation', { httpRequest: { path: '/slow' }, httpResponse: { statusCode: 200 } });
  await open(page, ownServer.origin);
  await register(page, '/slow', ['request']);
  const answer = fetch(`${ownServer.origin}/slow`);
  await expect(page.getByText('The server let a held item go on unchanged: no decision came in time.')).toBeVisible({ timeout: 10_000 });
  expect((await answer).status).toBe(200);
  await expect(page.locator('.bp-notice')).toHaveCount(1);
  await page.locator('.bp-notice').getByRole('button', { name: 'Dismiss' }).click();
  await expect(page.locator('.bp-notice')).toHaveCount(0);
});

test('Breakpoints speaks Russian', async ({ page, server }) => {
  await open(page, server.origin, 'ru');
  await expect(page.locator('.bp-connection')).toHaveText('Подключено');
  await expect(page.getByRole('tab', { name: 'Обмены (0)' })).toBeVisible();
  await expect(page.getByText('ничего не удерживается')).toBeVisible();
});
