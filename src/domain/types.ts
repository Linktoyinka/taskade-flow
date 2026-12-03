/** A reference to data produced earlier in the flow, e.g. `trigger.message` or `agent.priority`. */
export type Ref = string;

/** Condition operators, named as in Taskade's Branch and Filter Data settings. */
export type Op =
  | 'matches'
  | 'not_matches'
  | 'contains'
  | 'not_contains'
  | 'starts_with'
  | 'not_starts_with'
  | 'ends_with'
  | 'not_ends_with'
  | 'empty'
  | 'not_empty';

export interface Condition {
  id: string;
  /** The data being checked; empty until the user picks a variable. */
  data: Ref;
  op: Op;
  /** May contain `{{ref}}` tokens, inserted with @. */
  value: string;
}

/** Groups are OR'd together; the conditions inside one group are AND'd. */
export type Groups = Condition[][];

export type TriggerKind = 'form_submitted' | 'schedule';

export interface Trigger {
  kind: TriggerKind;
  fields: Record<string, string>;
}

export type ActionKind = 'ask_agent' | 'slack_message' | 'add_task' | 'send_email' | 'find_tasks';

export interface ActionStep {
  id: string;
  type: 'action';
  action: ActionKind;
  fields: Record<string, string>;
}

export interface BranchPath {
  id: string;
  name: string;
  fallback: boolean;
  groups: Groups;
  steps: Step[];
}

export interface BranchStep {
  id: string;
  type: 'branch';
  paths: BranchPath[];
}

export type LoopSource = { mode: 'variable'; ref: Ref } | { mode: 'list'; items: string[] };

export interface LoopStep {
  id: string;
  type: 'loop';
  source: LoopSource;
  steps: Step[];
}

export interface FilterStep {
  id: string;
  type: 'filter';
  groups: Groups;
}

export type Step = ActionStep | BranchStep | LoopStep | FilterStep;
export type StepType = Step['type'];

export interface Flow {
  id: string;
  name: string;
  enabled: boolean;
  trigger: Trigger;
  steps: Step[];
}

/** Values flowing through a run: text, or a list of records (from Find tasks). */
export type Value = string | Record<string, string>[];

export type LogStatus = 'done' | 'skipped' | 'stopped' | 'error';

export interface LogEntry {
  /** Step id, or `trigger`; iterations use `<loopId>#<n>`. */
  id: string;
  title: string;
  status: LogStatus;
  detail: string;
  outputs?: Record<string, Value>;
  children?: LogEntry[];
}

export type RunStatus = 'succeeded' | 'stopped' | 'failed';

export interface Run {
  id: string;
  flowId: string;
  at: string;
  ms: number;
  status: RunStatus;
  input: Record<string, string>;
  log: LogEntry[];
  /** Ids of every step the run reached, in order, for the canvas replay. */
  path: string[];
}
