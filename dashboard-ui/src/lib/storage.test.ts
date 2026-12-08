import { describe, expect, it } from 'vitest';
import { type KeyValue, readComposerMode, readFlag, readJson, readSearch, readSplit, readTheme, safe } from './storage.ts';

describe('the storage readers', () => {
  it('read the theme, the system\'s unless dark or light was chosen', () => {
    expect([null, 'dark', 'light', 'system', 'Light', '{}'].map(readTheme)).toEqual([
      'system',
      'dark',
      'light',
      'system',
      'system',
      'system',
    ]);
  });

  it('drop JSON that does not parse', () => {
    expect(readJson('{"a":1}')).toEqual({ a: 1 });
    expect(readJson('{a')).toBeUndefined();
    expect(readJson(null)).toBeUndefined();
  });

  it('keep only the text entries of the searches', () => {
    expect(readSearch('{"logs":"x","received":"status:500","bad":3,"also":null}')).toEqual({
      logs: 'x',
      received: 'status:500',
    });
    expect(readSearch('[1,2]')).toEqual({});
    expect(readSearch('nope')).toEqual({});
  });

  it('read a splitter position between 15 and 85 per cent', () => {
    expect(['50', '15', '85', '14.9', '86', 'x', ''].map((v) => readSplit(v))).toEqual([
      50,
      15,
      85,
      undefined,
      undefined,
      undefined,
      undefined,
    ]);
    expect(readSplit(null)).toBeUndefined();
  });

  it('read the composer mode and the flags', () => {
    expect([readComposerMode('advanced'), readComposerMode('quick'), readComposerMode('x')]).toEqual([
      'advanced',
      'quick',
      'quick',
    ]);
    expect([readFlag('true'), readFlag('1'), readFlag(null)]).toEqual([true, false, false]);
  });

  it('swallow a storage that refuses', () => {
    const refusing: KeyValue = {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('quota');
      },
      removeItem: () => {
        throw new Error('denied');
      },
    };
    const store = safe(() => refusing);
    expect(store.getItem('k')).toBeNull();
    expect(() => store.setItem('k', 'v')).not.toThrow();
    expect(() => store.removeItem('k')).not.toThrow();
  });
});
