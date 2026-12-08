import { describe, expect, it } from 'vitest';
import { exportFileName, exportPath, FORMATS, readCassettes, readModules, toolResult, VERIFY_LANGUAGES, verificationCode, verificationOf, verifyLanguage } from './library.ts';

describe('export', () => {
  it('offers JSON first, and log entries only for logs', () => {
    expect(FORMATS.requests[0]).toBe('json');
    expect(FORMATS.logs).toEqual(['log_entries']);
    expect(FORMATS.active_expectations).not.toContain('curl');
  });
  it('names files and paths', () => {
    expect(exportFileName('active_expectations', 'python')).toBe('active-expectations.py');
    expect(exportFileName('requests', 'bruno')).toBe('requests.zip');
    expect(exportPath('requests', 'har')).toBe('retrieve?type=requests&format=har');
  });
});

describe('readers', () => {
  it('reads cassettes and modules defensively', () => {
    expect(readCassettes({ cassettes: [{ path: '/a.json', filename: 'a.json', expectationCount: 2, origin: 'recorded', lastUsed: 5 }, { nope: 1 }] })).toEqual([
      { path: '/a.json', filename: 'a.json', expectationCount: 2, origin: 'recorded', lastUsed: 5 },
    ]);
    expect(readCassettes([])).toBeUndefined();
    expect(readModules(['a', 1])).toEqual(['a']);
    expect(readModules({})).toBeUndefined();
  });
  it('reads an MCP tool result', () => {
    expect(toolResult({ result: { content: [{ type: 'text', text: '{"count":2}' }] } })).toEqual({ error: false, value: { count: 2 } });
    expect(toolResult({ result: { isError: true, content: [{ type: 'text', text: 'boom' }] } })).toEqual({ error: true, value: 'boom' });
    expect(toolResult({ error: { code: 1 } }).error).toBe(true);
  });
});

describe('verification code', () => {
  const retrieved = [
    { method: 'GET', path: '/a', headers: { host: ['x'] } },
    { method: 'POST', path: '/b', body: { type: 'JSON', json: { n: 1 } } },
  ];
  it('is offered for received requests, in seven languages', () => {
    expect(VERIFY_LANGUAGES).toHaveLength(7);
    expect(FORMATS.requests).toContain('verify_rust');
    expect(FORMATS.request_responses).toContain('verify_java');
    expect(FORMATS.active_expectations.some((f) => f.startsWith('verify_'))).toBe(false);
    expect(verifyLanguage('verify_go')).toBe('go');
    expect(verifyLanguage('verify_cobol')).toBeUndefined();
    expect(verifyLanguage('java')).toBeUndefined();
    expect(exportFileName('requests', 'verify_python')).toBe('requests-verification.py');
  });
  it('makes one verification of one request and a sequence of several, without headers', () => {
    expect(verificationOf([retrieved[0]])).toEqual({ endpoint: 'verify', body: { httpRequest: { method: 'GET', path: '/a' }, times: { atLeast: 1 } } });
    expect(verificationOf(retrieved)?.endpoint).toBe('verifySequence');
    expect(verificationOf([{ httpRequest: { method: 'PUT', path: '/p' }, httpResponse: { statusCode: 200 } }])?.body).toEqual({ httpRequest: { method: 'PUT', path: '/p' }, times: { atLeast: 1 } });
    expect(verificationOf([])).toBeUndefined();
    expect(verificationOf({})).toBeUndefined();
  });
  it('writes the code in every language', () => {
    const java = verificationCode('java', retrieved, 'http://localhost:1080/prefix');
    expect(java).toContain('new MockServerClient("localhost", 1080)');
    expect(java).toContain('"/b"');
    for (const language of VERIFY_LANGUAGES.filter((l) => l !== 'java')) {
      const code = verificationCode(language, retrieved, 'http://localhost:1080/prefix');
      expect(code, language).toContain('http://localhost:1080/prefix/mockserver/verifySequence');
      expect(code, language).toContain('/b');
    }
    expect(verificationCode('go', [], 'http://localhost:1080')).toBeUndefined();
  });
});
