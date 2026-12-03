import { ACTIONS, CONTROLS, TRIGGERS, type App } from '@/domain/catalog';
import type { Flow, Groups, Op, Step } from '@/domain/types';
import { refName, segments } from '@/domain/vars';
import type { IconName } from './Icon';

export const OPS: { op: Op; label: string }[] = [
  { op: 'contains', label: 'contains' },
  { op: 'not_contains', label: 'does not contain' },
  { op: 'matches', label: 'matches' },
  { op: 'not_matches', label: 'does not match' },
  { op: 'starts_with', label: 'starts with' },
  { op: 'not_starts_with', label: 'does not start with' },
  { op: 'ends_with', label: 'ends with' },
  { op: 'not_ends_with', label: 'does not end with' },
  { op: 'empty', label: 'is empty' },
  { op: 'not_empty', label: 'is not empty' },
];

export const opLabel = (op: Op) => OPS.find((o) => o.op === op)?.label ?? op;

export const APP_ICON: Record<App, IconName> = {
  taskade: 'taskade',
  agent: 'agent',
  slack: 'slack',
  gmail: 'gmail',
  control: 'branch',
  form: 'form',
  clock: 'clock',
};

export function stepApp(step: Step): App {
  return step.type === 'action' ? ACTIONS[step.action].app : 'control';
}

export function stepIcon(step: Step): IconName {
  if (step.type === 'action') return APP_ICON[ACTIONS[step.action].app];
  return step.type;
}

export function stepKindLabel(step: Step): string {
  return step.type === 'action' ? ACTIONS[step.action].title : CONTROLS[step.type].title;
}

/** Text with @ tokens shown as their names, for one-line summaries. */
export function plain(flow: Flow, text: string): string {
  return segments(text)
    .map((s) => ('ref' in s ? `@${refName(flow, s.ref)}` : s.text))
    .join('')
    .replace(/\s+/g, ' ')
    .trim();
}

export function conditionText(flow: Flow, groups: Groups): string {
  const first = groups[0]?.[0];
  if (!first || !first.data) return 'No condition yet';
  const total = groups.flat().length;
  const value =
    first.op === 'empty' || first.op === 'not_empty' ? '' : ` "${plain(flow, first.value)}"`;
  const more = total > 1 ? ` and ${total - 1} more` : '';
  return `${refName(flow, first.data)} ${opLabel(first.op)}${value}${more}`;
}

export function summary(flow: Flow, step: Step): string {
  switch (step.type) {
    case 'action': {
      const f = step.fields;
      switch (step.action) {
        case 'ask_agent':
          return f.agent || 'Choose an agent';
        case 'slack_message':
          return f.message ? `${f.channel}: ${plain(flow, f.message)}` : (f.channel ?? '');
        case 'add_task':
          return f.task ? `${plain(flow, f.task)} in ${f.project}` : `In ${f.project}`;
        case 'send_email':
          return f.to ? `To ${plain(flow, f.to)}` : 'No recipient yet';
        case 'find_tasks':
          return `${f.which} in ${f.project}`;
      }
      return '';
    }
    case 'branch':
      return `${step.paths.length} paths, checked top to bottom`;
    case 'loop':
      if (step.source.mode === 'list') {
        const n = step.source.items.filter((i) => i.trim()).length;
        return `For each of ${n} ${n === 1 ? 'item' : 'items'} in a list`;
      }
      return step.source.ref
        ? `For each item in @${refName(flow, step.source.ref)}`
        : 'Pick a list to loop over';
    case 'filter':
      return `Continue if ${conditionText(flow, step.groups)}`;
  }
}

export function triggerSummary(flow: Flow): string {
  const t = flow.trigger;
  return t.kind === 'form_submitted' ? (t.fields.form ?? '') : `Every day at ${t.fields.time}`;
}

export function triggerTitle(flow: Flow): string {
  return TRIGGERS[flow.trigger.kind].title;
}

export function when(iso: string): string {
  const d = new Date(iso);
  const today = new Date();
  const sameDay = d.toDateString() === today.toDateString();
  const time = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  if (sameDay) return `Today, ${time}`;
  const y = new Date(today);
  y.setDate(today.getDate() - 1);
  if (d.toDateString() === y.toDateString()) return `Yesterday, ${time}`;
  return `${d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}, ${time}`;
}

export function seconds(ms: number): string {
  return `${(ms / 1000).toFixed(1)}s`;
}
