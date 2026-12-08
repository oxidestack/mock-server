import { describe, expect, it } from 'vitest';
import { pactExportPath, readPactVerdict } from './pact.ts';

describe('Pact', () => {
  it('names the consumer and provider only when given', () => {
    expect(pactExportPath('', ' ')).toBe('pact');
    expect(pactExportPath('web app', 'api')).toBe('pact?consumer=web+app&provider=api');
  });
  it('reads a verdict, a failed one and an error', () => {
    expect(readPactVerdict(202, '{"verified":true,"interactions":[{"description":"a","verified":true}]}')).toEqual({ kind: 'result', verified: true, interactions: [{ description: 'a', verified: true, reason: undefined }] });
    const failed = readPactVerdict(406, '{"verified":false,"interactions":[{"description":"b","verified":false,"reason":"no matching expectation found"}]}');
    expect(failed).toMatchObject({ kind: 'result', verified: false });
    expect(failed.kind === 'result' && failed.interactions[0]?.reason).toBe('no matching expectation found');
    expect(readPactVerdict(400, '{"error":"Pact contract JSON must not be empty"}')).toEqual({ kind: 'error', message: 'Pact contract JSON must not be empty' });
    expect(readPactVerdict(0, '')).toEqual({ kind: 'error', message: 'HTTP 0' });
  });
});
