import { describe, expect, it } from 'vitest';
import { contractBody, contractPath, contractProblem, errorMessage, readReport } from './contract.ts';

const form = { spec: 'https://example.com/openapi.json', baseUrl: ' http://localhost:8080 ', operationId: '' };

describe('contractProblem', () => {
  it('needs a spec, and for a live test a base URL with a scheme and host', () => {
    expect(contractProblem('traffic', { ...form, spec: ' ' })).toBe('contract.problem.spec');
    expect(contractProblem('traffic', { ...form, baseUrl: '' })).toBeUndefined();
    expect(contractProblem('live', { ...form, baseUrl: '' })).toBe('contract.problem.baseUrl');
    expect(contractProblem('live', { ...form, baseUrl: 'localhost:8080' })).toBe('contract.problem.baseUrlForm');
    expect(contractProblem('live', form)).toBeUndefined();
  });
});

it('builds each run body and path', () => {
  expect(contractBody('live', { ...form, operationId: ' getPet ' })).toEqual({ spec: form.spec, baseUrl: 'http://localhost:8080', operationId: 'getPet' });
  expect(contractBody('live', form)).toEqual({ spec: form.spec, baseUrl: 'http://localhost:8080' });
  expect(contractBody('traffic', form)).toEqual({ spec: form.spec });
  expect(contractPath('live')).toBe('contractTest');
  expect(contractPath('traffic')).toBe('trafficValidate');
});

describe('readReport', () => {
  it('reads a live report', () => {
    expect(
      readReport('live', {
        baseUrl: 'http://h',
        totalOperations: 1,
        passed: 0,
        failed: 1,
        results: [{ operationId: 'getPet', method: 'GET', path: '/pets/{id}', statusCodeReceived: 200, passed: false, validationErrors: ['bad'] }],
      }),
    ).toEqual({ mode: 'live', baseUrl: 'http://h', total: 1, passed: 0, failed: 1, results: [{ operationId: 'getPet', method: 'GET', path: '/pets/{id}', status: 200, passed: false, errors: ['bad'] }] });
  });

  it('reads a traffic report, an unmatched request without an operation', () => {
    const report = readReport('traffic', {
      totalRequests: 1,
      passed: 0,
      failed: 1,
      results: [{ method: 'GET', path: '/nope', matchedOperation: null, passed: false, requestErrors: ['no matching operation'], responseErrors: [] }],
    });
    expect(report).toEqual({ mode: 'traffic', total: 1, passed: 0, failed: 1, results: [{ method: 'GET', path: '/nope', operation: undefined, passed: false, requestErrors: ['no matching operation'], responseErrors: [] }] });
    expect(readReport('traffic', { error: 'x' })).toBeUndefined();
  });
});

it('reads the server error message', () => {
  expect(errorMessage('{"error":"invalid baseUrl"}')).toBe('invalid baseUrl');
  expect(errorMessage(' plain ')).toBe('plain');
});
