// Log pressure: whether the server's event log is losing entries, read from its metrics. Dropped events never reached
// the log (a warning: requests went unrecorded); evicted entries were recorded and later pushed out by the log's size
// caps (a notice: the oldest history is gone). A dismissed banner remembers the counts it was dismissed at and shows
// again when one grows; counts that fall mean the server restarted, which forgets the dismissal.
import { counter, gauge, type Sample } from './prometheus.ts';

export interface Pressure {
  /** dropped events by reason (`ring_full`, `in_flight_bytes`, any other the server names) */
  dropped: Readonly<Record<string, number>>;
  evicted: number;
  /** the caps in force, for the fixes the banner suggests */
  maxEntries: number | undefined;
  maxBytes: number | undefined;
  ringCapacity: number | undefined;
}

export function readPressure(samples: readonly Sample[]): Pressure {
  const dropped: Record<string, number> = {};
  for (const sample of counter(samples, 'mock_server_dropped_log_events')) {
    const reason = sample.labels.reason ?? 'unknown';
    dropped[reason] = (dropped[reason] ?? 0) + sample.value;
  }
  const evicted = counter(samples, 'mock_server_evicted_log_entries').reduce((sum, s) => sum + s.value, 0);
  return {
    dropped,
    evicted,
    maxEntries: gauge(samples, 'mock_server_event_log_max_retained_entries'),
    maxBytes: gauge(samples, 'mock_server_event_log_max_retained_bytes'),
    ringCapacity: gauge(samples, 'mock_server_event_log_ring_capacity'),
  };
}

export function droppedTotal(pressure: Pressure): number {
  return Object.values(pressure.dropped).reduce((sum, n) => sum + n, 0);
}

/** The counts a banner was dismissed at. */
export interface Dismissed {
  dropped: number;
  evicted: number;
}

export type Level = 'none' | 'warning' | 'info';

/** What the banner shows now: dropped events outrank evictions; a dismissal hides counts up to those it saw. */
export function pressureLevel(pressure: Pressure, dismissed: Dismissed | undefined): Level {
  const dropped = droppedTotal(pressure);
  const seen = dismissed === undefined || restarted(pressure, dismissed) ? { dropped: 0, evicted: 0 } : dismissed;
  if (dropped > seen.dropped) return 'warning';
  if (pressure.evicted > seen.evicted) return 'info';
  return 'none';
}

/** Counters only grow while a server runs: lower counts than at the dismissal mean a fresh process. */
export function restarted(pressure: Pressure, dismissed: Dismissed): boolean {
  return droppedTotal(pressure) < dismissed.dropped || pressure.evicted < dismissed.evicted;
}
