import { describe, expect, it } from 'vitest';
import { healthOf, kindOf, methodCount, readHealth, readServices, tone } from './grpc.ts';

describe('gRPC services', () => {
  it('reads the services answer and names each method kind', () => {
    const services = readServices([
      {
        name: 'com.example.Greeter',
        methods: [
          { name: 'Hi', inputType: 'com.example.Req', outputType: 'com.example.Res', clientStreaming: false, serverStreaming: false },
          { name: 'Many', inputType: 'a', outputType: 'b', clientStreaming: false, serverStreaming: true },
          { name: 'Up', inputType: 'a', outputType: 'b', clientStreaming: true, serverStreaming: false },
          { name: 'Chat', inputType: 'a', outputType: 'b', clientStreaming: true, serverStreaming: true },
          { inputType: 'nameless' },
        ],
      },
      { methods: [] },
    ])!;
    expect(services).toHaveLength(1);
    expect(services[0]!.methods.map((m) => m.kind)).toEqual(['unary', 'server', 'client', 'bidi']);
    expect(services[0]!.methods[0]).toEqual({ name: 'Hi', inputType: 'com.example.Req', outputType: 'com.example.Res', kind: 'unary' });
    expect(methodCount(services)).toBe(4);
    expect(readServices({ error: 'x' })).toBeUndefined();
    expect(kindOf(true, true)).toBe('bidi');
  });
});

describe('gRPC health', () => {
  it('splits the server default from per-service statuses', () => {
    const health = readHealth({ _default: 'SERVING', 'x.Y': 'NOT_SERVING', bad: 3 });
    expect(health.overall).toBe('SERVING');
    expect([...health.services]).toEqual([['x.Y', 'NOT_SERVING']]);
    expect(healthOf(health, 'x.Y')).toBe('NOT_SERVING');
    expect(healthOf(health, 'other')).toBe('SERVING');
    expect(readHealth(null).overall).toBeUndefined();
  });
  it('gives each status a tone', () => {
    expect(['SERVING', 'NOT_SERVING', 'SERVICE_UNKNOWN', 'UNKNOWN', undefined].map(tone)).toEqual(['ok', 'bad', 'bad', 'unknown', 'unknown']);
  });
});
