// LLM conversations against a real server: one built in Mocks is created through the server's MCP tool and answers a
// chat request turn by turn; editing it updates the same expectations, and a picked turn opens its conversation.
import type { Page } from '@playwright/test';
import { expect, test } from './server.ts';

const open = async (page: Page, origin: string, lang = 'en') => {
  await page.goto(`${origin}/mockserver/dashboard/?lang=${lang}#/composer`);
  await page.getByRole('tab', { name: lang === 'ru' ? 'Расширенная' : 'Advanced' }).click();
};
const chat = async (origin: string, content: string) =>
  (await (await fetch(`${origin}/v1/chat/completions`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model: 'gpt-test', messages: [{ role: 'user', content }] }) })).json()) as { choices: { message: { content: string } }[] };
const stored = async (origin: string) => (await (await fetch(`${origin}/mockserver/retrieve?type=active_expectations&format=json`, { method: 'PUT' })).json()) as Record<string, any>[];

test('a conversation is created, answers, and is updated in place', async ({ page, ownServer }) => {
  await open(page, ownServer.origin);
  await page.getByRole('radio', { name: 'LLM conversation' }).check();
  await expect(page.getByText('No LLM conversations yet.')).toBeVisible();
  await page.getByLabel('Model').fill('gpt-test');
  const first = page.getByRole('group', { name: 'Turn 1' });
  await first.getByLabel('Answer text').fill('Hello from the mock');
  await expect(page.getByRole('tabpanel')).toContainText('"turnIndex": 0');
  await page.getByRole('tab', { name: 'MCP call' }).click();
  await expect(page.getByRole('tabpanel')).toContainText('"name": "create_llm_conversation"');
  await page.getByRole('button', { name: 'Register' }).click();
  await expect(page.getByRole('button', { name: 'OPENAI /v1/chat/completions 1 turn' })).toBeVisible();
  expect((await chat(ownServer.origin, 'hi')).choices[0]!.message.content).toBe('Hello from the mock');
  const before = (await stored(ownServer.origin)).map((e) => e.id);
  await first.getByLabel('Answer text').fill('Changed');
  await page.getByRole('button', { name: 'Update 1 turn' }).click();
  await expect(page.getByText('Conversation of 1 turn saved')).toBeVisible();
  const after = await stored(ownServer.origin);
  expect(after.map((e) => e.id)).toEqual(before);
  expect(after[0]!.httpLlmResponse.completion.text).toBe('Changed');
  await page.getByRole('button', { name: 'Add a turn' }).click();
  await expect(page.getByRole('button', { name: 'Replace with 2 turns' })).toBeVisible();
});

test('a picked turn opens its conversation, in Russian', async ({ page, ownServer }) => {
  await open(page, ownServer.origin, 'ru');
  await page.getByRole('radio', { name: 'Диалог с LLM' }).check();
  await page.getByRole('group', { name: 'Реплика 1' }).getByLabel('Текст ответа').fill('Привет');
  await page.getByRole('button', { name: 'Зарегистрировать' }).click();
  await expect(page.getByRole('button', { name: /1 реплика/ })).toBeVisible();
  await page.reload();
  await page.getByRole('radio', { name: 'Диалог с LLM' }).check();
  await page.getByRole('complementary').getByRole('button', { name: /\/v1\/chat\/completions/ }).click();
  await expect(page.getByRole('group', { name: 'Реплика 1' }).getByLabel('Текст ответа')).toHaveValue('Привет');
  await expect(page.getByRole('button', { name: 'Обновить 1 реплику' })).toBeVisible();
});

test('a turn takes a semantic match, normalisation, an output schema and a streaming pace, and shows its Java', async ({ page, ownServer }) => {
  await open(page, ownServer.origin);
  await page.getByRole('radio', { name: 'LLM conversation' }).check();
  await page.getByLabel('Model').fill('gpt-test');
  const first = page.getByRole('group', { name: 'Turn 1' });
  await first.getByLabel('Answer text').fill('{"inStock": 3}');
  await first.getByLabel('Latest message contains').fill('stock');
  await first.getByLabel(/^Latest message means/).fill('asks whether an item is available');
  await first.getByLabel('Lowercase').check();
  await first.getByLabel('Sort JSON keys').uncheck();
  await first.getByLabel('JSON fields to drop').fill('timestamp, request_id');
  await first.getByLabel(/^Output schema/).fill('{"type": "object", "required": ["inStock"]}');
  await first.getByLabel(/^Answer a text that breaks the schema/).check();
  await expect(first.getByLabel('Tokens per second')).toHaveCount(0);
  await first.getByLabel('Stream the answer').check();
  await first.getByLabel('First token after (ms)').fill('50');
  await first.getByLabel('Tokens per second').fill('400');
  await first.getByLabel('Jitter').fill('2');
  await expect(page.getByText('Jitter is a number from 0 to 1.').first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Register' })).toBeDisabled();
  await first.getByLabel('Jitter').fill('0.1');
  await first.getByLabel(/^Seed/).fill('42');
  await first.getByLabel(/^Sub-word chunks/).uncheck();
  await page.getByRole('tab', { name: 'Java' }).click();
  const java = page.getByRole('tabpanel');
  await expect(java).toContainText('.thenRespondWithLlm(');
  await expect(java).toContainText('.withSemanticMatchAgainst("asks whether an item is available")');
  await expect(java).toContainText('.withLowercase(true)');
  await expect(java).toContainText('.withDropVolatileFields(java.util.Arrays.asList("timestamp", "request_id"))');
  await expect(java).toContainText('.withOutputSchema("{\\"type\\": \\"object\\", \\"required\\": [\\"inStock\\"]}")');
  await expect(java).toContainText('.withEnforceOutputSchema(true)');
  await expect(java).toContainText('.withTokensPerSecond(400)');
  await expect(java).toContainText('.withSubwordStreaming(false)');
  await page.getByRole('button', { name: 'Register' }).click();
  await expect(page.getByRole('button', { name: 'OPENAI /v1/chat/completions 1 turn' })).toBeVisible();
  const [e] = await stored(ownServer.origin);
  expect(e!.httpLlmResponse.conversationPredicates).toMatchObject({
    latestMessageContains: 'stock',
    semanticMatchAgainst: 'asks whether an item is available',
    normalization: { lowercase: true, sortJsonKeys: false, dropVolatileFields: ['timestamp', 'request_id'] },
  });
  expect(e!.httpLlmResponse.completion).toMatchObject({
    text: '{"inStock": 3}',
    streaming: true,
    enforceOutputSchema: true,
    streamingPhysics: { timeToFirstToken: { value: 50 }, tokensPerSecond: 400, jitter: 0.1, seed: 42, subwordStreaming: false },
  });
  expect(JSON.parse(e!.httpLlmResponse.completion.outputSchema)).toEqual({ type: 'object', required: ['inStock'] });
  // the conversation reads back with the extras, and a later update keeps them
  await page.reload();
  await page.getByRole('radio', { name: 'LLM conversation' }).check();
  await page.getByRole('complementary').getByRole('button', { name: /\/v1\/chat\/completions/ }).click();
  const again = page.getByRole('group', { name: 'Turn 1' });
  await expect(again.getByLabel('Tokens per second')).toHaveValue('400');
  await expect(again.getByLabel(/^Latest message means/)).toHaveValue('asks whether an item is available');
  await expect(again.getByLabel('Sort JSON keys')).not.toBeChecked();
  await again.getByLabel('Answer text').fill('{"inStock": 4}');
  await page.getByRole('button', { name: 'Update 1 turn' }).click();
  await expect(page.getByText('Conversation of 1 turn saved')).toBeVisible();
  const [updated] = await stored(ownServer.origin);
  expect(updated!.id).toBe(e!.id);
  expect(updated!.httpLlmResponse.completion).toMatchObject({ text: '{"inStock": 4}', streamingPhysics: { tokensPerSecond: 400 }, enforceOutputSchema: true });
});
