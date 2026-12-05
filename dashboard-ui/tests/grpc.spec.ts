// gRPC against a real server: the empty state pointing to the descriptor upload, then the services of an uploaded
// descriptor set with their methods, kinds and health, refreshed as the health changes, and the view in Spanish.
import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { expect, test } from './server.ts';

const DESCRIPTORS = readFileSync(new URL('../../tests/files/grpc/greeting.dsc', import.meta.url));
const upload = (origin: string) => fetch(`${origin}/mockserver/grpc/descriptors`, { method: 'PUT', body: DESCRIPTORS });
const open = (page: Page, origin: string, lang = 'en') => page.goto(`${origin}/mockserver/dashboard/?lang=${lang}#/grpc`);

test('points to the descriptor upload while there are no services', async ({ page, ownServer }) => {
  await open(page, ownServer.origin);
  await expect(page.getByText(/No gRPC services yet/)).toBeVisible();
  await expect(page.getByText('0 services, 0 methods')).toBeVisible();
  await page.getByRole('link', { name: 'Upload a descriptor set' }).click();
  await expect(page).toHaveURL(/#\/composer\?import=grpc/);
});

test('shows each service with its methods, kinds and health', async ({ page, ownServer }) => {
  await upload(ownServer.origin);
  await open(page, ownServer.origin);
  await expect(page.getByText('1 service, 4 methods')).toBeVisible();
  const card = page.getByRole('article', { name: 'com.example.grpc.GreetingService' });
  await expect(card.getByText('4 methods')).toBeVisible();
  const rows = card.getByRole('row');
  await expect(rows.filter({ hasText: 'ListGreetings' })).toContainText('server streaming');
  await expect(rows.filter({ hasText: 'CollectGreetings' })).toContainText('client streaming');
  await expect(rows.filter({ hasText: 'Chat' })).toContainText('bidirectional streaming');
  await expect(rows.filter({ hasText: /^Greeting/ })).toContainText('com.example.grpc.HelloRequest');
  await expect(card.locator('.grpc-health')).toHaveText('SERVING');
  await fetch(`${ownServer.origin}/mockserver/grpc/health`, { method: 'PUT', body: JSON.stringify({ service: 'com.example.grpc.GreetingService', status: 'NOT_SERVING' }) });
  await page.getByRole('button', { name: 'Refresh' }).click();
  await expect(card.locator('.grpc-health')).toHaveText('NOT_SERVING');
  await expect(card.locator('.grpc-health')).toHaveClass(/grpc-bad/);
  await fetch(`${ownServer.origin}/mockserver/grpc/health`, { method: 'PUT', body: JSON.stringify({ service: 'com.example.grpc.GreetingService', remove: true }) });
});

test('gRPC speaks Spanish', async ({ page, ownServer }) => {
  await upload(ownServer.origin);
  await open(page, ownServer.origin, 'es');
  await expect(page.getByText('1 servicio, 4 métodos')).toBeVisible();
  await expect(page.getByRole('columnheader', { name: 'Entrada' })).toBeVisible();
  await expect(page.getByText('streaming bidireccional')).toBeVisible();
});
