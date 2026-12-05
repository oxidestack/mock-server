import { describe, expect, it } from 'vitest';
import { readCluster, sortMembers } from './cluster.ts';

describe('the cluster answer', () => {
  it('reads a single server as its own coordinator', () => {
    const single = readCluster({ clustered: false, nodeId: 'a', coordinator: 'a', memberCount: 1, members: [{ id: 'a', coordinator: true, local: true }] });
    expect(single).toEqual({
      clustered: false,
      nodeId: 'a',
      coordinator: 'a',
      memberCount: 1,
      members: [{ id: 'a', coordinator: true, self: true }],
      name: undefined,
    });
  });

  it('counts the members when the count is missing, and refuses what is not an object', () => {
    expect(readCluster({ members: [{ id: 'x' }, null, { id: 'y' }] })?.memberCount).toBe(2);
    expect(readCluster([])).toBeUndefined();
    expect(readCluster('x')).toBeUndefined();
  });

  it('lists the coordinator, then this node, then the rest', () => {
    const order = sortMembers([
      { id: 'c', coordinator: false, self: false },
      { id: 'b', coordinator: false, self: true },
      { id: 'z', coordinator: true, self: false },
      { id: 'a', coordinator: false, self: false },
    ]).map((m) => m.id);
    expect(order).toEqual(['z', 'b', 'a', 'c']);
  });
});
