// Chaos experiments: host profiles applied in timed stages. The status `GET /mockserver/chaosExperiment` reports, the
// editor's stages (one host each, with the four common faults) turned into a definition and back, saved experiments
// and the history of runs. Fields of a definition the editor does not show are kept as they were.

type Json = Record<string, unknown>;

function object(value: unknown): Json | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Json) : undefined;
}

function num(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

export interface ExperimentStatus {
  /** `none`, `running`, `scheduled`, `completed`, `stopped`, `halted_by_auto_halt`, `halted_by_slo_breach`, … */
  status: string;
  name: string | undefined;
  stage: number | undefined;
  stages: number | undefined;
  stageElapsed: number | undefined;
  stageRemaining: number | undefined;
  loopIteration: number | undefined;
  totalElapsed: number | undefined;
  startRemaining: number | undefined;
  verdict: string | undefined;
  definition: Json | undefined;
}

export function readStatus(value: unknown): ExperimentStatus | undefined {
  const o = object(value);
  if (o === undefined || typeof o.status !== 'string') return undefined;
  return {
    status: o.status,
    name: typeof o.name === 'string' ? o.name : undefined,
    stage: num(o.currentStageIndex),
    stages: num(o.totalStages),
    stageElapsed: num(o.stageElapsedMillis),
    stageRemaining: num(o.stageRemainingMillis),
    loopIteration: num(o.loopIteration),
    totalElapsed: num(o.totalElapsedMillis),
    startRemaining: num(o.startRemainingMillis),
    verdict: typeof o.experimentVerdict === 'string' ? o.experimentVerdict : undefined,
    definition: object(o.experiment),
  };
}

/** The share of the current stage done, 0..1. */
export function stageProgress(status: ExperimentStatus): number | undefined {
  if (status.stageElapsed === undefined || status.stageRemaining === undefined) return undefined;
  const total = status.stageElapsed + status.stageRemaining;
  return total <= 0 ? 1 : Math.min(1, status.stageElapsed / total);
}

/** The states a person reads as "it is going on". */
export function active(status: ExperimentStatus | undefined): boolean {
  return status?.status === 'running' || status?.status === 'scheduled';
}

export interface StageForm {
  durationSeconds: string;
  host: string;
  errorStatus: string;
  errorProbability: string;
  dropProbability: string;
  latencyMs: string;
  /** the stage's other fields and hosts, and the host profile's other fields, kept as they were */
  keep: Json;
  keepProfile: Json;
}

export interface ExperimentForm {
  name: string;
  loop: boolean;
  stages: StageForm[];
  /** the definition's other fields (schedule, SLO criteria, …) */
  keep: Json;
}

export function emptyStage(host = ''): StageForm {
  return { durationSeconds: '60', host, errorStatus: '503', errorProbability: '0.5', dropProbability: '', latencyMs: '', keep: {}, keepProfile: {} };
}

export function emptyExperiment(host = ''): ExperimentForm {
  return { name: '', loop: false, stages: [emptyStage(host)], keep: {} };
}

function latencyMs(value: unknown): string {
  if (typeof value === 'number') return String(value);
  const o = object(value);
  if (o === undefined || typeof o.value !== 'number') return '';
  const factor: Record<string, number> = { MILLISECONDS: 1, SECONDS: 1000, MINUTES: 60_000 };
  return String(o.value * (factor[String(o.timeUnit ?? 'MILLISECONDS')] ?? 1));
}

/** A definition (running, saved or from history) as the editor's form. */
export function formOfDefinition(definition: Json): ExperimentForm {
  const { name, loop, stages, ...keep } = definition;
  const list = Array.isArray(stages) ? stages : [];
  return {
    name: typeof name === 'string' ? name : '',
    loop: loop === true,
    keep,
    stages: list.map((raw) => {
      const stage = object(raw) ?? {};
      const { durationMillis, profiles, ...stageKeep } = stage;
      const all = { ...(object(profiles) ?? {}) };
      const host = Object.keys(all)[0] ?? '';
      const profile = { ...(object(all[host]) ?? {}) };
      delete all[host];
      const { errorStatus, errorProbability, dropConnectionProbability, latency, ...profileKeep } = profile;
      return {
        durationSeconds: num(durationMillis) === undefined ? '' : String(num(durationMillis)! / 1000),
        host,
        errorStatus: errorStatus === undefined ? '' : String(errorStatus),
        errorProbability: errorProbability === undefined ? '' : String(errorProbability),
        dropProbability: dropConnectionProbability === undefined ? '' : String(dropConnectionProbability),
        latencyMs: latency === undefined ? '' : latencyMs(latency),
        keep: { ...stageKeep, ...(Object.keys(all).length > 0 ? { otherProfiles: all } : {}) },
        keepProfile: profileKeep,
      };
    }),
  };
}

/** What is wrong, as `name`, `noStage`, or `<field>:<stage index>`. */
export function experimentProblems(form: ExperimentForm): string[] {
  const found: string[] = [];
  if (form.name.trim() === '') found.push('name');
  if (form.stages.length === 0) found.push('noStage');
  form.stages.forEach((s, i) => {
    if (!(Number(s.durationSeconds) > 0)) found.push(`duration:${i}`);
    if (s.host.trim() === '' && s.keep.otherProfiles === undefined && s.keep.tcpProfiles === undefined) found.push(`host:${i}`);
    const status = s.errorStatus.trim();
    if (status !== '' && !(Number.isInteger(Number(status)) && Number(status) >= 100 && Number(status) <= 599)) found.push(`status:${i}`);
    for (const [key, text] of [['probability', s.errorProbability], ['drop', s.dropProbability]] as const) {
      if (text.trim() !== '' && !(Number(text) >= 0 && Number(text) <= 1)) found.push(`${key}:${i}`);
    }
    if (s.latencyMs.trim() !== '' && !(Number(s.latencyMs) >= 0)) found.push(`latency:${i}`);
  });
  return found;
}

/** The body of `PUT /mockserver/chaosExperiment` (or of a saved experiment, without its name). */
export function definitionOf(form: ExperimentForm): Json {
  return {
    ...form.keep,
    name: form.name.trim(),
    loop: form.loop,
    stages: form.stages.map((s) => {
      const { otherProfiles, ...stageKeep } = s.keep;
      const profile: Json = { ...s.keepProfile };
      if (s.errorStatus.trim() !== '') profile.errorStatus = Number(s.errorStatus);
      if (s.errorProbability.trim() !== '') profile.errorProbability = Number(s.errorProbability);
      if (s.dropProbability.trim() !== '') profile.dropConnectionProbability = Number(s.dropProbability);
      if (s.latencyMs.trim() !== '') profile.latency = { timeUnit: 'MILLISECONDS', value: Number(s.latencyMs) };
      const profiles: Json = { ...(object(otherProfiles) ?? {}) };
      if (s.host.trim() !== '') profiles[s.host.trim()] = profile;
      return { ...stageKeep, durationMillis: Math.round(Number(s.durationSeconds) * 1000), profiles };
    }),
  };
}

export interface HistoryEntry {
  name: string;
  status: string;
  verdict: string | undefined;
  endedAt: number | undefined;
}

export function readHistory(value: unknown): HistoryEntry[] {
  const list = object(value)?.history;
  if (!Array.isArray(list)) return [];
  return list.flatMap((raw) => {
    const e = object(raw);
    if (e === undefined) return [];
    return [{ name: String(e.name ?? ''), status: String(e.status ?? ''), verdict: typeof e.verdict === 'string' ? e.verdict : undefined, endedAt: num(e.terminatedAtMillis) }];
  });
}

export function readSaved(value: unknown): string[] {
  const list = object(value)?.profiles;
  return Array.isArray(list) ? list.filter((n): n is string => typeof n === 'string') : [];
}

/** The hosts and faults of a stage of a definition, for the status card: `a.test: errorStatus 503, …`. */
export function stageSummary(stage: unknown): string {
  const o = object(stage) ?? {};
  const profiles = object(o.profiles) ?? {};
  const tcp = object(o.tcpProfiles) ?? {};
  const part = (host: string, profile: unknown) => `${host}: ${Object.keys(object(profile) ?? {}).join(', ')}`;
  return [...Object.entries(profiles).map(([h, p]) => part(h, p)), ...Object.entries(tcp).map(([h, p]) => `TCP ${part(h, p)}`)].join('; ');
}
