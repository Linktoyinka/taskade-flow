import type { ActionKind, StepType, TriggerKind, Value } from './types';

export type App = 'taskade' | 'agent' | 'slack' | 'gmail' | 'control' | 'form' | 'clock';

export interface FieldDef {
  key: string;
  label: string;
  required?: boolean;
  /** Free text that can hold @ variables. */
  kind: 'text' | 'longtext' | 'select';
  options?: string[];
  placeholder?: string;
  help?: string;
}

export interface OutputDef {
  key: string;
  label: string;
  /** A list output can feed a Loop; `itemFields` are what each item carries. */
  list?: { label: string; key: string }[];
}

interface Def {
  title: string;
  app: App;
  blurb: string;
  fields: FieldDef[];
  outputs: OutputDef[];
}

export const PROJECTS = ['General inbox', 'Billing', 'Client onboarding', 'Bugs'];
export const AGENTS = ['Support triage agent', 'Onboarding coach'];

export const TRIGGERS: Record<TriggerKind, Def> = {
  form_submitted: {
    title: 'Form submitted',
    app: 'form',
    blurb: 'Runs when someone sends a form in your app',
    fields: [
      {
        key: 'form',
        label: 'Form',
        kind: 'select',
        required: true,
        options: ['Client request form', 'Contact form'],
      },
    ],
    outputs: [
      { key: 'name', label: 'Name' },
      { key: 'email', label: 'Email' },
      { key: 'company', label: 'Company' },
      { key: 'message', label: 'Message' },
    ],
  },
  schedule: {
    title: 'Every day',
    app: 'clock',
    blurb: 'Runs once a day at the time you pick',
    fields: [
      {
        key: 'time',
        label: 'Time',
        kind: 'select',
        required: true,
        options: ['08:00', '09:00', '12:00', '17:00'],
      },
    ],
    outputs: [{ key: 'date', label: 'Date' }],
  },
};

export const ACTIONS: Record<ActionKind, Def> = {
  ask_agent: {
    title: 'Ask Agent',
    app: 'agent',
    blurb: 'Your AI agent reads the input and answers in fields',
    fields: [
      { key: 'agent', label: 'Agent', kind: 'select', required: true, options: AGENTS },
      {
        key: 'prompt',
        label: 'Prompt',
        kind: 'longtext',
        required: true,
        placeholder: 'What should the agent do? Type @ to insert data',
      },
    ],
    outputs: [
      { key: 'category', label: 'Category' },
      { key: 'priority', label: 'Priority' },
      { key: 'summary', label: 'Summary' },
    ],
  },
  slack_message: {
    title: 'Send Slack message',
    app: 'slack',
    blurb: 'Post to a channel',
    fields: [
      {
        key: 'channel',
        label: 'Channel',
        kind: 'select',
        required: true,
        options: ['#critical', '#support', '#sales'],
      },
      {
        key: 'message',
        label: 'Message',
        kind: 'longtext',
        required: true,
        placeholder: 'Type @ to insert data',
      },
    ],
    outputs: [{ key: 'text', label: 'Posted text' }],
  },
  add_task: {
    title: 'Add task',
    app: 'taskade',
    blurb: 'Add a task to a project',
    fields: [
      { key: 'project', label: 'Project', kind: 'select', required: true, options: PROJECTS },
      {
        key: 'task',
        label: 'Task',
        kind: 'text',
        required: true,
        placeholder: 'Type @ to insert data',
      },
    ],
    outputs: [{ key: 'task', label: 'Task' }],
  },
  send_email: {
    title: 'Send email',
    app: 'gmail',
    blurb: 'Send from your connected Gmail',
    fields: [
      {
        key: 'to',
        label: 'To',
        kind: 'text',
        required: true,
        placeholder: 'Type @ to insert data',
      },
      { key: 'subject', label: 'Subject', kind: 'text', required: true },
      { key: 'body', label: 'Body', kind: 'longtext', required: true },
    ],
    outputs: [{ key: 'to', label: 'Sent to' }],
  },
  find_tasks: {
    title: 'Find tasks',
    app: 'taskade',
    blurb: 'Return tasks from a project as a list',
    fields: [
      { key: 'project', label: 'Project', kind: 'select', required: true, options: PROJECTS },
      {
        key: 'which',
        label: 'Tasks to return',
        kind: 'select',
        required: true,
        options: ['Overdue tasks', 'All open tasks'],
      },
    ],
    outputs: [
      {
        key: 'tasks',
        label: 'Tasks',
        list: [
          { key: 'title', label: 'Title' },
          { key: 'assignee', label: 'Assignee' },
          { key: 'email', label: 'Assignee email' },
          { key: 'due', label: 'Due' },
        ],
      },
      { key: 'count', label: 'Count' },
    ],
  },
};

export const CONTROLS: Record<Exclude<StepType, 'action'>, { title: string; blurb: string }> = {
  branch: { title: 'Branch', blurb: 'Split into paths by conditions' },
  loop: { title: 'Loop', blurb: 'Repeat steps for each item in a list' },
  filter: { title: 'Filter Data', blurb: 'Continue only when conditions are met' },
};

export const MAX_PATHS = 7;

/** Sample tasks for Find tasks, so a test run has real items to loop over. */
const TASKS: Record<string, Record<string, string>[]> = {
  'Client onboarding': [
    {
      title: 'Send welcome pack to Brightline',
      assignee: 'Maya Chen',
      email: 'maya@northwind.studio',
      due: '2 Dec',
      overdue: 'yes',
    },
    {
      title: 'Kickoff call notes for Orbit Labs',
      assignee: 'Unassigned',
      email: '',
      due: '1 Dec',
      overdue: 'yes',
    },
    {
      title: 'Set up shared drive for Kettle & Co',
      assignee: 'Luis Ortega',
      email: 'luis@northwind.studio',
      due: '30 Nov',
      overdue: 'yes',
    },
    {
      title: 'Collect brand assets from Fernway',
      assignee: 'Maya Chen',
      email: 'maya@northwind.studio',
      due: '9 Dec',
      overdue: 'no',
    },
  ],
};

export function sampleTasks(project: string, which: string): Record<string, string>[] {
  const all = TASKS[project] ?? [];
  const picked = which === 'Overdue tasks' ? all.filter((t) => t.overdue === 'yes') : all;
  return picked.map((t) => ({
    title: t.title ?? '',
    assignee: t.assignee ?? '',
    email: t.email ?? '',
    due: t.due ?? '',
  }));
}

/**
 * Stand-in for the agent: a few keyword rules give stable, explainable answers
 * so every Branch path can be tested from the sample requests.
 */
export function classify(text: string, subject = text): Record<string, Value> {
  const t = text.toLowerCase();
  const category = /invoice|refund|charge|billing|payment/.test(t)
    ? 'billing'
    : /down|broken|error|crash|cannot log|can't log/.test(t)
      ? 'bug'
      : 'question';
  const priority = /urgent|asap|down|today|right now|blocked/.test(t) ? 'urgent' : 'normal';
  const firstSentence = subject.trim().split(/(?<=[.!?])\s/)[0] ?? subject;
  const summary = firstSentence.length > 90 ? firstSentence.slice(0, 87) + '...' : firstSentence;
  return { category, priority, summary };
}
