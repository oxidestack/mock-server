import { describe, expect, it } from 'vitest';
import { asCurl, asJava, asJavaCall, asProgram, javaString, REST_LANGUAGES } from './codegen.ts';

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

  it('sends to another control-plane path when given one', () => {
    expect(asCurl({}, 'http://h', 'loadScenario')).toContain("'http://h/mockserver/loadScenario'");
    expect(asProgram('python', {}, 'http://h', 'loadScenario')).toContain('http://h/mockserver/loadScenario');
  });
});

describe('expectations as programs over the REST API', () => {
  const tricky = { httpRequest: { path: "/q'''`\"#" }, httpResponse: { body: 'a "## b\nJSON' } };
  const origin = 'http://127.0.0.1:1080/';

  it('targets the expectation endpoint in every language', () => {
    for (const language of REST_LANGUAGES) expect(asProgram(language, expectation, origin)).toContain('"http://127.0.0.1:1080/mockserver/expectation"');
  });

  it('embeds JSON that parses back to the expectation', () => {
    const node = asProgram('node', tricky, origin);
    const literal = node.slice(node.indexOf('= ') + 2, node.indexOf(';\n'));
    expect(JSON.parse(literal)).toEqual(tricky);
  });

  it('falls back to a quoted string where a raw one would close early', () => {
    expect(asProgram('python', tricky, origin)).toContain('json.loads("{');
    expect(asProgram('go', tricky, origin)).toContain('const expectation = "{');
    expect(asProgram('python', expectation, origin)).toContain("json.loads(r'''{");
    expect(asProgram('go', expectation, origin)).toContain('const expectation = `{');
  });

  it('opens raw literals wider than anything inside them', () => {
    const rust = asProgram('rust', tricky, origin);
    expect(rust).toContain('r###"{');
    expect(rust).toContain('}"###;');
    const csharp = asProgram('csharp', { '': '' }, origin);
    expect(csharp).toContain('var expectation = """\n    {\n      "": ""\n    }\n    """;');
    const ruby = asProgram('ruby', { a: 1, JSON: 2 }, origin);
    expect(ruby).toContain("JSON.parse(<<~'JSON')");
    expect(asProgram('ruby', { a: '\nJSON\n' }, origin)).toContain("<<~'JSON'");
  });
});

describe('a body as a Java program over the REST API', () => {
  it('puts the body in a text block that reads back as the JSON', () => {
    const body = { name: 'x', note: 'a "q" \\ b\n"""' };
    const code = asJavaCall(body, 'http://h:1080/', 'loadScenario');
    expect(code).toContain('URI.create("http://h:1080/mockserver/loadScenario")');
    const block = code.slice(code.indexOf('"""\n') + 4, code.indexOf('            """;'));
    const text = block
      .split('\n')
      .map((line) => line.replace(/^ {8}/, ''))
      .join('\n')
      .replaceAll('""\\"', '"""')
      .replaceAll('\\\\', '\\');
    expect(JSON.parse(text)).toEqual(body);
  });
});

describe('an SSE event comment in generated code', () => {
  const comment = 'keep-alive: "x" \\ back\nline two\ttab end';
  const expectation = { httpRequest: { path: '/s' }, httpSseResponse: { events: [{ data: 'a', comment }] } };

  it('is in the program of every language and reads back as written', () => {
    const json = JSON.stringify(comment).replaceAll('\u2028', '\\u2028');
    for (const language of REST_LANGUAGES) {
      const code = asProgram(language, expectation, 'http://h:1');
      expect(code, language).toContain('"comment": ' + json.replaceAll(' ', ' '));
    }
  });

  it('is in the curl call, quoted for the shell', () => {
    expect(asCurl({ comment: "it's" }, 'http://h:1')).toContain(`it'\\''s`);
  });

  it('escapes the characters a Java string literal cannot hold', () => {
    expect(javaString('a\u0001b\u007f ')).toBe('"a\\u0001b\\u007f\\u2028"');
  });
});
