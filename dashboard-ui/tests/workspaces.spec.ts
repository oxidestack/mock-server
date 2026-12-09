// Workspaces: made, switched, renamed and closed, each with its own view and, optionally, its own server; kept across a
// reload and shared with the browser's other tabs. And the page URL's target parameters with their notices.
import { expect, test } from './server.ts';

test('workspaces keep their own view, are renamed and closed, and survive a reload', async ({ page, server }) => {
  await page.goto(`${server.origin}/mockserver/dashboard/?lang=en#/slo`);
  const tabs = page.getByRole('tablist', { name: 'Workspaces' });
  await expect(tabs).toBeHidden();
  await page.getByRole('banner').getByRole('button', { name: 'New workspace' }).click();
  await expect(page).toHaveURL(/#\/dashboard$/);
  await expect(tabs.getByRole('tab')).toHaveText(['Workspace 1', 'Workspace 2']);
  await expect(tabs.getByRole('tab', { name: 'Workspace 2' })).toHaveAttribute('aria-selected', 'true');
  const top = async () => (await tabs.boundingBox())!.y;
  const before = await top();
  await tabs.getByRole('tab', { name: 'Workspace 1' }).click();
  await expect(page).toHaveURL(/#\/slo$/);
  // Switching never moves the tabs under the pointer (a double click would land beside the tab).
  expect(await top()).toBe(before);
  await tabs.getByRole('tab', { name: 'Workspace 2' }).dblclick();
  const input = tabs.getByRole('textbox', { name: 'Workspace name' });
  await input.fill('Payments');
  await input.press('Enter');
  await expect(tabs.getByRole('tab', { name: 'Payments' })).toBeVisible();
  await tabs.getByRole('tab', { name: 'Payments' }).dblclick();
  await tabs.getByRole('textbox', { name: 'Workspace name' }).fill('Nope');
  await tabs.getByRole('textbox', { name: 'Workspace name' }).press('Escape');
  await expect(tabs.getByRole('tab', { name: 'Payments' })).toBeVisible();
  await page.reload();
  await expect(tabs.getByRole('tab')).toHaveText(['Workspace 1', 'Payments']);
  await tabs.getByRole('button', { name: 'Close Workspace 1' }).click();
  await expect(tabs).toBeHidden();
  await expect(page).toHaveURL(/#\/dashboard$/);
});

test('another tab sees new workspaces and keeps its own active one', async ({ context, server }) => {
  const one = await context.newPage();
  const two = await context.newPage();
  await one.goto(`${server.origin}/mockserver/dashboard/?lang=en#/audit`);
  await two.goto(`${server.origin}/mockserver/dashboard/?lang=en#/audit`);
  await one.getByRole('banner').getByRole('button', { name: 'New workspace' }).click();
  await expect(two.getByRole('tablist', { name: 'Workspaces' }).getByRole('tab')).toHaveText(['Workspace 1', 'Workspace 2']);
  await expect(two.getByRole('tab', { name: 'Workspace 1' })).toHaveAttribute('aria-selected', 'true');
  await expect(two).toHaveURL(/#\/audit$/);
});

test('a workspace talks to a server of its own once it answers, and follows the URL again', async ({ page, server, ownServer }) => {
  await page.goto(`${server.origin}/mockserver/dashboard/?lang=en`);
  await page.getByRole('banner').getByRole('button', { name: 'New workspace' }).click();
  await page.getByRole('button', { name: 'Server of Workspace 2' }).click();
  const dialog = page.getByRole('dialog', { name: 'Server of Workspace 2' });
  await dialog.getByLabel('Host').fill('http://x');
  await expect(dialog).toContainText('not a URL');
  await expect(dialog.getByRole('button', { name: 'Check and use' })).toBeDisabled();
  await dialog.getByLabel('Host').fill('127.0.0.1');
  await dialog.getByLabel('Port').fill('1');
  await dialog.getByRole('button', { name: 'Check and use' }).click();
  await expect(dialog.getByRole('alert')).toContainText('No answer the browser could read');
  await dialog.getByLabel('Port').fill(new URL(ownServer.origin).port);
  await dialog.getByRole('button', { name: 'Check and use' }).click();
  await expect(dialog).toBeHidden();
  const chip = page.getByRole('banner').getByRole('status');
  await expect(chip).toHaveAttribute('title', `Live feed from ${ownServer.origin}/`);
  await expect(chip).toHaveText('Connected');
  const tabs = page.getByRole('tablist', { name: 'Workspaces' });
  await expect(tabs.getByRole('tab', { name: /Workspace 2/ })).toContainText(new URL(ownServer.origin).host);
  await tabs.getByRole('tab', { name: /Workspace 1/ }).click();
  await expect(chip).toHaveAttribute('title', `Live feed from ${server.origin}/`);
  await page.getByRole('button', { name: 'Server of Workspace 2' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Follow the page URL' }).click();
  await tabs.getByRole('tab', { name: /Workspace 2/ }).click();
  await expect(chip).toHaveAttribute('title', `Live feed from ${server.origin}/`);
});

test('the page URL names the target; another host and invalid values are noticed', async ({ page, server }) => {
  const port = new URL(server.origin).port;
  await page.goto(`${server.origin}/mockserver/dashboard/?lang=en&host=localhost&port=${port}`);
  const foreign = page.getByRole('alert').filter({ hasText: 'points the dashboard at' });
  await expect(foreign).toContainText(`localhost:${port}`);
  await expect(page.getByRole('banner').getByRole('status')).toHaveAttribute('title', `Live feed from http://localhost:${port}/`);
  await foreign.getByRole('button', { name: "Use this page's own server" }).click();
  await expect(page).toHaveURL(new RegExp(`/mockserver/dashboard/\\?lang=en#/`));
  await expect(foreign).toBeHidden();
  await page.goto(`${server.origin}/mockserver/dashboard/?lang=en&port=99999&basePath=../x`);
  await expect(page.getByRole('status').filter({ hasText: 'invalid' })).toHaveText(/parameters port, basePath are invalid/);
  await expect(page.getByRole('banner').getByRole('status')).toHaveText('Connected');
});
