// Audit against real servers: the off state of a default server and its reads switch; a server started with the
// audit trail on lists control-plane changes newest first, searches them, and records reads once asked to.
import { dispose, expect, startServer, test } from './server.ts';

test('a server without the audit trail says how to start one, and the reads switch changes the setting', async ({ page, server }) => {
  await page.goto(`${server.origin}/mockserver/dashboard/?lang=en#/audit`);
  await expect(page.getByText('Audit trail off')).toBeVisible();
  await expect(page.getByText(/The audit trail is off\. Start the server with controlPlaneAuditEnabled=true/)).toBeVisible();
  const reads = page.getByRole('checkbox', { name: 'Also record reads' });
  await expect(reads).not.toBeChecked();
  await reads.check();
  await expect(page.getByText('Reads are recorded too.')).toBeVisible();
  const config = (await (await fetch(`${server.origin}/mockserver/configuration`)).json()) as { controlPlaneAuditReads: boolean };
  expect(config.controlPlaneAuditReads).toBe(true);
  await reads.uncheck();
  await expect(page.getByText('Reads are no longer recorded.')).toBeVisible();
});

test('lists, searches and refreshes the audit trail of a server that keeps one', async ({ page }) => {
  const audited = await startServer({ MOCKSERVER_CONTROL_PLANE_AUDIT_ENABLED: 'true' });
  try {
    const put = (path: string, body: unknown) => fetch(`${audited.origin}/mockserver/${path}`, { method: 'PUT', body: JSON.stringify(body) });
    await put('expectation', { httpRequest: { path: '/a' }, httpResponse: {} });
    await put('clear', { path: '/a' });
    await page.goto(`${audited.origin}/mockserver/dashboard/?lang=en#/audit`);
    await expect(page.getByText('Audit trail on')).toBeVisible();
    const table = page.getByRole('table', { name: 'Audit trail' });
    await expect(table.getByText('Created or updated expectations')).toBeVisible();
    await expect(table.getByText('Cleared expectations or recorded requests')).toBeVisible();
    await expect(table.locator('tbody tr').first()).toContainText('clear');
    await page.getByRole('searchbox', { name: 'Search every column' }).fill('expectation created');
    await expect(table.locator('tbody tr')).toHaveCount(1);
    await page.getByRole('searchbox', { name: 'Search every column' }).fill('nothing-like-this');
    await expect(page.getByText('No entry matches the search.')).toBeVisible();
    await page.getByRole('searchbox', { name: 'Search every column' }).fill('');
    await put('reset', {});
    await page.getByRole('button', { name: 'Refresh' }).click();
    await expect(table.getByText('Reset all expectations, recorded requests and state')).toBeVisible();
    await expect(page.getByText(/^\d+ entr(y|ies)$/)).toBeVisible();
  } finally {
    await dispose(audited);
  }
});

test('Audit speaks Russian', async ({ page, server }) => {
  await page.goto(`${server.origin}/mockserver/dashboard/?lang=ru#/audit`);
  await expect(page.getByText('Аудит выключен')).toBeVisible();
  await expect(page.getByRole('checkbox', { name: 'Записывать и чтения' })).toBeVisible();
});
