import { ACTIONS, MAX_PATHS, TRIGGERS } from './catalog';
import { walk } from './tree';
import type { Flow, Groups, Op, Ref } from './types';
import { refName, refsIn, stepTitles, varsAt } from './vars';

export interface Issue {
  /** Step id, or `trigger`. */
  at: string;
  /** Field key, `conditions`, `paths` or `source`; empty for the step as a whole. */
  field: string;
  level: 'error' | 'warning';
  message: string;
}

export const NO_VALUE: Op[] = ['empty', 'not_empty'];

function scopeIssues(flow: Flow, at: string, field: string, refs: Ref[], scope: Set<Ref>): Issue[] {
  return refs
    .filter((r) => !scope.has(r))
    .map((r) => ({
      at,
      field,
      level: 'error' as const,
      message: `Uses @${refName(flow, r)}, which is not available here. That data comes from a step that runs later, sits in another path, or was removed.`,
    }));
}

function groupIssues(
  flow: Flow,
  at: string,
  groups: Groups,
  scope: Set<Ref>,
  what: string,
): Issue[] {
  const out: Issue[] = [];
  const conditions = groups.flat();
  if (conditions.length === 0) {
    out.push({ at, field: 'conditions', level: 'error', message: `${what} needs a condition.` });
  }
  for (const c of conditions) {
    if (!c.data) {
      out.push({
        at,
        field: 'conditions',
        level: 'error',
        message: `Pick the data to check in every condition of ${what.toLowerCase()}.`,
      });
      continue;
    }
    if (!NO_VALUE.includes(c.op) && !c.value.trim()) {
      out.push({
        at,
        field: 'conditions',
        level: 'error',
        message: `Enter a value to compare against in ${what.toLowerCase()}.`,
      });
    }
    out.push(...scopeIssues(flow, at, 'conditions', [c.data, ...refsIn(c.value)], scope));
  }
  return out;
}

export function validate(flow: Flow): Issue[] {
  const issues: Issue[] = [];
  const titles = stepTitles(flow);

  for (const f of TRIGGERS[flow.trigger.kind].fields) {
    if (f.required && !flow.trigger.fields[f.key]?.trim()) {
      issues.push({
        at: 'trigger',
        field: f.key,
        level: 'error',
        message: `Choose a ${f.label.toLowerCase()}.`,
      });
    }
  }
  if (flow.steps.length === 0) {
    issues.push({
      at: 'trigger',
      field: '',
      level: 'error',
      message: 'Add at least one step after the trigger.',
    });
  }

  walk(flow.steps, (s) => {
    const scope = new Set(varsAt(flow, s.id).map((v) => v.ref));
    const name = titles.get(s.id) ?? '';

    if (s.type === 'action') {
      for (const f of ACTIONS[s.action].fields) {
        const v = s.fields[f.key] ?? '';
        if (f.required && !v.replace(/\{\{[^{}]+\}\}/g, 'x').trim()) {
          issues.push({
            at: s.id,
            field: f.key,
            level: 'error',
            message: `${f.label} is required.`,
          });
        }
        issues.push(...scopeIssues(flow, s.id, f.key, refsIn(v), scope));
      }
    }

    if (s.type === 'filter')
      issues.push(...groupIssues(flow, s.id, s.groups, scope, 'Filter Data'));

    if (s.type === 'branch') {
      if (s.paths.length > MAX_PATHS) {
        issues.push({
          at: s.id,
          field: 'paths',
          level: 'error',
          message: `A Branch holds up to ${MAX_PATHS} paths. Set the last one to Fallback and add another Branch after it.`,
        });
      }
      const fallbacks = s.paths.filter((p) => p.fallback);
      if (fallbacks.length === 0) {
        issues.push({
          at: s.id,
          field: 'paths',
          level: 'warning',
          message: 'No Fallback path. When nothing matches, the run ends at this Branch.',
        });
      }
      if (fallbacks.length > 0 && !s.paths[s.paths.length - 1]?.fallback) {
        issues.push({
          at: s.id,
          field: 'paths',
          level: 'error',
          message:
            'The Fallback path must be the last path, because paths are checked top to bottom.',
        });
      }
      s.paths.forEach((p) => {
        if (!p.fallback)
          issues.push(...groupIssues(flow, s.id, p.groups, scope, `Path "${p.name}"`));
        if (p.steps.length === 0) {
          issues.push({
            at: s.id,
            field: 'paths',
            level: 'warning',
            message: `Path "${p.name}" has no steps yet.`,
          });
        }
      });
    }

    if (s.type === 'loop') {
      if (s.source.mode === 'variable') {
        if (!s.source.ref) {
          issues.push({
            at: s.id,
            field: 'source',
            level: 'error',
            message: 'Pick the list to loop over.',
          });
        } else {
          issues.push(...scopeIssues(flow, s.id, 'source', [s.source.ref], scope));
        }
      } else if (s.source.items.filter((i) => i.trim()).length === 0) {
        issues.push({
          at: s.id,
          field: 'source',
          level: 'error',
          message: 'Add at least one item to the list.',
        });
      }
      if (s.steps.length === 0) {
        issues.push({
          at: s.id,
          field: '',
          level: 'warning',
          message: `${name} has no steps inside it yet.`,
        });
      }
    }
  });

  return issues;
}

export function errorsOf(issues: Issue[]): Issue[] {
  return issues.filter((i) => i.level === 'error');
}
