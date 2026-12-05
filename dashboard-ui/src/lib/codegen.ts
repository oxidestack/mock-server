// An expectation as code to paste: JSON, a curl call that creates it, Java over MockServer's client API (the request
// matcher's method, path, query, headers, cookies and body, and a plain response; what it cannot say is left to the
// JSON form, and a comment says so), and Node.js, Python, Go, C#, Ruby and Rust programs that send the expectation's
// JSON to `PUT /mockserver/expectation` with each language's own HTTP client, so they carry every field there is.
import { isRecord } from './storage.ts';


export function asJson(expectation: unknown): string {
  return JSON.stringify(expectation, null, 2);
}

function shellQuote(text: string): string {
  return `'${text.replace(/'/g, `'\\''`)}'`;
}

/** `curl` creating the expectation on the server at `origin` (`http://host:port`, plus any base path). */
export function asCurl(expectation: unknown, origin: string): string {
  return `curl -X PUT ${shellQuote(`${origin.replace(/\/$/, '')}/mockserver/expectation`)} \\\n  -H 'Content-Type: application/json' \\\n  -d ${shellQuote(JSON.stringify(expectation))}`;
}

const JAVA_ESCAPES: Readonly<Record<string, string>> = { '\\': '\\\\', '"': '\\"', '\n': '\\n', '\r': '\\r', '\t': '\\t' };

/** A Java string literal. */
function javaString(text: string): string {
  let out = '"';
  for (const ch of text) out += JAVA_ESCAPES[ch] ?? ch;
  return `${out}"`;
}

/** Name/values pairs from either form the server uses. */
function pairs(value: unknown): [string, string[]][] {
  const out: [string, string[]][] = [];
  const strings = (v: unknown) => (Array.isArray(v) ? v : [v]).filter((x) => typeof x === 'string') as string[];
  if (isRecord(value)) for (const [name, values] of Object.entries(value)) out.push([name, strings(values)]);
  else if (Array.isArray(value)) for (const item of value) if (isRecord(item) && typeof item.name === 'string') out.push([item.name, strings(item.values ?? item.value)]);
  return out;
}

function javaBody(body: unknown, notes: string[]): string | undefined {
  if (body === undefined || body === null) return undefined;
  if (typeof body === 'string') return javaString(body);
  if (isRecord(body)) {
    if (body.type === 'JSON' || (body.type === undefined && body.json !== undefined)) {
      const json = typeof body.json === 'string' ? body.json : JSON.stringify(body.json);
      return `json(${javaString(json)})`;
    }
    if (body.type === 'STRING' && typeof body.string === 'string') return javaString(body.string);
    if (body.type === 'XML' && typeof body.xml === 'string') return `xml(${javaString(body.xml)})`;
    if (body.type === 'REGEX' && typeof body.regex === 'string') return `regex(${javaString(body.regex)})`;
    if (body.type === undefined) return `json(${javaString(JSON.stringify(body))})`;
  }
  notes.push(`body ${JSON.stringify(body).slice(0, 60)}`);
  return undefined;
}

function javaHeaders(method: string, value: unknown): string[] {
  return pairs(value).map(([name, values]) => `.${method}(${[name, ...values].map(javaString).join(', ')})`);
}

/** Java over `org.mockserver.client.MockServerClient` and the model's static builders. */
export function asJava(expectation: unknown, host: string, port: number): string {
  const e = isRecord(expectation) ? expectation : {};
  const notes: string[] = [];
  const request = isRecord(e.httpRequest) ? e.httpRequest : {};
  const response = isRecord(e.httpResponse) ? e.httpResponse : undefined;
  const lines: string[] = ['request()'];
  if (typeof request.method === 'string') lines.push(`.withMethod(${javaString(request.method)})`);
  if (typeof request.path === 'string') lines.push(`.withPath(${javaString(request.path)})`);
  lines.push(...javaHeaders('withQueryStringParameter', request.queryStringParameters));
  lines.push(...javaHeaders('withHeader', request.headers));
  for (const [name, values] of pairs(request.cookies)) lines.push(`.withCookie(${javaString(name)}, ${javaString(values[0] ?? '')})`);
  const requestBody = javaBody(request.body, notes);
  if (requestBody !== undefined) lines.push(`.withBody(${requestBody})`);
  const out: string[] = [`new MockServerClient(${javaString(host)}, ${port})`, `    .when(`, `        ${lines.join('\n            ')}`];
  const times = isRecord(e.times) && e.times.unlimited === false && typeof e.times.remainingTimes === 'number' ? `, Times.exactly(${e.times.remainingTimes})` : '';
  out[out.length - 1] += `${times}`;
  out.push('    )');
  if (response !== undefined) {
    const parts: string[] = ['response()'];
    if (typeof response.statusCode === 'number') parts.push(`.withStatusCode(${response.statusCode})`);
    if (typeof response.reasonPhrase === 'string') parts.push(`.withReasonPhrase(${javaString(response.reasonPhrase)})`);
    parts.push(...javaHeaders('withHeader', response.headers));
    for (const [name, values] of pairs(response.cookies)) parts.push(`.withCookie(${javaString(name)}, ${javaString(values[0] ?? '')})`);
    const body = javaBody(response.body, notes);
    if (body !== undefined) parts.push(`.withBody(${body})`);
    out.push(`    .respond(`, `        ${parts.join('\n            ')}`, '    );');
  } else {
    out[out.length - 1] += ';';
    notes.push('the action (only httpResponse is written as Java)');
  }
  const imports = ['import org.mockserver.client.MockServerClient;', 'import static org.mockserver.model.HttpRequest.request;'];
  if (response !== undefined) imports.push('import static org.mockserver.model.HttpResponse.response;');
  if (times !== '') imports.push('import org.mockserver.matchers.Times;');
  const code = out.join('\n');
  if (code.includes('json(')) imports.push('import static org.mockserver.model.JsonBody.json;');
  if (code.includes('xml(')) imports.push('import static org.mockserver.model.XmlBody.xml;');
  if (code.includes('regex(')) imports.push('import static org.mockserver.model.RegexBody.regex;');
  const left = notes.length === 0 ? '' : `// Not written here, see the JSON: ${notes.join('; ')}\n`;
  return `${imports.join('\n')}\n\n${left}${code}\n`;
}

/** The languages that send the expectation's JSON as it is, each with the standard HTTP client it has. */
export const REST_LANGUAGES = ['node', 'python', 'go', 'csharp', 'ruby', 'rust'] as const;
export type RestLanguage = (typeof REST_LANGUAGES)[number];

/** The longest run of `ch` in `text`. */
function longestRun(text: string, ch: string): number {
  let longest = 0;
  let run = 0;
  for (const c of text) {
    run = c === ch ? run + 1 : 0;
    if (run > longest) longest = run;
  }
  return longest;
}

/** A double-quoted literal with C-style escapes, which Go, C#, Ruby and Rust all read the same way for these. */
function cString(text: string): string {
  return JSON.stringify(text);
}

function node(body: string, url: string): string {
  return [
    '// Node.js 18 or later: fetch is built in.',
    `const expectation = ${body};`,
    '',
    `const response = await fetch(${cString(url)}, {`,
    "  method: 'PUT',",
    "  headers: { 'Content-Type': 'application/json' },",
    '  body: JSON.stringify(expectation),',
    '});',
    'if (!response.ok) throw new Error(`${response.status} ${await response.text()}`);',
    'console.log(await response.json());',
    '',
  ].join('\n');
}

function python(body: string, url: string): string {
  // a raw triple-quoted string keeps the JSON as it is, unless the JSON itself holds the quotes or ends in a backslash
  const literal = body.includes("'''") || body.endsWith('\\') ? cString(body) : `r'''${body}'''`;
  return [
    '# Python 3, standard library only.',
    'import json',
    'import urllib.request',
    '',
    `expectation = json.loads(${literal})`,
    '',
    'request = urllib.request.Request(',
    `    ${cString(url)},`,
    "    data=json.dumps(expectation).encode('utf-8'),",
    "    headers={'Content-Type': 'application/json'},",
    "    method='PUT',",
    ')',
    'with urllib.request.urlopen(request) as response:',
    "    print(response.status, response.read().decode('utf-8'))",
    '',
  ].join('\n');
}

function go(body: string, url: string): string {
  const literal = body.includes('`') ? cString(body) : `\`${body}\``;
  return [
    'package main',
    '',
    'import (',
    '\t"fmt"',
    '\t"io"',
    '\t"net/http"',
    '\t"strings"',
    ')',
    '',
    `const expectation = ${literal}`,
    '',
    'func main() {',
    `\trequest, err := http.NewRequest(http.MethodPut, ${cString(url)}, strings.NewReader(expectation))`,
    '\tif err != nil {',
    '\t\tpanic(err)',
    '\t}',
    '\trequest.Header.Set("Content-Type", "application/json")',
    '\tresponse, err := http.DefaultClient.Do(request)',
    '\tif err != nil {',
    '\t\tpanic(err)',
    '\t}',
    '\tdefer response.Body.Close()',
    '\tanswer, _ := io.ReadAll(response.Body)',
    '\tfmt.Println(response.Status, string(answer))',
    '}',
    '',
  ].join('\n');
}

function csharp(body: string, url: string): string {
  // a raw string literal (C# 11) opens with more quotes than any run inside it
  const quotes = '"'.repeat(Math.max(3, longestRun(body, '"') + 1));
  const indented = body.split('\n').map((line) => `    ${line}`).join('\n');
  return [
    '// C# 11 or later (.NET 7+), top-level statements.',
    'using System.Net.Http;',
    'using System.Text;',
    '',
    `var expectation = ${quotes}`,
    indented,
    `    ${quotes};`,
    '',
    'using var client = new HttpClient();',
    'var content = new StringContent(expectation, Encoding.UTF8, "application/json");',
    `var response = await client.PutAsync(${cString(url)}, content);`,
    'Console.WriteLine($"{(int)response.StatusCode} {await response.Content.ReadAsStringAsync()}");',
    '',
  ].join('\n');
}

function ruby(body: string, url: string): string {
  // a quoted heredoc keeps the JSON as it is; its terminator must not be a line of the JSON
  let tag = 'JSON';
  while (body.split('\n').some((line) => line.trim() === tag)) tag += '_';
  return [
    '# Ruby, standard library only.',
    "require 'json'",
    "require 'net/http'",
    '',
    `expectation = JSON.parse(<<~'${tag}')`,
    ...body.split('\n').map((line) => `  ${line}`),
    tag,
    '',
    `uri = URI(${cString(url)})`,
    "request = Net::HTTP::Put.new(uri, 'Content-Type' => 'application/json')",
    'request.body = JSON.generate(expectation)',
    "response = Net::HTTP.start(uri.hostname, uri.port, use_ssl: uri.scheme == 'https') { |http| http.request(request) }",
    'puts "#{response.code} #{response.body}"',
    '',
  ].join('\n');
}

function rust(body: string, url: string): string {
  // a raw string closes at `"` followed by as many `#` as it opened with: one more than any such run inside
  let hashes = 1;
  while (body.includes(`"${'#'.repeat(hashes)}`)) hashes++;
  const fence = '#'.repeat(hashes);
  return [
    '// Cargo.toml: reqwest = { version = "0.12", features = ["blocking"] }',
    'fn main() -> Result<(), Box<dyn std::error::Error>> {',
    `    let expectation = r${fence}"${body}"${fence};`,
    '    let response = reqwest::blocking::Client::new()',
    `        .put(${cString(url)})`,
    '        .header("Content-Type", "application/json")',
    '        .body(expectation)',
    '        .send()?;',
    '    println!("{} {}", response.status(), response.text()?);',
    '    Ok(())',
    '}',
    '',
  ].join('\n');
}

const REST_WRITERS: Readonly<Record<RestLanguage, (body: string, url: string) => string>> = { node, python, go, csharp, ruby, rust };

/** A program in `language` that creates the expectation on the server at `origin` (`http://host:port`, plus any base path). */
export function asProgram(language: RestLanguage, expectation: unknown, origin: string): string {
  return REST_WRITERS[language](asJson(expectation), `${origin.replace(/\/$/, '')}/mockserver/expectation`);
}
