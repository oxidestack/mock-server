import { describe, expect, it } from 'vitest';
import { groupProblems, importCall, MAX_PROBLEMS, readFormat, readImportAnswer } from './importing.ts';

const none = () => null;

describe('import calls', () => {
  it('sends each format to the endpoint that takes it', () => {
    expect(importCall('expectations', '[]').path).toBe('expectation');
    expect(importCall('wsdl', '<x/>').path).toBe('wsdl');
    expect(importCall('asyncapi', 'asyncapi: 2.6.0').path).toBe('asyncapi');
    expect(importCall('graphql', 'type Query { a: Int }', { graphqlPath: '/gql' }).path).toBe('graphql?path=%2Fgql');
    expect(importCall('har', '{}').path).toBe('import?format=har');
    expect(importCall('detect', '{}').path).toBe('import');
  });

  it('wraps an OpenAPI document or its URL as specUrlOrPayload', () => {
    const call = importCall('openapi', '  https://x/spec.yaml \n', { url: true });
    expect(call.path).toBe('openapi?includeLoadProblems=true');
    expect(JSON.parse(call.body as string)).toEqual([{ specUrlOrPayload: 'https://x/spec.yaml' }]);
  });

  it('sends a descriptor set as bytes', () => {
    const bytes = new Uint8Array([10, 3]).buffer;
    const call = importCall('grpc', bytes);
    expect(call).toEqual({ path: 'grpc/descriptors', body: bytes, contentType: 'application/octet-stream' });
  });

  it('passes the importers their options, and reads a recording from the server disk without a body', () => {
    expect(importCall('postman', '{}', { consolidate: true, parameterize: true, redact: true }).path).toBe('import?format=postman&consolidate=true&parameterize=true&redactSensitiveData=true');
    expect(importCall('recording', 'ignored', { fromDisk: true })).toEqual({ path: 'import?format=recording&source=disk', body: undefined, contentType: undefined });
  });
});

describe('import answers', () => {
  it('count expectations from an array or an object holding them, with skipped lines and lint warnings', () => {
    const headers = (name: string) => ({ 'x-mockserver-recorded-requests-skipped': '2', 'x-mockserver-lint-warnings': '1' })[name] ?? null;
    expect(readImportAnswer('recording', 201, '[{}, {}]', headers)).toMatchObject({ ok: true, count: 2, skipped: 2, lintWarnings: 1 });
    expect(readImportAnswer('wiremock', 201, '{"expectations":[{}],"warnings":[{"construct":"fault","detail":"d","item":"i"}]}', none)).toMatchObject({
      count: 1,
      warnings: [{ construct: 'fault', detail: 'd', item: 'i' }],
    });
  });

  it('read OpenAPI load problems and group them by kind, at most fifty', () => {
    const answer = readImportAnswer('openapi', 201, '{"expectations":[],"loadProblems":[{"kind":"MISSING","kindLabel":"missing required field","location":"#","description":"no info"}]}', none);
    expect(answer.problems).toEqual([{ kind: 'MISSING', kindLabel: 'missing required field', location: '#', description: 'no info', hint: undefined }]);
    const many = Array.from({ length: 60 }, (_, i) => ({ kind: i % 2 ? 'A' : 'B', kindLabel: '', location: '', description: '', hint: undefined }));
    const groups = groupProblems(many);
    expect(groups.map((g) => g.label)).toEqual(['B', 'A']);
    expect(groups.reduce((n, g) => n + g.problems.length, 0)).toBe(MAX_PROBLEMS);
  });

  it('keep the server error text, and read a loaded AsyncAPI spec and descriptor set', () => {
    expect(readImportAnswer('detect', 400, 'unable to auto-detect import format', none)).toMatchObject({ ok: false, error: 'unable to auto-detect import format' });
    expect(readImportAnswer('asyncapi', 201, '{"loaded":true,"specTitle":"Orders","channelCount":1}', none).spec).toEqual({ title: 'Orders', channels: 1 });
    expect(readImportAnswer('grpc', 201, '{"status":"loaded"}', none).count).toBe(1);
  });
});

describe('formats named by a link', () => {
  it('takes a known format and nothing else', () => {
    expect(readFormat('wsdl')).toBe('wsdl');
    expect(readFormat('')).toBeUndefined();
    expect(readFormat(null)).toBeUndefined();
    expect(readFormat('toString')).toBeUndefined();
  });
});
