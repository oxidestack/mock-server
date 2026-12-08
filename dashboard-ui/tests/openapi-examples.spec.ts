// The OpenAPI import's named-example picker, against a real server.
import type { Page } from '@playwright/test';
import { expect, test } from './server.ts';

const home = (page: Page, origin: string, lang = 'en') => page.goto(`${origin}/mockserver/dashboard/?lang=${lang}#/`);
const tool = async (page: Page, name: RegExp) => {
  await page.getByRole('button', { name: 'Tools' }).click();
  await page.getByRole('menuitem', { name }).click();
};


test('imports an OpenAPI spec with the named example chosen for an operation', async ({ page, ownServer }) => {
  const origin = ownServer.origin;
  const spec = JSON.stringify({
    openapi: '3.0.3',
    info: { title: 'Pets', version: '1' },
    paths: {
      '/pets': {
        get: {
          operationId: 'listPets',
          responses: { '200': { description: 'ok', content: { 'application/json': { examples: { many: { value: [{ id: 1 }, { id: 2 }] }, none: { value: [] } } } } } },
        },
      },
      '/owners': { get: { operationId: 'listOwners', responses: { '200': { description: 'ok', content: { 'application/json': { example: [{ name: 'Ann' }] } } } } } },
    },
  });
  await home(page, origin);
  await tool(page, /^Import OpenAPI/);
  const dialog = page.getByRole('dialog', { name: 'Import OpenAPI' });
  await dialog.getByLabel('Document', { exact: true }).fill(spec);
  await expect(dialog.getByRole('group', { name: 'Named examples' })).toBeVisible();
  await dialog.getByRole('group', { name: 'Named examples' }).getByRole('combobox').selectOption('none');
  await dialog.getByRole('button', { name: 'Import', exact: true }).click();
  await expect(dialog.getByText(/created/)).toBeVisible();
  expect(await (await fetch(`${origin}/pets`)).json()).toEqual([]);
  expect(await (await fetch(`${origin}/owners`)).json()).toEqual([{ name: 'Ann' }]);
});
