// The mock form's matchers, actions and picker against a real server: body matchers and the response actions with
// fields of their own, the client address, and the existing-mocks list per kind. What the form registers is read back
// from the server, and the mocks answer real requests.
import type { Page } from '@playwright/test';
import { expect, test } from './server.ts';

const put = (origin: string, path: string, body: unknown) => fetch(`${origin}/mockserver/${path}`, { method: 'PUT', body: JSON.stringify(body) });
const stored = async (origin: string) => (await (await fetch(`${origin}/mockserver/retrieve?type=active_expectations&format=json`, { method: 'PUT' })).json()) as Record<string, any>[];
const open = async (page: Page, origin: string) => {
  await page.goto(`${origin}/mockserver/dashboard/?lang=en#/composer`);
  await page.getByRole('tab', { name: 'Advanced' }).click();
};
const register = async (page: Page) => {
  await page.getByRole('button', { name: /^(Register|Update)$/ }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Saved:' })).toBeVisible();
};
const bodyType = (page: Page, type: string) => page.getByRole('combobox', { name: /^Request body/ }).selectOption(type);

test('the existing mocks are listed per kind, a gRPC row by its service and method', async ({ page, ownServer }) => {
  await put(ownServer.origin, 'expectation', [
    { httpRequest: { method: 'GET', path: '/plain' }, httpResponse: { statusCode: 200 } },
    { httpRequest: { method: 'POST', path: '/inventory.v1.InventoryService/WatchStock' }, httpResponse: { statusCode: 200 } },
    { httpRequest: { dnsName: 'api.example.test', dnsType: 'A' }, dnsResponse: { answerRecords: [{ name: 'api.example.test', type: 'A', value: '10.0.0.1' }] } },
    { httpRequest: { method: 'POST', path: '/v1/chat/completions' }, httpLlmResponse: { provider: 'OPENAI', completion: { text: 'hi' } } },
  ]);
  await open(page, ownServer.origin);
  const list = page.getByRole('complementary');
  await expect(list.getByRole('button', { name: /\/plain/ })).toBeVisible();
  await expect(list.getByRole('button', { name: /api\.example\.test/ })).toHaveCount(0);
  await expect(list.getByRole('button', { name: /WatchStock/ })).toHaveCount(0);
  await page.getByRole('radio', { name: 'gRPC' }).check();
  const grpc = list.getByRole('button', { name: /WatchStock/ });
  await expect(grpc).toContainText('gRPC');
  await expect(grpc).toContainText('inventory.v1.InventoryService');
  await expect(list.getByRole('button', { name: /\/plain/ })).toHaveCount(0);
  await page.getByRole('radio', { name: 'DNS' }).check();
  await expect(list.getByRole('button', { name: /DNS A.*api\.example\.test/ })).toBeVisible();
  await expect(list.getByRole('button', { name: /WatchStock/ })).toHaveCount(0);
  await page.getByRole('radio', { name: 'LLM conversation' }).check();
  await expect(list.getByRole('button', { name: /\/v1\/chat\/completions/ })).toBeVisible();
  await expect(list.getByRole('button', { name: /api\.example\.test/ })).toHaveCount(0);
});

test('a GraphQL matcher has its own fields', async ({ page, ownServer }) => {
  await open(page, ownServer.origin);
  await page.getByLabel('Path', { exact: true }).fill('/graphql');
  await bodyType(page, 'GRAPHQL');
  await expect(page.getByRole('button', { name: 'Register' })).toBeDisabled();
  await page.getByLabel('Query', { exact: true }).fill('{ item(sku: "42") { inStock } }');
  await page.getByLabel('Operation name or regular expression').fill('Stock');
  await page.getByLabel('Comparison').selectOption('AST_SUBSET');
  await page.getByLabel('Match the bodies this does not match').check();
  await register(page);
  const [e] = await stored(ownServer.origin);
  expect(e!.httpRequest.body).toMatchObject({ type: 'GRAPHQL', query: '{ item(sku: "42") { inStock } }', operationName: 'Stock', selectionSetMatchType: 'AST_SUBSET', not: true });
  await page.reload();
  await page.getByRole('complementary').getByRole('button', { name: /\/graphql/ }).click();
  await expect(page.getByRole('combobox', { name: /^Request body/ })).toHaveValue('GRAPHQL');
  await expect(page.getByLabel('Operation name or regular expression')).toHaveValue('Stock');
  await expect(page.getByLabel('Comparison')).toHaveValue('AST_SUBSET');
  await expect(page.getByLabel('Match the bodies this does not match')).toBeChecked();
});

test('form fields, bytes, an XML Schema and a WASM module have their own fields and match', async ({ page, ownServer }) => {
  await open(page, ownServer.origin);
  await page.getByLabel('Method').fill('POST');
  await page.getByLabel('Path', { exact: true }).fill('/orders');
  await bodyType(page, 'PARAMETERS');
  await page.getByLabel('Form fields', { exact: true }).fill('sku=42\nqty=[0-9]+');
  await page.getByRole('radio', { name: 'Respond' }).check();
  await page.getByLabel('Status').fill('201');
  await register(page);
  const answer = (body: string) => fetch(`${ownServer.origin}/orders`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body });
  expect((await answer('sku=42&qty=3')).status).toBe(201);
  expect((await answer('sku=7&qty=3')).status).toBe(404);
  const [e] = await stored(ownServer.origin);
  expect(e!.httpRequest.body).toMatchObject({ type: 'PARAMETERS' });

  await page.getByRole('complementary').getByRole('button', { name: 'New', exact: true }).click();
  await page.getByLabel('Method').fill('POST');
  await page.getByLabel('Path', { exact: true }).fill('/photo');
  await bodyType(page, 'BINARY');
  await page.getByLabel('Bytes in base64').fill('iVBORw0KGgo=');
  await register(page);
  const bytes = await fetch(`${ownServer.origin}/photo`, { method: 'POST', body: Buffer.from('iVBORw0KGgo=', 'base64') });
  expect(bytes.status).toBe(200);

  await page.getByRole('complementary').getByRole('button', { name: 'New', exact: true }).click();
  await page.getByLabel('Path', { exact: true }).fill('/xml');
  await bodyType(page, 'XML_SCHEMA');
  await page.getByLabel('XML Schema', { exact: true }).fill('<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema"><xs:element name="order" type="xs:string"/></xs:schema>');
  await register(page);

  await page.getByRole('complementary').getByRole('button', { name: 'New', exact: true }).click();
  await page.getByLabel('Path', { exact: true }).fill('/wasm');
  await bodyType(page, 'WASM');
  await page.getByLabel('Name of the uploaded WASM module').fill('gift-wrap');
  await register(page);
  const all = await stored(ownServer.origin);
  expect(all.map((x) => x.httpRequest.body.type)).toEqual(expect.arrayContaining(['PARAMETERS', 'BINARY', 'XML_SCHEMA', 'WASM']));
});

test('an allOf matcher takes several matchers, each negatable, and is read back', async ({ page, ownServer }) => {
  await open(page, ownServer.origin);
  await page.getByLabel('Method').fill('POST');
  await page.getByLabel('Path', { exact: true }).fill('/orders');
  await bodyType(page, 'ALL_OF');
  await expect(page.getByRole('button', { name: 'Register' })).toBeDisabled();
  await page.getByRole('button', { name: 'Add: Matchers that must all match' }).click();
  const first = page.getByRole('group', { name: 'Matchers that must all match 1' });
  await first.getByLabel(/^Type/).selectOption('JSON_PATH');
  await first.getByLabel('JSONPath expression').fill('$.sku');
  await page.getByRole('button', { name: 'Add: Matchers that must all match' }).click();
  const second = page.getByRole('group', { name: 'Matchers that must all match 2' });
  await second.getByLabel(/^Type/).selectOption('REGEX');
  await second.getByLabel('Regular expression').fill('.*gift.*');
  await second.getByLabel('Match what this does not match').check();
  await register(page);
  const [e] = await stored(ownServer.origin);
  expect(e!.httpRequest.body).toMatchObject({ type: 'ALL_OF', bodyAllOf: [{ type: 'JSON_PATH', jsonPath: '$.sku' }, { type: 'REGEX', regex: '.*gift.*', not: true }] });
  const send = (body: unknown) => fetch(`${ownServer.origin}/orders`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  expect((await send({ sku: '42' })).status).toBe(200);
  expect((await send({ sku: '42', note: 'gift' })).status).toBe(404);
  await page.reload();
  await page.getByRole('complementary').getByRole('button', { name: /\/orders/ }).click();
  const again = page.getByRole('group', { name: 'Matchers that must all match 2' });
  await expect(again.getByLabel('Regular expression')).toHaveValue('.*gift.*');
  await expect(again.getByLabel('Match what this does not match')).toBeChecked();
});

test('the client address is an address or a CIDR range, negatable', async ({ page, ownServer }) => {
  await open(page, ownServer.origin);
  await page.getByLabel('Path', { exact: true }).fill('/mine');
  await page.getByLabel('Client address').fill('localhost');
  await expect(page.getByText('not a host name').first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Register' })).toBeDisabled();
  await page.getByLabel('Client address').fill('!10.0.0.0/8');
  await register(page);
  const [e] = await stored(ownServer.origin);
  expect(JSON.stringify(e!.httpRequest.clientIp)).toMatch(/10\.0\.0\.0\/8/);
  // the caller is on 127.0.0.1 (or ::1), outside 10.0.0.0/8
  expect((await fetch(`${ownServer.origin}/mine`)).status).toBe(200);
  await page.reload();
  await page.getByRole('complementary').getByRole('button', { name: /\/mine/ }).click();
  await expect(page.getByLabel('Client address')).toHaveValue('!10.0.0.0/8');
  await page.getByLabel('Client address').fill('127.0.0.0/8');
  await register(page);
  const ranged = (await stored(ownServer.origin))[0]!;
  expect(JSON.stringify(ranged.httpRequest.clientIp)).toMatch(/127\.0\.0\.0\/8/);
  await page.getByLabel('Client address').fill('');
  await register(page);
  expect((await stored(ownServer.origin))[0]!.httpRequest.clientIp).toBeUndefined();
});

test('server-sent events are built with a panel of their own and stream', async ({ page, ownServer }) => {
  await open(page, ownServer.origin);
  await page.getByLabel('Path', { exact: true }).fill('/events');
  await page.getByRole('radio', { name: 'Callback, stream, binary…' }).check();
  await page.getByRole('combobox', { name: 'Action', exact: true }).selectOption('httpSseResponse');
  const first = page.getByRole('group', { name: 'Events 1' });
  await first.getByLabel('Event name').fill('stock');
  await first.getByLabel('Data').fill('{"inStock": 3}');
  await page.getByRole('button', { name: 'Add: Events' }).click();
  const second = page.getByRole('group', { name: 'Events 2' });
  await second.getByLabel('Data').fill('bye');
  await second.getByLabel('Event id').fill('2');
  await page.getByLabel('Close the connection at the end').check();
  await register(page);
  const [e] = await stored(ownServer.origin);
  expect(e!.httpSseResponse).toMatchObject({ statusCode: 200, events: [{ event: 'stock', data: '{"inStock": 3}' }, { data: 'bye', id: '2' }], closeConnection: true });
  const text = await (await fetch(`${ownServer.origin}/events`)).text();
  expect(text).toContain('event: stock');
  expect(text).toContain('data: bye');
  await page.reload();
  await page.getByRole('complementary').getByRole('button', { name: /\/events/ }).click();
  await expect(page.getByRole('group', { name: 'Events 2' }).getByLabel('Event id')).toHaveValue('2');
  await page.getByRole('group', { name: 'Events 1' }).getByRole('button', { name: 'Remove' }).click();
  await register(page);
  expect((await stored(ownServer.origin))[0]!.httpSseResponse.events).toHaveLength(1);
});

test('a forward with a fallback answers from the fallback when the service is down', async ({ page, ownServer }) => {
  await open(page, ownServer.origin);
  await page.getByLabel('Path', { exact: true }).fill('/inventory');
  await page.getByRole('radio', { name: 'Callback, stream, binary…' }).check();
  await page.getByRole('combobox', { name: 'Action', exact: true }).selectOption('httpForwardWithFallback');
  await expect(page.getByRole('button', { name: 'Register' })).toBeDisabled();
  const forward = page.getByRole('group', { name: 'Forward to' });
  await forward.getByLabel('Host').fill('127.0.0.1');
  await forward.getByLabel('Port').fill('1');
  const fallback = page.getByRole('group', { name: 'Fallback response' });
  await fallback.getByLabel('Status code').fill('203');
  await fallback.getByLabel('Body').fill('cached');
  await page.getByLabel(/^Answer from the fallback on these status codes/).fill('502, 503');
  await register(page);
  const [e] = await stored(ownServer.origin);
  expect(e!.httpForwardWithFallback).toMatchObject({ httpForward: { host: '127.0.0.1', port: 1 }, fallbackResponse: { statusCode: 203, body: 'cached' }, fallbackOnStatusCodes: [502, 503] });
  const answer = await fetch(`${ownServer.origin}/inventory`);
  expect(answer.status).toBe(203);
  expect(await answer.text()).toBe('cached');
});

test('a class callback, a WebSocket session, a gRPC stream and a binary reply have panels', async ({ page, ownServer }) => {
  await open(page, ownServer.origin);
  const other = async (action: string) => {
    await page.getByRole('radio', { name: 'Callback, stream, binary…' }).check();
    await page.getByRole('combobox', { name: 'Action', exact: true }).selectOption(action);
  };
  await page.getByLabel('Path', { exact: true }).fill('/reserve');
  await other('httpResponseClassCallback');
  await page.getByLabel('Callback class').fill('com.example.ReserveCallback');
  await page.getByLabel('Delay (ms)').fill('20');
  await register(page);

  await page.getByRole('complementary').getByRole('button', { name: 'New', exact: true }).click();
  await page.getByLabel('Path', { exact: true }).fill('/ws');
  await other('httpWebSocketResponse');
  await page.getByLabel('Subprotocol').fill('chat');
  await page.getByRole('group', { name: 'Messages sent on connect 1' }).getByLabel('Text').fill('welcome');
  await page.getByRole('button', { name: 'Add: Frame matchers (answers to the client)' }).click();
  const frame = page.getByRole('group', { name: 'Frame matchers (answers to the client) 1' });
  await frame.getByLabel('Frame type').selectOption('TEXT');
  await frame.getByLabel('Text the frame contains').fill('ping');
  await frame.getByRole('button', { name: 'Add: Responses' }).click();
  await frame.getByRole('group', { name: 'Responses 1' }).getByLabel('Text').fill('pong');
  await register(page);

  await page.getByRole('complementary').getByRole('button', { name: 'New', exact: true }).click();
  await page.getByLabel('Path', { exact: true }).fill('/pkg.Stock/Watch');
  await other('grpcStreamResponse');
  await page.getByLabel('gRPC status at the end').selectOption('UNAVAILABLE');
  await page.getByLabel('Status message').fill('offline');
  await page.getByRole('group', { name: 'Messages sent on connect 1' }).getByLabel('Message (JSON)').fill('{"sku":"42"}');
  await register(page);

  await page.getByRole('complementary').getByRole('button', { name: 'New', exact: true }).click();
  await other('binaryResponse');
  await expect(page.getByLabel('Path', { exact: true })).toHaveCount(0);
  await page.getByLabel('Message to answer (base64)').fill('AAEC');
  await page.getByLabel('Reply bytes in base64').fill('AwQ=');
  await page.getByLabel('What happens upstream').selectOption('ANSWER_ONLY');
  await register(page);

  const all = await stored(ownServer.origin);
  const byKey = (key: string) => all.find((x) => x[key] !== undefined)!;
  expect(byKey('httpResponseClassCallback').httpResponseClassCallback).toMatchObject({ callbackClass: 'com.example.ReserveCallback', delay: { value: 20 } });
  expect(byKey('httpWebSocketResponse').httpWebSocketResponse).toMatchObject({ subprotocol: 'chat', messages: [{ text: 'welcome' }], matchers: [{ frameType: 'TEXT', textMatcher: 'ping', responses: [{ text: 'pong' }] }] });
  expect(byKey('grpcStreamResponse').grpcStreamResponse).toMatchObject({ statusName: 'UNAVAILABLE', statusMessage: 'offline', messages: [{ json: '{"sku":"42"}' }] });
  expect(byKey('binaryResponse')).toMatchObject({ httpRequest: { binaryData: 'AAEC' }, binaryResponse: { binaryData: 'AwQ=' } });

  await page.reload();
  await page.getByRole('complementary').getByRole('button', { name: /\/reserve/ }).click();
  await expect(page.getByLabel('Callback class')).toHaveValue('com.example.ReserveCallback');
  await expect(page.getByLabel('Delay (ms)')).toHaveValue('20');
});

test('a forward with changes has a panel for the request and response overrides and modifiers, and applies them', async ({ page, ownServer }) => {
  // the service the request is forwarded to: it echoes what it got
  const { createServer } = await import('node:http');
  const upstream = createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/plain', 'Set-Cookie': 'a=b' });
    res.end(`${req.method} ${req.url} caller=${String(req.headers['x-caller'])}`);
  });
  await new Promise<void>((done) => upstream.listen(0, '127.0.0.1', done));
  const port = (upstream.address() as { port: number }).port;
  try {
    await open(page, ownServer.origin);
    await page.getByLabel('Path', { exact: true }).fill('/inventory/.*');
    await page.getByRole('radio', { name: 'Callback, stream, binary…' }).check();
    await page.getByRole('combobox', { name: 'Action', exact: true }).selectOption('httpOverrideForwardedRequest');
    const send = page.getByRole('group', { name: 'Request to send instead' });
    await send.getByRole('group', { name: 'Send it to' }).getByLabel('Host').fill('127.0.0.1');
    await send.getByRole('group', { name: 'Send it to' }).getByLabel('Port').fill(String(port));
    const changes = page.getByRole('group', { name: 'Request changes', exact: true });
    await changes.getByRole('group', { name: 'Path', exact: true }).getByLabel(/^Path pattern/).fill('^/inventory/(.+)$');
    await changes.getByRole('group', { name: 'Path', exact: true }).getByLabel(/^Replacement/).fill('/v2/stock/$1');
    await changes.getByRole('group', { name: 'Headers', exact: true }).getByLabel(/^Add/).fill('X-Caller: tests');
    const answer = page.getByRole('group', { name: 'Response changes', exact: true });
    await answer.getByRole('group', { name: 'Headers', exact: true }).getByLabel(/^Remove/).fill('Set-Cookie');
    await page.getByRole('group', { name: 'Response fields to replace' }).getByLabel('Reason phrase').fill('Fine');
    await register(page);
    const [e] = await stored(ownServer.origin);
    expect(e!.httpOverrideForwardedRequest).toMatchObject({
      requestOverride: { socketAddress: { host: '127.0.0.1', port } },
      requestModifier: { path: { regex: '^/inventory/(.+)$', substitution: '/v2/stock/$1' }, headers: { add: { 'X-Caller': ['tests'] } } },
      responseModifier: { headers: { remove: ['Set-Cookie'] } },
      responseOverride: { reasonPhrase: 'Fine' },
    });
    const got = await fetch(`${ownServer.origin}/inventory/42`);
    expect(await got.text()).toBe('GET /v2/stock/42 caller=tests');
    expect(got.headers.get('set-cookie')).toBeNull();
    await page.reload();
    await page.getByRole('complementary').getByRole('button', { name: /inventory/ }).click();
    await expect(page.getByRole('group', { name: 'Response fields to replace' }).getByLabel('Reason phrase')).toHaveValue('Fine');
  } finally {
    upstream.close();
  }
});

test('a validating forward, object callbacks and a bidirectional gRPC stream have panels and read back', async ({ page, ownServer }) => {
  await open(page, ownServer.origin);
  const other = async (action: string) => {
    await page.getByRole('radio', { name: 'Callback, stream, binary…' }).check();
    await page.getByRole('combobox', { name: 'Action', exact: true }).selectOption(action);
  };
  await page.getByLabel('Path', { exact: true }).fill('/validated');
  await other('httpForwardValidateAction');
  await expect(page.getByRole('button', { name: 'Register' })).toBeDisabled();
  await page.getByLabel(/^OpenAPI specification/).fill('{"openapi":"3.0.0","info":{"title":"t","version":"1"},"paths":{}}');
  await page.getByLabel('Host', { exact: true }).fill('127.0.0.1');
  await page.getByLabel('Port', { exact: true }).fill('9');
  await page.getByLabel('Check the response against the specification').uncheck();
  await page.getByLabel('A failure').selectOption('STRICT');
  await register(page);

  await page.getByRole('complementary').getByRole('button', { name: 'New', exact: true }).click();
  await page.getByLabel('Path', { exact: true }).fill('/object');
  await other('httpResponseObjectCallback');
  await page.getByLabel(/^Id of the client/).fill('client-1');
  await register(page);

  await page.getByRole('complementary').getByRole('button', { name: 'New', exact: true }).click();
  await page.getByLabel('Path', { exact: true }).fill('/object-forward');
  await other('httpForwardObjectCallback');
  await page.getByLabel(/^Id of the client/).fill('client-2');
  await page.getByLabel('The client also returns the response').check();
  await register(page);

  await page.getByRole('complementary').getByRole('button', { name: 'New', exact: true }).click();
  await page.getByLabel('Path', { exact: true }).fill('/pkg.Stock/Reconcile');
  await other('grpcBidiResponse');
  await page.getByLabel('gRPC status at the end').selectOption('OK');
  const rule = page.getByRole('group', { name: /^Rules.* 1$/ });
  await rule.getByLabel(/^Message matches/).fill('.*"sku": "42".*');
  await rule.getByRole('group', { name: 'Responses 1' }).getByLabel('Message (JSON)').fill('{"inStock": 3}');
  await register(page);

  const all = await stored(ownServer.origin);
  const by = (key: string) => all.find((x) => x[key] !== undefined)!;
  expect(by('httpForwardValidateAction').httpForwardValidateAction).toMatchObject({ host: '127.0.0.1', port: 9, validateResponse: false, validationMode: 'STRICT' });
  expect(by('httpResponseObjectCallback').httpResponseObjectCallback).toMatchObject({ clientId: 'client-1' });
  expect(by('httpForwardObjectCallback').httpForwardObjectCallback).toMatchObject({ clientId: 'client-2', responseCallback: true });
  expect(by('grpcBidiResponse').grpcBidiResponse).toMatchObject({ statusName: 'OK', rules: [{ matchJson: '.*"sku": "42".*', responses: [{ json: '{"inStock": 3}' }] }] });

  await page.reload();
  await page.getByRole('complementary').getByRole('button', { name: /\/validated/ }).click();
  await expect(page.getByLabel('Check the response against the specification')).not.toBeChecked();
  await expect(page.getByLabel('Check the request against the specification')).toBeChecked();
  await page.getByRole('complementary').getByRole('button', { name: /\/object-forward/ }).click();
  await expect(page.getByLabel('The client also returns the response')).toBeChecked();
});
