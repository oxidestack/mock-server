// Scenarios against a real server: the list and a chosen scenario's states with their bound mocks, setting a state
// with a timed transition that the countdown follows, triggering after confirmation, handing a mock to Mocks, and the
// view in Russian.
import type { Page } from '@playwright/test';
import { expect, test } from './server.ts';

const put = (origin: string, path: string, body: unknown) => fetch(`${origin}/mockserver/${path}`, { method: 'PUT', body: JSON.stringify(body) });
const stateOf = async (origin: string, name: string) => ((await (await fetch(`${origin}/mockserver/scenario/${name}`)).json()) as { currentState: string }).currentState;
const open = (page: Page, origin: string, lang = 'en') => page.goto(`${origin}/mockserver/dashboard/?lang=${lang}#/scenarios`);

async function seed(origin: string) {
  await put(origin, 'expectation', { id: 'cart-pay', httpRequest: { method: 'POST', path: '/pay' }, httpResponse: { statusCode: 200 }, scenarioName: 'Checkout', scenarioState: 'Started', newScenarioState: 'Paid' });
  await put(origin, 'expectation', { id: 'cart-status', httpRequest: { method: 'GET', path: '/status' }, httpResponse: { statusCode: 200, body: 'paid' }, scenarioName: 'Checkout', scenarioState: 'Paid' });
  await put(origin, 'scenario/Checkout', { state: 'Started' });
}

test('lists scenarios and shows the chosen one with its states and mocks', async ({ page, ownServer }) => {
  await open(page, ownServer.origin);
  await expect(page.getByText(/No scenarios yet/)).toBeVisible();
  await seed(ownServer.origin);
  await page.getByRole('button', { name: 'Refresh' }).click();
  const chip = page.getByRole('list', { name: 'Scenarios on the server' }).getByRole('button', { name: 'Checkout: Started' });
  await chip.click();
  await expect(chip).toHaveAttribute('aria-pressed', 'true');
  const card = page.getByRole('article', { name: 'Scenario Checkout' });
  await expect(card.getByText('Now: Started')).toBeVisible();
  await expect(card.getByText('2 mocks').first()).toBeVisible();
  await expect(card.getByText('POST /pay')).toBeVisible();
  await expect(card.getByText('moves to Paid')).toBeVisible();
  const diagram = card.getByRole('img', { name: /Diagram of 2 states/ });
  await expect(diagram.locator('[data-state="Started"]')).toHaveClass(/scenario-node-current/);
  await expect(diagram.locator('path.scenario-edge')).toHaveCount(1);
});

test('sets a state with a timed transition and triggers another after confirmation', async ({ page, ownServer }) => {
  await seed(ownServer.origin);
  await open(page, ownServer.origin);
  await page.getByRole('button', { name: 'Checkout: Started' }).click();
  const card = page.getByRole('article', { name: 'Scenario Checkout' });
  const set = card.getByRole('form', { name: 'Set the state' });
  await set.getByLabel('State', { exact: true }).fill('Paid');
  await set.getByLabel('Then, after (ms)').fill('abc');
  await expect(set.getByText('The delay is a whole number of milliseconds above zero')).toBeVisible();
  await expect(set.getByRole('button', { name: 'Set state' })).toBeDisabled();
  await set.getByLabel('Then, after (ms)').fill('1500');
  await set.getByLabel('Next state').fill('Shipped');
  await set.getByRole('button', { name: 'Set state' }).click();
  await expect(card.getByText('Now: Paid')).toBeVisible();
  await expect(card.getByRole('timer')).toContainText('Shipped in');
  expect(await stateOf(ownServer.origin, 'Checkout')).toBe('Paid');
  await expect(card.getByText('Now: Shipped')).toBeVisible({ timeout: 10_000 });
  await expect(card.getByRole('timer')).toHaveCount(0);

  const trigger = card.getByRole('form', { name: 'Trigger a transition' });
  await trigger.getByLabel('New state').fill('Started');
  await trigger.getByRole('button', { name: 'Trigger' }).click();
  const dialog = page.getByRole('dialog', { name: 'Trigger a transition' });
  await expect(dialog.getByText('Move Checkout to Started now?', { exact: false })).toBeVisible();
  await dialog.getByRole('button', { name: 'Trigger' }).click();
  await expect(card.getByText('Now: Started')).toBeVisible();
  expect(await stateOf(ownServer.origin, 'Checkout')).toBe('Started');
  // every transition seen is drawn
  await expect(card.locator('path.scenario-edge')).toHaveCount(3);
});

test('a name the server has not listed is looked up, and a bound mock opens in Mocks', async ({ page, ownServer }) => {
  await seed(ownServer.origin);
  await open(page, ownServer.origin);
  await page.getByLabel('Scenario', { exact: true }).fill('Fresh');
  await page.getByRole('button', { name: 'Show' }).click();
  await expect(page.getByRole('article', { name: 'Scenario Fresh' }).getByText('Now: Started')).toBeVisible();
  await page.getByRole('button', { name: 'Checkout: Started' }).click();
  await page.getByRole('button', { name: 'Edit mock cart-status' }).click();
  await expect(page).toHaveURL(/#\/composer/);
  await expect(page.getByText('Editing cart-status: saving updates it in place.')).toBeVisible();
});

test('Scenarios speaks Russian', async ({ page, ownServer }) => {
  await seed(ownServer.origin);
  await open(page, ownServer.origin, 'ru');
  await page.getByRole('button', { name: 'Checkout: Started' }).click();
  const card = page.getByRole('article', { name: 'Сценарий Checkout' });
  await expect(card.getByText('Сейчас: Started')).toBeVisible();
  await expect(card.getByText('2 мока').first()).toBeVisible();
  await expect(card.getByRole('button', { name: 'Задать' })).toBeVisible();
});
