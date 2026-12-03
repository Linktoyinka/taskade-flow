import type { Flow } from './types';

export const WORKSPACE = 'Northwind Studio';

export const routeRequests: Flow = {
  id: 'route-requests',
  name: 'Route client requests',
  enabled: true,
  trigger: { kind: 'form_submitted', fields: { form: 'Client request form' } },
  steps: [
    {
      id: 'agent',
      type: 'action',
      action: 'ask_agent',
      fields: {
        agent: 'Support triage agent',
        prompt:
          'Read this request from {{trigger.company}} and give its category, priority and a one line summary: {{trigger.message}}',
      },
    },
    {
      id: 'route',
      type: 'branch',
      paths: [
        {
          id: 'urgent',
          name: 'Urgent',
          fallback: false,
          groups: [[{ id: 'c1', data: 'agent.priority', op: 'contains', value: 'urgent' }]],
          steps: [
            {
              id: 'alert',
              type: 'action',
              action: 'slack_message',
              fields: {
                channel: '#critical',
                message: 'Urgent from {{trigger.company}}: {{agent.summary}}',
              },
            },
          ],
        },
        {
          id: 'billing',
          name: 'Billing',
          fallback: false,
          groups: [[{ id: 'c2', data: 'agent.category', op: 'matches', value: 'billing' }]],
          steps: [
            {
              id: 'billing-task',
              type: 'action',
              action: 'add_task',
              fields: { project: 'Billing', task: '{{trigger.company}}: {{agent.summary}}' },
            },
          ],
        },
        {
          id: 'other',
          name: 'Everything else',
          fallback: true,
          groups: [],
          steps: [
            {
              id: 'inbox-task',
              type: 'action',
              action: 'add_task',
              fields: { project: 'General inbox', task: '{{trigger.company}}: {{agent.summary}}' },
            },
          ],
        },
      ],
    },
    {
      id: 'reply',
      type: 'action',
      action: 'send_email',
      fields: {
        to: '{{trigger.email}}',
        subject: 'We have your request',
        body: 'Hi {{trigger.name}}, thanks for writing in. Our team has your request and will reply today.',
      },
    },
  ],
};

export const overdueNudges: Flow = {
  id: 'overdue-nudges',
  name: 'Overdue task nudges',
  enabled: false,
  trigger: { kind: 'schedule', fields: { time: '09:00' } },
  steps: [
    {
      id: 'find',
      type: 'action',
      action: 'find_tasks',
      fields: { project: 'Client onboarding', which: 'Overdue tasks' },
    },
    {
      id: 'each',
      type: 'loop',
      source: { mode: 'variable', ref: 'find.tasks' },
      steps: [
        {
          id: 'has-owner',
          type: 'filter',
          groups: [[{ id: 'c3', data: 'each.item.email', op: 'not_empty', value: '' }]],
        },
        {
          id: 'nudge',
          type: 'action',
          action: 'send_email',
          fields: {
            to: '{{each.item.email}}',
            subject: 'Overdue: {{each.item.title}}',
            body: 'Hi {{each.item.assignee}}, "{{each.item.title}}" was due {{each.item.due}}. Can you update it today?',
          },
        },
      ],
    },
  ],
};

export const SEED: Flow[] = [routeRequests, overdueNudges];

/** Test data for each trigger; the form samples cover every Branch path. */
export const SAMPLES: Record<string, { label: string; input: Record<string, string> }[]> = {
  form_submitted: [
    {
      label: 'Site is down',
      input: {
        name: 'Priya Raman',
        email: 'priya@brightline.co',
        company: 'Brightline',
        message: 'Our client portal is down and customers cannot log in. Please help today.',
      },
    },
    {
      label: 'Invoice question',
      input: {
        name: 'Tom Okafor',
        email: 'tom@kettleandco.com',
        company: 'Kettle & Co',
        message: 'We were charged twice on the November invoice. Can you refund one of them?',
      },
    },
    {
      label: 'General question',
      input: {
        name: 'Ana Silva',
        email: 'ana@fernway.io',
        company: 'Fernway',
        message: 'Can we add two more people to our shared project next month?',
      },
    },
  ],
  schedule: [{ label: 'Today', input: { date: '' } }],
};
