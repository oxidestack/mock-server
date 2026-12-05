// The Tools menu against a real server: the clock frozen, moved on and reset; an importer opening on its format; a
// CRUD resource registered and answering; the file store; two requests compared with a header left out; the server's
// mocks as a baseline; and the menu in Russian.
import type { Page } from '@playwright/test';
import { expect, test } from './server.ts';

const api = (origin: string, path: string, init: RequestInit = {}) => fetch(`${origin}/mockserver/${path}`, init);
const home = (page: Page, origin: string, lang = 'en') => page.goto(`${origin}/mockserver/dashboard/?lang=${lang}#/`);
const tool = async (page: Page, name: RegExp) => {
  await page.getByRole('button', { name: 'Tools' }).click();
  await page.getByRole('menuitem', { name }).click();
};

test('freezes the server clock, moves it on and resets it', async ({ page, ownServer }) => {
  await home(page, ownServer.origin);
  await tool(page, /^Server clock/);
  const dialog = page.getByRole('dialog', { name: 'Server clock' });
  await expect(dialog.getByText('Live', { exact: true })).toBeVisible();
  await expect(dialog.getByText('Freeze the clock to move it on.')).toBeVisible();
  await dialog.getByRole('button', { name: 'Freeze now' }).click();
  await expect(dialog.getByText('Frozen', { exact: true })).toBeVisible();
  const before = (await (await api(ownServer.origin, 'clock')).json()) as { currentEpochMillis?: number; frozen: boolean };
  expect(before.frozen).toBe(true);
  const form = dialog.getByRole('form', { name: 'Move on' });
  await form.getByLabel('By').fill('2');
  await form.getByLabel('Unit').selectOption('h');
  await form.getByRole('button', { name: 'Move on' }).click();
  await expect.poll(async () => ((await (await api(ownServer.origin, 'clock')).json()) as { currentEpochMillis: number }).currentEpochMillis - (before.currentEpochMillis ?? 0)).toBeGreaterThanOrEqual(7_200_000);
  await dialog.getByRole('button', { name: 'Back to the real time' }).click();
  await expect(dialog.getByText('Live', { exact: true })).toBeVisible();
});

test('opens an importer on the format chosen', async ({ page, ownServer }) => {
  await home(page, ownServer.origin);
  await tool(page, /^Import WSDL/);
  const dialog = page.getByRole('dialog', { name: 'Import WSDL' });
  await expect(dialog.locator('form.import-form')).toBeVisible();
});

test('registers a CRUD resource that answers at once', async ({ page, ownServer }) => {
  await home(page, ownServer.origin);
  await tool(page, /^CRUD resource/);
  const dialog = page.getByRole('dialog', { name: 'CRUD resource' });
  await dialog.getByLabel('Base path').fill('pets');
  await expect(dialog.getByText('The base path starts with /')).toBeVisible();
  await dialog.getByLabel('Base path').fill('/pets');
  await dialog.getByLabel('Starting items (JSON array)').fill('[{"id":1,"name":"Rex"},{"name":"no id"}]');
  await dialog.getByRole('button', { name: 'Register' }).click();
  await expect(dialog.getByText('/pets answers now, with 1 item.')).toBeVisible();
  const pets = (await (await fetch(`${ownServer.origin}/pets`)).json()) as { name: string }[];
  expect(pets.map((p) => p.name)).toEqual(['Rex']);
});

test('stores, shows and deletes a file', async ({ page, ownServer }) => {
  await home(page, ownServer.origin);
  await tool(page, /^File store/);
  const dialog = page.getByRole('dialog', { name: 'File store' });
  await expect(dialog.getByText('The store is empty.')).toBeVisible();
  const add = dialog.getByRole('form', { name: 'Add a file' });
  await add.getByLabel('Name').fill('hello.txt');
  await add.getByLabel('Content').fill('hello from the store');
  await add.getByRole('button', { name: 'Store' }).click();
  await dialog.getByRole('button', { name: 'View hello.txt' }).click();
  await expect(dialog.getByRole('region', { name: 'View hello.txt' })).toContainText('hello from the store');
  await dialog.getByRole('button', { name: 'Delete hello.txt' }).click();
  await expect(dialog.getByText('The store is empty.')).toBeVisible();
});

test('compares two requests, leaving a header out', async ({ page, ownServer }) => {
  await home(page, ownServer.origin);
  await tool(page, /^Diff two requests/);
  const dialog = page.getByRole('dialog', { name: 'Diff two requests' });
  await dialog.getByRole('button', { name: 'Compare' }).click();
  await expect(dialog.getByText('The two requests are the same.')).toBeVisible();
  await dialog.getByLabel('Expected request (JSON)').fill(JSON.stringify({ method: 'GET', path: '/a', headers: { date: ['1'] } }));
  await dialog.getByLabel('Actual request (JSON)').fill(JSON.stringify({ method: 'GET', path: '/b', headers: { date: ['2'] } }));
  await dialog.getByLabel('Headers to leave out').fill('Date');
  await dialog.getByRole('button', { name: 'Compare' }).click();
  const table = dialog.getByRole('table', { name: 'Differences' });
  await expect(table.getByRole('row', { name: /path/ })).toContainText('/b');
  await expect(table.getByText(/^header\./)).toHaveCount(0);
});

test('compares the mocks of the server, as a baseline, with a second set', async ({ page, ownServer }) => {
  await api(ownServer.origin, 'expectation', { method: 'PUT', body: JSON.stringify({ httpRequest: { path: '/kept' }, httpResponse: { body: 'k' } }) });
  await home(page, ownServer.origin);
  await tool(page, /^Compare with a baseline/);
  const dialog = page.getByRole('dialog', { name: 'Compare with a baseline' });
  await dialog.getByRole('button', { name: "Use the server's mocks" }).click();
  await expect(dialog.getByLabel('Baseline (JSON array of expectations)')).toHaveValue(/\/kept/);
  await dialog.getByLabel('Compare with (optional)').fill(await dialog.getByLabel('Baseline (JSON array of expectations)').inputValue());
  await dialog.getByRole('button', { name: 'Compare' }).click();
  await expect(dialog.getByText('Nothing has changed since the baseline.')).toBeVisible();
  await dialog.getByLabel('Compare with (optional)').fill('[]');
  await dialog.getByRole('button', { name: 'Compare' }).click();
  await expect(dialog.getByRole('region', { name: '1 removed' })).toBeVisible();
});

test('the Tools menu speaks Russian', async ({ page, ownServer }) => {
  await home(page, ownServer.origin, 'ru');
  await page.getByRole('button', { name: 'Инструменты' }).click();
  await expect(page.getByRole('menuitem', { name: /^Часы сервера/ })).toBeVisible();
  await page.getByRole('menuitem', { name: /^Сравнить с эталоном/ }).click();
  await expect(page.getByRole('dialog', { name: 'Сравнение с эталоном' })).toBeVisible();
});
