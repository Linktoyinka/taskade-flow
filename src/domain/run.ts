import { ACTIONS, TRIGGERS, classify, sampleTasks } from './catalog';
import { NO_VALUE } from './validate';
import type {
  ActionStep,
  Condition,
  Flow,
  Groups,
  LogEntry,
  Op,
  Ref,
  Run,
  Step,
  Value,
} from './types';
import { refsIn, resolveText, stepTitles } from './vars';

type Ctx = Map<Ref, Value>;
type Outcome = 'continue' | 'stop' | 'fail';

const MAX_ITEMS = 50;

function text(v: Value | undefined): string {
  if (v === undefined) return '';
  return typeof v === 'string' ? v : String(v.length);
}

export function test(op: Op, left: string, right: string): boolean {
  const a = left.trim().toLowerCase();
  const b = right.trim().toLowerCase();
  switch (op) {
    case 'matches':
      return a === b;
    case 'not_matches':
      return a !== b;
    case 'contains':
      return a.includes(b);
    case 'not_contains':
      return !a.includes(b);
    case 'starts_with':
      return a.startsWith(b);
    case 'not_starts_with':
      return !a.startsWith(b);
    case 'ends_with':
      return a.endsWith(b);
    case 'not_ends_with':
      return !a.endsWith(b);
    case 'empty':
      return a === '';
    case 'not_empty':
      return a !== '';
  }
}

function holds(c: Condition, ctx: Ctx): boolean {
  const right = NO_VALUE.includes(c.op) ? '' : resolveText(c.value, ctx);
  return test(c.op, text(ctx.get(c.data)), right);
}

/** OR across groups, AND inside a group. */
export function passes(groups: Groups, ctx: Ctx): boolean {
  return groups.some((g) => g.length > 0 && g.every((c) => holds(c, ctx)));
}

function clip(s: string, n = 70): string {
  const one = s.replace(/\s+/g, ' ').trim();
  return one.length > n ? one.slice(0, n - 1) + '…' : one;
}

function act(step: ActionStep, ctx: Ctx, title: string): LogEntry & { outcome: Outcome } {
  const def = ACTIONS[step.action];
  const keys = [
    'agent',
    'prompt',
    'channel',
    'message',
    'project',
    'task',
    'to',
    'subject',
    'body',
    'which',
  ] as const;
  const f = Object.fromEntries(keys.map((k) => [k, ''])) as Record<(typeof keys)[number], string>;
  const all = f as Record<string, string>;
  for (const fd of def.fields) all[fd.key] = resolveText(step.fields[fd.key] ?? '', ctx);

  const missing = def.fields.find((fd) => fd.required && !(all[fd.key] ?? '').trim());
  if (missing) {
    return {
      id: step.id,
      title,
      status: 'error',
      detail: `${missing.label} came out empty, so nothing was sent. Check the data it uses.`,
      outcome: 'fail',
    };
  }

  let outputs: Record<string, Value>;
  let detail: string;
  switch (step.action) {
    case 'ask_agent': {
      // The summary describes the data the prompt points at (the longest inserted value), not the instructions.
      const inserted = refsIn(step.fields.prompt ?? '')
        .map((r) => text(ctx.get(r)))
        .sort((a, b) => b.length - a.length)[0];
      outputs = classify(f.prompt, inserted || f.prompt);
      detail = `${f.agent} answered: category ${outputs.category}, priority ${outputs.priority}.`;
      break;
    }
    case 'slack_message':
      outputs = { text: f.message };
      detail = `Posted to ${f.channel}: "${clip(f.message)}"`;
      break;
    case 'add_task':
      outputs = { task: f.task };
      detail = `Added "${clip(f.task, 60)}" to ${f.project}.`;
      break;
    case 'send_email':
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.to.trim())) {
        return {
          id: step.id,
          title,
          status: 'error',
          detail: `"${clip(f.to, 40)}" is not an email address, so nothing was sent.`,
          outcome: 'fail',
        };
      }
      outputs = { to: f.to };
      detail = `Sent "${clip(f.subject, 50)}" to ${f.to}.`;
      break;
    case 'find_tasks': {
      const tasks = sampleTasks(f.project, f.which);
      outputs = { tasks, count: String(tasks.length) };
      detail = `Found ${tasks.length} ${tasks.length === 1 ? 'task' : 'tasks'} in ${f.project}.`;
      break;
    }
  }
  for (const [k, v] of Object.entries(outputs)) ctx.set(`${step.id}.${k}`, v);
  return { id: step.id, title, status: 'done', detail, outputs, outcome: 'continue' };
}

/** Runs a flow once against sample trigger data. Pure: same input, same run. */
export function runFlow(
  flow: Flow,
  input: Record<string, string>,
  opts: { id: string; at: string },
): Run {
  const titles = stepTitles(flow);
  const ctx: Ctx = new Map();
  const path: string[] = ['trigger'];
  for (const [k, v] of Object.entries(input)) ctx.set(`trigger.${k}`, v);

  const def = TRIGGERS[flow.trigger.kind];
  const log: LogEntry[] = [
    {
      id: 'trigger',
      title: def.title,
      status: 'done',
      detail:
        flow.trigger.kind === 'form_submitted'
          ? `${input.name || 'Someone'} sent ${flow.trigger.fields.form || 'the form'}.`
          : `Started for ${input.date}.`,
      outputs: { ...input },
    },
  ];

  const exec = (steps: Step[], c: Ctx, out: LogEntry[]): Outcome => {
    for (const s of steps) {
      path.push(s.id);
      const title = titles.get(s.id) ?? s.type;

      if (s.type === 'action') {
        const { outcome, ...entry } = act(s, c, title);
        out.push(entry);
        if (outcome !== 'continue') return outcome;
        continue;
      }

      if (s.type === 'filter') {
        if (passes(s.groups, c)) {
          out.push({
            id: s.id,
            title,
            status: 'done',
            detail: 'Conditions met, so the run continued.',
          });
        } else {
          out.push({
            id: s.id,
            title,
            status: 'stopped',
            detail: 'Conditions not met, so it stopped here.',
          });
          return 'stop';
        }
        continue;
      }

      if (s.type === 'branch') {
        const taken =
          s.paths.find((p) => !p.fallback && passes(p.groups, c)) ??
          s.paths.find((p) => p.fallback);
        if (!taken) {
          out.push({
            id: s.id,
            title,
            status: 'stopped',
            detail: 'No path matched and there is no Fallback, so the run ended here.',
          });
          return 'stop';
        }
        const children: LogEntry[] = [];
        const entry: LogEntry = {
          id: s.id,
          title,
          status: 'done',
          detail: taken.fallback
            ? `No condition matched, so it took the Fallback path "${taken.name}".`
            : `Took path "${taken.name}".`,
          children,
        };
        out.push(entry);
        path.push(`${s.id}/${taken.id}`);
        const result = exec(taken.steps, c, children);
        if (result !== 'continue') {
          entry.status = result === 'fail' ? 'error' : 'stopped';
          return result;
        }
        continue;
      }

      // Loop
      const items: Record<string, string>[] | string[] =
        s.source.mode === 'list'
          ? s.source.items.filter((i) => i.trim())
          : (() => {
              const v = c.get(s.source.ref);
              return Array.isArray(v) ? v : [];
            })();
      const children: LogEntry[] = [];
      const entry: LogEntry = { id: s.id, title, status: 'done', detail: '', children };
      out.push(entry);
      let skipped = 0;
      const list = items.slice(0, MAX_ITEMS);
      for (let i = 0; i < list.length; i++) {
        const item = list[i]!;
        const inner: Ctx = new Map(c);
        if (typeof item === 'string') inner.set(`${s.id}.item`, item);
        else for (const [k, v] of Object.entries(item)) inner.set(`${s.id}.item.${k}`, v);
        const label = typeof item === 'string' ? item : (item.title ?? `Item ${i + 1}`);
        const iterLog: LogEntry[] = [];
        const result = exec(s.steps, inner, iterLog);
        if (result === 'stop') skipped++;
        children.push({
          id: `${s.id}#${i + 1}`,
          title: `Item ${i + 1}: ${clip(label, 50)}`,
          status: result === 'continue' ? 'done' : result === 'stop' ? 'skipped' : 'error',
          detail: result === 'stop' ? 'Skipped: a step inside stopped this item.' : '',
          children: iterLog,
        });
        if (result === 'fail') {
          entry.status = 'error';
          entry.detail = `Failed on item ${i + 1} of ${list.length}.`;
          return 'fail';
        }
      }
      entry.detail =
        list.length === 0
          ? 'The list was empty, so nothing ran inside the loop.'
          : `Ran for ${list.length} ${list.length === 1 ? 'item' : 'items'}` +
            (skipped ? `, ${skipped} skipped.` : '.');
    }
    return 'continue';
  };

  const result = exec(flow.steps, ctx, log);
  const status = result === 'fail' ? 'failed' : result === 'stop' ? 'stopped' : 'succeeded';
  const agentCalls = path.filter((id) => {
    const s = flow.steps.find((x) => x.id === id);
    return s?.type === 'action' && s.action === 'ask_agent';
  }).length;
  return {
    id: opts.id,
    flowId: flow.id,
    at: opts.at,
    // Plausible timing: each step costs a little, the agent costs most, and longer input takes longer to read.
    ms: 240 + path.length * 110 + agentCalls * (1100 + (JSON.stringify(input).length % 9) * 90),
    status,
    input: { ...input },
    log,
    path,
  };
}
