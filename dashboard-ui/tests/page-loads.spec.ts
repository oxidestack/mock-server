// The dashboard loads from the server's own binary at every address it is reached by: with and without the trailing
// slash, with the target query parameters, and behind a reverse proxy that adds a path prefix. Every request the page
// makes is answered, every asset comes from under the page's own `.../mockserver/dashboard/` and every control-plane
// call from its `.../mockserver/`.
import type { Page } from '@playwright/test';
import { expect, test } from './server.ts';

async function load(page: Page, url: string, assetBase: string): Promise<void> {
  const failures: string[] = [];
  const outside: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') failures.push(`console: ${message.text()}`);
  });
  page.on('pageerror', (error) => failures.push(`page: ${error.message}`));
  page.on('requestfailed', (request) => failures.push(`${request.url()}: ${request.failure()?.errorText}`));
  page.on('response', (response) => {
    if (response.status() >= 400) failures.push(`${response.url()}: ${response.status()}`);
    const path = new URL(response.url()).pathname;
    // assets from under the page's own .../mockserver/dashboard/, control-plane calls from its .../mockserver/
    const apiBase = assetBase.slice(0, -'dashboard/'.length);
    if (!path.startsWith(assetBase) && !path.endsWith('/mockserver/dashboard') && !path.startsWith(apiBase)) outside.push(response.url());
  });
  await page.goto(url);
  await expect(page.getByRole('banner')).toContainText('MockServer');
  await page.waitForLoadState('networkidle');
  expect(failures).toEqual([]);
  expect(outside).toEqual([]);
}

test.describe('the page loads', () => {
  for (const path of ['/mockserver/dashboard', '/mockserver/dashboard/', '/mockserver/dashboard/index.html']) {
    test(`at ${path}`, async ({ page, server }) => {
      await load(page, server.origin + path, '/mockserver/dashboard/');
    });
  }

  test('with the target in the query', async ({ page, server }) => {
    const port = new URL(server.origin).port;
    await load(page, `${server.origin}/mockserver/dashboard?host=127.0.0.1&port=${port}&basePath=`, '/mockserver/dashboard/');
  });

  for (const path of ['/mockserver/dashboard', '/mockserver/dashboard/']) {
    test(`behind a path prefix at ${path}`, async ({ page, prefixProxy }) => {
      await load(page, prefixProxy.base + path, `${prefixProxy.prefix}/mockserver/dashboard/`);
    });
  }
});
