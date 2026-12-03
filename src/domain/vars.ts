import { ACTIONS, TRIGGERS } from './catalog';
import { walk } from './tree';
import type { Flow, Ref, Step, Value } from './types';

/** A piece of data a step can use: picked with @ and stored as `{{ref}}`. */
export interface Var {
  ref: Ref;
  /** Where it comes from, e.g. "Form submitted" or "Current item". */
  source: string;
  label: string;
  /** Set when the value is a list that a Loop can run over. */
  list?: { key: string; label: string }[];
}

const TOKEN = /\{\{([^{}]+)\}\}/g;

export function token(ref: Ref): string {
  return `{{${ref}}}`;
}

export function refsIn(text: string): Ref[] {
  return [...text.matchAll(TOKEN)].map((m) => m[1] ?? '');
}

export type Segment = { text: string } | { ref: Ref };

export function segments(text: string): Segment[] {
  const out: Segment[] = [];
  let last = 0;
  for (const m of text.matchAll(TOKEN)) {
    if (m.index! > last) out.push({ text: text.slice(last, m.index) });
    out.push({ ref: m[1] ?? '' });
    last = m.index! + m[0].length;
  }
  if (last < text.length) out.push({ text: text.slice(last) });
  return out;
}

export function resolveText(text: string, ctx: Map<Ref, Value>): string {
  return text.replace(TOKEN, (_, ref: string) => {
    const v = ctx.get(ref);
    if (v === undefined) return '';
    return typeof v === 'string' ? v : `${v.length} items`;
  });
}

/** Display names for steps; repeated actions get a number ("Add task 2"). */
export function stepTitles(flow: Flow): Map<string, string> {
  const seen = new Map<string, number>();
  const titles = new Map<string, string>();
  walk(flow.steps, (s) => {
    const base =
      s.type === 'action'
        ? ACTIONS[s.action].title
        : s.type === 'branch'
          ? 'Branch'
          : s.type === 'loop'
            ? 'Loop'
            : 'Filter Data';
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    titles.set(s.id, n === 1 ? base : `${base} ${n}`);
  });
  // A first instance is numbered too once a second exists, so "Add task" is never ambiguous.
  for (const [base, n] of seen) {
    if (n < 2) continue;
    for (const [id, t] of titles) if (t === base) titles.set(id, `${base} 1`);
  }
  return titles;
}

function triggerVars(flow: Flow): Var[] {
  const def = TRIGGERS[flow.trigger.kind];
  return def.outputs.map((o) => ({ ref: `trigger.${o.key}`, source: def.title, label: o.label }));
}

function outputVars(step: Step, titles: Map<string, string>): Var[] {
  if (step.type !== 'action') return [];
  return ACTIONS[step.action].outputs.map((o) => ({
    ref: `${step.id}.${o.key}`,
    source: titles.get(step.id) ?? ACTIONS[step.action].title,
    label: o.label,
    list: o.list,
  }));
}

function loopItemVars(loop: Step & { type: 'loop' }, known: Var[]): Var[] {
  if (loop.source.mode === 'list') {
    return [{ ref: `${loop.id}.item`, source: 'Current item', label: 'Value' }];
  }
  const src = loop.source.ref;
  const fields = known.find((v) => v.ref === src)?.list ?? [];
  return fields.map((f) => ({
    ref: `${loop.id}.item.${f.key}`,
    source: 'Current item',
    label: f.label,
  }));
}

/**
 * What a step may use: the trigger, steps that finish before it on its own
 * route, and the current item of any Loop around it. Outputs from inside a
 * Branch path are not visible after the Branch, because that path may not run.
 */
export function varsAt(flow: Flow, stepId: string): Var[] {
  const titles = stepTitles(flow);
  const search = (steps: Step[], inherited: Var[]): Var[] | null => {
    const acc = inherited.slice();
    for (const s of steps) {
      if (s.id === stepId) return acc;
      if (s.type === 'loop') {
        const hit = search(s.steps, [...acc, ...loopItemVars(s, acc)]);
        if (hit) return hit;
      }
      if (s.type === 'branch') {
        for (const p of s.paths) {
          const hit = search(p.steps, acc);
          if (hit) return hit;
        }
      }
      acc.push(...outputVars(s, titles));
    }
    return null;
  };
  return search(flow.steps, triggerVars(flow)) ?? [];
}

/** Every variable anywhere in the flow, to name refs that are out of scope. */
export function allVars(flow: Flow): Var[] {
  const titles = stepTitles(flow);
  const out = triggerVars(flow);
  walk(flow.steps, (s) => {
    out.push(...outputVars(s, titles));
  });
  walk(flow.steps, (s) => {
    if (s.type === 'loop') out.push(...loopItemVars(s, out));
  });
  return out;
}

export function varName(v: Var): string {
  return `${v.source} · ${v.label}`;
}

export function refName(flow: Flow, ref: Ref): string {
  const v = allVars(flow).find((x) => x.ref === ref);
  return v ? varName(v) : 'a removed step';
}
