// What Traffic's detail tabs read out of an LLM or MCP call: the conversation (the request's messages, then the
// response's answer) in the shapes the providers use, the events of a streamed (SSE) response, and an MCP JSON-RPC
// request with its result.
import { isRecord } from './storage.ts';
import { bodyJson, bodyText, headerValue } from './traffic.ts';

type Json = Record<string, unknown>;

export interface Turn {
  role: string;
  text: string;
  /** the tool a turn calls or answers */
  tool?: string;
}

function str(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

/** The text of a content value: a string, or blocks (`text`, `tool_use`, `tool_result`, Gemini parts, …). */
function contentText(content: unknown): { text: string; tool?: string } {
  if (typeof content === 'string') return { text: content };
  if (!Array.isArray(content)) return { text: '' };
  const texts: string[] = [];
  let tool: string | undefined;
  for (const block of content) {
    if (typeof block === 'string') texts.push(block);
    if (!isRecord(block)) continue;
    if (typeof block.text === 'string') texts.push(block.text);
    else if (block.type === 'tool_use' || isRecord(block.functionCall) || isRecord(block.toolUse)) {
      const call = isRecord(block.functionCall) ? block.functionCall : isRecord(block.toolUse) ? block.toolUse : block;
      tool = str(call.name);
      texts.push(JSON.stringify(call.input ?? call.args ?? {}));
    } else if (block.type === 'tool_result' || isRecord(block.functionResponse) || isRecord(block.toolResult)) {
      const result = isRecord(block.functionResponse) ? block.functionResponse : isRecord(block.toolResult) ? block.toolResult : block;
      tool = str(result.name) || str(result.tool_use_id) || str(result.toolUseId) || undefined;
      const inner = result.content ?? result.response;
      texts.push(typeof inner === 'string' ? inner : contentText(inner).text || JSON.stringify(inner ?? ''));
    }
  }
  return tool === undefined ? { text: texts.join('\n') } : { text: texts.join('\n'), tool };
}

function message(role: string, content: unknown, toolCalls?: unknown): Turn {
  const read = contentText(content);
  const turn: Turn = { role: role.toLowerCase(), text: read.text };
  if (read.tool !== undefined) turn.tool = read.tool;
  if (Array.isArray(toolCalls) && toolCalls.length > 0) {
    const calls = toolCalls.filter(isRecord).map((c) => (isRecord(c.function) ? c.function : c));
    turn.tool = calls.map((c) => str(c.name)).join(', ');
    turn.text = [turn.text, ...calls.map((c) => str(c.arguments) || JSON.stringify(c.arguments ?? {}))].filter((x) => x !== '').join('\n');
  }
  return turn;
}

/** The request's turns and the answer, in order; empty when neither reads as a conversation. */
export function conversation(request: Json, response: Json | undefined): Turn[] {
  const turns: Turn[] = [];
  const sent = bodyJson(request.body);
  if (isRecord(sent)) {
    if (sent.system !== undefined) turns.push(message('system', sent.system));
    if (isRecord(sent.systemInstruction)) turns.push(message('system', sent.systemInstruction.parts));
    const list = Array.isArray(sent.messages) ? sent.messages : Array.isArray(sent.contents) ? sent.contents : Array.isArray(sent.input) ? sent.input : undefined;
    if (typeof sent.input === 'string') turns.push({ role: 'user', text: sent.input });
    if (typeof sent.prompt === 'string') turns.push({ role: 'user', text: sent.prompt });
    for (const item of list ?? []) {
      if (!isRecord(item)) continue;
      turns.push(message(str(item.role) || 'user', item.content ?? item.parts, item.tool_calls));
    }
  }
  const answer = bodyJson(response?.body);
  if (isRecord(answer)) {
    const choice = Array.isArray(answer.choices) && isRecord(answer.choices[0]) ? answer.choices[0] : undefined;
    const candidate = Array.isArray(answer.candidates) && isRecord(answer.candidates[0]) ? answer.candidates[0] : undefined;
    if (choice !== undefined && isRecord(choice.message)) turns.push(message(str(choice.message.role) || 'assistant', choice.message.content, choice.message.tool_calls));
    else if (candidate !== undefined && isRecord(candidate.content)) turns.push(message('assistant', candidate.content.parts));
    else if (isRecord(answer.message)) turns.push(message(str(answer.message.role) || 'assistant', answer.message.content, answer.message.tool_calls));
    else if (isRecord(answer.output) && isRecord(answer.output.message)) turns.push(message('assistant', answer.output.message.content));
    else if (Array.isArray(answer.output)) {
      for (const item of answer.output) if (isRecord(item) && item.type === 'message') turns.push(message('assistant', item.content));
    } else if (answer.type === 'message' && Array.isArray(answer.content)) turns.push(message('assistant', answer.content));
    else if (typeof answer.response === 'string') turns.push({ role: 'assistant', text: answer.response });
  }
  return turns.filter((turn) => turn.text !== '' || turn.tool !== undefined);
}

export interface SseEvent {
  event: string;
  data: string;
}

/** The events of a `text/event-stream` response body, in order. */
export function sseEvents(response: Json | undefined): SseEvent[] {
  if (response === undefined) return [];
  const type = headerValue(response, 'content-type').toLowerCase();
  const raw = bodyText(response.body);
  if (!type.includes('text/event-stream') && !/^(event|data):/m.test(raw.slice(0, 200))) return [];
  const out: SseEvent[] = [];
  for (const block of raw.split(/\r?\n\r?\n/)) {
    let event = '';
    const data: string[] = [];
    for (const line of block.split(/\r?\n/)) {
      if (line.startsWith('event:')) event = line.slice(6).trim();
      else if (line.startsWith('data:')) data.push(line.slice(5).trimStart());
    }
    if (event !== '' || data.length > 0) out.push({ event, data: data.join('\n') });
  }
  return out;
}

export interface McpExchange {
  method: string;
  tool: string | undefined;
  params: unknown;
  result: unknown;
  error: unknown;
}

/** An MCP JSON-RPC request and its answer (a plain JSON body or the first SSE event's data). */
export function mcpExchange(request: Json, response: Json | undefined): McpExchange | undefined {
  const sent = bodyJson(request.body);
  if (!isRecord(sent) || typeof sent.method !== 'string') return undefined;
  let answer = bodyJson(response?.body);
  if (answer === undefined) {
    const first = sseEvents(response).find((e) => e.data.startsWith('{'));
    if (first !== undefined) {
      try {
        answer = JSON.parse(first.data);
      } catch {
        answer = undefined;
      }
    }
  }
  const params = sent.params;
  return {
    method: sent.method,
    tool: isRecord(params) && typeof params.name === 'string' ? params.name : undefined,
    params,
    result: isRecord(answer) ? answer.result : undefined,
    error: isRecord(answer) ? answer.error : undefined,
  };
}
