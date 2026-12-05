// The live view against a real server: its four panels fill from the live feed and follow new traffic, each panel
// searches, the request filter narrows what the server sends, an expectation is deleted from its details, and an
// unmatched request says why it did not match.
import type { Page } from '@playwright/test';
import { expect, test } from './server.ts';

async function seed(origin: string): Promise<void> {
  await fetch(`${origin}/mockserver/mode?mode=SIMULATE`, { method: 'PUT' });
  await fetch(`${origin}/mockserver/expectation`, {
    method: 'PUT',
    body: JSON.stringify({ httpRequest: { method: 'GET', path: '/hello' }, httpResponse: { statusCode: 200, body: 'hi' } }),
  });
  await fetch(`${origin}/hello`);
  await fetch(`${origin}/nomatch`, { method: 'POST', body: '{"a":1}' });
}

const panel = (page: Page, name: string) => page.getByRole('region', { name, exact: true });

test('the panels fill from the live feed and follow new requests', async ({ page, ownServer }) => {
  await seed(ownServer.origin);
  await page.goto(`${ownServer.origin}/mockserver/dashboard/?lang=en#/dashboard`);
  const expectations = panel(page, 'Active expectations');
  await expect(expectations.getByRole('listitem')).toHaveCount(1);
  await expect(expectations.getByRole('listitem')).toContainText('/hello');
  await expect(expectations.locator('.chip').first()).toHaveText('1');
  const received = panel(page, 'Received requests');
  await expect(received.getByRole('listitem')).toHaveCount(2);
  await expect(received.getByRole('listitem').last()).toContainText('/nomatch');
  await expect(panel(page, 'Log messages').getByRole('listitem').filter({ hasText: 'NO_MATCH_RESPONSE' })).toHaveCount(1);
  await fetch(`${ownServer.origin}/later`);
  await expect(received.getByRole('listitem').last()).toContainText('/later', { timeout: 5000 });
  await expect(page.locator('.view-failed')).toHaveCount(0);
});

test('an unmatched request says why it did not match', async ({ page, ownServer }) => {
  await seed(ownServer.origin);
  await page.goto(`${ownServer.origin}/mockserver/dashboard/?lang=en#/dashboard`);
  const received = panel(page, 'Received requests');
  await received.getByRole('listitem').filter({ hasText: '/nomatch' }).getByRole('button').click();
  await received.getByRole('button', { name: "Why didn't it match?" }).click();
  const dialog = page.getByRole('dialog', { name: 'Why the request did not match' });
  await expect(dialog).toContainText("Compared with the server's 1 expectation:");
  await expect(dialog).toContainText('closest');
  await expect(dialog).toContainText('Differs in 2 fields');
  await expect(dialog.getByText('method', { exact: true })).toBeVisible();
});

test('each panel searches, and reports an operator it cannot use', async ({ page, ownServer }) => {
  await seed(ownServer.origin);
  await page.goto(`${ownServer.origin}/mockserver/dashboard/?lang=en#/dashboard`);
  const received = panel(page, 'Received requests');
  await expect(received.getByRole('listitem')).toHaveCount(2);
  await received.getByRole('searchbox').fill('status:4xx');
  await expect(received.getByRole('listitem')).toHaveCount(1);
  await expect(received.locator('.chip').first()).toHaveText('1 / 2');
  const expectations = panel(page, 'Active expectations');
  await expectations.getByRole('searchbox').fill('status:500');
  await expect(expectations).toContainText('This panel cannot search by status:');
  await page.reload();
  await expect(panel(page, 'Received requests').getByRole('searchbox')).toHaveValue('status:4xx');
});

test('the request filter narrows what the server sends', async ({ page, ownServer }) => {
  await seed(ownServer.origin);
  await page.goto(`${ownServer.origin}/mockserver/dashboard/?lang=en#/dashboard`);
  const received = panel(page, 'Received requests');
  await expect(received.getByRole('listitem')).toHaveCount(2);
  await page.keyboard.press('ControlOrMeta+Shift+F');
  const filter = page.getByRole('region', { name: 'Request filter' });
  await filter.getByLabel('Path or regex').fill('/hello');
  await expect(filter.getByRole('checkbox', { name: 'Filter on' })).toBeChecked();
  await expect(received.getByRole('listitem')).toHaveCount(1);
  await expect(received.getByRole('listitem')).toContainText('/hello');
  await filter.getByRole('checkbox', { name: 'Filter on' }).uncheck();
  await expect(received.getByRole('listitem')).toHaveCount(2);
});

test('an expectation is deleted from its details', async ({ page, ownServer }) => {
  await seed(ownServer.origin);
  await page.goto(`${ownServer.origin}/mockserver/dashboard/?lang=en#/dashboard`);
  const expectations = panel(page, 'Active expectations');
  await expectations.getByRole('listitem').getByRole('button').click();
  await expect(expectations.getByRole('region', { name: 'Details' })).toContainText('"path": "/hello"');
  await expectations.getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Expectation deleted' })).toBeVisible();
  await expect(expectations.getByRole('listitem')).toHaveCount(0);
  await expect(expectations).toContainText('No expectations yet.');
});

test('Ctrl+K searches the log, and the splitters move from the keyboard and are kept', async ({ page, server }) => {
  await page.goto(`${server.origin}/mockserver/dashboard/?lang=en#/get-started`);
  await page.keyboard.press('ControlOrMeta+k');
  await expect(page).toHaveURL(/#\/dashboard$/);
  await expect(panel(page, 'Log messages').getByRole('searchbox')).toBeFocused();
  const columns = page.getByRole('separator', { name: 'Width of the columns' });
  await columns.focus();
  await page.keyboard.press('ArrowRight');
  await expect(columns).toHaveAttribute('aria-valuenow', '52');
  await page.reload();
  await expect(page.getByRole('separator', { name: 'Width of the columns' })).toHaveAttribute('aria-valuenow', '52');
});

test('the live view speaks Russian', async ({ page, server }) => {
  await page.goto(`${server.origin}/mockserver/dashboard/?lang=ru#/dashboard`);
  await expect(page.getByRole('heading', { name: 'Полученные запросы' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Фильтр запросов' })).toBeVisible();
});
