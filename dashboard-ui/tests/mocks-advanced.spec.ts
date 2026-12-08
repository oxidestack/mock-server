// The advanced form against a real server: the whole matcher and a forward are registered as written, switching forms
// keeps every value and the choice survives a reload, the review shows the changes and the code in every language,
// lines without a separator are reported, a refusal lists the server's validation errors, and a body matcher or an
// action the form has no fields for is edited as JSON.
import type { Page } from '@playwright/test';
import { expect, test } from './server.ts';

const put = (origin: string, path: string, body: unknown) => fetch(`${origin}/mockserver/${path}`, { method: 'PUT', body: JSON.stringify(body) });
const stored = async (origin: string) => (await (await fetch(`${origin}/mockserver/retrieve?type=active_expectations&format=json`, { method: 'PUT' })).json()) as Record<string, any>[];
const open = (page: Page, origin: string) => page.goto(`${origin}/mockserver/dashboard/?lang=en#/composer`);

test('the advanced form registers the whole matcher and a forward', async ({ page, ownServer }) => {
  await open(page, ownServer.origin);
  await page.getByRole('tab', { name: 'Advanced' }).click();
  await page.getByLabel('Method').fill('POST');
  await page.getByLabel('Path', { exact: true }).fill('/orders/{id}');
  await page.getByLabel('Headers', { exact: true }).fill('X-Tenant: acme');
  await page.getByLabel('Path parameters').fill('id: [0-9]+');
  await page.getByRole('combobox', { name: /^Request body/ }).selectOption('JSON');
  await page.getByLabel('Body to match').fill('{"kind":"book"}');
  await page.getByLabel('Times it answers').fill('2');
  await page.getByRole('radio', { name: 'Forward', exact: true }).check();
  await page.getByLabel('Host', { exact: true }).fill('backend.local');
  await page.getByLabel('Port', { exact: true }).fill('8443');
  await page.getByLabel('Scheme').selectOption('HTTPS');
  await page.getByRole('button', { name: 'Register' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Saved: POST /orders/{id}' })).toBeVisible();
  const [e] = await stored(ownServer.origin);
  expect(e!.httpRequest).toMatchObject({ method: 'POST', path: '/orders/{id}', headers: { 'X-Tenant': ['acme'] }, pathParameters: { id: ['[0-9]+'] } });
  // the server keeps a JSON body with the default match type in its short form
  expect(e!.httpRequest.body).toEqual({ kind: 'book' });
  expect(e!.times).toMatchObject({ remainingTimes: 2 });
  expect(e!.times.unlimited).not.toBe(true);
  expect(e!.httpForward).toEqual({ host: 'backend.local', port: 8443, scheme: 'HTTPS' });
});

test('switching forms keeps the values, and the choice survives a reload', async ({ page, ownServer }) => {
  await open(page, ownServer.origin);
  await page.getByLabel('Path').fill('/kept');
  await page.getByLabel('Status').fill('202');
  await page.getByRole('tab', { name: 'Advanced' }).click();
  await expect(page.getByLabel('Path', { exact: true })).toHaveValue('/kept');
  await expect(page.getByLabel('Status')).toHaveValue('202');
  await page.reload();
  await expect(page.getByRole('tab', { name: 'Advanced' })).toHaveAttribute('aria-selected', 'true');
  await page.getByRole('tab', { name: 'Quick' }).click();
  await expect(page.getByLabel('Status')).toHaveValue('200');
});

test('the review shows what changes and the code', async ({ page, ownServer }) => {
  await put(ownServer.origin, 'expectation', { id: 'rev', httpRequest: { path: '/r' }, httpResponse: { statusCode: 200 } });
  await open(page, ownServer.origin);
  const review = page.getByRole('region', { name: 'Review' });
  await expect(review.getByRole('tabpanel')).toContainText('"path": "/"');
  await review.getByRole('tab', { name: 'Java' }).click();
  await expect(review.getByRole('tabpanel')).toContainText('.withPath("/")');
  await review.getByRole('tab', { name: 'curl' }).click();
  await expect(review.getByRole('tabpanel')).toContainText(`curl -X PUT '${ownServer.origin}/mockserver/expectation'`);
  for (const [name, line] of <const>[['Node.js', 'await fetch('], ['Python', 'urllib.request.Request('], ['Go', 'http.NewRequest(http.MethodPut'], ['C#', 'client.PutAsync('], ['Ruby', 'Net::HTTP::Put.new'], ['Rust', 'reqwest::blocking::Client::new()']]) {
    await review.getByRole('tab', { name, exact: true }).click();
    await expect(review.getByRole('tabpanel')).toContainText(line);
    await expect(review.getByRole('tabpanel')).toContainText(`${ownServer.origin}/mockserver/expectation`);
  }
  await page.getByRole('complementary', { name: 'Existing mocks' }).getByRole('button', { name: /\/r/ }).click();
  await review.getByRole('tab', { name: 'Changes' }).click();
  await expect(review.getByRole('tabpanel')).toContainText('No changes yet.');
  await page.getByLabel('Status').fill('418');
  await expect(review.getByRole('tabpanel')).toContainText('- "statusCode": 200');
  await expect(review.getByRole('tabpanel')).toContainText('+ "statusCode": 418');
});

test('lines without a separator are reported, and a refusal lists the server errors', async ({ page, ownServer }) => {
  await open(page, ownServer.origin);
  await page.getByRole('tab', { name: 'Advanced' }).click();
  await page.getByLabel('Headers', { exact: true }).fill('X-Ok: 1\nno separator here');
  await expect(page.getByText('Lines 2 have no separator and are not sent')).toBeVisible();
  await page.getByLabel('Path parameters').fill('id: {"not": "a matcher"}');
  await page.getByRole('button', { name: 'Register' }).click();
  const alert = page.getByRole('alert').filter({ hasText: 'The server did not accept the mock:' });
  await expect(alert).toContainText('$.httpRequest.pathParameters.id');
  await alert.getByText('What the server said').click();
  await expect(alert).toContainText('incorrect expectation json format');
});

test('a body matcher and an action without a form of their own are written as JSON, and read back', async ({ page, ownServer }) => {
  const dated = { type: 'JSON_PATH', jsonPath: '$.deliverBy', dateTime: { after: 'now' } };
  await put(ownServer.origin, 'expectation', { id: 'dated', httpRequest: { path: '/orders', body: dated }, httpResponse: { statusCode: 200 } });
  await open(page, ownServer.origin);
  await page.getByRole('tab', { name: 'Advanced' }).click();
  await page.getByRole('complementary').getByRole('button', { name: /\/orders/ }).click();
  await expect(page.getByRole('combobox', { name: /^Request body/ })).toHaveValue('OTHER');
  await page.getByLabel('Body matcher as JSON').fill('{"type": "JSON_PATH", "jsonPath": "$.shipBy", "dateTime": {"before": "now"}}');
  await page.getByRole('radio', { name: 'Callback, stream, binary…' }).check();
  await page.getByRole('combobox', { name: 'Action', exact: true }).selectOption('httpOverrideForwardedRequest');
  const json = page.getByLabel('httpOverrideForwardedRequest as JSON');
  await json.fill('{"requestOverride": ');
  await expect(page.getByText('The action is not a JSON object')).toBeVisible();
  await json.fill('{"requestOverride": {"path": "/new"}}');
  await page.getByRole('button', { name: 'Update' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Saved:' })).toBeVisible();
  const [e] = await stored(ownServer.origin);
  expect(e!.httpRequest.body).toMatchObject({ type: 'JSON_PATH', jsonPath: '$.shipBy' });
  expect(e!.httpOverrideForwardedRequest).toMatchObject({ requestOverride: { path: '/new' } });
  expect(e!.httpResponse).toBeUndefined();
  await page.reload();
  await page.getByRole('complementary').getByRole('button', { name: /\/orders/ }).click();
  await expect(page.getByRole('radio', { name: 'Callback, stream, binary…' })).toBeChecked();
  await expect(page.getByRole('combobox', { name: 'Action', exact: true })).toHaveValue('httpOverrideForwardedRequest');
});
