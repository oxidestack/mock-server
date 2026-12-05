// Get Started against a real server: the six areas lead to their views, a server with state says so without moving on,
// a narrow panel shows links instead of tiles, and the docs link follows the language.
import { expect, test } from './server.ts';

test('the areas lead to their views', async ({ page, server }) => {
  await page.goto(`${server.origin}/mockserver/dashboard/?lang=en#/get-started`);
  await expect(page.getByRole('heading', { level: 2 }).filter({ hasText: /^(Mocking|Debugging proxy|Breakpoints|Chaos|Performance|LLM Optimise)$/ })).toHaveCount(6);
  await page.getByRole('button', { name: 'Inspect traffic' }).click();
  await expect(page).toHaveURL(/#\/traffic$/);
  await page.goBack();
  await page.getByRole('button', { name: 'Create a mock' }).click();
  await expect(page).toHaveURL(/#\/composer$/);
});

test('a server that holds mocks says so, and stays on Get Started', async ({ page, ownServer }) => {
  await page.goto(`${ownServer.origin}/mockserver/dashboard/?lang=en#/get-started`);
  await expect(page.getByRole('status').filter({ hasText: 'already' })).toHaveCount(0);
  await fetch(`${ownServer.origin}/mockserver/expectation`, { method: 'PUT', body: JSON.stringify({ httpRequest: { path: '/x' }, httpResponse: {} }) });
  const banner = page.getByRole('status').filter({ hasText: 'This server already holds 1 mock.' });
  await expect(banner).toBeVisible({ timeout: 5000 });
  await expect(page).toHaveURL(/#\/get-started$/);
  await banner.getByRole('button', { name: 'Open the live view' }).click();
  await expect(page).toHaveURL(/#\/dashboard$/);
});

test('a narrow panel lists the areas as links', async ({ page, server }) => {
  await page.setViewportSize({ width: 700, height: 900 });
  await page.goto(`${server.origin}/mockserver/dashboard/?lang=en#/get-started`);
  await expect(page.getByRole('button', { name: 'Create a mock' })).toBeHidden();
  await page.getByRole('link', { name: 'Chaos', exact: true }).click();
  await expect(page).toHaveURL(/#\/chaos$/);
});

test('the docs link and the text follow the language', async ({ page, server }) => {
  await page.goto(`${server.origin}/mockserver/dashboard/?lang=ru#/get-started`);
  await expect(page.getByRole('link', { name: 'Документация' })).toHaveAttribute('href', 'https://oxidestack.github.io/mock-server/ru/');
  await expect(page.getByRole('button', { name: 'Создать мок' })).toBeVisible();
  await page.goto(`${server.origin}/mockserver/dashboard/?lang=zh#/get-started`);
  await expect(page.getByRole('link', { name: '文档' })).toHaveAttribute('href', 'https://oxidestack.github.io/mock-server/zh/');
});
