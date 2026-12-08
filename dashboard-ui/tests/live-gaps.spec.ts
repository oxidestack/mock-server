// The live view's finer functions against a real server: log entry pills and times, JSON trees, expectation details,
// held rows, filters by action and provider, why-didn't-it-match in full, and capture as an LLM completion mock.
import type { Page } from '@playwright/test';
import { expect, test } from './server.ts';

const TRACE = '00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01';
const panel = (page: Page, name: string) => page.getByRole('region', { name, exact: true });
const put = (origin: string, path: string, body: unknown) => fetch(`${origin}/mockserver/${path}`, { method: 'PUT', body: JSON.stringify(body) });

async function seedGraphql(origin: string): Promise<void> {
  await put(origin, 'expectation', { httpRequest: { method: 'POST', path: '/graphql' }, httpResponse: { statusCode: 200, body: '{"data":{}}' } });
  await fetch(`${origin}/graphql`, { method: 'POST', headers: { traceparent: TRACE, 'content-type': 'application/json' }, body: JSON.stringify({ query: 'query Orders { orders { id } }' }) });
}

test('a GraphQL call carries its operation and trace pills, its full time and a search by operation', async ({ page, ownServer }) => {
  await seedGraphql(ownServer.origin);
  await page.goto(`${ownServer.origin}/mockserver/dashboard/?lang=en#/dashboard`);
  const logs = panel(page, 'Log messages');
  const row = logs.getByRole('listitem').filter({ hasText: 'GraphQL Orders' }).first();
  await expect(row).toContainText('trace 4bf92f35');
  const received = panel(page, 'Received requests');
  await expect(received.getByRole('listitem')).toContainText('GraphQL Orders');
  await expect(received.getByRole('listitem')).toContainText('trace 4bf92f35');
  await logs.getByRole('searchbox').fill('operation:Orders');
  await expect(logs).not.toContainText('cannot search by');
  await expect(logs.getByRole('listitem').first()).toContainText('GraphQL Orders');
  await logs.getByRole('searchbox').fill('operation:Nothing');
  await expect(logs.getByRole('listitem')).toHaveCount(0);
  await logs.getByRole('searchbox').fill('');
  await row.getByRole('button').click();
  const details = logs.getByRole('region', { name: 'Details' });
  await expect(details.locator('.time[title]').first()).toHaveAttribute('title', /^\d\d-\d\d \d\d:\d\d:\d\d\.\d{3}$/);
  await expect(details.getByRole('tree').first()).toBeVisible();
  await expect(details.getByRole('button', { name: 'Copy JSON' }).first()).toBeVisible();
});

test('a body the feed cut short is loaded whole on request', async ({ page, ownServer }) => {
  await put(ownServer.origin, 'expectation', { httpRequest: { path: '/big' }, httpResponse: { statusCode: 200 } });
  await fetch(`${ownServer.origin}/big`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ blob: 'x'.repeat(100_000) }) });
  await page.goto(`${ownServer.origin}/mockserver/dashboard/?lang=en#/dashboard`);
  const logs = panel(page, 'Log messages');
  await logs.getByRole('listitem').filter({ hasText: '/big' }).first().getByRole('button').click();
  const details = logs.getByRole('region', { name: 'Details' });
  const load = details.getByRole('button', { name: 'Load the whole body' }).first();
  await expect(load).toBeVisible();
  await expect(details).toContainText('characters');
  const before = await details.getByRole('button', { name: 'Load the whole body' }).count();
  await load.click();
  await expect(details.getByRole('button', { name: 'Load the whole body' })).toHaveCount(before - 1);
});

test('a group links its related entries', async ({ page, ownServer }) => {
  await seedGraphql(ownServer.origin);
  await page.goto(`${ownServer.origin}/mockserver/dashboard/?lang=en#/dashboard`);
  const logs = panel(page, 'Log messages');
  await logs.getByRole('listitem').filter({ hasText: 'entries' }).first().getByRole('button').click();
  const details = logs.getByRole('region', { name: 'Details' });
  const related = details.getByRole('group', { name: 'Related' }).first();
  await related.getByRole('button').first().click();
  await expect(details.locator('.log-entry.flash')).toHaveCount(1);
});

test('an expectation shows its predicates, metadata, chaos and a JSON tree, and Test opens the playground on it', async ({ page, ownServer }) => {
  await put(ownServer.origin, 'expectation', {
    id: 'exp-chaos',
    priority: 3,
    httpRequest: { method: 'GET', path: '/flaky', headers: { 'x-a': ['1'] } },
    httpResponse: { statusCode: 200 },
    chaos: { errorStatus: 503, errorProbability: 0.5 },
  });
  await page.goto(`${ownServer.origin}/mockserver/dashboard/?lang=en#/dashboard`);
  const expectations = panel(page, 'Active expectations');
  const row = expectations.getByRole('listitem').first();
  await expect(row.locator('.chip-chaos')).toHaveText('chaos');
  await row.getByRole('button').click();
  const details = expectations.getByRole('region', { name: 'Details' });
  await expect(details.getByLabel('What it matches on')).toContainText('/flaky');
  await expect(details.getByLabel('What it matches on')).toContainText('headers');
  await expect(details.locator('.meta')).toContainText('exp-chaos');
  await expect(details.getByRole('tree')).toBeVisible();
  await details.getByRole('button', { name: 'Test', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('textbox').first()).toHaveValue(/\/flaky/);
  await expect(dialog.getByRole('status')).toBeVisible();
});

test('expectations filter by action type and LLM provider', async ({ page, ownServer }) => {
  await put(ownServer.origin, 'expectation', { httpRequest: { path: '/plain' }, httpResponse: { statusCode: 200 } });
  await put(ownServer.origin, 'expectation', { httpRequest: { path: '/fwd' }, httpForward: { host: 'localhost', port: 9 } });
  await put(ownServer.origin, 'expectation', { httpRequest: { method: 'POST', path: '/v1/chat/completions' }, httpLlmResponse: { provider: 'OPENAI', completion: { text: 'hi' } } });
  await page.goto(`${ownServer.origin}/mockserver/dashboard/?lang=en#/dashboard`);
  const expectations = panel(page, 'Active expectations');
  await expect(expectations.getByRole('listitem')).toHaveCount(3);
  await expectations.getByLabel('Filter by action type').selectOption('httpForward');
  await expect(expectations.getByRole('listitem')).toHaveCount(1);
  await expect(expectations.getByRole('listitem')).toContainText('/fwd');
  await expectations.getByLabel('Filter by action type').selectOption('');
  await expectations.getByLabel('Filter by LLM provider').selectOption('OPENAI');
  await expect(expectations.getByRole('listitem')).toHaveCount(1);
  await expect(expectations.getByRole('listitem')).toContainText('/v1/chat/completions');
});

test('expectation rows stay in place while a row is open, and refresh on request', async ({ page, ownServer }) => {
  await put(ownServer.origin, 'expectation', { id: 'first', httpRequest: { path: '/one' }, httpResponse: { statusCode: 200 } });
  await put(ownServer.origin, 'expectation', { id: 'second', httpRequest: { path: '/two' }, httpResponse: { statusCode: 200 } });
  await page.goto(`${ownServer.origin}/mockserver/dashboard/?lang=en#/dashboard`);
  const expectations = panel(page, 'Active expectations');
  await expect(expectations.getByRole('listitem')).toHaveCount(2);
  await expectations.getByRole('listitem').filter({ hasText: '/one' }).getByRole('button').click();
  await put(ownServer.origin, 'clear?type=expectations', { id: 'first' });
  await put(ownServer.origin, 'expectation', { id: 'third', httpRequest: { path: '/three' }, httpResponse: { statusCode: 200 } });
  const refresh = expectations.getByRole('button', { name: /changes held back/ });
  await expect(refresh).toBeVisible();
  await expect(expectations.getByRole('listitem')).toHaveCount(3);
  await expect(expectations.getByRole('listitem').first()).toContainText('removed');
  await refresh.click();
  await expect(expectations.getByRole('listitem')).toHaveCount(2);
  await expect(expectations.getByRole('listitem').filter({ hasText: '/one' })).toHaveCount(0);
});

test('the empty received panel copies its curl example', async ({ page, context, ownServer }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto(`${ownServer.origin}/mockserver/dashboard/?lang=en#/dashboard`);
  const received = panel(page, 'Received requests');
  await received.getByRole('button', { name: 'Copy the example' }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(/^curl -x http:\/\/.+ http:\/\/example\.com\/$/);
});

test("why-didn't-it-match shows the branches, a visual diff, a hint, and creates a mock from the request", async ({ page, ownServer }) => {
  await put(ownServer.origin, 'expectation', {
    httpRequest: { anyOf: [{ method: 'GET', path: '/orders' }, { method: 'POST', path: '/orders/new' }] },
    httpResponse: { statusCode: 200 },
  });
  await fetch(`${ownServer.origin}/orders/`, { method: 'POST' });
  await page.goto(`${ownServer.origin}/mockserver/dashboard/?lang=en#/dashboard`);
  const received = panel(page, 'Received requests');
  await received.getByRole('listitem').filter({ hasText: '/orders/' }).getByRole('button').click();
  await received.getByRole('button', { name: "Why didn't it match?" }).click();
  const dialog = page.getByRole('dialog', { name: 'Why the request did not match' });
  await expect(dialog.locator('.any-of')).toContainText('Branch 1');
  await expect(dialog.locator('.any-of')).toContainText('Branch 2');
  await expect(dialog.locator('.visual-diff mark').first()).toBeVisible();
  await expect(dialog.locator('.hint').first()).toContainText('Hint:');
  await dialog.getByRole('button', { name: 'Create a mock from this request' }).click();
  await expect(page).toHaveURL(/#\/composer/);
});

test('an LLM exchange is captured as an LLM completion mock, with a preview diff', async ({ page, ownServer }) => {
  await put(ownServer.origin, 'expectation', {
    httpRequest: { method: 'POST', path: '/v1/chat/completions' },
    httpResponse: {
      statusCode: 200,
      body: JSON.stringify({ choices: [{ message: { role: 'assistant', content: 'Hello there' }, finish_reason: 'stop' }], usage: { prompt_tokens: 7, completion_tokens: 3 } }),
    },
  });
  await fetch(`${ownServer.origin}/v1/chat/completions`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model: 'gpt-4o', messages: [{ role: 'user', content: 'hi' }] }) });
  await page.goto(`${ownServer.origin}/mockserver/dashboard/?lang=en#/dashboard`);
  const received = panel(page, 'Received requests');
  await received.getByRole('listitem').getByRole('button').click();
  await received.getByRole('button', { name: 'Capture as a mock' }).click();
  const dialog = page.getByRole('dialog', { name: 'Capture this exchange as a mock' });
  await expect(dialog.getByLabel('Provider')).toHaveValue('OPENAI');
  await expect(dialog.getByLabel('Model')).toHaveValue('gpt-4o');
  await expect(dialog.getByLabel('Completion text')).toHaveValue('Hello there');
  await expect(dialog.getByLabel('Input tokens')).toHaveValue('7');
  await dialog.getByLabel('Completion text').fill('A new answer');
  await expect(dialog.getByRole('tabpanel')).toContainText('"httpLlmResponse"');
  await dialog.getByText('Changes from the recorded exchange').click();
  await expect(dialog.locator('.diff-add').first()).toBeVisible();
  await dialog.getByRole('button', { name: 'Register the mock' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Mock registered' })).toBeVisible();
  const stored = (await (await put(ownServer.origin, 'retrieve?type=active_expectations&format=json', {})).json()) as Record<string, any>[];
  const llm = stored.find((e) => e.httpLlmResponse !== undefined);
  expect(llm?.httpLlmResponse.completion.text).toBe('A new answer');
  expect(llm?.httpLlmResponse.provider).toBe('OPENAI');
});

test('the new live view text is in Russian', async ({ page, ownServer }) => {
  await put(ownServer.origin, 'expectation', { httpRequest: { path: '/x' }, httpResponse: { statusCode: 200 }, chaos: { errorStatus: 500 } });
  await page.goto(`${ownServer.origin}/mockserver/dashboard/?lang=ru#/dashboard`);
  const expectations = page.getByRole('region', { name: 'Активные ожидания' });
  await expect(expectations.locator('.chip-chaos')).toHaveText('хаос');
});
