// Mocks against a real server: the quick form registers a mock and says why it cannot when it cannot, a picked mock is
// updated in place with the fields the form does not show kept (or removed), the list searches, the live view hands
// mocks over to edit and drafts to refine, and the Scenarios tab shows the Scenarios view in place.
import type { Page } from '@playwright/test';
import { expect, test } from './server.ts';

const put = (origin: string, path: string, body: unknown) => fetch(`${origin}/mockserver/${path}`, { method: 'PUT', body: JSON.stringify(body) });
const stored = async (origin: string) => (await (await fetch(`${origin}/mockserver/retrieve?type=active_expectations&format=json`, { method: 'PUT' })).json()) as Record<string, any>[];
const open = (page: Page, origin: string, lang = 'en') => page.goto(`${origin}/mockserver/dashboard/?lang=${lang}#/composer`);

test('the quick form registers a mock', async ({ page, ownServer }) => {
  await open(page, ownServer.origin);
  await expect(page.getByText('No mocks yet: create the first one here.')).toBeVisible();
  await page.getByLabel('Method').selectOption('POST');
  await page.getByLabel('Path').fill('/orders');
  await page.getByLabel('Status').fill('201');
  await page.getByLabel('Response body').fill('{"id": 7}');
  await page.getByRole('button', { name: 'Register' }).click();
  const banner = page.getByRole('status').filter({ hasText: 'Saved: POST /orders' });
  await expect(banner).toBeVisible();
  const answer = await fetch(`${ownServer.origin}/orders`, { method: 'POST' });
  expect(answer.status).toBe(201);
  expect(await answer.json()).toEqual({ id: 7 });
  await expect(page.getByRole('complementary', { name: 'Existing mocks' }).getByRole('button', { name: /POST \/orders 201/ })).toBeVisible();
  await banner.getByRole('button', { name: 'Add another' }).click();
  await expect(page.getByText('A new mock.')).toBeVisible();
  await expect(page.getByLabel('Path')).toHaveValue('/');
});

test('the register button says why it cannot register', async ({ page, ownServer }) => {
  await open(page, ownServer.origin);
  await page.getByLabel('Status').fill('99');
  await expect(page.getByRole('button', { name: 'Register' })).toBeDisabled();
  await expect(page.getByText('The status is three digits, 100 to 999')).toBeVisible();
  await page.getByLabel('Status').fill('200');
  await page.getByLabel('Response body').fill('{oops');
  await expect(page.getByRole('button', { name: 'Register' })).toHaveAttribute('title', 'The content type says JSON, but the body is not valid JSON');
});

test('a picked mock is updated in place, keeping or removing what the form does not show', async ({ page, ownServer }) => {
  await put(ownServer.origin, 'expectation', { id: 'keep-me', httpRequest: { method: 'GET', path: '/a', headers: { 'X-Tenant': ['acme'] } }, httpResponse: { statusCode: 200, body: 'one' } });
  await put(ownServer.origin, 'expectation', { httpRequest: { path: '/other' }, httpResponse: { statusCode: 204 } });
  await open(page, ownServer.origin);
  const list = page.getByRole('complementary', { name: 'Existing mocks' });
  await list.getByRole('searchbox').fill('/a');
  await expect(list.getByRole('button', { name: /GET \/a/ })).toHaveCount(1);
  await expect(list.getByRole('button', { name: /\/other/ })).toHaveCount(0);
  await list.getByRole('button', { name: /GET \/a/ }).click();
  await expect(page.getByText('Editing keep-me: saving updates it in place.')).toBeVisible();
  await expect(page.getByText('1 field this form does not show is kept')).toBeVisible();
  await page.getByLabel('Response body').fill('two');
  await page.getByLabel('Content type').fill('text/plain');
  await page.getByRole('button', { name: 'Update' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Saved: GET /a' })).toBeVisible();
  let all = await stored(ownServer.origin);
  expect(all).toHaveLength(2);
  const kept = all.find((e) => e.id === 'keep-me')!;
  expect(kept.httpRequest.headers).toEqual({ 'X-Tenant': ['acme'] });
  expect(kept.httpResponse.body).toBe('two');
  await page.getByText('1 field this form does not show is kept').click();
  await page.getByRole('button', { name: 'Remove httpRequest.headers' }).click();
  await page.getByRole('button', { name: 'Update' }).click();
  await expect(page.getByText('fields this form does not show')).toHaveCount(0);
  all = await stored(ownServer.origin);
  expect(all.find((e) => e.id === 'keep-me')!.httpRequest.headers).toBeUndefined();
});

test('the live view hands a mock over to edit, and a captured exchange as a draft', async ({ page, ownServer }) => {
  await put(ownServer.origin, 'expectation', { id: 'from-live', httpRequest: { path: '/hello' }, httpResponse: { statusCode: 200, body: 'hi' } });
  await fetch(`${ownServer.origin}/hello`);
  await page.goto(`${ownServer.origin}/mockserver/dashboard/?lang=en#/dashboard`);
  const expectations = page.getByRole('region', { name: 'Active expectations', exact: true });
  await expectations.getByRole('listitem').getByRole('button').first().click();
  await expectations.getByRole('button', { name: 'Edit', exact: true }).click();
  await expect(page).toHaveURL(/#\/composer$/);
  await expect(page.getByText('Editing from-live: saving updates it in place.')).toBeVisible();
  await expect(page.getByLabel('Response body')).toHaveValue('hi');

  await page.goto(`${ownServer.origin}/mockserver/dashboard/?lang=en#/dashboard`);
  const received = page.getByRole('region', { name: 'Received requests', exact: true });
  await received.getByRole('listitem').filter({ hasText: '/hello' }).getByRole('button').click();
  await received.getByRole('button', { name: 'Capture as a mock' }).click();
  const dialog = page.getByRole('dialog', { name: 'Capture this exchange as a mock' });
  await dialog.getByLabel('Path').fill('/hello/copy');
  await dialog.getByRole('button', { name: 'Refine in Mocks' }).click();
  await expect(page).toHaveURL(/#\/composer$/);
  await expect(page.getByText('A new mock.')).toBeVisible();
  await expect(page.getByLabel('Path', { exact: true })).toHaveValue('/hello/copy');
  await page.getByRole('button', { name: 'Register' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Saved:' })).toBeVisible();
  expect(await stored(ownServer.origin)).toHaveLength(2);
});

test('Mocks speaks Chinese', async ({ page, server }) => {
  await open(page, server.origin, 'zh');
  await expect(page.getByRole('heading', { name: '已有模拟' })).toBeVisible();
  await expect(page.getByRole('button', { name: '注册' })).toBeVisible();
});

test('the Scenarios tab shows the scenarios in place, and Edit returns to the editor', async ({ page, server }) => {
  await fetch(`${server.origin}/mockserver/expectation`, { method: 'PUT', body: JSON.stringify({ id: 'tab-scn', httpRequest: { path: '/tab-scn' }, httpResponse: { statusCode: 200 }, scenarioName: 'Tabbed', scenarioState: 'Started' }) });
  await put(server.origin, 'scenario/Tabbed', { state: 'Started' });
  await page.goto(`${server.origin}/mockserver/dashboard/?lang=en#/composer`);
  await page.getByRole('tab', { name: 'Scenarios' }).click();
  await expect(page).toHaveURL(/#\/composer\?scenarios/);
  await page.getByRole('button', { name: 'Tabbed: Started' }).click();
  const card = page.getByRole('article', { name: 'Scenario Tabbed' });
  await card.getByRole('button', { name: /Edit/ }).first().click();
  await expect(page.getByRole('tab', { name: 'Scenarios' })).toHaveAttribute('aria-selected', 'false');
  await expect(page.getByText('Editing tab-scn')).toBeVisible();
});
