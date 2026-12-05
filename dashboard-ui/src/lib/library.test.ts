import { describe, expect, it } from 'vitest';
import { exportFileName, exportPath, FORMATS, readCassettes, readModules, toolResult } from './library.ts';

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
