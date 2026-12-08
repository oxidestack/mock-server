// An LLM conversation as Java over the client's model API: one expectation per turn, written the way the server writes
// an expectation with an `httpLlmResponse` as Java (`retrieve?format=java`), so the classes and calls are the same.
import { javaString } from './codegen.ts';
import { isRecord } from './storage.ts';

type Json = Record<string, unknown>;
type Literal = 'string' | 'int' | 'long' | 'double' | 'bool' | { enumeration: string };

const PAD = '    ';

function literal(value: unknown, kind: Literal): string {
  if (typeof kind === 'object') return `${kind.enumeration}.${String(value)}`;
  switch (kind) {
    case 'string':
      return javaString(String(value));
    case 'long':
      return `${String(value)}L`;
    case 'double': {
      const text = String(value);
      return /^-?\d+$/.test(text) ? `${text}.0` : text;
    }
    default:
      return String(value);
  }
}

/** `head`, then one `.with…(…)` call per line for each of `calls` whose key is set on `value`. */
function fluent(depth: number, head: string, value: Json, calls: readonly (readonly [method: string, key: string, kind: Literal | ((depth: number, v: unknown) => string)])[]): string {
  const lines: string[] = [head];
  const indent = PAD.repeat(depth + 1);
  for (const [method, key, kind] of calls) {
    const v = value[key];
    if (v === undefined || v === null) continue;
    lines.push(`${indent}.${method}(${typeof kind === 'function' ? kind(depth + 2, v) : literal(v, kind)})`);
  }
  return lines.join('\n');
}

function delay(_: number, v: unknown): string {
  const d = isRecord(v) ? v : {};
  return `new Delay(TimeUnit.${String(d.timeUnit)}, ${String(d.value ?? 0)})`;
}

function stringList(_: number, v: unknown): string {
  return `java.util.Arrays.asList(${(Array.isArray(v) ? v : []).map((s) => javaString(String(s))).join(', ')})`;
}

function nested(depth: number, v: unknown, head: string, calls: Parameters<typeof fluent>[3]): string {
  return `\n${PAD.repeat(depth)}${fluent(depth, head, isRecord(v) ? v : {}, calls)}`;
}

function toolCalls(depth: number, v: unknown): string {
  const calls = (Array.isArray(v) ? v : []).filter(isRecord).map((c) => `\n${PAD.repeat(depth)}${fluent(depth, `ToolUse.toolUse(${javaString(String(c.name ?? ''))})`, c, [['withId', 'id', 'string'], ['withArguments', 'arguments', 'string']])}`);
  return calls.join(',');
}

function completion(depth: number, v: unknown): string {
  return nested(depth, v, 'Completion.completion()', [
    ['withText', 'text', 'string'],
    ['withToolCalls', 'toolCalls', toolCalls],
    ['withStopReason', 'stopReason', 'string'],
    ['withUsage', 'usage', (d, u) => nested(d, u, 'Usage.usage()', [['withInputTokens', 'inputTokens', 'int'], ['withOutputTokens', 'outputTokens', 'int']])],
    ['withStreaming', 'streaming', 'bool'],
    [
      'withStreamingPhysics',
      'streamingPhysics',
      (d, p) =>
        nested(d, p, 'StreamingPhysics.streamingPhysics()', [
          ['withTimeToFirstToken', 'timeToFirstToken', delay],
          ['withTokensPerSecond', 'tokensPerSecond', 'int'],
          ['withJitter', 'jitter', 'double'],
          ['withSeed', 'seed', 'long'],
          ['withSubwordStreaming', 'subwordStreaming', 'bool'],
        ]),
    ],
    ['withOutputSchema', 'outputSchema', 'string'],
    ['withEnforceOutputSchema', 'enforceOutputSchema', 'bool'],
  ]);
}

function predicates(depth: number, v: unknown): string {
  return nested(depth, v, 'ConversationPredicates.conversationPredicates()', [
    ['withTurnIndex', 'turnIndex', 'int'],
    ['withLatestMessageContains', 'latestMessageContains', 'string'],
    ['withLatestMessageMatches', 'latestMessageMatches', 'string'],
    ['withLatestMessageRole', 'latestMessageRole', { enumeration: 'org.mockserver.llm.ParsedMessage.Role' }],
    ['withContainsToolResultFor', 'containsToolResultFor', 'string'],
    ['withSemanticMatchAgainst', 'semanticMatchAgainst', 'string'],
    [
      'withNormalization',
      'normalization',
      (d, n) =>
        nested(d, n, 'NormalizationOptions.normalizationOptions()', [
          ['withCollapseWhitespace', 'collapseWhitespace', 'bool'],
          ['withLowercase', 'lowercase', 'bool'],
          ['withSortJsonKeys', 'sortJsonKeys', 'bool'],
          ['withDropBuiltInVolatileFields', 'dropBuiltInVolatileFields', 'bool'],
          ['withDropVolatileFields', 'dropVolatileFields', stringList],
        ]),
    ],
  ]);
}

function chaos(depth: number, v: unknown): string {
  return nested(depth, v, 'LlmChaosProfile.llmChaosProfile()', [
    ['withErrorStatus', 'errorStatus', 'int'],
    ['withRetryAfter', 'retryAfter', 'string'],
    ['withErrorProbability', 'errorProbability', 'double'],
  ]);
}

function llmResponse(depth: number, v: Json): string {
  return fluent(depth, 'HttpLlmResponse.llmResponse()', v, [
    ['withProvider', 'provider', { enumeration: 'org.mockserver.model.Provider' }],
    ['withModel', 'model', 'string'],
    ['withCompletion', 'completion', completion],
    ['withConversationPredicates', 'conversationPredicates', predicates],
    ['withChaos', 'chaos', chaos],
  ]);
}

/** One turn's expectation, as `new Expectation(...)` with its scenario states and its `thenRespondWithLlm(...)`. */
function turn(e: Json): string {
  const request = isRecord(e.httpRequest) ? e.httpRequest : {};
  const o = PAD.repeat(2);
  const lines = [
    `${o}new org.mockserver.mock.Expectation(`,
    `${o}${PAD}request().withMethod(${javaString(String(request.method))}).withPath(${javaString(String(request.path))}),`,
    `${o}${PAD}Times.unlimited(),`,
    `${o}${PAD}TimeToLive.unlimited(),`,
    `${o}${PAD}0)`,
  ];
  if (typeof e.id === 'string') lines.push(`${o}.withId(${javaString(e.id)})`);
  for (const [method, key] of [['withScenarioName', 'scenarioName'], ['withScenarioState', 'scenarioState'], ['withNewScenarioState', 'newScenarioState']] as const) lines.push(`${o}.${method}(${javaString(String(e[key]))})`);
  lines.push(`${o}.thenRespondWithLlm(`, `${o}${PAD}${llmResponse(3, isRecord(e.httpLlmResponse) ? e.httpLlmResponse : {})}`, `${o})`);
  return lines.join('\n');
}

/** The expectations of a conversation (`conversationExpectations`) as Java that registers them on the server at `host:port`. */
export function asLlmJava(expectations: readonly Json[], host: string, port: number): string {
  const imports = [
    'import java.util.concurrent.TimeUnit;',
    'import org.mockserver.client.MockServerClient;',
    'import org.mockserver.matchers.TimeToLive;',
    'import org.mockserver.matchers.Times;',
    'import org.mockserver.model.Delay;',
    'import static org.mockserver.model.HttpRequest.request;',
  ];
  const note = '// HttpLlmResponse, Completion, ConversationPredicates and the other LLM model classes are in the org.mockserver\n// model packages: let the IDE import them.';
  return `${imports.join('\n')}\n\n${note}\nnew MockServerClient(${javaString(host)}, ${port})\n${PAD}.upsert(\n${expectations.map(turn).join(',\n')}\n${PAD});\n`;
}
