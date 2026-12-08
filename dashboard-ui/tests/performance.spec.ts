// Performance against a real server: switching load generation on, registering a scenario from the form and running
// it until its summary and reports, the list's start, stop, delete and clear, editing as JSON with the code preview,
// generating from OpenAPI and from the recorded traffic, and the view in Russian.
import type { Page } from '@playwright/test';
import { expect, test } from './server.ts';

const put = (origin: string, path: string, body: unknown) => fetch(`${origin}/mockserver/${path}`, { method: 'PUT', body: JSON.stringify(body) });
const open = (page: Page, origin: string, lang = 'en') => page.goto(`${origin}/mockserver/dashboard/?lang=${lang}#/performance`);
const host = (origin: string) => new URL(origin).host;

async function seed(origin: string, enabled = true) {
  await put(origin, 'expectation', { httpRequest: { path: '/ping' }, httpResponse: { body: 'pong' } });
  if (enabled) await put(origin, 'configuration', { loadGenerationEnabled: true });
}

const scenario = (origin: string, name: string, durationMillis: number) => ({
  name,
  steps: [{ request: { path: '/ping', headers: { Host: [host(origin)] } } }],
  profile: { stages: [{ type: 'VU', vus: 1, durationMillis }] },
});

test('switches load generation on, then registers and runs a scenario from the form to its reports', async ({ page, ownServer }) => {
  await seed(ownServer.origin, false);
  await open(page, ownServer.origin);
  await expect(page.getByText('No load scenarios yet', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: 'Switch load generation on' }).click();
  await expect(page.getByText('Load generation is off')).toHaveCount(0);
  const config = (await (await fetch(`${ownServer.origin}/mockserver/configuration`)).json()) as { loadGenerationEnabled: boolean };
  expect(config.loadGenerationEnabled).toBe(true);

  await page.getByRole('tab', { name: 'Create' }).click();
  const form = page.getByRole('form', { name: 'Load scenario' });
  await expect(form.getByText('Give the scenario a name')).toBeVisible();
  await form.getByLabel('Name', { exact: true }).fill('smoke');
  await expect(form.getByLabel('Send to (host:port)')).toHaveValue(host(ownServer.origin));
  await form.getByLabel('Path').fill('/ping');
  await form.getByRole('textbox', { name: 'Virtual users' }).fill('1');
  await form.getByLabel('Duration, ms').fill('2500');
  await form.getByRole('button', { name: 'Add a threshold' }).click();
  await form.getByLabel('Limit').fill('5000');
  await form.getByRole('button', { name: 'Register and run' }).click();

  const card = page.getByRole('article', { name: 'Run of smoke' });
  await expect(card).toBeVisible();
  await expect(card.getByText('Running')).toBeVisible();
  await expect(card.getByRole('img', { name: /Requests per second of smoke/ })).toBeVisible();
  const summary = page.getByRole('article', { name: 'Summary of smoke' });
  await expect(summary).toBeVisible({ timeout: 15_000 });
  await expect(summary.getByText('Completed')).toBeVisible();
  await expect(summary.getByText('Passed')).toBeVisible();
  await expect(summary.getByText(/p95 latency, ms below 5000: observed .*, met/)).toBeVisible();
  const json = await summary.getByRole('link', { name: 'Report (JSON)' }).getAttribute('href');
  const junit = await summary.getByRole('link', { name: 'Report (JUnit)' }).getAttribute('href');
  const report = await page.evaluate(async (href) => (await fetch(href!)).json(), json);
  expect(report).toMatchObject({ scenario: 'smoke', state: 'COMPLETED', verdict: 'PASS' });
  const xml = await page.evaluate(async (href) => (await fetch(href!)).text(), junit);
  expect(xml).toContain('<testsuite name="load:smoke"');
  const row = page.getByRole('row', { name: 'smoke' });
  await expect(row.getByText('Passed')).toBeVisible();
});

test('starts selected scenarios, stops, deletes one and clears the rest', async ({ page, ownServer }) => {
  await seed(ownServer.origin);
  await put(ownServer.origin, 'loadScenario', scenario(ownServer.origin, 'long-a', 60_000));
  await put(ownServer.origin, 'loadScenario', scenario(ownServer.origin, 'long-b', 60_000));
  await put(ownServer.origin, 'loadScenario', scenario(ownServer.origin, 'spare', 60_000));
  await open(page, ownServer.origin);
  await page.getByRole('checkbox', { name: 'Select long-a' }).check();
  await page.getByRole('checkbox', { name: 'Select long-b' }).check();
  await page.getByRole('button', { name: 'Start 2 selected' }).click();
  await expect(page.getByText('2 running')).toBeVisible();
  await expect(page.getByRole('article', { name: 'Run of long-a' })).toBeVisible();
  await page.getByRole('button', { name: 'Stop long-a' }).click();
  await expect(page.getByRole('row', { name: 'long-a' }).getByText('Stopped')).toBeVisible();
  await expect(page.getByRole('article', { name: 'Summary of long-a' })).toBeVisible();

  await page.getByRole('button', { name: 'Delete spare' }).click();
  await page.getByRole('dialog', { name: 'Delete' }).getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByRole('row', { name: 'spare' })).toHaveCount(0);

  await page.getByRole('button', { name: 'Delete all' }).click();
  await page.getByRole('dialog', { name: 'Delete all' }).getByRole('button', { name: 'Delete all' }).click();
  await expect(page.getByText('No load scenarios yet', { exact: false })).toBeVisible();
  const left = (await (await fetch(`${ownServer.origin}/mockserver/loadScenario`)).json()) as { scenarios: unknown[] };
  expect(left.scenarios).toHaveLength(0);
});

test('edits a registered scenario as JSON and shows it as code', async ({ page, ownServer }) => {
  await seed(ownServer.origin);
  await put(ownServer.origin, 'loadScenario', scenario(ownServer.origin, 'edit-me', 1_000));
  await open(page, ownServer.origin);
  await page.getByRole('button', { name: 'Edit edit-me' }).click();
  await expect(page.getByRole('tab', { name: 'Edit' })).toHaveAttribute('aria-selected', 'true');
  const form = page.getByRole('form', { name: 'Load scenario' });
  const text = form.getByLabel('Definition');
  await expect(text).toHaveValue(/"name": "edit-me"/);
  await text.fill('{');
  await expect(form.getByText(/This is not valid JSON/)).toBeVisible();
  await text.fill(JSON.stringify({ ...scenario(ownServer.origin, 'edit-me', 1_000), maxRequests: 7 }));
  await page.getByRole('tab', { name: 'curl' }).click();
  await expect(page.locator('.perf-preview')).toContainText(`${ownServer.origin}/mockserver/loadScenario`);
  await page.getByRole('tab', { name: 'Python' }).click();
  await expect(page.locator('.perf-preview')).toContainText('"maxRequests": 7');
  await form.getByRole('button', { name: 'Register', exact: true }).click();
  await expect(page.getByRole('tab', { name: 'Run and watch' })).toHaveAttribute('aria-selected', 'true');
  const stored = (await (await fetch(`${ownServer.origin}/mockserver/loadScenario/edit-me`)).json()) as { definition: { maxRequests: number } };
  expect(stored.definition.maxRequests).toBe(7);
});

test('charts a total across running scenarios and the in-flight requests', async ({ page, ownServer }) => {
  await seed(ownServer.origin);
  await put(ownServer.origin, 'configuration', { metricsEnabled: true });
  await put(ownServer.origin, 'loadScenario', scenario(ownServer.origin, 'tot-a', 60_000));
  await put(ownServer.origin, 'loadScenario', scenario(ownServer.origin, 'tot-b', 60_000));
  await open(page, ownServer.origin);
  await page.getByRole('checkbox', { name: 'Select tot-a' }).check();
  await page.getByRole('checkbox', { name: 'Select tot-b' }).check();
  await page.getByRole('button', { name: 'Start 2 selected' }).click();
  const total = page.getByRole('article', { name: 'All running scenarios' });
  await expect(total).toBeVisible();
  await expect(total.getByRole('img', { name: /Requests per second of all scenarios/ })).toBeVisible();
  await page.getByRole('radio', { name: 'In-flight requests' }).click();
  await expect(total.getByRole('img', { name: /In-flight requests of all scenarios/ })).toBeVisible();
  await expect(total.getByText(/in flight: \d/)).toBeVisible();
  await expect(page.getByRole('article', { name: 'Run of tot-a' }).getByRole('img', { name: /In-flight requests of tot-a/ })).toBeVisible();
  await page.getByRole('radio', { name: 'Virtual users' }).click();
  await expect(total.getByText(/VUs: 2/)).toBeVisible({ timeout: 10_000 });
  await put(ownServer.origin, 'loadScenario/stop', { all: true });
});

test('builds stages, pacing, a feeder, labels, captures and checks in the form, and shows Java', async ({ page, ownServer }) => {
  await seed(ownServer.origin);
  await open(page, ownServer.origin);
  await page.getByRole('tab', { name: 'Create' }).click();
  const form = page.getByRole('form', { name: 'Load scenario' });
  await form.getByLabel('Name', { exact: true }).fill('full');
  await form.locator('select:has(option[value="stages"])').selectOption('stages');
  const stage1 = form.getByRole('group', { name: 'Stage 1' });
  await stage1.getByLabel('Hold VUs').fill('2');
  await stage1.getByLabel('Duration, ms').fill('1000');
  await form.getByRole('button', { name: 'Add a stage' }).click();
  const stage2 = form.getByRole('group', { name: 'Stage 2' });
  await stage2.getByLabel('Kind').selectOption('RATE');
  await stage2.getByLabel('Ramp').check();
  await stage2.getByLabel('From, per second').fill('5');
  await stage2.getByLabel('To, per second').fill('20');
  await stage2.getByLabel('Curve').selectOption('EXPONENTIAL');
  await stage2.getByLabel('Most users').fill('10');
  await stage2.getByLabel('Duration, ms').fill('1000');
  await form.getByLabel('How often an iteration may start').selectOption('CONSTANT_PACING');
  await form.getByLabel('Milliseconds between starts').fill('500');
  await form.getByLabel(/Give each iteration a row of test data/).check();
  await form.getByLabel('Which row').selectOption('SEQUENTIAL');
  await form.getByLabel('Rows').fill('sku\n42\n7');
  await form.getByRole('button', { name: 'Add a label' }).click();
  await form.getByRole('group', { name: 'Scenario labels' }).getByRole('textbox', { name: 'Label' }).fill('team');
  await form.getByRole('group', { name: 'Scenario labels' }).getByRole('textbox', { name: 'Value' }).fill('qa');
  const step = form.getByRole('group', { name: 'Step 1' });
  await step.getByLabel('Path').fill('/ping');
  await step.getByText('Name, labels, captures and checks').click();
  await step.getByLabel('Step name').fill('ping');
  await step.getByRole('button', { name: 'Add a capture' }).click();
  await step.getByLabel('Variable').fill('token');
  await step.getByRole('textbox', { name: 'JSONPath' }).fill('$.token');
  await step.getByRole('button', { name: 'Add a check' }).click();
  await step.getByLabel('Compared how').selectOption('EQUALS');
  await step.getByRole('textbox', { name: 'With' }).fill('200');
  await expect(page.locator('.perf-preview')).toContainText('"mode": "CONSTANT_PACING"');
  await page.getByRole('tab', { name: 'Java' }).click();
  await expect(page.locator('.perf-preview')).toContainText('HttpClient.newHttpClient()');
  await expect(page.locator('.perf-preview')).toContainText(`${ownServer.origin}/mockserver/loadScenario`);
  await expect(page.locator('.perf-preview')).toContainText('"strategy": "SEQUENTIAL"');
  await form.getByRole('button', { name: 'Register', exact: true }).click();
  await expect(page.getByRole('tab', { name: 'Run and watch' })).toHaveAttribute('aria-selected', 'true');
  const stored = (await (await fetch(`${ownServer.origin}/mockserver/loadScenario/full`)).json()) as { definition: Record<string, unknown> };
  expect(stored.definition).toMatchObject({
    labels: { team: 'qa' },
    pacing: { mode: 'CONSTANT_PACING', value: 500 },
    feeder: { strategy: 'SEQUENTIAL', format: 'CSV', data: 'sku\n42\n7' },
    profile: {
      stages: [
        { type: 'VU', vus: 2, durationMillis: 1000 },
        { type: 'RATE', startRate: 5, endRate: 20, curve: 'EXPONENTIAL', maxVus: 10, durationMillis: 1000 },
      ],
    },
  });
  expect((stored.definition.steps as Record<string, unknown>[])[0]).toMatchObject({
    name: 'ping',
    captures: [{ name: 'token', source: 'BODY_JSONPATH', expression: '$.token' }],
    checks: [{ source: 'STATUS', comparator: 'EQUALS', value: '200' }],
  });
});

test('generates scenarios from an OpenAPI document and from the recording', async ({ page, ownServer }) => {
  await seed(ownServer.origin);
  await fetch(`${ownServer.origin}/ping`);
  await open(page, ownServer.origin);
  await page.getByRole('tab', { name: 'Create' }).click();
  await page.getByRole('button', { name: 'Generate from OpenAPI' }).click();
  let dialog = page.getByRole('dialog', { name: 'Generate from OpenAPI' });
  await dialog.getByLabel('Name').fill('from-spec');
  await dialog.getByLabel('OpenAPI document or its URL').fill('{"openapi":"3.0.0","info":{"title":"t","version":"1"},"paths":{}}');
  await dialog.getByRole('button', { name: 'Generate' }).click();
  await expect(dialog.getByRole('alert')).toContainText('no operations');
  const spec = { openapi: '3.0.0', info: { title: 't', version: '1' }, paths: { '/ping': { get: { responses: { '200': { description: 'ok' } } } } } };
  await dialog.getByLabel('OpenAPI document or its URL').fill(JSON.stringify(spec));
  await dialog.getByLabel('Host').fill('127.0.0.1');
  await dialog.getByLabel('Port').fill(new URL(ownServer.origin).port);
  await dialog.getByRole('button', { name: 'Generate' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('row', { name: 'from-spec' })).toBeVisible();

  await page.getByRole('button', { name: 'Generate from the recording' }).click();
  dialog = page.getByRole('dialog', { name: 'Generate from the recording' });
  await dialog.getByLabel('Name').fill('from-traffic');
  await dialog.getByLabel('Turn recorded values into templates').check();
  await dialog.getByRole('button', { name: 'Generate' }).click();
  await expect(page.getByRole('row', { name: 'from-traffic' })).toBeVisible();
  const stored = (await (await fetch(`${ownServer.origin}/mockserver/loadScenario/from-traffic`)).json()) as { definition: { steps: unknown[] } };
  expect(stored.definition.steps.length).toBeGreaterThan(0);
});

test('Performance speaks Russian', async ({ page, ownServer }) => {
  await seed(ownServer.origin, false);
  await put(ownServer.origin, 'loadScenario', scenario(ownServer.origin, 'ru', 1_000));
  await open(page, ownServer.origin, 'ru');
  await expect(page.getByText('Генерация нагрузки выключена')).toBeVisible();
  await expect(page.getByRole('row', { name: 'ru' }).getByText('Готов')).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Запуск и наблюдение' })).toBeVisible();
});
