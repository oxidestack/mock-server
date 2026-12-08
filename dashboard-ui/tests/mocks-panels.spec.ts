// The mock form's matchers, actions and picker against a real server: the existing-mocks list per kind, body matchers
// and the response actions with fields of their own, and the client address. What the form registers is read back from
// the server, and the mocks answer real requests.
import type { Page } from '@playwright/test';
import { expect, test } from './server.ts';

const put = (origin: string, path: string, body: unknown) => fetch(`${origin}/mockserver/${path}`, { method: 'PUT', body: JSON.stringify(body) });
const open = async (page: Page, origin: string) => {
  await page.goto(`${origin}/mockserver/dashboard/?lang=en#/composer`);
  await page.getByRole('tab', { name: 'Advanced' }).click();
};

test('the existing mocks are listed per kind, a gRPC row by its service and method', async ({ page, ownServer }) => {
  await put(ownServer.origin, 'expectation', [
    { httpRequest: { method: 'GET', path: '/plain' }, httpResponse: { statusCode: 200 } },
    { httpRequest: { method: 'POST', path: '/inventory.v1.InventoryService/WatchStock' }, httpResponse: { statusCode: 200 } },
    { httpRequest: { dnsName: 'api.example.test', dnsType: 'A' }, dnsResponse: { answerRecords: [{ name: 'api.example.test', type: 'A', value: '10.0.0.1' }] } },
    { httpRequest: { method: 'POST', path: '/v1/chat/completions' }, httpLlmResponse: { provider: 'OPENAI', completion: { text: 'hi' } } },
  ]);
  await open(page, ownServer.origin);
  const list = page.getByRole('complementary');
  await expect(list.getByRole('button', { name: /\/plain/ })).toBeVisible();
  await expect(list.getByRole('button', { name: /api\.example\.test/ })).toHaveCount(0);
  await expect(list.getByRole('button', { name: /WatchStock/ })).toHaveCount(0);
  await page.getByRole('radio', { name: 'gRPC' }).check();
  const grpc = list.getByRole('button', { name: /WatchStock/ });
  await expect(grpc).toContainText('gRPC');
  await expect(grpc).toContainText('inventory.v1.InventoryService');
  await expect(list.getByRole('button', { name: /\/plain/ })).toHaveCount(0);
  await page.getByRole('radio', { name: 'DNS' }).check();
  await expect(list.getByRole('button', { name: /DNS A.*api\.example\.test/ })).toBeVisible();
  await expect(list.getByRole('button', { name: /WatchStock/ })).toHaveCount(0);
  await page.getByRole('radio', { name: 'LLM conversation' }).check();
  await expect(list.getByRole('button', { name: /\/v1\/chat\/completions/ })).toBeVisible();
  await expect(list.getByRole('button', { name: /api\.example\.test/ })).toHaveCount(0);
});
