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

async function seedScript(origin: string): Promise<void> {
  const put = (body: object) => fetch(`${origin}/mockserver/expectation`, { method: 'PUT', body: JSON.stringify(body) });
  for (const [state, text, predicates] of [
    ['Started', 'Looking it up.', { turnIndex: 0 }],
    ['turn_1', 'Done, table for two.', { latestMessageContains: 'two' }],
  ] as const) {
    const answer = await put({
      scenarioName: '__llm_conv_script__iso=header:X-Session',
      scenarioState: state,
      httpRequest: { method: 'POST', path: '/v1/chat/completions' },
      httpLlmResponse: { provider: 'OPENAI', model: 'gpt-4o', completion: { text }, conversationPredicates: predicates },
    });
    if (!answer.ok) throw new Error(await answer.text());
  }
  await fetch(`${origin}/v1/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Session': 'k1' },
    body: JSON.stringify({ model: 'gpt-4o', messages: [{ role: 'user', content: 'Book a table.' }] }),
  });
}

test('shows the scripted turns of the conversation mock in Traffic and in a Trace lane', async ({ page, ownServer }) => {
  await seedScript(ownServer.origin);
  await page.goto(`${ownServer.origin}/mockserver/dashboard/#/traffic`);
  await page.getByRole('listbox', { name: 'Requests' }).getByRole('option', { name: /\/v1\/chat\/completions/ }).first().click();
  await page.getByRole('tab', { name: 'Scripted turns' }).click();
  const panel = page.getByRole('tabpanel');
  await expect(panel).toContainText('Turn 1');
  await expect(panel).toContainText('Looking it up.');
  await expect(panel).toContainText('latestMessageContains');
  await expect(panel).toContainText('Done, table for two.');

  await page.goto(`${ownServer.origin}/mockserver/dashboard/#/sessions`);
  const lane = page.getByRole('region', { name: 'script, session k1' });
  await lane.getByRole('button', { name: 'Scripted turns' }).click();
  await expect(lane).toContainText('Done, table for two.');
});

test('estimates the cost of a priced call and draws the call graph of a run with tools', async ({ page, ownServer }) => {
  await seedScript(ownServer.origin);
  const origin = ownServer.origin;
  await fetch(`${origin}/mockserver/expectation`, {
    method: 'PUT',
    body: JSON.stringify({
      httpRequest: { method: 'POST', path: '/priced/chat/completions' },
      httpResponse: { statusCode: 200, headers: { 'Content-Type': ['application/json'] }, body: JSON.stringify({ choices: [{ message: { role: 'assistant', content: 'ok' } }], usage: { prompt_tokens: 1000000, completion_tokens: 0, total_tokens: 1000000 } }) },
    }),
  });
  await fetch(`${origin}/priced/chat/completions`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model: 'gpt-4o', messages: [{ role: 'user', content: 'hi' }] }) });
  await fetch(`${origin}/v1/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Session': 'k2' },
    body: JSON.stringify({
      model: 'gpt-4o',
      messages: [
        { role: 'user', content: 'Find a table.' },
        { role: 'assistant', content: null, tool_calls: [{ id: 'c1', type: 'function', function: { name: 'search_tables', arguments: '{}' } }] },
        { role: 'tool', tool_call_id: 'c1', content: 'table 4' },
      ],
    }),
  });

  await page.goto(`${origin}/mockserver/dashboard/#/traffic`);
  await page.getByRole('listbox', { name: 'Requests' }).getByRole('option', { name: /\/priced\/chat/ }).first().click();
  await expect(page.locator('.traffic-usage')).toContainText('≈ $2.50');

  await page.goto(`${origin}/mockserver/dashboard/#/sessions`);
  const lane = page.getByRole('region', { name: 'script, session k2' });
  await expect(lane.getByRole('button', { name: 'Call graph' })).toBeVisible();
  await lane.getByRole('button', { name: 'Call graph' }).click();
  const drawing = lane.getByRole('img', { name: 'The run drawn as a graph' });
  await expect(drawing).toBeVisible();
  await expect(drawing.locator('.trace-box')).toHaveCount(4);
  await expect(drawing).toContainText('search_tables');
  await expect(drawing.locator('.trace-link-result')).toHaveCount(1);
});
