import { describe, expect, it } from 'vitest';
import { driftPath, knownType, readDrifts, structuralSeverity } from './drift.ts';

describe('readDrifts', () => {
  it('reads the server records, a severity from the type when the server gave none', () => {
    const drifts = readDrifts({
      count: 2,
      drifts: [
        { confidence: 1, driftType: 'STATUS', epochTimeMs: 5, expectationId: 'stub', expectedValue: '200', actualValue: '500', field: 'statusCode' },
        {
          confidence: 0.9,
          driftType: 'SCHEMA_FIELD_ADDED',
          epochTimeMs: 6,
          expectationId: 'stub',
          field: '$.b',
          actualValue: 'integer',
          semanticSeverity: 'WARNING',
          semanticExplanation: 'a new required field',
        },
      ],
    });
    expect(drifts).toEqual([
      { expectationId: 'stub', type: 'STATUS', field: 'statusCode', expected: '200', actual: '500', confidence: 1, epochTimeMs: 5, severity: 'BREAKING', semantic: false, explanation: undefined },
      { expectationId: 'stub', type: 'SCHEMA_FIELD_ADDED', field: '$.b', expected: undefined, actual: 'integer', confidence: 0.9, epochTimeMs: 6, severity: 'WARNING', semantic: true, explanation: 'a new required field' },
    ]);
  });

  it('skips malformed records and refuses what is not an answer', () => {
    expect(readDrifts({ drifts: [{ driftType: 'STATUS' }, null, 3] })).toEqual([]);
    expect(readDrifts({ count: 0 })).toBeUndefined();
    expect(readDrifts('x')).toBeUndefined();
  });
});

describe('structuralSeverity', () => {
  it('ranks as the server ranks alerts', () => {
    expect(structuralSeverity('SCHEMA_TYPE_CHANGED')).toBe('BREAKING');
    expect(structuralSeverity('HEADER_ADDED')).toBe('INFORMATIONAL');
    expect(structuralSeverity('PERFORMANCE')).toBe('WARNING');
    expect(structuralSeverity('SOMETHING_NEW')).toBe('WARNING');
  });
});

describe('driftPath', () => {
  it('asks for the newest 50, or for one expectation', () => {
    expect(driftPath(' ')).toBe('drift?limit=50');
    expect(driftPath('a b')).toBe('drift?expectationId=a%20b');
  });
});

it('knows the server types and leaves others unlabelled', () => {
  expect(knownType('HEADER_CHANGED')).toBe('HEADER_CHANGED');
  expect(knownType('NEW')).toBeUndefined();
});
