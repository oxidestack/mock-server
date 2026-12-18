import { describe, expect, it } from 'vitest';
import { adopt, basesInUse, cleanName, nextName, openLink, readWorkspaces, type Workspaces, writeWorkspaces } from './workspaces.ts';

const two: Workspaces = {
  list: [
    { id: 'a', name: 'One', view: 'dashboard', search: { logs: 'x' } },
    { id: 'b', name: 'Two', view: 'traffic', search: {}, target: { host: 'h', port: 2, secure: false, basePath: '' } },
  ],
  activeId: 'b',
};

describe('the stored workspaces', () => {
  it('read back what was written', () => {
    expect(readWorkspaces(writeWorkspaces(two))).toEqual(two);
  });

  it('drop what does not parse, invalid entries, duplicate ids and a bad target; fix a stale view and active id', () => {
    expect(readWorkspaces('nope')).toBeUndefined();
    expect(readWorkspaces('{"workspaces":[]}')).toBeUndefined();
    const read = readWorkspaces(
      JSON.stringify({
        workspaces: [
          { id: 'a', name: 'x'.repeat(50), view: 'gone', search: { logs: 1 }, target: { host: 'h/x', port: 1, secure: false } },
          { id: 'a', name: 'dup' },
          { name: 'no id' },
          7,
        ],
        activeId: 'zzz',
      }),
    );
    expect(read).toEqual({ list: [{ id: 'a', name: 'x'.repeat(40), view: 'dashboard', search: {} }], activeId: 'a' });
  });
});

describe('another tab', () => {
  it('has its edits adopted, except for this tab active workspace', () => {
    const theirs: Workspaces = {
      list: [
        { id: 'a', name: 'Renamed', view: 'slo', search: {} },
        { id: 'b', name: 'Theirs', view: 'audit', search: {} },
        { id: 'c', name: 'New', view: 'dashboard', search: {} },
      ],
      activeId: 'c',
    };
    const merged = adopt(two, theirs);
    expect(merged.activeId).toBe('b');
    expect(merged.list.map((w) => w.name)).toEqual(['Renamed', 'Two', 'New']);
  });

  it('closing this tab active workspace moves this tab to the first', () => {
    expect(adopt(two, { list: [two.list[0]!], activeId: 'a' }).activeId).toBe('a');
  });
});

describe('names', () => {
  it('are numbered after the first free number', () => {
    expect(nextName(two.list, (n) => `Workspace ${n}`)).toBe('Workspace 3');
    expect(nextName([{ id: 'x', name: 'Workspace 2', view: 'dashboard', search: {} }], (n) => `Workspace ${n}`)).toBe('Workspace 3');
  });

  it('are trimmed to 40 characters, and an empty one keeps the old', () => {
    expect(cleanName('  a  ', 'old')).toBe('a');
    expect(cleanName('   ', 'old')).toBe('old');
    expect(cleanName('y'.repeat(41), 'old')).toHaveLength(40);
  });
});

describe('the servers in use', () => {
  const page = { host: 'localhost', port: 1080, secure: false, basePath: '' };
  it('names each workspace\'s own server and the page URL\'s for those without one', () => {
    expect([...basesInUse(two.list, page)].sort()).toEqual(['http://h:2/', 'http://localhost:1080/']);
  });
  it('leaves out a server no workspace targets any more', () => {
    expect(basesInUse(two.list.slice(1), page).has('http://localhost:1080/')).toBe(false);
  });
});

describe('a link that names a server', () => {
  const link = { target: { host: 'linked', port: 9, secure: false, basePath: '' }, named: true };
  const own = { host: 'own', port: 2, secure: false, basePath: '' };
  const fresh = () => ({ id: 'n', name: 'New', view: 'traffic' as const, search: {} });
  const a = { id: 'a', name: 'A', view: 'dashboard' as const, search: { logs: 'x' }, target: own };

  it('changes nothing when the link names no server or the active workspace follows the page URL', () => {
    expect(openLink({ list: [a], activeId: 'a' }, { ...link, named: false }, fresh)).toEqual({ list: [a], activeId: 'a' });
    const free = { id: 'f', name: 'F', view: 'dashboard' as const, search: {} };
    expect(openLink({ list: [free], activeId: 'f' }, link, fresh).list).toEqual([free]);
  });

  it('changes nothing when the active workspace already has the linked server', () => {
    const same = { ...a, target: link.target };
    expect(openLink({ list: [same], activeId: 'a' }, link, fresh)).toEqual({ list: [same], activeId: 'a' });
  });

  it('opens in an existing workspace without a server of its own, and leaves the active one as it is', () => {
    const free = { id: 'f', name: 'F', view: 'chaos' as const, search: {} };
    const out = openLink({ list: [a, free], activeId: 'a' }, link, fresh);
    expect(out.activeId).toBe('f');
    expect(out.list).toEqual([a, free]);
  });

  it('opens in a new workspace when every one has its own server', () => {
    const out = openLink({ list: [a], activeId: 'a' }, link, fresh);
    expect(out.activeId).toBe('n');
    expect(out.list).toEqual([a, fresh()]);
  });

  it('keeps the workspaces when the list is full of workspaces of their own', () => {
    const list = Array.from({ length: 20 }, (_, i) => ({ ...a, id: `w${i}` }));
    expect(openLink({ list, activeId: 'w0' }, link, fresh)).toEqual({ list, activeId: 'w0' });
  });
});
