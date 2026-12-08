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
