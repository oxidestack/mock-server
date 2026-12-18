import { describe, expect, it } from 'vitest';
import {
  baseUrl,
  blockedBeforeSending,
  describeTarget,
  pageTarget,
  readBasePath,
  readPort,
  readProbeAnswer,
  readTarget,
  sameTarget,
  urlTarget,
  validHost,
} from './target.ts';

const page = { protocol: 'http:', hostname: 'localhost', port: '1080', pathname: '/mockserver/dashboard/' };

describe('the target fields', () => {
  it('accept host names, IPv4 and bracketed IPv6, never a URL', () => {
    expect(['localhost', 'a.b-c.example', '10.0.0.1', '[::1]', '[fe80::1%25en0]'].every(validHost)).toBe(true);
    expect(['', 'http://x', 'a/b', 'user@h', '::1', '-a', 'a..b', '[zz]', 'a b'].some(validHost)).toBe(false);
  });

  it('accept ports 1 to 65535', () => {
    expect(['1', '1080', '65535'].map(readPort)).toEqual([1, 1080, 65535]);
    expect(['0', '65536', '-1', '1e3', '', '80a'].map(readPort)).toEqual(Array(6).fill(undefined));
  });

  it('accept a base path of plain segments, without a trailing slash', () => {
    expect(['', '/', '/a', '/a/b/', '/team%20a'].map(readBasePath)).toEqual(['', '', '/a', '/a/b', '/team%20a']);
    expect(['a', '/a/../b', '/./a', '/a?b', '/a#b', '//x:y', '/%zz'].map(readBasePath)).toEqual(Array(7).fill(undefined));
  });
});

describe('the page target', () => {
  it('is the page origin with the path before /mockserver/dashboard', () => {
    expect(pageTarget(page)).toEqual({ host: 'localhost', port: 1080, secure: false, basePath: '' });
    expect(pageTarget({ protocol: 'https:', hostname: 'h', port: '', pathname: '/team/mocks/mockserver/dashboard' })).toEqual({
      host: 'h',
      port: 443,
      secure: true,
      basePath: '/team/mocks',
    });
  });
});

describe('the URL target', () => {
  it('takes valid fields from the query, falls back field by field, and reports the invalid ones', () => {
    expect(urlTarget('?host=other&port=99999&secure=true&basePath=/x/', page)).toEqual({
      target: { host: 'other', port: 1080, secure: true, basePath: '/x' },
      invalid: ['port'],
      foreign: true,
      fromQuery: true,
      named: true,
    });
    expect(urlTarget('?port=99999', page).named).toBe(false);
    expect(urlTarget('?port=99999&basePath=/x', page).named).toBe(true);
    expect(urlTarget('?host=LOCALHOST', page).foreign).toBe(false);
    expect(urlTarget('', page)).toEqual({ target: pageTarget(page), invalid: [], foreign: false, fromQuery: false, named: false });
    expect(urlTarget('?host=http://evil&basePath=../a', page).invalid).toEqual(['host', 'basePath']);
  });
});

describe('a target', () => {
  it('gives its base URL and its short form', () => {
    const target = { host: '[::1]', port: 8443, secure: true, basePath: '/a' };
    expect(baseUrl(target)).toBe('https://[::1]:8443/a/');
    expect(describeTarget(target)).toBe('[::1]:8443/a');
  });

  it('compares host names without case', () => {
    expect(sameTarget({ host: 'A', port: 1, secure: false, basePath: '' }, { host: 'a', port: 1, secure: false, basePath: '' })).toBe(true);
    expect(sameTarget(undefined, undefined)).toBe(true);
    expect(sameTarget({ host: 'a', port: 1, secure: false, basePath: '' }, undefined)).toBe(false);
  });

  it('is read back from storage only when every field is valid', () => {
    expect(readTarget({ host: 'h', port: 1, secure: false, basePath: '/a/' })).toEqual({ host: 'h', port: 1, secure: false, basePath: '/a' });
    expect(readTarget({ host: 'h', port: 1, secure: false })).toEqual({ host: 'h', port: 1, secure: false, basePath: '' });
    expect([null, {}, { host: 'h', port: 0, secure: false }, { host: 'h/x', port: 1, secure: false }].map(readTarget)).toEqual(
      Array(4).fill(undefined),
    );
  });
});

describe('the probe', () => {
  it('knows a secure page cannot reach a plain server', () => {
    expect(blockedBeforeSending({ host: 'h', port: 1, secure: false, basePath: '' }, 'https:')).toEqual({ ok: false, reason: 'mixed-content' });
    expect(blockedBeforeSending({ host: 'h', port: 1, secure: false, basePath: '' }, 'http:')).toBeUndefined();
  });

  it('reads the status answer', () => {
    expect(readProbeAnswer(200, '{"ports":[1080]}')).toEqual({ ok: true });
    expect(readProbeAnswer(401, '')).toEqual({ ok: false, reason: 'auth', status: 401 });
    expect(readProbeAnswer(200, '<html>')).toEqual({ ok: false, reason: 'not-mockserver', status: 200 });
    expect(readProbeAnswer(404, '')).toEqual({ ok: false, reason: 'not-mockserver', status: 404 });
  });
});
