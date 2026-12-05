import { describe, expect, it } from 'vitest';
import { parsePrometheus } from './prometheus.ts';
import { pressureLevel, readPressure } from './pressure.ts';

const EXPOSITION = `# HELP mock_server_dropped_log_events Log events dropped
# TYPE mock_server_dropped_log_events counter
mock_server_dropped_log_events_total{reason="ring_full"} 3
mock_server_dropped_log_events_total{reason="in_flight_bytes"} 1
mock_server_evicted_log_entries_total 40
mock_server_event_log_max_retained_entries 1000
mock_server_event_log_max_retained_bytes 0
mock_server_event_log_ring_capacity 65536
weird line without value
quoted{a="x\\"y",b="1"} +Inf
`;

describe('log pressure', () => {
  const pressure = readPressure(parsePrometheus(EXPOSITION));

  it('counts dropped events per reason, evictions and the caps in force', () => {
    expect(pressure).toEqual({ dropped: { ring_full: 3, in_flight_bytes: 1 }, evicted: 40, maxEntries: 1000, maxBytes: 0, ringCapacity: 65536 });
  });

  it('warns about drops before it tells of evictions', () => {
    expect(pressureLevel(pressure, undefined)).toBe('warning');
    expect(pressureLevel({ ...pressure, dropped: {} }, undefined)).toBe('info');
    expect(pressureLevel({ ...pressure, dropped: {}, evicted: 0 }, undefined)).toBe('none');
  });

  it('stays hidden after a dismissal until a count grows, and forgets the dismissal when counts fall', () => {
    expect(pressureLevel(pressure, { dropped: 4, evicted: 40 })).toBe('none');
    expect(pressureLevel({ ...pressure, evicted: 41 }, { dropped: 4, evicted: 40 })).toBe('info');
    expect(pressureLevel({ ...pressure, dropped: { ring_full: 5 } }, { dropped: 4, evicted: 40 })).toBe('warning');
    // a restarted server: lower counts than at the dismissal
    expect(pressureLevel({ ...pressure, dropped: {}, evicted: 2 }, { dropped: 4, evicted: 40 })).toBe('info');
  });
});
