import { describe, expect, it } from 'vitest';
import { SAMPLES, overdueNudges, routeRequests } from './seed';
import { passes, runFlow, test as check } from './run';
import { ROOT, findStep, insertStep, locate, moveStep, removeStep, updateStep } from './tree';
import type { Flow, LogEntry, Step } from './types';
import { errorsOf, validate } from './validate';
import { refsIn, resolveText, segments, stepTitles, varsAt } from './vars';

const AT = { id: 'run-1', at: '2026-12-03T09:00:00.000Z' };
const sample = (label: string) => SAMPLES.form_submitted!.find((s) => s.label === label)!.input;
const flat = (log: LogEntry[]): LogEntry[] => log.flatMap((e) => [e, ...flat(e.children ?? [])]);

describe('tree', () => {
  it('finds steps inside branch paths and loops', () => {
    expect(locate(routeRequests.steps, 'billing-task')).toEqual({ cid: 'route/billing', index: 0 });
    expect(locate(overdueNudges.steps, 'nudge')).toEqual({ cid: 'each', index: 1 });
    expect(findStep(overdueNudges.steps, 'has-owner')?.type).toBe('filter');
  });

  it('moves, inserts and removes without touching other containers', () => {
    const moved = moveStep(routeRequests.steps, ROOT, 2, 0);
    expect(moved.map((s) => s.id)).toEqual(['reply', 'agent', 'route']);
    expect(moved[2]).toBe(routeRequests.steps[1]);

    const extra: Step = { id: 'x', type: 'filter', groups: [] };
    const inserted = insertStep(routeRequests.steps, 'route/urgent', 1, extra);
    expect(findStep(inserted, 'x')).toBe(extra);
    expect(routeRequests.steps).not.toBe(inserted);

    const removed = removeStep(inserted, 'x');
    expect(findStep(removed, 'x')).toBeNull();
  });

  it('updates a nested step in place', () => {
    const next = updateStep(overdueNudges.steps, 'nudge', (s) =>
      s.type === 'action' ? { ...s, fields: { ...s.fields, subject: 'Hi' } } : s,
    );
    const nudge = findStep(next, 'nudge');
    expect(nudge?.type === 'action' && nudge.fields.subject).toBe('Hi');
  });
});

describe('variables', () => {
  it('parses and resolves @ tokens', () => {
    const t = 'Hi {{trigger.name}}, from {{trigger.company}}';
    expect(refsIn(t)).toEqual(['trigger.name', 'trigger.company']);
    expect(segments(t)).toEqual([
      { text: 'Hi ' },
      { ref: 'trigger.name' },
      { text: ', from ' },
      { ref: 'trigger.company' },
    ]);
    expect(resolveText(t, new Map([['trigger.name', 'Ana']]))).toBe('Hi Ana, from ');
  });

  it('offers only data from earlier steps on the same route', () => {
    const atAgent = varsAt(routeRequests, 'agent').map((v) => v.ref);
    expect(atAgent).toContain('trigger.message');
    expect(atAgent).not.toContain('agent.priority');

    const inPath = varsAt(routeRequests, 'alert').map((v) => v.ref);
    expect(inPath).toContain('agent.summary');

    // Outputs inside a path are not visible after the Branch.
    const afterBranch = varsAt(routeRequests, 'reply').map((v) => v.ref);
    expect(afterBranch).not.toContain('billing-task.task');
  });

  it('exposes the current item inside a loop', () => {
    const refs = varsAt(overdueNudges, 'nudge').map((v) => v.ref);
    expect(refs).toEqual(
      expect.arrayContaining(['each.item.email', 'each.item.title', 'find.tasks']),
    );
    expect(varsAt(overdueNudges, 'find').map((v) => v.ref)).not.toContain('each.item.email');
  });

  it('numbers repeated actions', () => {
    const titles = stepTitles(routeRequests);
    expect(titles.get('billing-task')).toBe('Add task 1');
    expect(titles.get('inbox-task')).toBe('Add task 2');
    expect(titles.get('agent')).toBe('Ask Agent');
  });
});

describe('validation', () => {
  it('passes the sample flows', () => {
    expect(errorsOf(validate(routeRequests))).toEqual([]);
    expect(errorsOf(validate(overdueNudges))).toEqual([]);
  });

  it('flags data that no longer exists after a step is dragged above its source', () => {
    const broken: Flow = { ...routeRequests, steps: moveStep(routeRequests.steps, ROOT, 1, 0) };
    const errors = errorsOf(validate(broken));
    expect(errors.some((e) => e.at === 'route' && /Ask Agent · Priority/.test(e.message))).toBe(
      true,
    );
  });

  it('requires fields, conditions and a last-position Fallback', () => {
    const flow: Flow = {
      ...routeRequests,
      steps: [
        { id: 'a', type: 'action', action: 'add_task', fields: { project: '', task: '' } },
        {
          id: 'b',
          type: 'branch',
          paths: [
            { id: 'f', name: 'Other', fallback: true, groups: [], steps: [] },
            { id: 'p', name: 'One', fallback: false, groups: [], steps: [] },
          ],
        },
      ],
    };
    const issues = validate(flow);
    const msgs = issues.map((i) => i.message);
    expect(msgs).toContain('Project is required.');
    expect(msgs).toContain('Path "One" needs a condition.');
    expect(msgs.some((m) => /Fallback path must be the last/.test(m))).toBe(true);
    expect(issues.filter((i) => i.level === 'warning').length).toBeGreaterThan(0);
  });

  it('warns when a Branch has no Fallback', () => {
    const route = routeRequests.steps[1];
    if (route?.type !== 'branch') throw new Error('seed changed');
    const flow = updateStep(routeRequests.steps, 'route', () => ({
      ...route,
      paths: route.paths.filter((p) => !p.fallback),
    }));
    const w = validate({ ...routeRequests, steps: flow }).find((i) => i.level === 'warning');
    expect(w?.message).toMatch(/No Fallback/);
  });
});

describe('conditions', () => {
  it('implements every operator, ignoring case and outer spaces', () => {
    expect(check('matches', ' Billing ', 'billing')).toBe(true);
    expect(check('not_matches', 'billing', 'bug')).toBe(true);
    expect(check('contains', 'this is URGENT', 'urgent')).toBe(true);
    expect(check('not_contains', 'calm', 'urgent')).toBe(true);
    expect(check('starts_with', 'support@x.com', 'support@')).toBe(true);
    expect(check('not_starts_with', 'sales@x.com', 'support@')).toBe(true);
    expect(check('ends_with', 'uni.edu', '.edu')).toBe(true);
    expect(check('not_ends_with', 'uni.com', '.edu')).toBe(true);
    expect(check('empty', '  ', '')).toBe(true);
    expect(check('not_empty', 'x', '')).toBe(true);
  });

  it('ORs groups and ANDs inside a group', () => {
    const ctx = new Map([
      ['a', 'web'],
      ['b', ''],
    ]);
    const c = (data: string, op: 'matches' | 'empty', value = '') => ({
      id: data,
      data,
      op,
      value,
    });
    expect(passes([[c('a', 'matches', 'web'), c('b', 'empty')]], ctx)).toBe(true);
    expect(passes([[c('a', 'matches', 'referral')], [c('b', 'empty')]], ctx)).toBe(true);
    expect(passes([[c('a', 'matches', 'referral'), c('b', 'empty')]], ctx)).toBe(false);
    expect(passes([], ctx)).toBe(false);
  });
});

describe('test runs', () => {
  it('routes an urgent request to Slack, then replies', () => {
    const run = runFlow(routeRequests, sample('Site is down'), AT);
    expect(run.status).toBe('succeeded');
    expect(run.path).toEqual(['trigger', 'agent', 'route', 'route/urgent', 'alert', 'reply']);
    const alert = flat(run.log).find((e) => e.id === 'alert')!;
    expect(alert.detail).toMatch(
      /^Posted to #critical: "Urgent from Brightline: Our client portal is down/,
    );
  });

  it('routes billing and everything else down their own paths', () => {
    expect(runFlow(routeRequests, sample('Invoice question'), AT).path).toContain('route/billing');
    const other = runFlow(routeRequests, sample('General question'), AT);
    expect(other.path).toContain('route/other');
    expect(flat(other.log).find((e) => e.id === 'route')!.detail).toMatch(/Fallback/);
  });

  it('fails clearly when an email address comes out wrong', () => {
    const run = runFlow(
      routeRequests,
      { ...sample('General question'), email: 'ana at fernway' },
      AT,
    );
    expect(run.status).toBe('failed');
    const reply = flat(run.log).find((e) => e.id === 'reply')!;
    expect(reply.status).toBe('error');
    expect(reply.detail).toMatch(/not an email address/);
  });

  it('loops over found tasks and lets Filter Data skip one item', () => {
    const run = runFlow(overdueNudges, { date: '2026-12-03' }, AT);
    expect(run.status).toBe('succeeded');
    const loop = flat(run.log).find((e) => e.id === 'each')!;
    expect(loop.detail).toBe('Ran for 3 items, 1 skipped.');
    expect(loop.children!.map((c) => c.status)).toEqual(['done', 'skipped', 'done']);
    const sent = flat(run.log)
      .filter((e) => e.id === 'nudge')
      .map((e) => e.detail);
    expect(sent).toEqual([
      'Sent "Overdue: Send welcome pack to Brightline" to maya@northwind.studio.',
      'Sent "Overdue: Set up shared drive for Kettle & Co" to luis@northwind.studio.',
    ]);
  });

  it('stops at a top-level Filter Data that does not pass', () => {
    const flow: Flow = {
      ...routeRequests,
      steps: [
        {
          id: 'only-big',
          type: 'filter',
          groups: [[{ id: 'c', data: 'trigger.company', op: 'matches', value: 'Acme' }]],
        },
        ...routeRequests.steps,
      ],
    };
    const run = runFlow(flow, sample('Site is down'), AT);
    expect(run.status).toBe('stopped');
    expect(run.path).toEqual(['trigger', 'only-big']);
  });
});
