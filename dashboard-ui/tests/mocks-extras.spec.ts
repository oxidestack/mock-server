// The advanced form's further parts against a real server: a response template tested on the server and registered,
// a JWT matcher, chaos, webhooks, capture and the scenario binding written as the server stores them, a steps
// pipeline that replaces the action, and the parts read back when a mock is picked.
import type { Page } from '@playwright/test';
import { expect, test } from './server.ts';

const put = (origin: string, path: string, body: unknown) => fetch(`${origin}/mockserver/${path}`, { method: 'PUT', body: JSON.stringify(body) });
const stored = async (origin: string) => (await (await fetch(`${origin}/mockserver/retrieve?type=active_expectations&format=json`, { method: 'PUT' })).json()) as Record<string, any>[];
const open = async (page: Page, origin: string, lang = 'en') => {
  await page.goto(`${origin}/mockserver/dashboard/?lang=${lang}#/composer`);
  await page.getByRole('tab', { name: lang === 'ru' ? 'Расширенная' : 'Advanced' }).click();
};

test('a response template is tested on the server, then registered', async ({ page, ownServer }) => {
  await open(page, ownServer.origin);
  await page.getByLabel('Path', { exact: true }).fill('/hello');
  await page.getByRole('radio', { name: 'Response template' }).check();
  await page.getByLabel('Engine').first().selectOption('MUSTACHE');
  await page.getByRole('group', { name: 'Insert:' }).getByRole('button', { name: 'Response skeleton' }).click();
  await expect(page.getByLabel('Template of the response')).toHaveValue(/"path": "\{\{ request\.path \}\}"/);
  await page.getByRole('button', { name: 'Test the template' }).click();
  const dialog = page.getByRole('dialog', { name: 'Test the template' });
  await dialog.getByLabel('Sample request (JSON)').fill('{"method": "GET", "path": "/sample"}');
  await dialog.getByRole('button', { name: 'Render' }).click();
  await expect(dialog.getByRole('status')).toContainText('serving it works');
  await expect(dialog).toContainText('"path": "/sample"');
  await dialog.getByRole('button', { name: 'Close' }).click();
  await page.getByRole('button', { name: 'Register' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Saved:' })).toBeVisible();
  const [e] = await stored(ownServer.origin);
  expect(e!.httpResponseTemplate).toMatchObject({ templateType: 'MUSTACHE' });
  expect(e!.httpResponse).toBeUndefined();
  expect(await (await fetch(`${ownServer.origin}/hello`)).json()).toEqual({ path: '/hello' });
});

test('a broken template shows where it fails', async ({ page, ownServer }) => {
  await open(page, ownServer.origin);
  await page.getByRole('radio', { name: 'Response template' }).check();
  await page.getByLabel('Template of the response').fill('{ broken $foo');
  await page.getByRole('button', { name: 'Test the template' }).click();
  const dialog = page.getByRole('dialog', { name: 'Test the template' });
  await dialog.getByRole('button', { name: 'Render' }).click();
  await expect(dialog.getByRole('status')).toHaveText('Serving this template would fail.');
  await expect(dialog).toContainText('$foo did not resolve');
  await expect(dialog).toContainText('(line 1, column 10)');
});

test('JWT, chaos, webhooks, capture and the scenario are registered as written', async ({ page, ownServer }) => {
  await open(page, ownServer.origin);
  await page.getByLabel('Path', { exact: true }).fill('/orders');
  const jwt = page.getByRole('group', { name: 'Match a JWT' });
  await jwt.getByLabel('Match a JWT').check();
  await jwt.getByLabel('Issuer (iss)').fill('https://idp.example');
  await jwt.getByLabel('Claims').fill('sub: user-1\nrole: {"not": true, "value": "guest"}');
  const chaos = page.getByRole('group', { name: 'Chaos' });
  await chaos.getByLabel('Chaos').check();
  await chaos.getByLabel('Error probability (0 to 1)').fill('0.25');
  await chaos.getByLabel('Added latency, ms').fill('40');
  await page.getByRole('button', { name: 'Add a webhook' }).click();
  const hook = page.getByRole('group', { name: 'Webhook 1' });
  await hook.getByLabel('When').selectOption('before');
  await hook.getByLabel('Wait for it').check();
  await hook.getByLabel('Timeout, ms').fill('1500');
  await hook.getByLabel('If it fails').selectOption('BEST_EFFORT');
  const scenario = page.getByRole('group', { name: 'Scenario' });
  await scenario.getByLabel('Scenario', { exact: true }).fill('checkout');
  await scenario.getByLabel('Only in state').fill('Started');
  await scenario.getByLabel('Then move to').fill('paid');
  await page.getByRole('button', { name: 'Add a capture' }).click();
  const rule = page.getByRole('group', { name: 'Capture 1' });
  await rule.getByLabel('From').selectOption('header');
  await rule.getByLabel('Expression or name').fill('X-Order');
  await rule.getByLabel('Into state key').fill('order');
  await page.getByRole('button', { name: 'Register' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Saved:' })).toBeVisible();
  const [e] = await stored(ownServer.origin);
  expect(e!.httpRequest.jwt).toEqual({ claims: { sub: 'user-1', role: { not: true, value: 'guest' } }, issuer: 'https://idp.example' });
  expect(e!.chaos).toMatchObject({ errorStatus: 503, errorProbability: 0.25, latency: { timeUnit: 'MILLISECONDS', value: 40 } });
  expect(e!.beforeActions).toEqual([{ httpRequest: { method: 'POST', path: '/hook' }, blocking: true, timeout: { timeUnit: 'MILLISECONDS', value: 1500 }, failurePolicy: 'BEST_EFFORT' }]);
  expect(e!.capture).toEqual([{ source: 'header', expression: 'X-Order', into: 'order' }]);
  expect(e).toMatchObject({ scenarioName: 'checkout', scenarioState: 'Started', newScenarioState: 'paid' });
});

test('steps replace the action, and need exactly one that answers', async ({ page, ownServer }) => {
  await open(page, ownServer.origin);
  await page.getByLabel('Path', { exact: true }).fill('/pipeline');
  await page.getByRole('button', { name: 'Add a step' }).click();
  await page.getByRole('button', { name: 'Add a step' }).click();
  const first = page.getByRole('group', { name: 'Step 1' });
  await first.getByRole('combobox', { name: 'Step', exact: true }).selectOption('httpRequest');
  await first.getByLabel('What it sends or answers (JSON)').fill('{"path": "/audit"}');
  await expect(page.getByRole('button', { name: 'Register' })).toBeDisabled();
  await expect(page.getByText('Exactly one step answers the client').first()).toBeVisible();
  await page.getByRole('group', { name: 'Step 2' }).getByLabel('Answers the client').check();
  await expect(page.getByRole('note')).toHaveText('Steps are set below: they replace this action.');
  await page.getByRole('button', { name: 'Register' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Saved:' })).toBeVisible();
  const [e] = await stored(ownServer.origin);
  expect(e!.httpResponse).toBeUndefined();
  expect(e!.steps).toEqual([{ httpRequest: { path: '/audit' } }, { httpResponse: { statusCode: 200 }, responder: true }]);
});

test('a picked mock shows its parts, and Russian speaks naturally', async ({ page, ownServer }) => {
  await put(ownServer.origin, 'expectation', {
    httpRequest: { path: '/picked' },
    httpResponse: { statusCode: 200 },
    chaos: { errorStatus: 429, errorProbability: 1 },
    afterActions: { httpRequest: { path: '/notify' } },
    scenarioName: 'flow',
    scenarioState: 'Started',
  });
  await open(page, ownServer.origin, 'ru');
  await page.getByRole('complementary').getByRole('button', { name: /\/picked/ }).click();
  const chaos = page.getByRole('group', { name: 'Хаос' });
  await expect(chaos.getByLabel('Код ошибки')).toHaveValue('429');
  await expect(page.getByRole('group', { name: 'Вебхук 1' }).getByLabel('Когда')).toHaveValue('after');
  await expect(page.getByRole('group', { name: 'Сценарий' }).getByLabel('Сценарий', { exact: true })).toHaveValue('flow');
  await expect(page.getByRole('button', { name: 'Добавить шаг' })).toBeVisible();
});
