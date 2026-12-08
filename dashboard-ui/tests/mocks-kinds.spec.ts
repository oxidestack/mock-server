// The kinds of mock against a real server: a DNS mock written and read back, a gRPC method picked from the loaded
// descriptor set, and the MCP tools the server derives from the mocks, each opening its mock to edit.
import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { expect, test } from './server.ts';

const DESCRIPTORS = readFileSync(new URL('../../tests/files/grpc/greeting.dsc', import.meta.url));
const put = (origin: string, path: string, body: unknown) => fetch(`${origin}/mockserver/${path}`, { method: 'PUT', body: JSON.stringify(body) });
const stored = async (origin: string) => (await (await fetch(`${origin}/mockserver/retrieve?type=active_expectations&format=json`, { method: 'PUT' })).json()) as Record<string, any>[];
const open = async (page: Page, origin: string, lang = 'en') => {
  await page.goto(`${origin}/mockserver/dashboard/?lang=${lang}#/composer`);
  await page.getByRole('tab', { name: lang === 'zh' ? '高级' : 'Advanced' }).click();
};

test('a DNS mock is written as a question and its records, and read back', async ({ page, ownServer }) => {
  await open(page, ownServer.origin);
  await page.getByRole('radio', { name: 'DNS' }).check();
  await expect(page.getByRole('tab', { name: 'Quick' })).toBeDisabled();
  await page.getByLabel('Name', { exact: true }).fill('api.example.test');
  await page.getByLabel('Answer records').fill('A 10.1.2.3 30\nbroken');
  await expect(page.getByText('Lines 2 are not records and are not sent')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Register' })).toBeDisabled();
  await page.getByLabel('Answer records').fill('A 10.1.2.3 30');
  await page.getByRole('button', { name: 'Register' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Saved:' })).toBeVisible();
  const [e] = await stored(ownServer.origin);
  expect(e!.httpRequest).toEqual({ dnsName: 'api.example.test', dnsType: 'A' });
  expect(e!.dnsResponse).toMatchObject({ answerRecords: [{ name: 'api.example.test', type: 'A', value: '10.1.2.3', ttl: 30 }], responseCode: 'NOERROR' });
  expect(e!.httpResponse).toBeUndefined();
  await page.reload();
  await page.getByRole('radio', { name: 'DNS' }).check();
  await page.getByRole('complementary').getByRole('button', { name: /api\.example\.test/ }).click();
  await expect(page.getByRole('radio', { name: 'DNS' })).toBeChecked();
  await expect(page.getByLabel('Answer records')).toHaveValue('A 10.1.2.3 30');
});

test('a gRPC method is picked from the loaded services', async ({ page, ownServer }) => {
  await fetch(`${ownServer.origin}/mockserver/grpc/descriptors`, { method: 'PUT', body: DESCRIPTORS });
  await open(page, ownServer.origin);
  await page.getByRole('radio', { name: 'gRPC' }).check();
  await expect(page.getByLabel('Path', { exact: true })).toHaveValue('/package.Service/Method');
  await page.getByRole('region', { name: 'gRPC method' }).getByRole('combobox').selectOption('com.example.grpc.GreetingService/Chat');
  await expect(page.getByLabel('Path', { exact: true })).toHaveValue('/com.example.grpc.GreetingService/Chat');
  await expect(page.getByText(/bidirectional streaming/)).toBeVisible();
  await page.getByRole('button', { name: 'Register' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Saved:' })).toBeVisible();
  const [e] = await stored(ownServer.origin);
  expect(e!.httpRequest).toMatchObject({ method: 'POST', path: '/com.example.grpc.GreetingService/Chat' });
  await page.getByRole('radio', { name: 'HTTP' }).check();
  await expect(page.getByLabel('Path', { exact: true })).toHaveValue('/');
});

test('the MCP tools list the mocks that answer, and open one to edit, in Chinese too', async ({ page, ownServer }) => {
  await put(ownServer.origin, 'expectation', { id: 'tool-1', httpRequest: { method: 'GET', path: '/weather' }, httpResponse: { statusCode: 200, body: 'sunny' } });
  await open(page, ownServer.origin);
  await page.getByRole('radio', { name: 'MCP tools' }).check();
  const tools = page.getByRole('region', { name: 'MCP tools from the mocks' });
  const row = tools.getByRole('row').filter({ hasText: 'GET /weather' });
  await expect(row).toBeVisible();
  await row.getByRole('button').click();
  await expect(page.getByText('Editing tool-1')).toBeVisible();
  await expect(page.getByRole('radio', { name: 'MCP tools' })).toBeChecked();
  await open(page, ownServer.origin, 'zh');
  await page.getByRole('radio', { name: 'MCP 工具' }).check();
  await expect(page.getByRole('region', { name: '由模拟生成的 MCP 工具' }).getByRole('row').filter({ hasText: 'GET /weather' })).toBeVisible();
});
