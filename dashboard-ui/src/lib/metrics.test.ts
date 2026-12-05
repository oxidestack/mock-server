import { describe, expect, it } from 'vitest';
import {
  activity,
  bucketDelta,
  formatBytes,
  HISTORY,
  p95Series,
  quantile,
  readMetrics,
  remember,
  share,
  throughput,
} from './metrics.ts';
import { parsePrometheus } from './prometheus.ts';

const EXPOSITION = `# TYPE mock_server_requests_received_total counter
mock_server_requests_received_total 10.0
mock_server_response_expectations_matched_total 6.0
mock_server_forward_expectations_matched_total 1.0
mock_server_expectations_not_matched_total 3.0
mock_server_build_info{artifact_id="mockserver-core",version="9.2.0"} 1.0
mock_server_request_duration_seconds_bucket{le="0.001"} 2
mock_server_request_duration_seconds_bucket{le="0.01"} 8
mock_server_request_duration_seconds_bucket{le="0.1"} 10
mock_server_request_duration_seconds_bucket{le="+Inf"} 10
mock_server_active_service_chaos{fault_type="error"} 1.0
mock_server_active_service_chaos{fault_type="latency"} 0.0
mock_server_chaos_auto_halt_total 2.0
response_actions_count 6.0
forward_actions_count 1.0
error_actions_count 0.0
mock_server_event_log_retained_bytes 512.0
mock_server_event_log_max_retained_bytes 1024.0
mock_server_expectations_bytes 100.0
mock_server_max_expectations_bytes 0.0
process_resident_memory_bytes 4.2E7
process_threads 12.0
`;

const reading = readMetrics(parsePrometheus(EXPOSITION), 1_000);

describe('a metrics reading', () => {
  it('counts requests received, matched, not matched and forwarded, and the version', () => {
    expect(reading).toMatchObject({ received: 10, matched: 7, notMatched: 3, forwarded: 1, version: '9.2.0', autoHalts: 2 });
  });

  it('falls back to the _count gauges when there is no _total counter', () => {
    const old = readMetrics(parsePrometheus('requests_received_count 4.0\nexpectations_not_matched_count 1.0\n'), 0);
    expect(old).toMatchObject({ received: 4, notMatched: 1, matched: 0 });
  });

  it('keeps the expectations per action, the chaos by fault type and the process figures', () => {
    expect(reading.actions).toEqual({ response: 6, forward: 1 });
    expect(reading.serviceChaos).toEqual({ error: 1, latency: 0 });
    expect(reading.process).toMatchObject({ memory: 42_000_000, threads: 12 });
  });

  it('lists only the capacities the server reports, with their caps', () => {
    expect(reading.capacity.map((c) => [c.id, c.used, c.limit])).toEqual([
      ['eventLogBytes', 512, 1024],
      ['expectationBytes', 100, 0],
    ]);
    expect(share(reading.capacity[0]!)).toBe(0.5);
    expect(share(reading.capacity[1]!)).toBeUndefined();
  });
});

describe('latency quantiles', () => {
  it('interpolates inside the bucket the rank falls in', () => {
    // 10 requests: 2 under 1 ms, 6 more under 10 ms, 2 more under 100 ms
    expect(quantile(reading.buckets, 0.5)! * 1000).toBeCloseTo(1 + (9 * 3) / 6);
    expect(quantile(reading.buckets, 0.95)! * 1000).toBeCloseTo(10 + (90 * 1.5) / 2);
    expect(quantile(reading.buckets, 0.1)! * 1000).toBeCloseTo(0.5);
  });

  it('has none without requests, and answers the highest bound for ranks in +Inf', () => {
    expect(quantile([], 0.5)).toBeUndefined();
    expect(quantile([{ le: 1, count: 0 }, { le: Infinity, count: 0 }], 0.5)).toBeUndefined();
    expect(quantile([{ le: 1, count: 1 }, { le: Infinity, count: 4 }], 0.99)).toBe(1);
  });

  it('takes the requests between two readings from the bucket growth', () => {
    expect(bucketDelta([{ le: 1, count: 2 }], [{ le: 1, count: 5 }, { le: Infinity, count: 6 }])).toEqual([
      { le: 1, count: 3 },
      { le: Infinity, count: 6 },
    ]);
  });
});

describe('the history', () => {
  const at = (ms: number, received: number, slow = 0) =>
    ({ ...reading, at: ms, received, buckets: [{ le: 0.01, count: received - slow }, { le: Infinity, count: received }] });

  it('keeps the latest readings and starts again after a restart', () => {
    let history = [at(0, 1)];
    for (let i = 1; i <= HISTORY + 5; i++) history = remember(history, at(i * 1000, i + 1));
    expect(history).toHaveLength(HISTORY);
    expect(remember(history, at(99_000, 0))).toHaveLength(1);
  });

  it('derives throughput, activity and the p95 between readings', () => {
    const history = [at(0, 10), at(2_000, 30), at(4_000, 30)];
    expect(throughput(history).map((p) => p.value)).toEqual([10, 0]);
    expect(activity(history).map((p) => p.value)).toEqual([20, 0]);
    expect(p95Series(history)).toEqual([{ at: 2_000, value: expect.closeTo(9.5, 5) }]);
  });
});

describe('bytes', () => {
  it('scales to binary units in the locale', () => {
    expect(formatBytes(512, 'en')).toBe('512 B');
    expect(formatBytes(1536, 'en')).toBe('1.5 KiB');
    expect(formatBytes(42_000_000, 'ru')).toBe('40,1 MiB');
  });
});
