// LLM conversation mocks: a provider, a path and a model, optionally one conversation per header, query parameter or
// cookie value, and ordered turns, each matched on the conversation so far and answered with a completion. The server
// builds the expectations (`create_llm_conversation`, an MCP tool), chained by scenario states; an existing
// conversation is read back from those expectations, so it can be edited in place.
import { isRecord } from './storage.ts';

type Json = Record<string, unknown>;

export const PROVIDERS = ['OPENAI', 'ANTHROPIC', 'GEMINI', 'BEDROCK', 'AZURE_OPENAI', 'OLLAMA', 'OPENAI_RESPONSES', 'MISTRAL', 'COHERE', 'DEEPSEEK', 'GROQ', 'OPENROUTER', 'ORCAROUTER', 'VOYAGE', 'XAI'] as const;
export type Provider = (typeof PROVIDERS)[number];
export const DEFAULT_PATHS: Readonly<Partial<Record<Provider, string>>> = {
  OPENAI: '/v1/chat/completions',
  ANTHROPIC: '/v1/messages',
  OPENAI_RESPONSES: '/v1/responses',
  OLLAMA: '/api/chat',
  MISTRAL: '/v1/chat/completions',
  DEEPSEEK: '/chat/completions',
  GROQ: '/openai/v1/chat/completions',
  OPENROUTER: '/api/v1/chat/completions',
  XAI: '/v1/chat/completions',
};
export const ROLES = ['', 'USER', 'ASSISTANT', 'TOOL', 'SYSTEM'] as const;
export const ISOLATION = ['', 'header', 'queryParameter', 'cookie'] as const;
export const CONVERSATION_PREFIX = '__llm_conv_';

export interface Turn {
  /** '' is any */
  turnIndex: string;
  contains: string;
  regex: string;
  role: (typeof ROLES)[number];
  toolResult: string;
  text: string;
  /** a JSON array of `{name, arguments}`, or '' */
  toolCalls: string;
  stopReason: string;
  streaming: boolean;
  errorStatus: string;
  errorProbability: string;
  retryAfter: string;
}

export interface Conversation {
  provider: Provider;
  path: string;
  model: string;
  isolateSource: (typeof ISOLATION)[number];
  isolateName: string;
  turns: Turn[];
}

export const EMPTY_TURN: Turn = { turnIndex: '', contains: '', regex: '', role: '', toolResult: '', text: '', toolCalls: '', stopReason: '', streaming: false, errorStatus: '', errorProbability: '', retryAfter: '' };
export const EMPTY_CONVERSATION: Conversation = { provider: 'OPENAI', path: '/v1/chat/completions', model: '', isolateSource: '', isolateName: '', turns: [{ ...EMPTY_TURN, turnIndex: '0', text: 'Hello!' }] };

function str(value: unknown): string {
  return typeof value === 'string' ? value : typeof value === 'number' ? String(value) : '';
}

/** The arguments of `create_llm_conversation`; `ids` updates those expectations in place. */
export function toolArguments(form: Conversation, ids: readonly string[] = []): Json {
  const args: Json = { provider: form.provider, path: form.path.trim(), turns: form.turns.map(turnArguments) };
  if (form.model.trim() !== '') args.model = form.model.trim();
  if (form.isolateSource !== '' && form.isolateName.trim() !== '') args.isolateBy = { source: form.isolateSource, name: form.isolateName.trim() };
  if (ids.length > 0) args.ids = [...ids];
  return args;
}

function turnArguments(turn: Turn): Json {
  const match: Json = {};
  if (turn.turnIndex.trim() !== '') match.turnIndex = Number(turn.turnIndex);
  if (turn.contains !== '') match.latestMessageContains = turn.contains;
  if (turn.regex !== '') match.latestMessageMatches = turn.regex;
  if (turn.role !== '') match.latestMessageRole = turn.role;
  if (turn.toolResult.trim() !== '') match.containsToolResultFor = turn.toolResult.trim();
  const response: Json = {};
  if (turn.text !== '') response.text = turn.text;
  if (turn.toolCalls.trim() !== '') response.toolCalls = JSON.parse(turn.toolCalls) as unknown;
  if (turn.stopReason.trim() !== '') response.stopReason = turn.stopReason.trim();
  if (turn.streaming) response.streaming = true;
  const out: Json = { match, response };
  if (turn.errorStatus.trim() !== '') {
    const chaos: Json = { errorStatus: Number(turn.errorStatus) };
    if (turn.errorProbability.trim() !== '') chaos.errorProbability = Number(turn.errorProbability);
    if (turn.retryAfter.trim() !== '') chaos.retryAfter = turn.retryAfter.trim();
    out.chaos = chaos;
  }
  return out;
}

export function conversationProblem(form: Conversation): string | undefined {
  if (!form.path.trim().startsWith('/')) return 'mocks.problem.path';
  if (form.turns.length === 0) return 'mocks.llm.problem.turns';
  if (form.isolateSource !== '' && form.isolateName.trim() === '') return 'mocks.llm.problem.isolation';
  for (const turn of form.turns) {
    if (turn.turnIndex.trim() !== '' && !/^\d+$/.test(turn.turnIndex.trim())) return 'mocks.llm.problem.turnIndex';
    if (turn.regex !== '') {
      try {
        new RegExp(turn.regex);
      } catch {
        return 'mocks.problem.regex';
      }
    }
    if (turn.toolCalls.trim() !== '') {
      try {
        if (!Array.isArray(JSON.parse(turn.toolCalls))) return 'mocks.llm.problem.toolCalls';
      } catch {
        return 'mocks.llm.problem.toolCalls';
      }
    }
    if (turn.errorStatus.trim() !== '' && !/^[1-5]\d{2}$/.test(turn.errorStatus.trim())) return 'mocks.problem.chaosStatus';
  }
  return undefined;
}

export interface StoredConversation {
  scenarioName: string;
  /** the turns' expectation ids, in turn order */
  ids: string[];
  form: Conversation;
}

/** `Started`, then `turn_1`, `turn_2`… */
function stateOrder(state: string): number {
  if (state === 'Started') return 0;
  const n = /^turn_(\d+)$/.exec(state);
  return n === null ? Number.MAX_SAFE_INTEGER : Number(n[1]);
}

/** The conversations among the active expectations, read back into the form. */
export function storedConversations(expectations: unknown): StoredConversation[] {
  if (!Array.isArray(expectations)) return [];
  const groups = new Map<string, Json[]>();
  for (const e of expectations) {
    if (!isRecord(e) || typeof e.scenarioName !== 'string' || !e.scenarioName.startsWith(CONVERSATION_PREFIX) || !isRecord(e.httpLlmResponse)) continue;
    const list = groups.get(e.scenarioName) ?? [];
    list.push(e);
    groups.set(e.scenarioName, list);
  }
  const out: StoredConversation[] = [];
  for (const [scenarioName, list] of groups) {
    list.sort((a, b) => stateOrder(str(a.scenarioState)) - stateOrder(str(b.scenarioState)));
    const first = list[0]!.httpLlmResponse as Json;
    const iso = /__iso=(header|query_parameter|cookie):(.+)$/.exec(scenarioName);
    const provider = str(first.provider) as Provider;
    out.push({
      scenarioName,
      ids: list.map((e) => str(e.id)),
      form: {
        provider: (PROVIDERS as readonly string[]).includes(provider) ? provider : 'OPENAI',
        path: str(isRecord(list[0]!.httpRequest) ? list[0]!.httpRequest.path : ''),
        model: str(first.model),
        isolateSource: iso === null ? '' : iso[1] === 'query_parameter' ? 'queryParameter' : (iso[1] as Conversation['isolateSource']),
        isolateName: iso === null ? '' : iso[2]!,
        turns: list.map((e) => readTurn(e.httpLlmResponse as Json)),
      },
    });
  }
  return out;
}

function readTurn(response: Json): Turn {
  const predicates = isRecord(response.conversationPredicates) ? response.conversationPredicates : {};
  const completion = isRecord(response.completion) ? response.completion : {};
  const chaos = isRecord(response.chaos) ? response.chaos : {};
  const role = str(predicates.latestMessageRole);
  return {
    turnIndex: str(predicates.turnIndex),
    contains: str(predicates.latestMessageContains),
    regex: str(predicates.latestMessageMatches),
    role: (ROLES as readonly string[]).includes(role) ? (role as Turn['role']) : '',
    toolResult: str(predicates.containsToolResultFor),
    text: str(completion.text),
    toolCalls: Array.isArray(completion.toolCalls) && completion.toolCalls.length > 0 ? JSON.stringify(completion.toolCalls, null, 2) : '',
    stopReason: str(completion.stopReason),
    streaming: completion.streaming === true || isRecord(response.streamingPhysics) || response.streaming === true,
    errorStatus: str(chaos.errorStatus),
    errorProbability: str(chaos.errorProbability),
    retryAfter: str(chaos.retryAfter),
  };
}

/** The JSON-RPC request an MCP client sends to create the conversation. */
export function mcpRequest(args: Json): Json {
  return { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'create_llm_conversation', arguments: args } };
}
