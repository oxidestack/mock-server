// "Create from this" against a real server: a received request in the live view starts a breakpoint for its method
// and path; a request in Traffic starts chaos for the host it named, and a new mock. An item that lacks what it needs
// says why (unit-tested in src/lib/handoffs.test.ts).
import { expect, test } from './server.ts';

const put = (origin: string, path: string, body: unknown) => fetch(`${origin}/mockserver/${path}`, { method: 'PUT', body: JSON.stringify(body) });

test('a received request starts a breakpoint for its method and path', async ({ page, ownServer }) => {
  await put(ownServer.origin, 'expectation', { httpRequest: { path: '/orders/.*' }, httpResponse: { statusCode: 200 } });
  await fetch(`${ownServer.origin}/orders/7`, { method: 'DELETE' });
  await page.goto(`${ownServer.origin}/mockserver/dashboard/?lang=en#/dashboard`);
  const received = page.getByRole('region', { name: 'Received requests', exact: true });
  await received.getByRole('listitem').filter({ hasText: '/orders/7' }).getByRole('button').click();
  await received.getByRole('button', { name: 'Create from this' }).click();
  await page.getByRole('menuitem', { name: 'A breakpoint for this method and path' }).click();
  await expect(page).toHaveURL(/#\/breakpoints\?method=DELETE&path=%2Forders%2F7/);
  await expect(page.getByLabel('Path (regular expression)')).toHaveValue('/orders/7');
});

test('a request in Traffic starts chaos for its host, or a new mock', async ({ page, ownServer }) => {
  await put(ownServer.origin, 'expectation', { httpRequest: { path: '/pay' }, httpResponse: { statusCode: 202 } });
  await fetch(`${ownServer.origin}/pay`, { method: 'POST' });
  await page.goto(`${ownServer.origin}/mockserver/dashboard/?lang=en#/traffic`);
  await page.getByRole('listbox', { name: 'Requests' }).getByRole('option', { name: /\/pay/ }).click();
  const details = page.getByRole('region', { name: 'Request details' });
  await details.getByRole('button', { name: 'Create from this' }).click();
  await page.getByRole('menuitem', { name: 'Chaos for 127.0.0.1' }).click();
  await expect(page).toHaveURL(/#\/chaos\?host=127\.0\.0\.1/);
  await expect(page.getByLabel('Target host')).toHaveValue('127.0.0.1');

  await page.goBack();
  await page.getByRole('listbox', { name: 'Requests' }).getByRole('option', { name: /\/pay/ }).click();
  await page.getByRole('region', { name: 'Request details' }).getByRole('button', { name: 'Create from this' }).click();
  await page.getByRole('menuitem', { name: 'A mock' }).click();
  await expect(page).toHaveURL(/#\/composer/);
  await expect(page.getByLabel('Path', { exact: true }).first()).toHaveValue('/pay');
});

test('the menu speaks Russian', async ({ page, ownServer }) => {
  await fetch(`${ownServer.origin}/x`, { headers: {} });
  await page.goto(`${ownServer.origin}/mockserver/dashboard/?lang=ru#/traffic`);
  await page.getByRole('listbox').getByRole('option', { name: /\/x/ }).click();
  await page.getByRole('button', { name: 'Создать на основе' }).click();
  await expect(page.getByRole('menuitem', { name: /Точку останова/ })).toBeEnabled();
  await expect(page.getByRole('menuitem', { name: /Проверку этого запроса/ })).toBeVisible();
});
