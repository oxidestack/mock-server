// Kinds of mock beyond plain HTTP (DNS, gRPC, LLM conversations, MCP tools): which kind an expectation is, the DNS form (a DNS question and the records that
// answer it), gRPC methods as the paths the server matches them on, and the MCP tools the server derives from the
// mocks (`list_mock_tools`, over an MCP session: initialize, then the call).
import { isRecord } from './storage.ts';

type Json = Record<string, unknown>;

export const KINDS = ['http', 'grpc', 'dns', 'llm', 'mcp'] as const;
export type Kind = (typeof KINDS)[number];

export const DNS_TYPES = ['A', 'AAAA', 'CNAME', 'MX', 'SRV', 'TXT', 'PTR'] as const;
export const DNS_CLASSES = ['IN', 'CH', 'HS', 'ANY'] as const;
export const DNS_CODES = ['NOERROR', 'FORMERR', 'SERVFAIL', 'NXDOMAIN', 'NOTIMP', 'REFUSED'] as const;

function str(value: unknown): string {
  return typeof value === 'string' ? value : typeof value === 'number' ? String(value) : '';
}

/** The kind an expectation is: DNS by its question, an LLM conversation by its completion, gRPC by a `/package.Service/Method` path, else HTTP. */
export function kindOf(expectation: Json | undefined): Kind {
  if (expectation === undefined) return 'http';
  const request = isRecord(expectation.httpRequest) ? expectation.httpRequest : {};
  if (typeof request.dnsName === 'string' || isRecord(expectation.dnsResponse)) return 'dns';
  if (isRecord(expectation.httpLlmResponse)) return 'llm';
  if (isRecord(expectation.grpcStreamResponse) || (typeof request.path === 'string' && grpcPath(request.path) !== undefined)) return 'grpc';
  return 'http';
}

// ---------------------------------------------------------------------------------------------------------------
// gRPC

/** `{service, method}` of a `/package.Service/Method` path, or undefined. */
export function grpcPath(path: string): { service: string; method: string } | undefined {
  const match = /^\/([A-Za-z_][\w]*(?:\.[A-Za-z_][\w]*)+)\/([A-Za-z_]\w*)$/.exec(path);
  return match === null ? undefined : { service: match[1]!, method: match[2]! };
}

export interface GrpcMethod {
  service: string;
  method: string;
  inputType: string;
  outputType: string;
  streaming: 'unary' | 'server' | 'client' | 'bidi';
}

/** The methods of `PUT /mockserver/grpc/services`. */
export function grpcMethods(services: unknown): GrpcMethod[] {
  if (!Array.isArray(services)) return [];
  const out: GrpcMethod[] = [];
  for (const service of services) {
    if (!isRecord(service) || typeof service.name !== 'string' || !Array.isArray(service.methods)) continue;
    for (const m of service.methods) {
      if (!isRecord(m) || typeof m.name !== 'string') continue;
      const client = m.clientStreaming === true;
      const server = m.serverStreaming === true;
      out.push({ service: service.name, method: m.name, inputType: str(m.inputType), outputType: str(m.outputType), streaming: client && server ? 'bidi' : client ? 'client' : server ? 'server' : 'unary' });
    }
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// DNS

export interface DnsForm {
  name: string;
  type: (typeof DNS_TYPES)[number] | '';
  dnsClass: (typeof DNS_CLASSES)[number] | '';
  code: (typeof DNS_CODES)[number];
  /** one record per line: `[name] <type> <value> [ttl]`, the name being the question's unless given; an MX takes a
   * priority and a mail exchange, an SRV a priority, a weight, a port and a target */
  records: string;
  /** the authority and additional sections, in the same lines */
  authority: string;
  additional: string;
  delayMs: string;
}

export const EMPTY_DNS: DnsForm = { name: '', type: 'A', dnsClass: '', code: 'NOERROR', records: 'A 10.0.0.1 60', authority: '', additional: '', delayMs: '' };

/** Extra whole-number fields of a record type, before its value: `MX <priority> <exchange>`, `SRV <priority> <weight> <port> <target>`. */
const RECORD_NUMBERS: Readonly<Record<string, readonly string[]>> = { MX: ['priority'], SRV: ['priority', 'weight', 'port'] };

/** A record as a line: the name only when it is not the question's, the type, its numbers, the value and the TTL. */
function recordLine(record: Json, question: string): string {
  const type = str(record.type) || 'A';
  const name = str(record.name);
  const numbers = (RECORD_NUMBERS[type] ?? []).map((key) => str(record[key]));
  return [name !== '' && name !== question ? name : '', type, ...numbers, str(record.value), str(record.ttl)].filter((part) => part !== '').join(' ');
}

function recordLines(value: unknown, question: string): string {
  return (Array.isArray(value) ? value.filter(isRecord) : []).map((r) => recordLine(r, question)).join('\n');
}

export function readDns(expectation: Json | undefined): DnsForm {
  if (expectation === undefined) return { ...EMPTY_DNS };
  const request = isRecord(expectation.httpRequest) ? expectation.httpRequest : {};
  const response = isRecord(expectation.dnsResponse) ? expectation.dnsResponse : {};
  const question = str(request.dnsName);
  const code = str(response.responseCode);
  const delay = isRecord(response.delay) ? Number(response.delay.value) * (response.delay.timeUnit === 'SECONDS' ? 1000 : 1) : undefined;
  return {
    name: question,
    type: (DNS_TYPES as readonly string[]).includes(str(request.dnsType)) ? (str(request.dnsType) as DnsForm['type']) : '',
    dnsClass: (DNS_CLASSES as readonly string[]).includes(str(request.dnsClass)) ? (str(request.dnsClass) as DnsForm['dnsClass']) : '',
    code: (DNS_CODES as readonly string[]).includes(code) ? (code as DnsForm['code']) : 'NOERROR',
    records: recordLines(response.answerRecords, question),
    authority: recordLines(response.authorityRecords, question),
    additional: recordLines(response.additionalRecords, question),
    delayMs: delay === undefined || Number.isNaN(delay) ? '' : String(delay),
  };
}

export interface ParsedRecords {
  records: Json[];
  /** 1-based numbers of the lines that are not records */
  bad: number[];
}

const WHOLE = /^\d+$/;

export function parseRecords(text: string, name: string): ParsedRecords {
  const records: Json[] = [];
  const bad: number[] = [];
  text.split('\n').forEach((raw, index) => {
    const line = raw.trim();
    if (line === '') return;
    const parts = line.split(/\s+/);
    const own = (DNS_TYPES as readonly string[]).includes(parts[0]!.toUpperCase()) ? undefined : parts.shift();
    const type = (parts.shift() ?? '').toUpperCase();
    const numbers = RECORD_NUMBERS[type] ?? [];
    // a TTL ends the line when there is more than the value and the numbers before it
    const ttl = parts.length > numbers.length + 1 && WHOLE.test(parts[parts.length - 1]!) ? parts.pop() : undefined;
    const given = parts.splice(0, numbers.length);
    const value = parts.join(' ');
    if (!(DNS_TYPES as readonly string[]).includes(type) || value === '' || given.length < numbers.length || given.some((n) => !WHOLE.test(n))) {
      bad.push(index + 1);
      return;
    }
    const record: Json = { name: (own ?? name).trim(), type };
    numbers.forEach((key, i) => (record[key] = Number(given[i])));
    record.value = value;
    if (ttl !== undefined) record.ttl = Number(ttl);
    records.push(record);
  });
  return { records, bad };
}

/** The DNS form written onto `original`: the question replaces the request, the records the action. */
export function writeDns(form: DnsForm, original: Json | undefined): Json {
  const out: Json = original === undefined ? {} : structuredClone(original);
  const request: Json = { dnsName: form.name.trim() };
  if (form.type !== '') request.dnsType = form.type;
  if (form.dnsClass !== '') request.dnsClass = form.dnsClass;
  out.httpRequest = request;
  for (const key of Object.keys(out)) if (/^(http(Response|Forward|Error|Override)|grpc|binary)/.test(key)) delete out[key];
  const response: Json = isRecord(out.dnsResponse) ? out.dnsResponse : {};
  for (const [key, text] of [['answerRecords', form.records], ['authorityRecords', form.authority], ['additionalRecords', form.additional]] as const) {
    const { records } = parseRecords(text, form.name);
    if (records.length > 0) response[key] = records;
    else delete response[key];
  }
  response.responseCode = form.code;
  if (form.delayMs.trim() !== '') response.delay = { timeUnit: 'MILLISECONDS', value: Number(form.delayMs) };
  else delete response.delay;
  out.dnsResponse = response;
  return out;
}

export function dnsProblem(form: DnsForm): string | undefined {
  if (form.name.trim() === '') return 'mocks.problem.dnsName';
  if ([form.records, form.authority, form.additional].some((text) => parseRecords(text, form.name).bad.length > 0)) return 'mocks.problem.dnsRecords';
  if (form.delayMs.trim() !== '' && !/^\d+$/.test(form.delayMs.trim())) return 'mocks.problem.delay';
  return undefined;
}

// ---------------------------------------------------------------------------------------------------------------
// MCP tools

export interface McpTool {
  name: string;
  description: string;
  method: string;
  path: string;
  expectationId: string;
}

/** The tools of a `list_mock_tools` call's JSON-RPC result. */
export function mcpTools(result: unknown): McpTool[] {
  if (!isRecord(result) || !isRecord(result.result) || !Array.isArray(result.result.content)) return [];
  const text = result.result.content.find((c): c is Json => isRecord(c) && c.type === 'text');
  if (text === undefined || typeof text.text !== 'string') return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(text.text);
  } catch {
    return [];
  }
  if (!isRecord(parsed) || !Array.isArray(parsed.tools)) return [];
  return parsed.tools.filter(isRecord).map((tool) => {
    const meta = isRecord(tool._mockserver) ? tool._mockserver : {};
    return { name: str(tool.name), description: str(tool.description), method: str(meta.method), path: str(meta.path), expectationId: str(meta.expectationId) };
  });
}

type Post = (body: unknown, session: string | undefined) => Promise<{ status: number; session: string | null; json: unknown }>;

/** An MCP session that calls tools: opened on the first call, and opened again when the server has dropped it. */
export class McpSession {
  private session: string | undefined;
  private next = 2;

  constructor(private readonly post: Post) {}

  private async open(): Promise<string> {
    const init = await this.post({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'mock-server-dashboard', version: '1' } } }, undefined);
    if (init.status !== 200 || init.session === null) throw new Error(`initialize: ${init.status}`);
    await this.post({ jsonrpc: '2.0', method: 'notifications/initialized' }, init.session);
    return init.session;
  }

  async call(tool: string, args: Json = {}): Promise<unknown> {
    for (let attempt = 0; attempt < 2; attempt++) {
      this.session ??= await this.open();
      const answer = await this.post({ jsonrpc: '2.0', id: this.next++, method: 'tools/call', params: { name: tool, arguments: args } }, this.session);
      if (answer.status === 200) return answer.json;
      // an unknown or expired session: open a new one once
      this.session = undefined;
      if (answer.status !== 400 && answer.status !== 404) throw new Error(`tools/call: ${answer.status}`);
    }
    throw new Error('tools/call: no session');
  }
}
