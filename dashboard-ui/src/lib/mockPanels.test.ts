import { describe, expect, it } from 'vitest';
import { ACTION_FIELDS, hasPanel, panelProblem, panelStart, readPanel, writePanel } from './actionPanels.ts';
import { emptyState, readFields, writeFields } from './fields.ts';
import { advancedProblem, EMPTY_ADVANCED, readAdvanced, validClientIp, writeAdvanced } from './mockForm.ts';

type Json = Record<string, unknown>;
const requestOf = (e: Json) => e.httpRequest as Json;

describe('body matchers with their own fields', () => {
  it.each([
    ['GRAPHQL', { type: 'GRAPHQL', query: '{ a }', operationName: 'Stock', selectionSetMatchType: 'AST_SUBSET', variablesSchema: '{"type":"object"}' }],
    ['XML_SCHEMA', { type: 'XML_SCHEMA', xmlSchema: '<xs:schema/>' }],
    ['BINARY', { type: 'BINARY', base64Bytes: 'iVBORw0KGgo=' }],
    ['PARAMETERS', { type: 'PARAMETERS', parameters: { sku: ['42'], qty: ['[0-9]+'] } }],
    ['MULTIPART', { type: 'MULTIPART', fields: { caption: ['front.*'] }, filenames: { photo: ['.*\\.png'] } }],
    ['FUZZY', { type: 'FUZZY', fuzzy: 'back door', threshold: 0.8, ignoreCase: true }],
    ['FILE', { type: 'FILE', filePath: '/fixtures/o.json' }],
    ['WASM', { type: 'WASM', moduleName: 'gift-wrap' }],
    ['ALL_OF', { type: 'ALL_OF', bodyAllOf: [{ type: 'JSON_SCHEMA', jsonSchema: '{"type":"object"}' }, { type: 'JSON_PATH', jsonPath: '$.a', not: true }] }],
  ])('reads %s into fields and writes the same matcher back', (type, body) => {
    const original = { httpRequest: { path: '/b', body }, httpResponse: { statusCode: 200 } };
    const read = readAdvanced(original);
    expect(read.form.bodyType).toBe(type);
    expect(read.preserved).toEqual([]);
    expect(requestOf(writeAdvanced(read.form, original)).body).toEqual(body);
  });

  it('sends a GraphQL matcher with a `fields` key to JSON: the server would read it as multipart', () => {
    const body = { type: 'GRAPHQL', query: '{ a }', fields: ['a'] };
    expect(readAdvanced({ httpRequest: { path: '/g', body } }).form.bodyType).toBe('OTHER');
  });

  it('negates a matcher of any type', () => {
    const original = { httpRequest: { path: '/n', body: { type: 'WASM', moduleName: 'm', not: true } } };
    const read = readAdvanced(original);
    expect(read.form.bodyNot).toBe(true);
    expect(requestOf(writeAdvanced({ ...read.form, bodyNot: false }, original)).body).toEqual({ type: 'WASM', moduleName: 'm' });
    const text = readAdvanced({ httpRequest: { path: '/t', body: { type: 'REGEX', regex: 'a.*', not: true } } });
    expect(text.form.bodyNot).toBe(true);
    expect(requestOf(writeAdvanced(text.form, undefined)).body).toEqual({ type: 'REGEX', regex: 'a.*', not: true });
  });

  it('sends a matcher that holds more than the form edits to JSON, so nothing is lost', () => {
    const body = { type: 'JSON_PATH', jsonPath: '$.d', dateTime: { after: 'now' } };
    const read = readAdvanced({ httpRequest: { path: '/d', body } });
    expect(read.form.bodyType).toBe('OTHER');
    expect(requestOf(writeAdvanced(read.form, { httpRequest: { path: '/d', body } })).body).toEqual(body);
  });

  it('asks for what a type needs', () => {
    const form = { ...EMPTY_ADVANCED, bodyType: 'GRAPHQL' as const, bodyState: emptyState([{ key: 'query', kind: 'area' as const, required: true }]) };
    expect(advancedProblem(form)).toBe('mocks.problem.bodyFields');
    expect(advancedProblem({ ...form, bodyState: { query: '{ a }' } })).toBeUndefined();
  });
});

describe('the client address', () => {
  it('accepts addresses, CIDR ranges and a leading !, not names', () => {
    for (const ok of ['127.0.0.1', '10.0.0.0/8', '!10.0.0.0/8', '2001:db8::/32', '::1', '[::1]', '::ffff:10.1.2.3']) expect(validClientIp(ok), ok).toBe(true);
    for (const bad of ['localhost', '10.0.0.0/33', '::/129', '10.0.0.256', '', '10.0.0.0/', '!']) expect(validClientIp(bad), bad).toBe(false);
  });

  it('reads and writes the field, in either of the server\'s forms', () => {
    const read = readAdvanced({ httpRequest: { path: '/c', clientIp: { not: true, value: '10.0.0.0/8' } } });
    expect(read.form.clientIp).toBe('!10.0.0.0/8');
    expect(read.preserved).toEqual([]);
    expect(requestOf(writeAdvanced(read.form, undefined)).clientIp).toBe('!10.0.0.0/8');
    expect(requestOf(writeAdvanced({ ...read.form, clientIp: '' }, undefined)).clientIp).toBeUndefined();
    expect(advancedProblem({ ...read.form, clientIp: 'host.example' })).toBe('mocks.problem.clientIp');
  });
});

describe('response action panels', () => {
  it.each([
    ['httpResponseClassCallback', { callbackClass: 'com.example.Cb', delay: { timeUnit: 'MILLISECONDS', value: 50 } }],
    ['httpForwardClassCallback', { callbackClass: 'com.example.Fwd' }],
    ['httpForwardWithFallback', { httpForward: { host: 'inv.svc', port: 8080, scheme: 'HTTP' }, fallbackResponse: { statusCode: 200, body: 'cached' }, fallbackOnStatusCodes: [502, 503], fallbackOnTimeout: false }],
    ['httpWebSocketResponse', { subprotocol: 'graphql-transport-ws', messages: [{ text: 'hi', delay: { timeUnit: 'MILLISECONDS', value: 10 } }], matchers: [{ frameType: 'TEXT', textMatcher: 'ping', responses: [{ text: 'pong' }] }], closeConnection: true }],
    ['httpSseResponse', { statusCode: 200, events: [{ event: 'stock', data: '{"a":1}', id: '1' }, { data: 'x', retry: 3000, comment: 'keep-alive: still "here"\nsecond line', delay: { timeUnit: 'MILLISECONDS', value: 500 } }, { comment: 'only a comment' }], closeConnection: true, closeDelay: { timeUnit: 'MILLISECONDS', value: 2000 } }],
    ['httpOverrideForwardedRequest', { requestOverride: { path: '/v2', headers: { A: ['1'] }, socketAddress: { host: 'h', port: 8080, scheme: 'HTTPS' } }, requestModifier: { path: { regex: '^/a/(.+)$', substitution: '/b/$1' }, headers: { add: { X: ['1'] }, replace: { Authorization: ['t'] }, remove: ['Cookie'] }, queryStringParameters: { add: { w: ['LON'] } } }, responseOverride: { statusCode: 203, body: 'x' }, responseModifier: { headers: { remove: ['Set-Cookie'] } }, responseTemplate: { templateType: 'VELOCITY', template: '{}' } }],
    ['httpForwardValidateAction', { specUrlOrPayload: 'https://x/spec.json', host: 'h', port: 80, scheme: 'HTTP', validateResponse: false, validationMode: 'LOG_ONLY' }],
    ['httpResponseObjectCallback', { clientId: 'c-1', delay: { timeUnit: 'MILLISECONDS', value: 5 } }],
    ['httpForwardObjectCallback', { clientId: 'c-2', responseCallback: true }],
    ['grpcBidiResponse', { statusName: 'OK', messages: [{ json: '{}' }], rules: [{ matchJson: '.*"sku": "42".*', responses: [{ json: '{"a":1}', templateType: 'VELOCITY', delay: { timeUnit: 'MILLISECONDS', value: 5 } }] }] }],
    ['binaryResponse', { binaryData: 'AAEC', upstream: 'FORWARD_AND_REPLACE' }],
    ['grpcStreamResponse', { statusName: 'UNAVAILABLE', statusMessage: 'offline', messages: [{ json: '{"sku":"42"}' }, { json: '{}', delay: { timeUnit: 'MILLISECONDS', value: 200 } }] }],
  ])('%s has a panel that writes what it read', (action, value) => {
    expect(hasPanel(action)).toBe(true);
    const state = readPanel(action, value);
    expect(panelProblem(action, state)).toBeUndefined();
    expect(writePanel(action, state, value)).toEqual(value);
  });

  it('keeps what the panel does not edit', () => {
    const value = { events: [{ data: 'a', extra: 1 }], closeConnection: true, somethingNew: { x: 1 } };
    const read = readAdvanced({ httpRequest: { path: '/s' }, httpSseResponse: value });
    expect(read.form.action).toBe('other');
    expect(read.preserved).toEqual(['httpSseResponse.somethingNew']);
    const written = writeAdvanced(read.form, { httpRequest: { path: '/s' }, httpSseResponse: value });
    expect(written.httpSseResponse).toEqual(value);
  });

  it('edits a row and a field and writes them', () => {
    const value = { events: [{ data: 'a' }] };
    const read = readAdvanced({ httpRequest: { path: '/s' }, httpSseResponse: value });
    const rows = read.form.actionState.events as Json[];
    const form = { ...read.form, actionState: { ...read.form.actionState, statusCode: '201', events: [{ ...rows[0], data: 'b', delay: '250' }] } };
    expect(writeAdvanced(form, undefined).httpSseResponse).toEqual({ statusCode: 201, events: [{ data: 'b', delay: { timeUnit: 'MILLISECONDS', value: 250 } }] });
  });

  it('starts a new panel with usable values, and asks for what is missing', () => {
    const start = panelStart('httpSseResponse');
    expect(writePanel('httpSseResponse', start, undefined)).toEqual({ statusCode: 200, events: [{ event: 'message' }], closeConnection: true });
    expect(panelProblem('httpResponseClassCallback', panelStart('httpResponseClassCallback'))).toBe('mocks.problem.field.required');
    expect(panelProblem('httpSseResponse', { ...start, statusCode: 'abc' })).toBe('mocks.problem.field.number');
    expect(panelProblem('httpSseResponse', { ...start, events: [{ retry: 'x' }] })).toBe('mocks.problem.field.number');
    expect(Object.keys(ACTION_FIELDS)).toHaveLength(12);
  });

  it('writes a binary mock without a method and path, answering the bytes it matches', () => {
    const original = { httpRequest: { binaryData: 'AAEC' }, binaryResponse: { binaryData: 'AwQ=' } };
    const read = readAdvanced(original);
    expect(read.form.otherAction).toBe('binaryResponse');
    expect(read.form.binaryRequest).toBe('AAEC');
    expect(read.preserved).toEqual([]);
    expect(writeAdvanced(read.form, original)).toMatchObject({ httpRequest: { binaryData: 'AAEC' }, binaryResponse: { binaryData: 'AwQ=' } });
    expect(requestOf(writeAdvanced(read.form, original)).path).toBeUndefined();
    expect(advancedProblem(read.form)).toBeUndefined();
    expect(advancedProblem({ ...read.form, binaryRequest: '%%' })).toBe('mocks.problem.base64');
  });
});

describe('the field reader and writer', () => {
  it('keeps a body object of a fallback unless it is edited, and a complex delay', () => {
    const defs = ACTION_FIELDS.httpForwardWithFallback!;
    const value = { httpForward: { host: 'h', port: 1, scheme: 'HTTP' }, fallbackResponse: { body: { type: 'JSON', json: { a: 1 } } }, delay: { distribution: 'UNIFORM', min: 1, max: 2 } };
    const state = readFields(defs, value);
    expect(writeFields(defs, state, value)).toEqual(value);
  });
});
