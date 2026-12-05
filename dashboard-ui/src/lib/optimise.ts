// The LLM optimisation report (`GET /mockserver/llm/optimisationReport?format=json|markdown[&session=]`): read
// defensively, the sessions to pick from (the hosts the proxied traffic went to), and a signature of the live
// window that tells when a report is older than the traffic it describes.
import type { Row } from './frame.ts';

export interface Fix {
  summary: string;
  action: string;
  configSnippet: string | undefined;
  exampleExpectation: string | undefined;
  docsUrl: string | undefined;
}

export interface Signal {
  id: string;
  severity: string;
  title: string;
  detail: string;
  affectedCalls: number;
  wastedTokens: number | undefined;
  savingUsd: number | undefined;
  recommendation: string;
  fix: Fix | undefined;
}

export interface Call {
  index: number;
  path: string;
  provider: string;
  model: string | undefined;
  inputTokens: number;
  outputTokens: number;
  cachedInputTokens: number;
  costUsd: number;
  latencyMs: number;
  finishReason: string | undefined;
  toolCalls: number;
}

export interface Report {
  sessionKey: string;
  providers: string[];
  models: string[];
  totals: {
    callCount: number;
    inputTokens: number;
    outputTokens: number;
    cachedInputTokens: number;
    estimatedCostUsd: number;
    costIsEstimated: boolean;
    costUnknown: boolean;
    totalLatencyMs: number;
    cacheHitRatio: number;
    oneShotRate: number;
  };
  verdict: { grade: string; rationale: string; savingUsd: number; savingFraction: number; wastedTokens: number; high: number; medium: number; low: number };
  signals: Signal[];
  calls: Call[];
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const n = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const s = (v: unknown): string => (typeof v === 'string' ? v : '');
const os = (v: unknown): string | undefined => (typeof v === 'string' && v !== '' ? v : undefined);
const on = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []);

export const SEVERITIES = ['HIGH', 'MEDIUM', 'LOW'] as const;

export function readReport(value: unknown): Report | undefined {
  if (!isObj(value) || !isObj(value.totals) || !isObj(value.verdict)) return undefined;
  const session = isObj(value.session) ? value.session : {};
  const t = value.totals;
  const v = value.verdict;
  const signals = (Array.isArray(value.signals) ? value.signals : []).filter(isObj).map((x): Signal => {
    const f = isObj(x.fix) ? x.fix : undefined;
    return {
      id: s(x.id),
      severity: s(x.severity),
      title: s(x.title),
      detail: s(x.detail),
      affectedCalls: n(x.affectedCalls),
      wastedTokens: on(x.estimatedWastedInputTokens),
      savingUsd: on(x.estimatedSavingUsd),
      recommendation: s(x.recommendation),
      fix:
        f === undefined
          ? undefined
          : { summary: s(f.summary), action: s(f.action), configSnippet: os(f.configSnippet), exampleExpectation: os(f.exampleExpectation), docsUrl: os(f.docsUrl) },
    };
  });
  const rank = (sev: string) => {
    const i = (SEVERITIES as readonly string[]).indexOf(sev);
    return i < 0 ? SEVERITIES.length : i;
  };
  signals.sort((a, b) => rank(a.severity) - rank(b.severity) || (b.savingUsd ?? 0) - (a.savingUsd ?? 0));
  const calls = (Array.isArray(value.calls) ? value.calls : []).filter(isObj).map(
    (c): Call => ({
      index: n(c.index),
      path: s(c.path),
      provider: s(c.provider),
      model: os(c.model),
      inputTokens: n(c.inputTokens),
      outputTokens: n(c.outputTokens),
      cachedInputTokens: n(c.cachedInputTokens),
      costUsd: n(c.estimatedCostUsd),
      latencyMs: n(c.latencyMs),
      finishReason: os(c.finishReason),
      toolCalls: Array.isArray(c.toolCalls) ? c.toolCalls.length : 0,
    }),
  );
  return {
    sessionKey: s(session.key),
    providers: strings(session.providers),
    models: strings(session.models),
    totals: {
      callCount: n(t.callCount),
      inputTokens: n(t.inputTokens),
      outputTokens: n(t.outputTokens),
      cachedInputTokens: n(t.cachedInputTokens),
      estimatedCostUsd: n(t.estimatedCostUsd),
      costIsEstimated: t.costIsEstimated === true,
      costUnknown: t.costUnknown === true,
      totalLatencyMs: n(t.totalLatencyMs),
      cacheHitRatio: n(t.cacheHitRatio),
      oneShotRate: n(t.oneShotRate),
    },
    verdict: {
      grade: s(v.grade),
      rationale: s(v.rationale),
      savingUsd: n(v.totalEstimatedSavingUsd),
      savingFraction: n(v.savingFractionOfSpend),
      wastedTokens: n(v.totalWastedInputTokens),
      high: n(v.highCount),
      medium: n(v.mediumCount),
      low: n(v.lowCount),
    },
    signals,
    calls,
  };
}

function hostOf(row: Row): string | undefined {
  const value = isObj(row.value) ? row.value : undefined;
  const request = isObj(value?.httpRequest) ? value.httpRequest : undefined;
  const headers = request?.headers;
  if (!isObj(headers)) return undefined;
  for (const [k, vs] of Object.entries(headers)) if (k.toLowerCase() === 'host' && Array.isArray(vs) && typeof vs[0] === 'string') return vs[0].split(':')[0];
  return undefined;
}

/** The hosts the proxied traffic went to, each a session the report can be narrowed to, sorted. */
export function sessionsOf(rows: readonly Row[]): string[] {
  const hosts = new Set<string>();
  for (const row of rows) {
    const host = hostOf(row);
    if (host !== undefined && host !== '') hosts.add(host);
  }
  return [...hosts].sort();
}

/** What changes when the live window gains or loses traffic: compared to tell a stale report. */
export function windowSignature(rows: readonly Row[]): string {
  return `${rows.length}:${rows[0]?.key ?? ''}`;
}

/** The report's path for `format` and `session` (empty for all traffic). */
export function reportPath(format: 'json' | 'markdown', session: string): string {
  return `llm/optimisationReport?format=${format}${session === '' ? '' : `&session=${encodeURIComponent(session)}`}`;
}

/** The verdict as plain text to paste: grade, rationale, saving. */
export function verdictText(r: Report): string {
  return `${r.verdict.grade}: ${r.verdict.rationale}`;
}
