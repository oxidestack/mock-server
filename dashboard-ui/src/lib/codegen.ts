// An expectation as code to paste: JSON, a curl call that creates it, and Java over MockServer's client API (the
// request matcher's method, path, query, headers, cookies and body, and a plain response). What the Java form cannot
// say is left to the JSON form, and a comment says so.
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
