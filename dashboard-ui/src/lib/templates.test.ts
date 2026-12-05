import { describe, expect, it } from 'vitest';
import { insertAt, sampleRequests, SNIPPETS, testBody } from './templates.ts';

describe('templates', () => {
  it('inserts a snippet over the selection and puts the cursor after it', () => {
    expect(insertAt('ab-cd', 2, 3, '$x')).toEqual({ text: 'ab$xcd', cursor: 4 });
    expect(insertAt('ab', 9, 9, '!')).toEqual({ text: 'ab!', cursor: 3 });
  });

  it('builds a test run, refusing a sample that is not a JSON object', () => {
    expect(testBody('MUSTACHE', 't', true, '{"path":"/x"}')).toEqual({ templateType: 'MUSTACHE', template: 't', actionType: 'FORWARD_TEMPLATE', request: { path: '/x' } });
    expect(testBody('VELOCITY', 't', false, '')).toEqual({ templateType: 'VELOCITY', template: 't', actionType: 'RESPONSE_TEMPLATE' });
    expect(testBody('VELOCITY', 't', false, '[1]')).toBeUndefined();
    expect(testBody('VELOCITY', 't', false, '{')).toBeUndefined();
  });

  it('offers the newest recorded requests first', () => {
    expect(sampleRequests([{ path: '/1' }, 2, { path: '/2' }])).toEqual([{ path: '/2' }, { path: '/1' }]);
    expect(sampleRequests(undefined)).toEqual([]);
  });

  it('has a skeleton for each kind of template in every engine', () => {
    for (const snippets of Object.values(SNIPPETS)) {
      expect(snippets.some((s) => s.forward === false)).toBe(true);
      expect(snippets.some((s) => s.forward === true)).toBe(true);
    }
  });
});
