import { describe, expect, it } from 'vitest';
import { asCurl, asJava } from './codegen.ts';

const expectation = {
  httpRequest: { method: 'GET', path: '/a "b"', headers: { 'X-Id': ['1', '2'] }, body: { type: 'JSON', json: { q: 1 } } },
  httpResponse: { statusCode: 201, body: 'line\nnext' },
  times: { unlimited: false, remainingTimes: 2 },
};

describe('expectations as code', () => {
  it('writes Java over the client API, escaping strings', () => {
    const java = asJava(expectation, 'localhost', 1080);
    expect(java).toContain('new MockServerClient("localhost", 1080)');
    expect(java).toContain('.withPath("/a \\"b\\"")');
    expect(java).toContain('.withHeader("X-Id", "1", "2")');
    expect(java).toContain('.withBody(json("{\\"q\\":1}"))');
    expect(java).toContain('Times.exactly(2)');
    expect(java).toContain('.withBody("line\\nnext")');
    expect(java).toContain('import static org.mockserver.model.JsonBody.json;');
    expect(java).not.toContain('Not written here');
  });

  it('says what Java leaves out', () => {
    expect(asJava({ httpRequest: { path: '/x' }, httpForward: { host: 'h' } }, 'h', 1)).toContain('// Not written here, see the JSON: the action');
  });

  it('writes a curl call that creates the expectation, quoting for the shell', () => {
    const curl = asCurl({ httpRequest: { path: "/it's" } }, 'http://127.0.0.1:1080/');
    expect(curl).toContain("curl -X PUT 'http://127.0.0.1:1080/mockserver/expectation'");
    expect(curl).toContain(`-d '{"httpRequest":{"path":"/it'\\''s"}}'`);
  });
});
