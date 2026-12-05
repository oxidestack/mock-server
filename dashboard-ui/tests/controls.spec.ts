// The shell's controls: the operating mode, the Clear menu and its shortcut, the server configuration dialog.
import { expect, test } from './server.ts';

async function expectations(origin: string): Promise<unknown[]> {
  const response = await fetch(`${origin}/mockserver/retrieve?type=active_expectations&format=json`, { method: 'PUT' });
  return (await response.json()) as unknown[];
}

test('the operating mode is read and changed', async ({ page, ownServer }) => {
  await page.goto(`${ownServer.origin}/mockserver/dashboard/?lang=en`);
  const mode = page.getByRole('combobox', { name: 'Operating mode' });
  await expect(mode).toHaveValue('SPY');
  await mode.selectOption('SIMULATE');
  await expect(page.getByRole('status').filter({ hasText: 'Mode changed to SIMULATE' })).toBeVisible();
  const answer = await (await fetch(`${ownServer.origin}/mockserver/mode`)).json();
  expect(answer.mode).toBe('SIMULATE');
  await page.reload();
  await expect(mode).toHaveValue('SIMULATE');
});

test('the Clear menu asks first, then clears the expectations, and Ctrl+Shift+L asks to clear the logs', async ({ page, ownServer }) => {
  await fetch(`${ownServer.origin}/mockserver/expectation`, {
    method: 'PUT',
    body: JSON.stringify({ httpRequest: { path: '/a' }, httpResponse: { statusCode: 204 } }),
  });
  expect(await expectations(ownServer.origin)).toHaveLength(1);
  await page.goto(`${ownServer.origin}/mockserver/dashboard/?lang=en`);
  await page.getByRole('button', { name: 'Clear', exact: true }).click();
  await page.getByRole('menuitem', { name: /^Clear the expectations/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Clear the expectations' });
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  expect(await expectations(ownServer.origin)).toHaveLength(1);
  await page.getByRole('button', { name: 'Clear', exact: true }).click();
  await page.getByRole('menuitem', { name: /^Clear the expectations/ }).click();
  await dialog.getByRole('button', { name: 'Delete them' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Expectations cleared' })).toBeVisible();
  expect(await expectations(ownServer.origin)).toHaveLength(0);
  await page.keyboard.press('ControlOrMeta+Shift+L');
  await expect(page.getByRole('dialog', { name: 'Clear the logs' })).toBeVisible();
});

test('the configuration dialog changes a setting and shows the server', async ({ page, ownServer }) => {
  await page.goto(`${ownServer.origin}/mockserver/dashboard/?lang=en`);
  await page.getByRole('button', { name: 'Server configuration' }).click();
  const dialog = page.getByRole('dialog', { name: 'Server configuration' });
  const hint = dialog.getByRole('checkbox', { name: /closest expectation/ });
  await expect(hint).toBeChecked();
  await hint.uncheck();
  await expect(page.getByRole('status').filter({ hasText: 'closestMatchHintEnabled applied' })).toBeVisible();
  const config = await (await fetch(`${ownServer.origin}/mockserver/configuration`)).json();
  expect(config.closestMatchHintEnabled).toBe(false);
  await dialog.getByRole('searchbox', { name: 'Filter by name' }).fill('dnsPort');
  await expect(dialog.getByRole('row')).toHaveCount(1);
  await dialog.getByRole('tab', { name: 'Server' }).click();
  await expect(dialog).toContainText(new URL(ownServer.origin).port);
  await expect(dialog).toContainText(`curl -x http://127.0.0.1:${new URL(ownServer.origin).port}`);
  await expect(dialog.getByRole('button', { name: 'Download the CA certificate' })).toBeVisible();
  await expect(dialog.getByRole('cell', { name: 'mockserver.logLevel', exact: true })).toBeVisible();
  await dialog.getByRole('textbox', { name: 'Bind another port' }).fill('0');
  await dialog.getByRole('button', { name: 'Bind', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Now listening on' })).toBeVisible();
});

test('in Russian, the configuration dialog speaks Russian', async ({ page, server }) => {
  await page.goto(`${server.origin}/mockserver/dashboard/?lang=ru`);
  await page.getByRole('button', { name: 'Настройки сервера' }).click();
  await expect(page.getByRole('dialog', { name: 'Настройки сервера' })).toContainText('Уровень журналирования');
});
