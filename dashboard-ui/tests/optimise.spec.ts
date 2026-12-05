// LLM Optimise against a real server: an OpenAI-shaped upstream mocked on the server itself, chat calls forwarded to
// it, and the report read back: verdict, totals, opportunities with their fixes, calls; the session picker, the
// stale-report banner, copying the verdict and brief; and the view in Russian.
import { request } from 'node:http';
import { expect, test } from './server.ts';

const put = (origin: string, path: string, body: unknown) => fetch(`${origin}/mockserver/${path}`, { method: 'PUT', body: JSON.stringify(body) });

function chat(origin: string, host: string): Promise<void> {
  const body = JSON.stringify({ model: 'gpt-4o', messages: [{ role: 'system', content: 'You are a helpful assistant that answers briefly and accurately, every time, in plain words.' }, { role: 'user', content: 'hello' }] });
  return new Promise((resolve, reject) => {
    const req = request(`${origin}/v1/chat/completions`, { method: 'POST', headers: { host, 'content-type': 'application/json' } }, (res) => {
      res.resume();
      res.on('end', () => resolve());
    });
    req.on('error', reject);
    req.end(body);
  });
}

async function seed(origin: string) {
  const port = new URL(origin).port;
  await put(origin, 'expectation', {
    httpRequest: { path: '/up/v1/chat/completions' },
    httpResponse: {
      headers: { 'content-type': ['application/json'] },
      body: { id: 'c', object: 'chat.completion', model: 'gpt-4o', choices: [{ index: 0, message: { role: 'assistant', content: 'hi' }, finish_reason: 'stop' }], usage: { prompt_tokens: 1200, completion_tokens: 30, total_tokens: 1230 } },
    },
  });
  await put(origin, 'expectation', { httpRequest: { path: '/v1/chat/completions' }, httpOverrideForwardedRequest: { requestOverride: { path: '/up/v1/chat/completions', headers: { Host: [`127.0.0.1:${port}`] } } } });
}

test('reports on the LLM traffic: verdict, totals, opportunities and calls', async ({ page, ownServer, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const origin = ownServer.origin;
  await page.goto(`${origin}/mockserver/dashboard/?lang=en#/optimise`);
  await expect(page.getByText('No LLM traffic in this session yet', { exact: false })).toBeVisible();
  await seed(origin);
  for (let i = 0; i < 3; i++) await chat(origin, 'api.openai.com');
  await expect(page.getByText('New traffic has arrived since this report was made.')).toBeVisible({ timeout: 10_000 });
  await page.getByRole('button', { name: 'Refresh' }).first().click();
  await expect(page.getByText('New traffic has arrived since this report was made.')).toHaveCount(0);

  const verdict = page.getByRole('status', { name: 'Verdict' });
  await expect(verdict).toContainText(/recoverable/);
  await expect(verdict.locator('.opt-grade')).toHaveText(/^[A-F]$/);
  await expect(page.getByText('Provider: OPENAI')).toBeVisible();
  await expect(page.getByText('Model: gpt-4o')).toBeVisible();
  await expect(page.getByText(/^Spend \$/)).toBeVisible();
  const opportunities = page.getByRole('region', { name: 'Opportunities' });
  await expect(opportunities.getByRole('article').first()).toBeVisible();
  await opportunities.getByRole('article').first().getByText(/How to fix it/).click();
  await expect(page.getByRole('table', { name: 'Calls' }).locator('tbody tr').first()).toContainText('gpt-4o');

  await verdict.getByRole('button', { name: 'Copy the verdict' }).click();
  await expect(page.getByText('The verdict is on the clipboard.')).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(/^[A-F]: /);
  await verdict.getByRole('button', { name: 'Copy the brief' }).click();
  await expect(page.getByText('The optimisation brief is on the clipboard.')).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('## Verdict');

  await page.getByLabel('Session').selectOption('api.openai.com');
  await expect(page.getByRole('table', { name: 'Calls' }).locator('tbody tr')).toHaveCount(3);
});

test('LLM Optimise speaks Russian', async ({ page, server }) => {
  await page.goto(`${server.origin}/mockserver/dashboard/?lang=ru#/optimise`);
  await expect(page.getByText('В этой сессии пока нет трафика LLM', { exact: false })).toBeVisible();
  await expect(page.getByLabel('Сессия')).toBeVisible();
});
