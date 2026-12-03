import { describe, expect, it } from 'vitest';
import {
  cloneStep,
  current,
  initialState,
  isDirty,
  makeStep,
  reducer,
  seedRuns,
  type State,
} from './editor';
import { ROOT, findStep, insertStep, moveStep, walk } from './tree';
import type { Flow } from './types';

const ready = (): State =>
  reducer(initialState(), { type: 'load', flows: initialState().flows, runs: [] });
const rename = (name: string, key?: string) => ({
  type: 'edit' as const,
  fn: (f: Flow) => ({ ...f, name }),
  key,
});

describe('editing', () => {
  it('tracks unsaved changes and saves them', () => {
    let s = ready();
    expect(isDirty(s)).toBe(false);
    s = reducer(s, rename('Route requests v2'));
    expect(isDirty(s)).toBe(true);
    s = reducer(s, { type: 'save' });
    expect(isDirty(s)).toBe(false);
    expect(s.saved['route-requests']?.name).toBe('Route requests v2');
  });

  it('discards back to the saved version', () => {
    let s = reducer(ready(), rename('Scratch'));
    s = reducer(s, { type: 'discard' });
    expect(current(s).name).toBe('Route client requests');
    expect(s.past).toEqual([]);
  });

  it('undoes and redoes, and merges typing in one field into one step', () => {
    let s = ready();
    s = reducer(s, rename('R', 'name'));
    s = reducer(s, rename('Ro', 'name'));
    s = reducer(s, rename('Rou', 'name'));
    expect(s.past).toHaveLength(1);
    s = reducer(s, { type: 'undo' });
    expect(current(s).name).toBe('Route client requests');
    s = reducer(s, { type: 'redo' });
    expect(current(s).name).toBe('Rou');
  });

  it('will not turn on a flow with errors, and points at the first one', () => {
    let s = reducer(ready(), { type: 'open', id: 'overdue-nudges' });
    s = reducer(s, {
      type: 'edit',
      fn: (f) => ({
        ...f,
        steps: insertStep(f.steps, ROOT, 0, makeStep({ type: 'action', action: 'send_email' })),
      }),
    });
    s = reducer(s, { type: 'toggle' });
    expect(current(s).enabled).toBe(false);
    expect(s.notice?.tone).toBe('error');
    expect(s.selected).toBe(current(s).steps[0]?.id);
  });

  it('turns a saved flow off when the save brings in an error', () => {
    let s = ready();
    s = reducer(s, { type: 'edit', fn: (f) => ({ ...f, steps: moveStep(f.steps, ROOT, 1, 0) }) });
    s = reducer(s, { type: 'save' });
    expect(current(s).enabled).toBe(false);
    expect(s.notice?.text).toMatch(/turned off/);
  });

  it('applies the on/off switch without saving draft edits', () => {
    let s = reducer(ready(), rename('Draft name'));
    s = reducer(s, { type: 'toggle' });
    expect(s.saved['route-requests']?.enabled).toBe(false);
    expect(s.saved['route-requests']?.name).toBe('Route client requests');
  });
});

describe('steps', () => {
  it('makes new steps ready to configure', () => {
    const branch = makeStep({ type: 'branch' });
    expect(branch.type === 'branch' && branch.paths.map((p) => p.fallback)).toEqual([false, true]);
    const task = makeStep({ type: 'action', action: 'add_task' });
    expect(task.type === 'action' && task.fields).toEqual({ project: 'General inbox', task: '' });
  });

  it('duplicates a step with fresh ids all the way down', () => {
    const route = findStep(initialState().flows[0]!.steps, 'route')!;
    const copy = cloneStep(route);
    const ids = (s: typeof route) => {
      const out: string[] = [s.id];
      walk([s], (x) => out.push(x.id));
      if (s.type === 'branch') s.paths.forEach((p) => out.push(p.id));
      return out;
    };
    const before = new Set(ids(route));
    expect(ids(copy).some((id) => before.has(id))).toBe(false);
  });

  it('seeds History by really running the samples', () => {
    const runs = seedRuns(new Date('2026-12-03T12:00:00Z'));
    expect(runs.map((r) => r.status).sort()).toEqual([
      'failed',
      'succeeded',
      'succeeded',
      'succeeded',
      'succeeded',
    ]);
    expect(runs[0]!.at > runs[runs.length - 1]!.at).toBe(true);
  });
});
