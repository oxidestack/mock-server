import { describe, expect, it } from 'vitest';
import { createFromQueries, hostWithoutPort } from './handoffs.ts';

describe('createFromQueries', () => {
  it('hands the method and path to Breakpoints and the host to Chaos', () => {
    const q = createFromQueries({ method: 'post', path: '/orders', headers: { Host: ['shop.example:8443'] } });
    expect(q.breakpoint?.toString()).toBe('method=POST&path=%2Forders');
    expect(q.chaos?.toString()).toBe('host=shop.example');
    expect(q.host).toBe('shop.example');
  });

  it('reads headers in the list form too', () => {
    expect(createFromQueries({ path: '/a', headers: [{ name: 'host', values: ['api.test'] }] }).chaos?.get('host')).toBe('api.test');
  });

  it('offers nothing it cannot fill', () => {
    const q = createFromQueries({});
    expect(q.breakpoint).toBeUndefined();
    expect(q.chaos).toBeUndefined();
  });
});

describe('hostWithoutPort', () => {
  it('drops the port, brackets included', () => {
    expect(hostWithoutPort('[::1]:8080')).toBe('::1');
    expect(hostWithoutPort('Example.COM')).toBe('example.com');
  });
});
