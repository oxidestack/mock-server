// Library against real servers: the import form, export in several formats (shown, copied, downloaded), LLM
// cassettes recorded from forwarded traffic, loaded and removed, WASM modules (the off state, then upload, try and
// delete on a server started with WASM on), gRPC descriptors uploaded and cleared, and the view in Russian.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { dispose, expect, startServer, test } from './server.ts';

const put = (origin: string, path: string, body: unknown) => fetch(`${origin}/mockserver/${path}`, { method: 'PUT', body: JSON.stringify(body) });
const open = (page: Page, origin: string, tab = '', lang = 'en') => page.goto(`${origin}/mockserver/dashboard/?lang=${lang}#/library${tab === '' ? '' : `?tab=${tab}`}`);
const fixture = (path: string) => readFileSync(new URL(`../../tests/files/${path}`, import.meta.url));

test('imports through the shared form and exports in the formats a scope offers', async ({ page, ownServer, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await put(ownServer.origin, 'expectation', { httpRequest: { path: '/lib' }, httpResponse: { body: 'ok' } });
  await open(page, ownServer.origin);
  await expect(page.getByRole('tab', { name: 'Import' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('tabpanel', { name: 'Import' }).locator('form.import-form')).toBeVisible();

  await page.getByRole('tab', { name: 'Export' }).click();
  const panel = page.getByRole('tabpanel', { name: 'Export' });
  await panel.getByRole('button', { name: 'Show' }).click();
  await expect(panel.getByLabel('Exported text')).toContainText('"/lib"');
  await panel.getByLabel('Format').selectOption('python');
  await panel.getByRole('button', { name: 'Show' }).click();
  await expect(panel.getByLabel('Exported text')).toContainText('/lib');
  await panel.getByRole('button', { name: 'Copy' }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('/lib');
  await panel.getByLabel('Format').selectOption('bruno');
  await expect(panel.getByText(/not every matching rule a mock has/)).toBeVisible();
  await expect(panel.getByRole('button', { name: 'Show' })).toHaveCount(0);
  const download = page.waitForEvent('download');
  await panel.getByRole('button', { name: 'Download' }).click();
  expect((await download).suggestedFilename()).toBe('active-expectations.zip');
  await panel.getByLabel('What to export').selectOption('logs');
  await expect(panel.getByLabel('Format')).toHaveValue('log_entries');
});

test('writes code that verifies the received requests, in seven languages', async ({ page, ownServer }) => {
  await put(ownServer.origin, 'expectation', { httpRequest: { path: '/seen' }, httpResponse: { body: 'ok' } });
  await fetch(`${ownServer.origin}/seen?a=1`);
  await open(page, ownServer.origin, 'export');
  const panel = page.getByRole('tabpanel', { name: 'Export' });
  await panel.getByLabel('What to export').selectOption('requests');
  await expect(panel.getByLabel('Format').locator('option[value^="verify_"]')).toHaveCount(7);
  await panel.getByLabel('Format').selectOption('verify_java');
  await panel.getByRole('button', { name: 'Show' }).click();
  await expect(panel.getByLabel('Exported text')).toContainText('MockServerClient');
  await expect(panel.getByLabel('Exported text')).toContainText('"/seen"');
  await panel.getByLabel('Format').selectOption('verify_python');
  await panel.getByRole('button', { name: 'Show' }).click();
  await expect(panel.getByLabel('Exported text')).toContainText('/mockserver/verify');
  const download = page.waitForEvent('download');
  await panel.getByRole('button', { name: 'Download' }).click();
  expect((await download).suggestedFilename()).toBe('requests-verification.py');
});

test('records a cassette from forwarded traffic, loads it and removes it from the list', async ({ page, ownServer }) => {
  const origin = ownServer.origin;
  const port = new URL(origin).port;
  await open(page, origin, 'cassettes');
  const file = join(ownServer.cwd, 'run.json');
  const record = page.getByRole('form', { name: 'Record' });
  await record.getByLabel('File on the server').fill(file);
  await record.getByRole('button', { name: 'Record' }).click();
  await expect(page.getByText(/No recorded traffic found/)).toBeVisible();

  await put(origin, 'expectation', { httpRequest: { path: '/up' }, httpResponse: { body: '{"ok":true}' } });
  await put(origin, 'expectation', { httpRequest: { path: '/llm' }, httpOverrideForwardedRequest: { requestOverride: { path: '/up', headers: { Host: [`127.0.0.1:${port}`] } } } });
  await fetch(`${origin}/llm`, { method: 'POST', body: '{"q":1}' });
  await record.getByRole('button', { name: 'Record' }).click();
  await expect(page.getByText(/written to the file/)).toBeVisible();
  const list = page.getByRole('table', { name: 'Cassettes' });
  await expect(list.getByRole('row', { name: 'run.json' })).toContainText('recorded');

  await put(origin, 'reset', {});
  const load = page.getByRole('form', { name: 'Load' });
  await load.getByLabel('File on the server').fill(file);
  await load.getByRole('button', { name: 'Load' }).click();
  await expect(page.getByText(/mocks? loaded/)).toBeVisible();
  await expect(list.getByRole('row', { name: 'run.json' })).toContainText('loaded');
  await page.getByRole('button', { name: 'Remove run.json from the list' }).click();
  await expect(page.getByText('No cassettes yet', { exact: false })).toBeVisible();
});

test('WASM: the off state, then upload, try and delete a module on a server with WASM on', async ({ page, server }) => {
  await open(page, server.origin, 'wasm');
  await expect(page.getByText(/WASM is off on this server/)).toBeVisible();

  const wasm = await startServer({ MOCKSERVER_WASM_ENABLED: 'true' });
  try {
    await open(page, wasm.origin, 'wasm');
    await expect(page.getByText('No modules loaded.')).toBeVisible();
    const upload = page.getByRole('form', { name: 'Upload' });
    await upload.getByLabel('Name').fill('orders');
    await upload.getByLabel('Module file').setInputFiles({ name: 'match-request-v2.wasm', mimeType: 'application/wasm', buffer: fixture('wasm/match-request-v2.wasm') });
    await upload.getByRole('button', { name: 'Upload' }).click();
    await expect(page.getByRole('list', { name: 'WASM modules' }).getByText('orders')).toBeVisible();
    const tryIt = page.getByRole('form', { name: 'Try a module' });
    await tryIt.getByLabel('Sample request').fill(JSON.stringify({ method: 'POST', path: '/orders', queryStringParameters: { tenant: ['acme'] }, cookies: { session: 'abc123' }, body: '{}' }));
    await tryIt.getByRole('button', { name: 'Try it' }).click();
    await expect(tryIt.getByLabel('Result')).toHaveText('The module matches this request.');
    await tryIt.getByLabel('Sample request').fill('{"method":"GET","path":"/orders"}');
    await tryIt.getByRole('button', { name: 'Try it' }).click();
    await expect(tryIt.getByLabel('Result')).toHaveText('The module does not match this request.');
    await page.getByRole('button', { name: 'Delete module orders' }).click();
    await expect(page.getByText('No modules loaded.')).toBeVisible();
  } finally {
    await dispose(wasm);
  }
});

test('uploads gRPC descriptors, lists their services and clears them', async ({ page, ownServer }) => {
  await open(page, ownServer.origin, 'grpc');
  await expect(page.getByText('No descriptors uploaded.')).toBeVisible();
  const form = page.getByRole('form', { name: 'Upload' });
  await form.getByLabel('Descriptor set').setInputFiles({ name: 'greeting.dsc', mimeType: 'application/octet-stream', buffer: fixture('grpc/greeting.dsc') });
  await form.getByRole('button', { name: 'Upload' }).click();
  const table = page.getByRole('table', { name: 'gRPC services' });
  await expect(table.locator('tbody tr').first()).toBeVisible();
  await page.getByRole('button', { name: 'Clear all' }).click();
  await page.getByRole('dialog', { name: 'Clear all' }).getByRole('button', { name: 'Clear all' }).click();
  await expect(page.getByText('No descriptors uploaded.')).toBeVisible();
});

test('Library speaks Russian', async ({ page, server }) => {
  await open(page, server.origin, 'export', 'ru');
  await expect(page.getByRole('tab', { name: 'Экспорт' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByLabel('Что экспортировать')).toBeVisible();
});
