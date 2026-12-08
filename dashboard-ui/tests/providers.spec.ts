// The mock identity providers (OIDC, SAML, SCIM) from the Tools menu, against a real server, and in Russian.
import type { Page } from '@playwright/test';
import { expect, test } from './server.ts';

const home = (page: Page, origin: string, lang = 'en') => page.goto(`${origin}/mockserver/dashboard/?lang=${lang}#/`);
const tool = async (page: Page, name: RegExp) => {
  await page.getByRole('button', { name: 'Tools' }).click();
  await page.getByRole('menuitem', { name }).click();
};


test('creates a mock OIDC provider that serves its discovery document', async ({ page, ownServer }) => {
  const origin = ownServer.origin;
  await home(page, origin);
  await tool(page, /^Mock OIDC provider/);
  const dialog = page.getByRole('dialog', { name: 'Mock identity provider' });
  await expect(dialog.getByRole('tab', { name: 'OIDC' })).toHaveAttribute('aria-selected', 'true');
  await dialog.getByLabel('Issuer', { exact: true }).fill(origin);
  await dialog.getByLabel('Subject', { exact: true }).fill('alice');
  await dialog.getByLabel('Extra claims (JSON object)').fill('{"role":');
  await expect(dialog.getByText('Extra claims (JSON object) is a JSON object.')).toBeVisible();
  await dialog.getByLabel('Extra claims (JSON object)').fill('{"role":"admin"}');
  await dialog.getByRole('button', { name: 'Create the provider' }).click();
  await expect(dialog.getByRole('region', { name: 'Endpoints' })).toContainText('/.well-known/openid-configuration');
  const discovery = (await (await fetch(`${origin}/.well-known/openid-configuration`)).json()) as { issuer: string };
  expect(discovery.issuer).toBe(origin);
});

test('creates a mock SAML provider and a SCIM provider', async ({ page, ownServer }) => {
  const origin = ownServer.origin;
  await home(page, origin);
  await tool(page, /^Mock SAML provider/);
  const dialog = page.getByRole('dialog', { name: 'Mock identity provider' });
  await dialog.getByLabel('Subject name id').fill('bob@example.com');
  await dialog.getByLabel('Attributes (name=value lines)').fill('role=admin');
  await dialog.getByRole('button', { name: 'Create the provider' }).click();
  await expect(dialog.getByRole('region', { name: 'Endpoints' })).toContainText('/saml/metadata');
  expect((await fetch(`${origin}/saml/metadata`)).status).toBe(200);

  await dialog.getByRole('tab', { name: 'SCIM' }).click();
  await dialog.getByLabel('Starting users (JSON array)').fill('[{"id":"1","userName":"alice"}]');
  await dialog.getByRole('button', { name: 'Create the provider' }).click();
  await expect(dialog.getByRole('region', { name: 'Endpoints' })).toContainText('/scim/v2/Users');
  const users = (await (await fetch(`${origin}/scim/v2/Users`)).json()) as { totalResults: number };
  expect(users.totalResults).toBe(1);
});

test('creates a mock identity provider in Russian', async ({ page, ownServer }) => {
  await home(page, ownServer.origin, 'ru');
  await page.getByRole('button', { name: 'Инструменты' }).click();
  await page.getByRole('menuitem', { name: /^Мок-провайдер SCIM/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Мок-провайдер идентификации' });
  await expect(dialog.getByRole('tab', { name: 'SCIM' })).toHaveAttribute('aria-selected', 'true');
  await dialog.getByRole('button', { name: 'Создать провайдера' }).click();
  await expect(dialog.getByRole('region', { name: 'Конечные точки' })).toContainText('/scim/v2/Users');
});
