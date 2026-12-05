// Verify against a real server: requests sent to it first, then verified once, a number of times with a response
// matcher, and in order; a failure shows the server's report; the hash fills the form; the view speaks Russian.
import type { Page } from '@playwright/test';
import { expect, test } from './server.ts';

async function traffic(origin: string): Promise<void> {
  await fetch(`${origin}/mockserver/expectation`, {
    method: 'PUT',
    body: JSON.stringify({ httpRequest: { path: '/orders' }, httpResponse: { statusCode: 201, body: 'created' } }),
  });
  await fetch(`${origin}/login`, { method: 'POST', body: '{"user":"ann","extra":true}' });
  await fetch(`${origin}/orders?page=2`);
  await fetch(`${origin}/orders?page=3`);
}

const open = (page: Page, origin: string, hash = '#/verification', lang = 'en') => page.goto(`${origin}/mockserver/dashboard/?lang=${lang}${hash}`);

test('verifies a request, then a count with a response matcher, and shows the report of a failure', async ({ page, ownServer }) => {
  await traffic(ownServer.origin);
  await open(page, ownServer.origin);
  await page.getByLabel('Path').fill('/login');
  await page.getByText('Headers, query and body').click();
  await page.getByLabel('Body').first().fill('{"user":"ann"}');
  await page.getByRole('main').getByRole('button', { name: 'Verify', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Verified: the server received matching requests' })).toBeVisible();
  await expect(page.locator('.verify-code-text')).toContainText('"json": {');

  await page.getByLabel('Path').fill('/orders');
  await page.getByLabel('Body').first().fill('');
  await page.getByLabel('Status code').fill('201');
  await page.getByLabel('Received').selectOption('exactly');
  await page.getByLabel('Times').fill('2');
  await page.getByRole('main').getByRole('button', { name: 'Verify', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Verified' })).toBeVisible();

  await page.getByLabel('Times').fill('3');
  await page.getByRole('main').getByRole('button', { name: 'Verify', exact: true }).click();
  const failure = page.getByRole('alert');
  await expect(failure).toContainText("Verification failed. The server's report:");
  await expect(failure).toContainText('not found exactly 3 times');

  await page.getByLabel('Received').selectOption('between');
  await page.getByLabel('To', { exact: true }).fill('1');
  await expect(page.getByText('The upper bound is below the lower one.')).toBeVisible();
  await expect(page.getByRole('main').getByRole('button', { name: 'Verify', exact: true })).toBeDisabled();
});

test('verifies requests in order, and fails the reversed order', async ({ page, ownServer }) => {
  await traffic(ownServer.origin);
  await open(page, ownServer.origin);
  await page.getByRole('tab', { name: 'Requests in order' }).click();
  await page.getByRole('group', { name: 'Step 1' }).getByLabel('Path').fill('/login');
  await page.getByRole('group', { name: 'Step 2' }).getByLabel('Path').fill('/orders');
  await page.getByRole('main').getByRole('button', { name: 'Verify', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'received the requests in this order' })).toBeVisible();
  await page.getByRole('button', { name: 'Add a step' }).click();
  await page.getByRole('group', { name: 'Step 3' }).getByLabel('Path').fill('/login');
  await page.getByRole('main').getByRole('button', { name: 'Verify', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Request sequence not found');
  await page.getByRole('group', { name: 'Step 3' }).getByRole('button', { name: 'Remove' }).click();
  await expect(page.getByRole('group', { name: 'Step 3' })).toHaveCount(0);
  await page.getByRole('tab', { name: 'curl' }).click();
  await expect(page.locator('.verify-code-text')).toContainText('/mockserver/verifySequence');
});

test('the link fills the form from a search and a logged request', async ({ page, ownServer }) => {
  await traffic(ownServer.origin);
  const request = JSON.stringify({ method: 'GET', path: '/orders', queryStringParameters: { page: ['2'] } });
  await open(page, ownServer.origin, `#/verification?q=${encodeURIComponent('status:201')}&request=${encodeURIComponent(request)}`);
  await expect(page.getByLabel('Path')).toHaveValue('/orders');
  await expect(page.getByLabel('Query parameters')).toHaveValue('page=2');
  await expect(page.getByLabel('Status code')).toHaveValue('201');
  await page.getByRole('main').getByRole('button', { name: 'Verify', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Verified' })).toBeVisible();
});

test('Verify speaks Russian', async ({ page, ownServer }) => {
  await open(page, ownServer.origin, '#/verification', 'ru');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Проверка запросов');
  await page.getByLabel('Путь').fill('/nothing');
  await page.getByRole('button', { name: 'Проверить', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Проверка не пройдена');
});

test('verifies with a status range, and writes the verification in Java and as programs', async ({ page, ownServer }) => {
  await traffic(ownServer.origin);
  await open(page, ownServer.origin);
  await page.getByLabel('Path').fill('/orders');
  await page.getByLabel('Status code').fill('2xx');
  await page.getByRole('main').getByRole('button', { name: 'Verify', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Verified' })).toBeVisible();
  await page.getByLabel('Status code').fill('>= 400');
  await page.getByRole('main').getByRole('button', { name: 'Verify', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText("Verification failed. The server's report:");
  await page.getByLabel('Status code').fill('2x');
  await expect(page.getByText('Write a status code (201), a class (4xx) or a comparison (>= 500).')).toBeVisible();
  await page.getByLabel('Status code').fill('>= 400');
  await page.getByRole('tab', { name: 'Java' }).click();
  await expect(page.locator('.verify-code-text')).toContainText('.withStatusCodeRange(">= 400")');
  await expect(page.locator('.verify-code-text')).toContainText('VerificationTimes.atLeast(1)');
  for (const [tab, text] of <[string, string][]>[['Node.js', 'const verification'], ['Python', 'urllib.request'], ['Go', 'http.NewRequest'], ['C#', 'HttpClient'], ['Ruby', 'Net::HTTP'], ['Rust', 'reqwest']]) {
    await page.getByRole('tab', { name: tab, exact: true }).click();
    await expect(page.locator('.verify-code-text')).toContainText(text);
    await expect(page.locator('.verify-code-text')).toContainText('/mockserver/verify"');
  }
});

test('the live view opens Verify filled from a received request', async ({ page, ownServer }) => {
  await traffic(ownServer.origin);
  await open(page, ownServer.origin, '#/dashboard');
  const received = page.getByRole('region', { name: 'Received requests' });
  await received.getByRole('button', { name: /\/orders/ }).first().click();
  await received.getByRole('button', { name: 'Verify this request' }).click();
  await expect(page).toHaveURL(/#\/verification\?request=/);
  await expect(page.getByLabel('Path')).toHaveValue('/orders');
  await page.getByRole('main').getByRole('button', { name: 'Verify', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Verified' })).toBeVisible();
});
