// The live view's tools against a real server: Explain a request, generate a stub for an unmatched one, capture an
// exchange as a mock, LLM badges on expectations, select mode with bulk delete and the lint report.
import type { Page } from '@playwright/test';
import { expect, test } from './server.ts';

const put = (origin: string, path: string, body?: unknown) =>
  fetch(`${origin}/mockserver/${path}`, { method: 'PUT', body: body === undefined ? null : JSON.stringify(body) });

async function seed(origin: string): Promise<void> {
  await put(origin, 'expectation', { httpRequest: { method: 'GET', path: '/hello' }, httpResponse: { statusCode: 200, body: 'hi' } });
  await fetch(`${origin}/hello`);
  await fetch(`${origin}/nomatch`, { method: 'POST', body: '{"a":1}' });
}

const panel = (page: Page, name: string) => page.getByRole('region', { name, exact: true });
const open = (page: Page, origin: string) => page.goto(`${origin}/mockserver/dashboard/?lang=en#/dashboard`);

test('Explain says what happened to a request and what would happen now', async ({ page, ownServer }) => {
  await seed(ownServer.origin);
  await open(page, ownServer.origin);
  const logs = panel(page, 'Log messages');
  await logs.getByRole('listitem').filter({ hasText: 'NO_MATCH_RESPONSE' }).getByRole('button').click();
  await logs.getByRole('button', { name: 'Explain', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'What happened to this request' });
  await expect(dialog).toContainText('Nothing matched');
  await expect(dialog).toContainText('No expectation would match it.');
  await expect(dialog).toContainText('Passed over: 1 expectation');
  await expect(dialog).toContainText('fields differ');
  await expect(dialog).toContainText('Fix: check the HTTP method (expected GET)');
});

test('a stub generated for an unmatched request is registered', async ({ page, ownServer }) => {
  await seed(ownServer.origin);
  await open(page, ownServer.origin);
  const received = panel(page, 'Received requests');
  await received.getByRole('listitem').filter({ hasText: '/nomatch' }).getByRole('button').click();
  await received.getByRole('button', { name: 'Generate a stub' }).click();
  const dialog = page.getByRole('dialog', { name: 'A stub for this request' });
  await expect(dialog).toContainText("The server's confidence in this suggestion:");
  await expect(dialog).toContainText('"path": "/nomatch"');
  await dialog.getByRole('button', { name: 'Register it' }).first().click();
  await expect(dialog).toContainText('Registered: the next such request gets this response.');
  await expect(panel(page, 'Active expectations').getByRole('listitem')).toHaveCount(2);
});

test('an exchange is captured as a mock at the chosen precision', async ({ page, ownServer }) => {
  await seed(ownServer.origin);
  await open(page, ownServer.origin);
  const received = panel(page, 'Received requests');
  await received.getByRole('listitem').filter({ hasText: '/hello' }).getByRole('button').click();
  await received.getByRole('button', { name: 'Capture as a mock' }).click();
  const dialog = page.getByRole('dialog', { name: 'Capture this exchange as a mock' });
  await dialog.getByRole('radio', { name: 'Loose' }).check();
  await dialog.getByLabel('Path').fill('/hello/again');
  await dialog.getByLabel('Response status').fill('2');
  await expect(dialog.getByRole('button', { name: 'Register the mock' })).toBeDisabled();
  await dialog.getByLabel('Response status').fill('202');
  await expect(dialog.getByRole('tabpanel')).toContainText('"path": "/hello/again"');
  await dialog.getByRole('tab', { name: 'Java' }).click();
  await expect(dialog.getByRole('tabpanel')).toContainText('.withStatusCode(202)');
  await dialog.getByRole('button', { name: 'Register the mock' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Mock registered' })).toBeVisible();
  const answer = await fetch(`${ownServer.origin}/hello/again`);
  expect(answer.status).toBe(202);
  expect(await answer.text()).toBe('hi');
});

test('LLM expectations carry provider, model, stream and tool badges', async ({ page, ownServer }) => {
  await put(ownServer.origin, 'expectation', {
    httpRequest: { method: 'POST', path: '/v1/chat/completions' },
    httpLlmResponse: { provider: 'OPENAI', model: 'gpt-4o', completion: { text: 'hi', streaming: true, toolCalls: [{ name: 'lookup', arguments: '{}' }] } },
  });
  await open(page, ownServer.origin);
  const row = panel(page, 'Active expectations').getByRole('listitem');
  await expect(row).toContainText('OPENAI');
  await expect(row).toContainText('gpt-4o');
  await expect(row).toContainText('stream');
  await expect(row).toContainText('1 tool call');
});

test('select mode deletes the chosen expectations after asking', async ({ page, ownServer }) => {
  for (const path of ['/a', '/b', '/c']) await put(ownServer.origin, 'expectation', { httpRequest: { path }, httpResponse: { statusCode: 200 } });
  await open(page, ownServer.origin);
  const expectations = panel(page, 'Active expectations');
  await expect(expectations.getByRole('listitem')).toHaveCount(3);
  await expectations.getByRole('button', { name: 'Select', exact: true }).click();
  const bar = page.getByRole('toolbar', { name: 'Selected expectations' });
  await expectations.getByRole('checkbox', { name: 'Select /b' }).check();
  await expect(bar).toContainText('1 selected');
  await bar.getByRole('button', { name: 'Select all shown' }).click();
  await bar.getByRole('button', { name: 'Delete 3 expectations' }).click();
  await page.getByRole('dialog', { name: 'Delete the selected expectations?' }).getByRole('button', { name: 'Delete 3 expectations' }).click();
  await expect(page.getByRole('status').filter({ hasText: '3 expectations deleted' })).toBeVisible();
  await expect(expectations.getByRole('listitem')).toHaveCount(0);
});

test('the lint report lists a shadowed expectation', async ({ page, ownServer }) => {
  await put(ownServer.origin, 'expectation', [
    { httpRequest: { path: '/same' }, httpResponse: { statusCode: 200 } },
    { httpRequest: { path: '/same' }, httpResponse: { statusCode: 201 } },
  ]);
  await open(page, ownServer.origin);
  await panel(page, 'Active expectations').getByRole('button', { name: 'Lint' }).click();
  const dialog = page.getByRole('dialog', { name: 'Lint report' });
  await expect(dialog).toContainText('2 expectations checked: 0 errors, 1 warnings, 0 notes.');
  await expect(dialog.getByRole('cell', { name: 'SHADOWED' })).toBeVisible();
});

test('the live view tools speak Russian', async ({ page, ownServer }) => {
  await seed(ownServer.origin);
  await page.goto(`${ownServer.origin}/mockserver/dashboard/?lang=ru#/dashboard`);
  const received = panel(page, 'Полученные запросы');
  await received.getByRole('listitem').filter({ hasText: '/nomatch' }).getByRole('button').click();
  await expect(received.getByRole('button', { name: 'Создать заглушку' })).toBeVisible();
  await expect(received.getByRole('button', { name: 'Сохранить как мок' })).toBeVisible();
});
