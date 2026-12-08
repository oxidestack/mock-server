// An estimated cost for an LLM call or a run, in USD, from list prices per million tokens. The server prices tokens
// with its own table (`src/llm/report.rs`, used by Optimise and `verify_cost_budget`) but does not publish it, so
// this is a client-side copy of the same rates; the dashboard always labels the figure an estimate. A model whose
// price is unknown is left unpriced rather than guessed.
import type { Tokens, TrafficKind, TrafficRow } from './traffic.ts';

/** [model prefix, USD per million input tokens, USD per million output tokens]; the first prefix that matches wins. */
type Price = readonly [string, number, number];

const ANTHROPIC: readonly Price[] = [
  ['claude-fable-5', 10, 50],
  ['claude-opus-4-8', 5, 25],
  ['claude-opus-4-7', 5, 25],
  ['claude-opus-4-6', 5, 25],
  ['claude-opus-4-5', 5, 25],
  ['claude-sonnet-4-6', 3, 15],
  ['claude-sonnet-4-5', 3, 15],
  ['claude-haiku-4-5', 1, 5],
  ['claude-opus-4', 15, 75],
  ['claude-sonnet-4', 3, 15],
  ['claude-haiku-4', 0.8, 4],
];
const OPENAI: readonly Price[] = [
  ['gpt-4o-mini', 0.15, 0.6],
  ['gpt-4o', 2.5, 10],
  ['gpt-4.1-mini', 0.4, 1.6],
  ['gpt-4.1-nano', 0.1, 0.4],
  ['gpt-4.1', 2, 8],
  ['o4-mini', 1.1, 4.4],
  ['o3-mini', 1.1, 4.4],
  ['o3', 15, 60],
  ['gpt-5-mini', 0.15, 0.6],
  ['gpt-5-nano', 0.15, 0.6],
  ['gpt-5', 2.5, 10],
];
const GEMINI: readonly Price[] = [
  ['gemini-2.5-flash-lite', 0.1, 0.4],
  ['gemini-2.5-flash', 0.3, 2.5],
  ['gemini-2.5-pro', 1.25, 10],
  ['gemini-2.0-flash-lite', 0.075, 0.3],
  ['gemini-2.0-flash', 0.1, 0.4],
];
/** Providers that speak the OpenAI wire format: priced by the model's name when the OpenAI table has no match. */
const OTHERS: readonly Price[] = [
  ['mistral-large', 2, 6],
  ['mistral-medium', 0.4, 2],
  ['mistral-small', 0.1, 0.3],
  ['codestral', 0.3, 0.9],
  ['ministral-8b', 0.1, 0.1],
  ['ministral-3b', 0.04, 0.04],
  ['open-mistral-nemo', 0.15, 0.15],
  ['grok-4', 3, 15],
  ['grok-3-mini', 0.3, 0.5],
  ['grok-3', 3, 15],
  ['grok-2', 2, 10],
  ['deepseek-reasoner', 0.55, 2.19],
  ['deepseek-chat', 0.27, 1.1],
  ['llama-3.3-70b', 0.59, 0.79],
  ['llama-3.1-8b', 0.05, 0.08],
  ['llama-3.1-70b', 0.59, 0.79],
  ['llama-3.1-405b', 1.79, 1.79],
];

const TABLES: Readonly<Partial<Record<TrafficKind, readonly (readonly Price[])[]>>> = {
  anthropic: [ANTHROPIC],
  bedrock: [ANTHROPIC],
  gemini: [GEMINI],
  openai: [OPENAI, OTHERS, GEMINI, ANTHROPIC],
};

/** `anthropic.claude-…` (Bedrock) and `vendor/model` (a router) name the model after the prefix. */
function bareModel(model: string): string {
  const lower = model.toLowerCase();
  return lower.slice(lower.lastIndexOf('/') + 1).replace(/^anthropic\./, '');
}

/** The estimated USD cost of a call, or undefined when its model has no known price or the call has no token counts. */
export function estimateCost(kind: TrafficKind, model: string, tokens: Tokens | undefined): number | undefined {
  if (tokens === undefined) return undefined;
  const input = tokens.input ?? 0;
  const output = tokens.output ?? 0;
  if (kind === 'ollama') return 0;
  const name = bareModel(model);
  // an embedding model is never priced from a chat table
  if (name === '' || name.split(/[^a-z0-9]+/).some((part) => part.startsWith('embed'))) return undefined;
  for (const table of TABLES[kind] ?? []) {
    const price = table.find(([prefix]) => name.startsWith(prefix));
    if (price !== undefined) return (input / 1_000_000) * price[1] + (output / 1_000_000) * price[2];
  }
  return undefined;
}

export const rowCost = (row: TrafficRow): number | undefined => estimateCost(row.kind, row.model, row.tokens);

/** The summed estimate of a lane's calls; `unpriced` counts the calls with tokens but no known price. */
export function laneCost(rows: readonly TrafficRow[]): { usd: number; priced: number; unpriced: number } {
  let usd = 0;
  let priced = 0;
  let unpriced = 0;
  for (const row of rows) {
    if (row.tokens === undefined) continue;
    const cost = rowCost(row);
    if (cost === undefined) unpriced++;
    else {
      usd += cost;
      priced++;
    }
  }
  return { usd, priced, unpriced };
}

/** `0.0123`; a cost under a hundredth of a cent reads `<0.0001`. */
export function formatUsd(usd: number): string {
  return usd === 0 ? '0' : usd < 0.0001 ? '<0.0001' : usd.toFixed(usd < 1 ? 4 : 2);
}
