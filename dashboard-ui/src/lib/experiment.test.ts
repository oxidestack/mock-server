import { describe, expect, it } from 'vitest';
import {
  active,
  definitionOf,
  emptyExperiment,
  experimentProblems,
  formOfDefinition,
  readHistory,
  readSaved,
  readStatus,
  stageProgress,
  stageSummary,
} from './experiment.ts';

const RUNNING = {
  name: 'exp1',
  status: 'running',
  currentStageIndex: 0,
  totalStages: 2,
  stageElapsedMillis: 750,
  stageRemainingMillis: 2250,
  loopIteration: 0,
  totalElapsedMillis: 750,
  experiment: {
    name: 'exp1',
    loop: false,
    sloCriteria: { objectives: [] },
    stages: [
      { durationMillis: 3000, profiles: { 'a.test': { errorProbability: 0.5, errorStatus: 503, seed: 7 }, 'b.test': { malformedBody: true } } },
      { durationMillis: 2000, profiles: { 'a.test': { dropConnectionProbability: 1.0, latency: { timeUnit: 'SECONDS', value: 1 } } }, tcpProfiles: { 'a.test': { resetPeer: true } } },
    ],
  },
};

describe('the experiment status', () => {
  it('reads the stage, the time and the definition', () => {
    const status = readStatus(RUNNING)!;
    expect(status).toMatchObject({ status: 'running', name: 'exp1', stage: 0, stages: 2, loopIteration: 0, verdict: undefined });
    expect(stageProgress(status)).toBe(0.25);
    expect(active(status)).toBe(true);
    expect(active(readStatus({ status: 'none' }))).toBe(false);
    expect(readStatus({})).toBeUndefined();
  });

  it('sums a stage up, TCP profiles included', () => {
    expect(stageSummary(RUNNING.experiment.stages[1])).toBe('a.test: dropConnectionProbability, latency; TCP a.test: resetPeer');
  });
});

describe('the editor', () => {
  it('round-trips a definition, keeping what it does not show', () => {
    const form = formOfDefinition(RUNNING.experiment);
    expect(form.stages[0]).toMatchObject({ durationSeconds: '3', host: 'a.test', errorStatus: '503', errorProbability: '0.5', dropProbability: '' });
    expect(form.stages[1]).toMatchObject({ dropProbability: '1', latencyMs: '1000' });
    expect(experimentProblems(form)).toEqual([]);
    const back = definitionOf(form);
    expect(back.sloCriteria).toEqual({ objectives: [] });
    expect(back.stages).toEqual([
      { durationMillis: 3000, profiles: { 'b.test': { malformedBody: true }, 'a.test': { seed: 7, errorStatus: 503, errorProbability: 0.5 } } },
      {
        tcpProfiles: { 'a.test': { resetPeer: true } },
        durationMillis: 2000,
        profiles: { 'a.test': { dropConnectionProbability: 1, latency: { timeUnit: 'MILLISECONDS', value: 1000 } } },
      },
    ]);
  });

  it('starts with one stage and names every problem', () => {
    const form = emptyExperiment('svc');
    expect(experimentProblems(form)).toEqual(['name']);
    form.name = 'x';
    form.stages[0] = { ...form.stages[0]!, durationSeconds: '0', host: '', errorStatus: '42', errorProbability: '2', dropProbability: '-1', latencyMs: 'x' };
    expect(experimentProblems(form)).toEqual(['duration:0', 'host:0', 'status:0', 'probability:0', 'drop:0', 'latency:0']);
    expect(experimentProblems({ ...form, stages: [] })).toEqual(['noStage']);
  });
});

describe('saved experiments and history', () => {
  it('reads the names and the runs', () => {
    expect(readSaved({ profiles: ['p1', 2] })).toEqual(['p1']);
    expect(readHistory({ history: [{ name: 'e', status: 'stopped', terminatedAtMillis: 5, verdict: 'PASS' }] })).toEqual([
      { name: 'e', status: 'stopped', verdict: 'PASS', endedAt: 5 },
    ]);
    expect(readHistory(null)).toEqual([]);
  });
});
