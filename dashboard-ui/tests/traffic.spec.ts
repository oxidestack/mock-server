// Traffic against a real server: the merged list with search and details, comparing two requests (checked, and from
// the diff pool), replaying and repeating one, clearing checked rows, promoting traffic to mocks, why requests went
// unmatched, an LLM call's conversation, and the view in Russian.
import type { Page } from '@playwright/test';
import { expect, test } from './server.ts';

async function put(origin: string, path: string, body: unknown): Promise<void> {
  const answer = await fetch(`${origin}/mockserver/${path}`, { method: 'PUT', body: JSON.stringify(body) });
  if (!answer.ok) throw new Error(`${path}: ${answer.status} ${await answer.text()}`);
}

async function traffic(origin: string): Promise<void> {
  await put(origin, 'expectation', { httpRequest: { path: '/orders/.*' }, httpResponse: { statusCode: 201, headers: { 'Content-Type': ['application/json'] }, body: '{"ok":true}' } });
  await fetch(`${origin}/orders/1?page=2`, { headers: { Authorization: 'Bearer secret-token' } });
  await fetch(`${origin}/orders/2`, { method: 'POST', body: '{"item":"tea"}' });
  await fetch(`${origin}/missing`);
}

const open = (page: Page, origin: string, lang = 'en', hash = '#/traffic') => page.goto(`${origin}/mockserver/dashboard/?lang=${lang}${hash}`);
const list = (page: Page) => page.getByRole('listbox', { name: 'Requests' });
const row = (page: Page, text: string | RegExp) => list(page).getByRole('option', { name: text });

test('lists the traffic, searches it, and shows a request with its secrets masked', async ({ page, ownServer }) => {
  await traffic(ownServer.origin);
  await open(page, ownServer.origin);
  await expect(row(page, /\/orders\/1/)).toBeVisible();
  await expect(row(page, /\/orders\/2/)).toBeVisible();
  await expect(row(page, /\/missing/)).toContainText('404');

  await page.getByLabel('Search traffic').fill('status:404');
  await expect(list(page).getByRole('option')).toHaveCount(1);
  await page.getByLabel('Search traffic').fill('method:POST tea');
  await expect(list(page).getByRole('option')).toHaveCount(1);
  await page.getByLabel('Search traffic').fill('');

  await row(page, /\/orders\/1/).click();
  const details = page.getByRole('region', { name: 'Request details' });
  await expect(details.getByRole('rowheader', { name: 'page' })).toBeVisible();
  await expect(details).toContainText('••••••');
  await expect(details).not.toContainText('secret-token');
  await details.getByRole('tab', { name: 'Response' }).click();
  await expect(details).toContainText('"ok": true');
  await details.getByRole('tab', { name: 'Raw JSON' }).click();
  await expect(details).toContainText('"httpRequest"');
  await expect(details).not.toContainText('secret-token');

  await details.getByRole('button', { name: 'Verify this request' }).click();
  await expect(page).toHaveURL(/#\/verification\?request=/);
  await expect(page.getByLabel('Path')).toHaveValue('/orders/1');
});

test('compares two checked requests, and two from the diff pool', async ({ page, ownServer }) => {
  await traffic(ownServer.origin);
  await open(page, ownServer.origin);
  await list(page).getByRole('checkbox', { name: /\/orders\/1/ }).check();
  await list(page).getByRole('checkbox', { name: /\/orders\/2/ }).check();
  await page.getByRole('button', { name: 'Compare the two' }).click();
  const dialog = page.getByRole('dialog', { name: 'Compare two requests' });
  await expect(dialog.getByRole('row').filter({ hasText: 'path' })).toContainText('/orders/2');
  await expect(dialog.getByRole('row').filter({ hasText: 'method' })).toContainText('POST');
  await expect(dialog).not.toContainText('secret-token');
  await dialog.getByRole('button', { name: 'Close' }).first().click();
  await page.getByRole('button', { name: 'Keep for comparing' }).click();
  await page.getByRole('button', { name: 'Uncheck all' }).click();
  const pool = page.locator('.traffic-pool');
  await expect(pool).toContainText('Diff pool: 2 requests');
  await pool.getByRole('checkbox').first().check();
  await pool.getByRole('checkbox').nth(1).check();
  await pool.getByRole('button', { name: 'Compare the two checked' }).click();
  await expect(page.getByRole('dialog', { name: 'Compare two requests' })).toContainText('/orders/2');
});

test('replays a request with a warning, and repeats it', async ({ page, ownServer }) => {
  await traffic(ownServer.origin);
  await open(page, ownServer.origin);
  await row(page, /\/orders\/2/).click();
  const details = page.getByRole('region', { name: 'Request details' });
  await details.getByRole('button', { name: 'Replay' }).click();
  const replay = page.getByRole('dialog', { name: 'Replay the request' });
  await expect(replay).toContainText('sends POST /orders/2 again, for real');
  await replay.getByRole('button', { name: 'Send it' }).click();
  await expect(replay).toContainText('The target answered HTTP 201');
  await expect(replay.getByRole('button', { name: 'Replay again' })).toBeVisible();
  await replay.getByRole('button', { name: 'Close' }).last().click();

  await details.getByRole('button', { name: 'Repeat…' }).click();
  const repeat = page.getByRole('dialog', { name: 'Repeat the request' });
  await repeat.getByLabel('Times').fill('0');
  await expect(repeat.getByRole('button', { name: 'Start' })).toBeDisabled();
  await repeat.getByLabel('Times').fill('3');
  await repeat.getByRole('button', { name: 'Start' }).click();
  await expect(repeat).toContainText('3 of 3 sent');
  await expect(repeat).toContainText('HTTP 201: 3 answers');
});

test('clears checked requests from the log after a confirmation', async ({ page, ownServer }) => {
  await traffic(ownServer.origin);
  await open(page, ownServer.origin);
  await list(page).getByRole('checkbox', { name: /\/missing/ }).check();
  await page.getByRole('button', { name: 'Clear 1 from the log' }).click();
  await page.getByRole('dialog', { name: 'Clear requests from the log?' }).getByRole('button', { name: 'Clear 1 from the log' }).click();
  await expect(row(page, /\/missing/)).toHaveCount(0);
  await expect(row(page, /\/orders\/1/)).toBeVisible();
});

test('promotes recorded traffic to mocks, and explains the unmatched requests', async ({ page, ownServer }) => {
  await traffic(ownServer.origin);
  await open(page, ownServer.origin);
  await page.getByRole('button', { name: '1 unmatched' }).click();
  const why = page.getByRole('dialog', { name: 'Why recent requests matched nothing' });
  await expect(why).toContainText('GET /missing');
  await expect(why).toContainText('field');
  await why.getByRole('button', { name: /close/i }).first().click();

  await page.getByLabel('Search traffic').fill('method:POST');
  await page.getByRole('button', { name: 'Promote to mocks…' }).click();
  const promote = page.getByRole('dialog', { name: 'Promote recorded traffic to mocks' });
  await expect(promote.getByLabel('Method')).toHaveValue('POST');
  await promote.getByRole('button', { name: 'Promote', exact: true }).click();
  await expect(promote.getByRole('status')).toContainText(/Created \d+ mock|No recorded traffic matched/);
});

test('shows an LLM call with its provider, model, tokens and conversation', async ({ page, ownServer }) => {
  await put(ownServer.origin, 'expectation', {
    httpRequest: { path: '/v1/chat/completions' },
    httpResponse: {
      statusCode: 200,
      headers: { 'Content-Type': ['application/json'] },
      body: JSON.stringify({ choices: [{ message: { role: 'assistant', content: 'Hello, Ann.' } }], usage: { prompt_tokens: 7, completion_tokens: 3, total_tokens: 10 } }),
    },
  });
  await fetch(`${ownServer.origin}/v1/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: 'gpt-test', messages: [{ role: 'user', content: 'Hi, I am Ann.' }] }),
  });
  // a body longer than the live feed carries: Traffic loads it whole by itself
  await fetch(`${ownServer.origin}/v1/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: 'gpt-long', messages: [{ role: 'user', content: `${'x'.repeat(70_000)} THE END` }] }),
  });
  await open(page, ownServer.origin);
  const long = row(page, /chat\/completions/).filter({ hasText: 'gpt-long' });
  await expect(long).toBeVisible();
  await long.click();
  await expect(page.getByRole('region', { name: 'Request details' })).toContainText('THE END');
  await long.click();
  const llm = row(page, /chat\/completions/).filter({ hasText: 'gpt-test' });
  await expect(llm).toContainText('OpenAI');
  await expect(llm).toContainText('gpt-test');
  await expect(llm).toContainText('10 tok');
  await page.getByLabel('Search traffic').fill('kind:openai model:gpt-test');
  await expect(list(page).getByRole('option')).toHaveCount(1);
  await llm.click();
  const details = page.getByRole('region', { name: 'Request details' });
  await expect(details).toContainText('7 in, 3 out, 10 tokens');
  await expect(details.getByRole('tab', { name: 'Conversation' })).toHaveAttribute('aria-selected', 'true');
  await expect(details).toContainText('Hi, I am Ann.');
  await expect(details).toContainText('Hello, Ann.');
});

test('speaks Russian', async ({ page, ownServer }) => {
  await traffic(ownServer.origin);
  await open(page, ownServer.origin, 'ru');
  await expect(page.getByRole('listbox', { name: 'Запросы' }).getByRole('option')).toHaveCount(3);
  await expect(page.getByRole('button', { name: '1 без совпадения' })).toBeVisible();
  await page.getByRole('listbox', { name: 'Запросы' }).getByRole('option', { name: /\/orders\/1/ }).click();
  await expect(page.getByRole('region', { name: 'Подробности запроса' }).getByRole('button', { name: 'Отправить повторно' })).toBeVisible();
});
