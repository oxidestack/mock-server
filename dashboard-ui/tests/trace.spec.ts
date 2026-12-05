// Trace against a real server: LLM calls to a conversation mock grouped into one lane per session, a lane's requests
// and merged conversation, the server's call graph, filtering, comparing two runs both ways, and the view in Russian.
import type { Page } from '@playwright/test';
import { expect, test } from './server.ts';

async function seed(origin: string): Promise<void> {
  const answer = await fetch(`${origin}/mockserver/expectation`, {
    method: 'PUT',
    body: JSON.stringify({
      scenarioName: '__llm_conv_support__iso=header:X-Session',
      scenarioState: 'Started',
      httpRequest: { method: 'POST', path: '/v1/chat/completions' },
      httpResponse: {
        statusCode: 200,
        headers: { 'Content-Type': ['application/json'] },
        body: JSON.stringify({ choices: [{ message: { role: 'assistant', content: 'On it.' } }], usage: { prompt_tokens: 4, completion_tokens: 2, total_tokens: 6 } }),
      },
    }),
  });
  if (!answer.ok) throw new Error(await answer.text());
  const send = (session: string, messages: { role: string; content: string }[]) =>
    fetch(`${origin}/v1/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Session': session },
      body: JSON.stringify({ model: 'gpt-test', messages }),
    });
  await send('s1', [{ role: 'user', content: 'Book a table.' }]);
  await send('s1', [
    { role: 'user', content: 'Book a table.' },
    { role: 'assistant', content: 'On it.' },
    { role: 'user', content: 'For two.' },
  ]);
  await send('s2', [{ role: 'user', content: 'Cancel my order.' }]);
}

const open = (page: Page, origin: string, lang = 'en') => page.goto(`${origin}/mockserver/dashboard/?lang=${lang}#/sessions`);

test('groups LLM calls into one lane per session, with the requests and the merged conversation', async ({ page, ownServer }) => {
  await seed(ownServer.origin);
  await open(page, ownServer.origin);
  await expect(page.getByText('2 active traces')).toBeVisible();
  const first = page.getByRole('region', { name: 'support, session s1' });
  await expect(first).toContainText('2 requests');
  await expect(first).toContainText('12 tokens');
  await first.getByRole('group', { name: 'Requests in order' }).getByRole('button').first().click();
  await expect(first).toContainText('Book a table.');
  await first.getByRole('button', { name: 'Whole conversation' }).click();
  const turns = first.locator('.trace-turns').last();
  await expect(turns).toContainText('For two.');
  await expect(turns.locator('.trace-turn')).toHaveCount(4);

  await first.getByRole('button', { name: 'Call graph' }).click();
  const graph = first.getByRole('region', { name: 'Call graph of the run' });
  await expect(graph).toContainText('flowchart TB');
  await expect(graph).toContainText('The run called no tools.');

  await page.getByLabel('Filter traces').fill('s2');
  await expect(page.getByRole('region', { name: 'support, session s2' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'support, session s1' })).toHaveCount(0);
});

test('compares two runs step by step and on the server', async ({ page, ownServer }) => {
  await seed(ownServer.origin);
  await open(page, ownServer.origin);
  await expect(page.getByText('2 active traces')).toBeVisible();
  await page.getByRole('tab', { name: 'Compare' }).click();
  await expect(page.getByRole('main').getByRole('status')).toContainText('The runs part ways at step 1.');
  await expect(page.locator('.trace-steps tbody tr')).toHaveCount(2);
  await page.getByRole('tab', { name: 'Prompt diff on the server' }).click();
  await page.getByRole('button', { name: 'Ask the server' }).click();
  await expect(page.getByRole('region', { name: "The server's comparison" })).toContainText(/The prompts (differ|are the same)\./);
});

test('speaks Russian', async ({ page, ownServer }) => {
  await seed(ownServer.origin);
  await open(page, ownServer.origin, 'ru');
  await expect(page.getByText('2 активные трассы')).toBeVisible();
  await expect(page.getByRole('region', { name: 'support, сессия s1' })).toContainText('2 запроса');
});
