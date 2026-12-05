import { describe, expect, it } from 'vitest';
import { counter, parsePrometheus } from './prometheus.ts';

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

describe('the metrics text', () => {
  it('reads names, labels with escapes and values, skipping comments and junk', () => {
    const samples = parsePrometheus(EXPOSITION);
    expect(samples).toHaveLength(7);
    expect(samples.at(-1)).toEqual({ name: 'quoted', labels: { a: 'x"y', b: '1' }, value: Infinity });
  });

  it('takes a counter from its _total series, or from the bare name when that is all there is', () => {
    expect(counter(parsePrometheus('a 1\na_total 2'), 'a').map((s) => s.value)).toEqual([2]);
    expect(counter(parsePrometheus('a 1'), 'a').map((s) => s.value)).toEqual([1]);
  });
});
