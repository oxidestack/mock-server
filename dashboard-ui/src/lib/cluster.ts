// The Cluster view's model: `GET /mockserver/cluster` read defensively. A single server reports itself as the one
// member and its own coordinator.

export interface Member {
  id: string;
  coordinator: boolean;
  self: boolean;
}

export interface Cluster {
  clustered: boolean;
  nodeId: string;
  coordinator: string;
  memberCount: number;
  members: Member[];
  name: string | undefined;
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : value === undefined || value === null ? '' : String(value);
}

/** The answer read into a Cluster, or undefined when it is not one. */
export function readCluster(value: unknown): Cluster | undefined {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const o = value as Record<string, unknown>;
  const members = (Array.isArray(o.members) ? o.members : [])
    .filter((m): m is Record<string, unknown> => m !== null && typeof m === 'object')
    .map((m) => ({ id: text(m.id), coordinator: m.coordinator === true, self: m['local'] === true }));
  return {
    clustered: o.clustered === true,
    nodeId: text(o.nodeId),
    coordinator: text(o.coordinator),
    memberCount: typeof o.memberCount === 'number' ? o.memberCount : members.length,
    members,
    name: typeof o.clusterName === 'string' ? o.clusterName : undefined,
  };
}

/** Coordinator first, then this node, then the rest by id. */
export function sortMembers(members: readonly Member[]): Member[] {
  const rank = (m: Member) => (m.coordinator ? 0 : m.self ? 1 : 2);
  return [...members].sort((a, b) => rank(a) - rank(b) || a.id.localeCompare(b.id));
}
