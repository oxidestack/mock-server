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
  /** an intent a model judges the latest message to express, or '' */
  semantic: string;
  /** how the latest message is normalised before it is compared; the server's defaults are the ticks of a new turn */
  normCollapse: boolean;
  normLowercase: boolean;
  normSortKeys: boolean;
  normBuiltIn: boolean;
  /** names of JSON fields to drop from the prompt, comma separated */
  normDrop: string;
  /** a JSON Schema the text should meet, or '' */
  outputSchema: string;
  enforceSchema: boolean;
  /** the pace of a streamed answer: first token in ms, tokens per second, jitter 0 to 1, seed; '' leaves each to the server */
  ttft: string;
  tps: string;
  jitter: string;
  seed: string;
  subword: boolean;
}

export interface Conversation {
  provider: Provider;
  path: string;
  model: string;
  isolateSource: (typeof ISOLATION)[number];
  isolateName: string;
  turns: Turn[];
}

export const EMPTY_TURN: Turn = { turnIndex: '', contains: '', regex: '', role: '', toolResult: '', text: '', toolCalls: '', stopReason: '', streaming: false, errorStatus: '', errorProbability: '', retryAfter: '', semantic: '', normCollapse: true, normLowercase: false, normSortKeys: true, normBuiltIn: false, normDrop: '', outputSchema: '', enforceSchema: false, ttft: '', tps: '', jitter: '', seed: '', subword: true };
export const EMPTY_CONVERSATION: Conversation = { provider: 'OPENAI', path: '/v1/chat/completions', model: '', isolateSource: '', isolateName: '', turns: [{ ...EMPTY_TURN, turnIndex: '0', text: 'Hello!' }] };

function str(value: unknown): string {
  return typeof value === 'string' ? value : typeof value === 'number' ? String(value) : '';
}

/** The arguments of `create_llm_conversation`; `ids` updates those expectations in place. With `extras`, each turn's
 * response also holds the output schema and the streaming physics, which the tool does not take: they are applied to the
 * created expectations afterwards (`turnExtras`). */
export function toolArguments(form: Conversation, ids: readonly string[] = [], extras = false): Json {
  const args: Json = { provider: form.provider, path: form.path.trim(), turns: form.turns.map((turn) => turnArguments(turn, extras)) };
  if (form.model.trim() !== '') args.model = form.model.trim();
  if (form.isolateSource !== '' && form.isolateName.trim() !== '') args.isolateBy = { source: form.isolateSource, name: form.isolateName.trim() };
  if (ids.length > 0) args.ids = [...ids];
  return args;
}

/** The words of a comma separated list. */
function words(text: string): string[] {
  return text
    .split(/[,\n]/)
    .map((w) => w.trim())
    .filter((w) => w !== '');
}

/** The normalisation a turn asks for: only what differs from the server's defaults, or undefined. */
function normalization(turn: Turn): Json | undefined {
  const out: Json = {};
  if (!turn.normCollapse) out.collapseWhitespace = false;
  if (turn.normLowercase) out.lowercase = true;
  if (!turn.normSortKeys) out.sortJsonKeys = false;
  if (turn.normBuiltIn) out.dropBuiltInVolatileFields = true;
  const drop = words(turn.normDrop);
  if (drop.length > 0) out.dropVolatileFields = drop;
  return Object.keys(out).length === 0 ? undefined : out;
}

/** What a turn adds to the completion that `create_llm_conversation` does not take: the output schema and the pace of a
 * stream; undefined when the turn sets neither. */
export function turnExtras(turn: Turn): Json | undefined {
  const out: Json = {};
  if (turn.outputSchema.trim() !== '') {
    out.outputSchema = turn.outputSchema.trim();
    if (turn.enforceSchema) out.enforceOutputSchema = true;
  }
  if (turn.streaming) {
    const physics: Json = {};
    if (turn.ttft.trim() !== '') physics.timeToFirstToken = { timeUnit: 'MILLISECONDS', value: Number(turn.ttft) };
    if (turn.tps.trim() !== '') physics.tokensPerSecond = Number(turn.tps);
    if (turn.jitter.trim() !== '') physics.jitter = Number(turn.jitter);
    if (turn.seed.trim() !== '') physics.seed = Number(turn.seed);
    if (!turn.subword) physics.subwordStreaming = false;
    if (Object.keys(physics).length > 0) out.streamingPhysics = physics;
  }
  return Object.keys(out).length === 0 ? undefined : out;
}

/** An expectation with a turn's extras merged into its completion. */
export function withExtras(expectation: Json, extras: Json): Json {
  const out = structuredClone(expectation);
  const response: Json = isRecord(out.httpLlmResponse) ? out.httpLlmResponse : {};
  response.completion = { ...(isRecord(response.completion) ? response.completion : {}), ...extras };
  out.httpLlmResponse = response;
  return out;
}

function turnArguments(turn: Turn, withExtra: boolean): Json {
  const match: Json = {};
  if (turn.turnIndex.trim() !== '') match.turnIndex = Number(turn.turnIndex);
  if (turn.contains !== '') match.latestMessageContains = turn.contains;
  if (turn.regex !== '') match.latestMessageMatches = turn.regex;
  if (turn.role !== '') match.latestMessageRole = turn.role;
  if (turn.toolResult.trim() !== '') match.containsToolResultFor = turn.toolResult.trim();
  if (turn.semantic.trim() !== '') match.semanticMatchAgainst = turn.semantic.trim();
  const normalised = normalization(turn);
  if (normalised !== undefined) match.normalization = normalised;
  const response: Json = {};
  if (turn.text !== '') response.text = turn.text;
  if (turn.toolCalls.trim() !== '') response.toolCalls = JSON.parse(turn.toolCalls) as unknown;
  if (turn.stopReason.trim() !== '') response.stopReason = turn.stopReason.trim();
  if (turn.streaming) response.streaming = true;
  if (withExtra) Object.assign(response, turnExtras(turn));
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
    if (turn.outputSchema.trim() !== '') {
      try {
        if (!isRecord(JSON.parse(turn.outputSchema))) return 'mocks.llm.problem.schema';
      } catch {
        return 'mocks.llm.problem.schema';
      }
    }
    if (turn.streaming) {
      const whole = (text: string) => text.trim() === '' || /^\d+$/.test(text.trim());
      const jitter = Number(turn.jitter);
      if (!whole(turn.ttft) || !whole(turn.seed) || (turn.tps.trim() !== '' && (!whole(turn.tps) || Number(turn.tps) < 1 || Number(turn.tps) > 10000))) return 'mocks.llm.problem.physics';
      if (turn.jitter.trim() !== '' && (Number.isNaN(jitter) || jitter < 0 || jitter > 1)) return 'mocks.llm.problem.jitter';
    }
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
  const normal = isRecord(predicates.normalization) ? predicates.normalization : {};
  const physics = isRecord(completion.streamingPhysics) ? completion.streamingPhysics : {};
  const first = isRecord(physics.timeToFirstToken) ? physics.timeToFirstToken : undefined;
  const firstMs = first === undefined ? NaN : Number(first.value) * (first.timeUnit === 'SECONDS' ? 1000 : first.timeUnit === 'MICROSECONDS' ? 0.001 : 1);
  return {
    turnIndex: str(predicates.turnIndex),
    contains: str(predicates.latestMessageContains),
    regex: str(predicates.latestMessageMatches),
    role: (ROLES as readonly string[]).includes(role) ? (role as Turn['role']) : '',
    toolResult: str(predicates.containsToolResultFor),
    text: str(completion.text),
    toolCalls: Array.isArray(completion.toolCalls) && completion.toolCalls.length > 0 ? JSON.stringify(completion.toolCalls, null, 2) : '',
    stopReason: str(completion.stopReason),
    streaming: completion.streaming === true || isRecord(completion.streamingPhysics) || response.streaming === true,
    errorStatus: str(chaos.errorStatus),
    errorProbability: str(chaos.errorProbability),
    retryAfter: str(chaos.retryAfter),
    semantic: str(predicates.semanticMatchAgainst),
    normCollapse: normal.collapseWhitespace !== false,
    normLowercase: normal.lowercase === true,
    normSortKeys: normal.sortJsonKeys !== false,
    normBuiltIn: normal.dropBuiltInVolatileFields === true,
    normDrop: Array.isArray(normal.dropVolatileFields) ? normal.dropVolatileFields.map(String).join(', ') : '',
    outputSchema: str(completion.outputSchema),
    enforceSchema: completion.enforceOutputSchema === true,
    ttft: Number.isNaN(firstMs) ? '' : String(firstMs),
    tps: str(physics.tokensPerSecond),
    jitter: str(physics.jitter),
    seed: str(physics.seed),
    subword: physics.subwordStreaming !== false,
  };
}

/** The JSON-RPC request an MCP client sends to create the conversation. */
export function mcpRequest(args: Json): Json {
  return { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'create_llm_conversation', arguments: args } };
}

/** The scenario name the server gives a conversation: a generated one, and the isolation source and name when set. */
export function scenarioNameFor(form: Conversation, id: string): string {
  const source = form.isolateSource === 'queryParameter' ? 'query_parameter' : form.isolateSource;
  return `${CONVERSATION_PREFIX}${id}${source !== '' && form.isolateName.trim() !== '' ? `__iso=${source}:${form.isolateName.trim()}` : ''}`;
}

/** The expectations a conversation is: one per turn, chained by scenario states, as the server builds them from
 * `create_llm_conversation` (with the turns' extras in the completion). */
export function conversationExpectations(form: Conversation, scenarioName: string, ids: readonly string[] = []): Json[] {
  const args = toolArguments(form, ids, true);
  const turns = args.turns as Json[];
  return turns.map((turn, i) => {
    const response = isRecord(turn.response) ? { ...turn.response } : {};
    if (Array.isArray(response.toolCalls)) response.toolCalls = response.toolCalls.map((c) => (isRecord(c) && isRecord(c.arguments) ? { ...c, arguments: JSON.stringify(c.arguments) } : c));
    const match = isRecord(turn.match) ? { ...turn.match } : {};
    if (typeof match.latestMessageRole === 'string') match.latestMessageRole = match.latestMessageRole.toUpperCase();
    const llm: Json = { provider: form.provider };
    if (form.model.trim() !== '') llm.model = form.model.trim();
    if (Object.keys(response).length > 0) llm.completion = response;
    if (Object.keys(match).some((key) => key !== 'normalization')) llm.conversationPredicates = match;
    if (isRecord(turn.chaos)) llm.chaos = turn.chaos;
    const e: Json = {};
    if (ids[i] !== undefined) e.id = ids[i];
    e.httpRequest = { method: 'POST', path: form.path.trim() };
    e.scenarioName = scenarioName;
    e.scenarioState = i === 0 ? 'Started' : `turn_${i}`;
    e.newScenarioState = i + 1 < turns.length ? `turn_${i + 1}` : '__done';
    e.httpLlmResponse = llm;
    return e;
  });
}
