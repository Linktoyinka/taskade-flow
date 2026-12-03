import { ACTIONS } from './catalog';
import { runFlow } from './run';
import { SAMPLES, SEED } from './seed';
import { insertStep } from './tree';
import type { ActionKind, Condition, Flow, Run, Step, StepType } from './types';
import { errorsOf, validate } from './validate';

let counter = 0;
export function uid(prefix = 's'): string {
  counter += 1;
  return `${prefix}-${Date.now().toString(36).slice(-4)}${counter.toString(36)}${Math.random().toString(36).slice(2, 5)}`;
}

export function emptyCondition(): Condition {
  return { id: uid('c'), data: '', op: 'contains', value: '' };
}

export type NewStep =
  { type: 'action'; action: ActionKind } | { type: Exclude<StepType, 'action'> };

export function makeStep(kind: NewStep): Step {
  const id = uid();
  if (kind.type === 'action') {
    const fields: Record<string, string> = {};
    for (const f of ACTIONS[kind.action].fields) {
      fields[f.key] = f.kind === 'select' && f.options ? (f.options[0] ?? '') : '';
    }
    return { id, type: 'action', action: kind.action, fields };
  }
  if (kind.type === 'branch') {
    return {
      id,
      type: 'branch',
      paths: [
        { id: uid('p'), name: 'Path 1', fallback: false, groups: [[emptyCondition()]], steps: [] },
        { id: uid('p'), name: 'Everything else', fallback: true, groups: [], steps: [] },
      ],
    };
  }
  if (kind.type === 'loop')
    return { id, type: 'loop', source: { mode: 'variable', ref: '' }, steps: [] };
  return { id, type: 'filter', groups: [[emptyCondition()]] };
}

/** Deep copy with fresh ids, for Duplicate. */
export function cloneStep(step: Step): Step {
  const groups = (g: Condition[][]) => g.map((row) => row.map((c) => ({ ...c, id: uid('c') })));
  switch (step.type) {
    case 'action':
      return { ...step, id: uid(), fields: { ...step.fields } };
    case 'filter':
      return { ...step, id: uid(), groups: groups(step.groups) };
    case 'loop':
      return {
        ...step,
        id: uid(),
        source:
          step.source.mode === 'list'
            ? { mode: 'list', items: [...step.source.items] }
            : { ...step.source },
        steps: step.steps.map(cloneStep),
      };
    case 'branch':
      return {
        ...step,
        id: uid(),
        paths: step.paths.map((p) => ({
          ...p,
          id: uid('p'),
          groups: groups(p.groups),
          steps: p.steps.map(cloneStep),
        })),
      };
  }
}

export function blankFlow(n: number): Flow {
  return {
    id: uid('f'),
    name: `New automation ${n}`,
    enabled: false,
    trigger: { kind: 'form_submitted', fields: { form: 'Client request form' } },
    steps: [],
  };
}

export type Tab = 'build' | 'history';

export interface State {
  ready: boolean;
  flows: Flow[];
  /** Last saved version of each flow; a draft differs until Save changes. */
  saved: Record<string, Flow>;
  current: string;
  /** `trigger`, a step id, or null. */
  selected: string | null;
  past: Flow[];
  future: Flow[];
  /** Consecutive edits with the same key (typing in one field) share one undo step. */
  lastKey: string | null;
  runs: Run[];
  tab: Tab;
  openRun: string | null;
  notice: { tone: 'info' | 'error'; text: string } | null;
}

export type Action =
  | { type: 'load'; flows: Flow[]; runs: Run[] }
  | { type: 'open'; id: string }
  | { type: 'new' }
  | { type: 'select'; id: string | null }
  | { type: 'edit'; fn: (f: Flow) => Flow; key?: string; select?: string | null }
  | { type: 'undo' }
  | { type: 'redo' }
  | { type: 'save' }
  | { type: 'discard' }
  | { type: 'toggle' }
  | { type: 'run'; run: Run }
  | { type: 'tab'; tab: Tab; openRun?: string | null }
  | { type: 'notice'; notice: State['notice'] };

const HISTORY = 100;

export function current(s: State): Flow {
  return s.flows.find((f) => f.id === s.current) ?? s.flows[0]!;
}

export function isDirty(s: State): boolean {
  const f = current(s);
  const saved = s.saved[f.id];
  return !saved || JSON.stringify(saved) !== JSON.stringify({ ...f, enabled: saved.enabled });
}

function replace(s: State, flow: Flow): Flow[] {
  return s.flows.map((f) => (f.id === flow.id ? flow : f));
}

export function initialState(): State {
  return {
    ready: false,
    flows: SEED,
    saved: Object.fromEntries(SEED.map((f) => [f.id, f])),
    current: SEED[0]!.id,
    selected: null,
    past: [],
    future: [],
    lastKey: null,
    runs: [],
    tab: 'build',
    openRun: null,
    notice: null,
  };
}

export function reducer(s: State, a: Action): State {
  switch (a.type) {
    case 'load':
      return {
        ...s,
        ready: true,
        flows: a.flows,
        saved: Object.fromEntries(a.flows.map((f) => [f.id, f])),
        current: a.flows.some((f) => f.id === s.current) ? s.current : a.flows[0]!.id,
        runs: a.runs,
      };
    case 'open':
      if (a.id === s.current) return s;
      return {
        ...s,
        current: a.id,
        selected: null,
        past: [],
        future: [],
        lastKey: null,
        openRun: null,
        notice: null,
      };
    case 'new': {
      const flow = blankFlow(s.flows.length + 1);
      return {
        ...s,
        flows: [...s.flows, flow],
        current: flow.id,
        selected: 'trigger',
        past: [],
        future: [],
        lastKey: null,
        tab: 'build',
        openRun: null,
        notice: null,
      };
    }
    case 'select':
      return { ...s, selected: a.id, lastKey: null };
    case 'edit': {
      const before = current(s);
      const after = a.fn(before);
      if (after === before) return s;
      const coalesce = a.key !== undefined && a.key === s.lastKey;
      return {
        ...s,
        flows: replace(s, after),
        past: coalesce ? s.past : [...s.past, before].slice(-HISTORY),
        future: [],
        lastKey: a.key ?? null,
        selected: a.select !== undefined ? a.select : s.selected,
        notice: null,
      };
    }
    case 'undo': {
      const prev = s.past[s.past.length - 1];
      if (!prev) return s;
      return {
        ...s,
        flows: replace(s, prev),
        past: s.past.slice(0, -1),
        future: [current(s), ...s.future],
        lastKey: null,
      };
    }
    case 'redo': {
      const [next, ...rest] = s.future;
      if (!next) return s;
      return {
        ...s,
        flows: replace(s, next),
        past: [...s.past, current(s)],
        future: rest,
        lastKey: null,
      };
    }
    case 'save': {
      const f = current(s);
      // A saved flow that now has errors is switched off, so a broken automation never runs.
      const broken = errorsOf(validate(f)).length > 0;
      const flow = broken && f.enabled ? { ...f, enabled: false } : f;
      return {
        ...s,
        flows: replace(s, flow),
        saved: { ...s.saved, [f.id]: flow },
        lastKey: null,
        notice:
          broken && f.enabled
            ? { tone: 'error', text: 'Saved, and turned off until the errors are fixed.' }
            : { tone: 'info', text: 'Changes saved.' },
      };
    }
    case 'discard': {
      const f = current(s);
      const saved = s.saved[f.id];
      if (!saved) {
        const flows = s.flows.filter((x) => x.id !== f.id);
        return {
          ...s,
          flows,
          current: flows[0]!.id,
          selected: null,
          past: [],
          future: [],
          notice: null,
        };
      }
      return {
        ...s,
        flows: replace(s, saved),
        selected: null,
        past: [],
        future: [],
        lastKey: null,
        notice: null,
      };
    }
    case 'toggle': {
      const f = current(s);
      if (!f.enabled) {
        const errors = errorsOf(validate(f));
        if (errors.length) {
          return {
            ...s,
            selected: errors[0]!.at,
            notice: {
              tone: 'error',
              text: `Fix ${errors.length === 1 ? 'the error' : `${errors.length} errors`} before turning this automation on.`,
            },
          };
        }
      }
      const flow = { ...f, enabled: !f.enabled };
      const saved = s.saved[f.id];
      return {
        ...s,
        flows: replace(s, flow),
        // The switch applies at once, like Taskade's, without saving draft edits.
        saved: saved ? { ...s.saved, [f.id]: { ...saved, enabled: flow.enabled } } : s.saved,
        notice: { tone: 'info', text: flow.enabled ? 'Automation is on.' : 'Automation is off.' },
      };
    }
    case 'run':
      return { ...s, runs: [a.run, ...s.runs].slice(0, 60) };
    case 'tab':
      return { ...s, tab: a.tab, openRun: a.openRun !== undefined ? a.openRun : s.openRun };
    case 'notice':
      return { ...s, notice: a.notice };
  }
}

export const STORE_KEY = 'taskade-flow-concept-v1';

/** Runs shown in History on first visit, made by actually running the samples. */
export function seedRuns(now: Date): Run[] {
  const minutes = (m: number) => new Date(now.getTime() - m * 60_000).toISOString();
  const route = SEED[0]!;
  const nudges = SEED[1]!;
  const forms = SAMPLES.form_submitted ?? [];
  const runs: Run[] = forms.map((sample, i) =>
    runFlow(route, sample.input, { id: uid('r'), at: minutes(25 + i * 47) }),
  );
  const broken = forms[2];
  if (broken) {
    runs.push(
      runFlow(
        route,
        { ...broken.input, email: 'ana at fernway' },
        { id: uid('r'), at: minutes(190) },
      ),
    );
  }
  runs.push(
    runFlow(
      nudges,
      { date: now.toISOString().slice(0, 10) },
      { id: uid('r'), at: minutes(60 * 20) },
    ),
  );
  return runs.sort((a, b) => b.at.localeCompare(a.at));
}

export function addStep(
  flow: Flow,
  cid: string,
  index: number,
  kind: NewStep,
): { flow: Flow; id: string } {
  const step = makeStep(kind);
  return { flow: { ...flow, steps: insertStep(flow.steps, cid, index, step) }, id: step.id };
}
