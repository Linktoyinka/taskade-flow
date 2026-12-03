import type { BranchPath, Step } from './types';

/**
 * Steps live in containers: the flow's top level (`root`), each Branch path
 * (`<branchId>/<pathId>`) and each Loop body (`<loopId>`).
 */
export const ROOT = 'root';

export function pathContainer(branchId: string, pathId: string): string {
  return `${branchId}/${pathId}`;
}

export function getContainer(steps: Step[], cid: string): Step[] | null {
  if (cid === ROOT) return steps;
  for (const s of steps) {
    if (s.type === 'loop') {
      if (s.id === cid) return s.steps;
      const inner = getContainer(s.steps, cid);
      if (inner) return inner;
    }
    if (s.type === 'branch') {
      for (const p of s.paths) {
        if (pathContainer(s.id, p.id) === cid) return p.steps;
        const inner = getContainer(p.steps, cid);
        if (inner) return inner;
      }
    }
  }
  return null;
}

/** Returns a new tree with the container replaced; untouched branches keep their identity. */
export function mapContainer(steps: Step[], cid: string, fn: (list: Step[]) => Step[]): Step[] {
  if (cid === ROOT) return fn(steps);
  let changed = false;
  const next = steps.map((s) => {
    if (s.type === 'loop') {
      const body = s.id === cid ? fn(s.steps) : mapContainer(s.steps, cid, fn);
      if (body !== s.steps) {
        changed = true;
        return { ...s, steps: body };
      }
    }
    if (s.type === 'branch') {
      let pathChanged = false;
      const paths = s.paths.map((p) => {
        const body =
          pathContainer(s.id, p.id) === cid ? fn(p.steps) : mapContainer(p.steps, cid, fn);
        if (body === p.steps) return p;
        pathChanged = true;
        return { ...p, steps: body };
      });
      if (pathChanged) {
        changed = true;
        return { ...s, paths };
      }
    }
    return s;
  });
  return changed ? next : steps;
}

/** Where a step sits: its container id and index. */
export function locate(
  steps: Step[],
  id: string,
  cid = ROOT,
): { cid: string; index: number } | null {
  for (let i = 0; i < steps.length; i++) {
    const s = steps[i]!;
    if (s.id === id) return { cid, index: i };
    if (s.type === 'loop') {
      const hit = locate(s.steps, id, s.id);
      if (hit) return hit;
    }
    if (s.type === 'branch') {
      for (const p of s.paths) {
        const hit = locate(p.steps, id, pathContainer(s.id, p.id));
        if (hit) return hit;
      }
    }
  }
  return null;
}

export function findStep(steps: Step[], id: string): Step | null {
  const at = locate(steps, id);
  if (!at) return null;
  return getContainer(steps, at.cid)?.[at.index] ?? null;
}

export function updateStep(steps: Step[], id: string, fn: (s: Step) => Step): Step[] {
  const at = locate(steps, id);
  if (!at) return steps;
  return mapContainer(steps, at.cid, (list) => list.map((s, i) => (i === at.index ? fn(s) : s)));
}

export function removeStep(steps: Step[], id: string): Step[] {
  const at = locate(steps, id);
  if (!at) return steps;
  return mapContainer(steps, at.cid, (list) => list.filter((_, i) => i !== at.index));
}

export function insertStep(steps: Step[], cid: string, index: number, step: Step): Step[] {
  return mapContainer(steps, cid, (list) => {
    const next = list.slice();
    next.splice(Math.max(0, Math.min(index, list.length)), 0, step);
    return next;
  });
}

export function moveStep(steps: Step[], cid: string, from: number, to: number): Step[] {
  return mapContainer(steps, cid, (list) => {
    if (from === to || from < 0 || to < 0 || from >= list.length || to >= list.length) return list;
    const next = list.slice();
    const [item] = next.splice(from, 1) as [Step];
    next.splice(to, 0, item);
    return next;
  });
}

/** Every step in run order, depth first. */
export function walk(steps: Step[], visit: (s: Step) => void): void {
  for (const s of steps) {
    visit(s);
    if (s.type === 'loop') walk(s.steps, visit);
    if (s.type === 'branch') s.paths.forEach((p: BranchPath) => walk(p.steps, visit));
  }
}

export function countSteps(steps: Step[]): number {
  let n = 0;
  walk(steps, () => n++);
  return n;
}
