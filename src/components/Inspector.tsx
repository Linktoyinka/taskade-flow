'use client';

import { useCallback, useEffect, useRef } from 'react';
import { ACTIONS, MAX_PATHS, TRIGGERS } from '@/domain/catalog';
import { emptyCondition, uid } from '@/domain/editor';
import { findStep, locate, getContainer, updateStep } from '@/domain/tree';
import type { BranchPath, Flow, Groups, Step, TriggerKind } from '@/domain/types';
import type { Issue } from '@/domain/validate';
import { NO_VALUE } from '@/domain/validate';
import { refName, stepTitles, varsAt, type Var } from '@/domain/vars';
import { Icon } from './Icon';
import { OPS, stepApp, stepIcon, stepKindLabel } from './meta';
import { TokenInput } from './TokenInput';
import s from './Inspector.module.css';

type Edit = (fn: (f: Flow) => Flow, key?: string) => void;

interface Props {
  flow: Flow;
  selected: string;
  issues: Issue[];
  edit: Edit;
  onClose: () => void;
  onRemove: (id: string) => void;
  onDuplicate: (id: string) => void;
  onShift: (id: string, dir: -1 | 1) => void;
}

export function Inspector(p: Props) {
  const head = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    head.current?.focus({ preventScroll: true });
  }, [p.selected]);

  const own = p.issues.filter((i) => i.at === p.selected);
  const issueList = own.length > 0 && (
    <ul className={s.issues} aria-label="Problems with this step">
      {own.map((i, n) => (
        <li key={n} data-level={i.level}>
          <Icon name="alert" size={15} />
          {i.message}
        </li>
      ))}
    </ul>
  );

  if (p.selected === 'trigger') {
    const t = p.flow.trigger;
    const def = TRIGGERS[t.kind];
    const setTrigger = (fn: (tr: Flow['trigger']) => Flow['trigger'], key?: string) =>
      p.edit((f) => ({ ...f, trigger: fn(f.trigger) }), key);
    return (
      <div className={s.panel}>
        <header className={s.head}>
          <span className={s.tile} data-app={t.kind === 'schedule' ? 'clock' : 'form'}>
            <Icon name={t.kind === 'schedule' ? 'clock' : 'form'} size={17} />
          </span>
          <div className={s.headText}>
            <span className={s.kind}>Trigger</span>
            <h2 ref={head} tabIndex={-1}>
              {def.title}
            </h2>
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-icon"
            onClick={p.onClose}
            aria-label="Close settings"
          >
            <Icon name="x" />
          </button>
        </header>
        <div className={s.body}>
          {issueList}
          <div className={s.field}>
            <label htmlFor="trigger-kind">Starts when</label>
            <select
              id="trigger-kind"
              className="select"
              value={t.kind}
              onChange={(e) => {
                const kind = e.target.value as TriggerKind;
                const fields: Record<string, string> = {};
                for (const f of TRIGGERS[kind].fields) fields[f.key] = f.options?.[0] ?? '';
                setTrigger(() => ({ kind, fields }));
              }}
            >
              {(Object.keys(TRIGGERS) as TriggerKind[]).map((k) => (
                <option key={k} value={k}>
                  {TRIGGERS[k].title}
                </option>
              ))}
            </select>
            <p className={s.help}>{def.blurb}.</p>
          </div>
          {def.fields.map((f) => (
            <div className={s.field} key={f.key}>
              <label htmlFor={`trigger-${f.key}`}>{f.label}</label>
              <select
                id={`trigger-${f.key}`}
                className="select"
                value={t.fields[f.key] ?? ''}
                onChange={(e) =>
                  setTrigger((tr) => ({ ...tr, fields: { ...tr.fields, [f.key]: e.target.value } }))
                }
              >
                {f.options?.map((o) => (
                  <option key={o}>{o}</option>
                ))}
              </select>
            </div>
          ))}
          <Outputs labels={def.outputs.map((o) => o.label)} />
        </div>
      </div>
    );
  }

  const step = findStep(p.flow.steps, p.selected);
  if (!step) return null;
  const title = stepTitles(p.flow).get(step.id) ?? '';
  const vars = varsAt(p.flow, step.id);
  const editStep = (fn: (x: Step) => Step, key?: string) =>
    p.edit(
      (f) => ({ ...f, steps: updateStep(f.steps, step.id, fn) }),
      key ? `${step.id}:${key}` : undefined,
    );
  const at = locate(p.flow.steps, step.id);
  const siblings = at ? (getContainer(p.flow.steps, at.cid)?.length ?? 0) : 0;
  const invalid = (field: string) => own.some((i) => i.field === field && i.level === 'error');

  return (
    <div className={s.panel}>
      <header className={s.head}>
        <span className={s.tile} data-app={stepApp(step)}>
          <Icon name={stepIcon(step)} size={17} />
        </span>
        <div className={s.headText}>
          <span className={s.kind}>{step.type === 'action' ? 'Action' : 'Control'}</span>
          <h2 ref={head} tabIndex={-1}>
            {title}
          </h2>
        </div>
        <button
          type="button"
          className="btn btn-ghost btn-icon"
          onClick={p.onClose}
          aria-label="Close settings"
        >
          <Icon name="x" />
        </button>
      </header>

      <div className={s.body}>
        {issueList}

        {step.type === 'action' &&
          ACTIONS[step.action].fields.map((f) => {
            const id = `${step.id}-${f.key}`;
            const value = step.fields[f.key] ?? '';
            const set = (v: string) =>
              editStep(
                (x) => (x.type === 'action' ? { ...x, fields: { ...x.fields, [f.key]: v } } : x),
                f.key,
              );
            return (
              <div className={s.field} key={f.key}>
                <label id={`${id}-label`} htmlFor={id}>
                  {f.label}
                  {f.required && <span className={s.req}> *</span>}
                </label>
                {f.kind === 'select' ? (
                  <select
                    id={id}
                    className="select"
                    value={value}
                    onChange={(e) => set(e.target.value)}
                  >
                    {f.options?.map((o) => (
                      <option key={o}>{o}</option>
                    ))}
                  </select>
                ) : (
                  <TokenField
                    id={id}
                    flow={p.flow}
                    value={value}
                    onChange={set}
                    vars={vars}
                    multiline={f.kind === 'longtext'}
                    placeholder={f.placeholder ?? 'Type @ to insert data'}
                    invalid={invalid(f.key)}
                  />
                )}
              </div>
            );
          })}

        {step.type === 'action' && (
          <Outputs labels={ACTIONS[step.action].outputs.map((o) => o.label)} />
        )}

        {step.type === 'filter' && (
          <>
            <p className={s.lead}>The run continues only when these conditions are met.</p>
            <Conditions
              idPrefix={step.id}
              flow={p.flow}
              groups={step.groups}
              vars={vars}
              onChange={(groups, key) =>
                editStep((x) => (x.type === 'filter' ? { ...x, groups } : x), key)
              }
            />
          </>
        )}

        {step.type === 'branch' && (
          <BranchForm step={step} flow={p.flow} vars={vars} editStep={editStep} />
        )}

        {step.type === 'loop' && (
          <LoopForm
            step={step}
            flow={p.flow}
            vars={vars}
            editStep={editStep}
            invalid={invalid('source')}
          />
        )}
      </div>

      <footer className={s.foot}>
        <button
          type="button"
          className="btn btn-sm btn-ghost btn-icon"
          onClick={() => p.onShift(step.id, -1)}
          disabled={!at || at.index === 0}
          aria-label="Move up"
          title="Move up"
        >
          <Icon name="up" size={16} />
        </button>
        <button
          type="button"
          className="btn btn-sm btn-ghost btn-icon"
          onClick={() => p.onShift(step.id, 1)}
          disabled={!at || at.index >= siblings - 1}
          aria-label="Move down"
          title="Move down"
        >
          <Icon name="down" size={16} />
        </button>
        <span className={s.spacer} />
        <button type="button" className="btn btn-sm" onClick={() => p.onDuplicate(step.id)}>
          <Icon name="copy" size={15} /> Duplicate
        </button>
        <button type="button" className="btn btn-sm btn-danger" onClick={() => p.onRemove(step.id)}>
          <Icon name="trash" size={15} /> Delete
        </button>
      </footer>
      <span className="sr-only">{stepKindLabel(step)}</span>
    </div>
  );
}

function Outputs({ labels }: { labels: string[] }) {
  return (
    <div className={s.outputs}>
      <span className={s.outLabel}>Later steps can use</span>
      <ul>
        {labels.map((l) => (
          <li key={l}>{l}</li>
        ))}
      </ul>
    </div>
  );
}

function TokenField(props: {
  id: string;
  flow: Flow;
  value: string;
  onChange: (v: string) => void;
  vars: Var[];
  multiline?: boolean;
  placeholder?: string;
  invalid?: boolean;
  labelledBy?: string;
}) {
  const { flow } = props;
  const nameOf = useCallback((ref: string) => refName(flow, ref), [flow]);
  return (
    <TokenInput
      id={props.id}
      value={props.value}
      onChange={props.onChange}
      vars={props.vars}
      nameOf={nameOf}
      multiline={props.multiline}
      placeholder={props.placeholder}
      labelledBy={props.labelledBy ?? `${props.id}-label`}
      invalid={props.invalid}
    />
  );
}

function VarSelect({
  id,
  flow,
  value,
  vars,
  onChange,
  label,
  only,
}: {
  id: string;
  flow: Flow;
  value: string;
  vars: Var[];
  onChange: (ref: string) => void;
  label: string;
  only?: (v: Var) => boolean;
}) {
  const list = only ? vars.filter(only) : vars;
  const sources = [...new Set(list.map((v) => v.source))];
  const missing = value && !list.some((v) => v.ref === value);
  return (
    <select
      id={id}
      className="select"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      aria-label={label}
    >
      <option value="">Choose data</option>
      {missing && <option value={value}>{refName(flow, value)} (not available here)</option>}
      {sources.map((src) => (
        <optgroup key={src} label={src}>
          {list
            .filter((v) => v.source === src)
            .map((v) => (
              <option key={v.ref} value={v.ref}>
                {v.label}
              </option>
            ))}
        </optgroup>
      ))}
    </select>
  );
}

function Conditions({
  idPrefix,
  flow,
  groups,
  vars,
  onChange,
}: {
  idPrefix: string;
  flow: Flow;
  groups: Groups;
  vars: Var[];
  onChange: (g: Groups, key?: string) => void;
}) {
  const set = (gi: number, ci: number, patch: Partial<Groups[number][number]>, key?: string) =>
    onChange(
      groups.map((g, i) => (i === gi ? g.map((c, j) => (j === ci ? { ...c, ...patch } : c)) : g)),
      key,
    );
  const remove = (gi: number, ci: number) =>
    onChange(
      groups
        .map((g, i) => (i === gi ? g.filter((_, j) => j !== ci) : g))
        .filter((g) => g.length > 0),
    );

  return (
    <div className={s.conditions}>
      {groups.length === 0 && <p className={s.help}>No conditions yet.</p>}
      {groups.map((g, gi) => (
        <div key={gi} className={s.group}>
          {gi > 0 && <span className={s.or}>Or</span>}
          {g.map((c, ci) => {
            const base = `${idPrefix}-${c.id}`;
            return (
              <div key={c.id} className={s.cond}>
                {ci > 0 && <span className={s.and}>and</span>}
                <div className={s.condRow}>
                  <VarSelect
                    id={`${base}-data`}
                    flow={flow}
                    value={c.data}
                    vars={vars}
                    onChange={(data) => set(gi, ci, { data })}
                    label="Data"
                    only={(v) => !v.list}
                  />
                  <button
                    type="button"
                    className="btn btn-ghost btn-icon btn-sm"
                    onClick={() => remove(gi, ci)}
                    aria-label="Remove condition"
                  >
                    <Icon name="x" size={15} />
                  </button>
                </div>
                <select
                  className="select"
                  value={c.op}
                  onChange={(e) => set(gi, ci, { op: e.target.value as typeof c.op })}
                  aria-label="Condition"
                >
                  {OPS.map((o) => (
                    <option key={o.op} value={o.op}>
                      {o.label}
                    </option>
                  ))}
                </select>
                {!NO_VALUE.includes(c.op) && (
                  <>
                    <span id={`${base}-vlabel`} className="sr-only">
                      Value
                    </span>
                    <TokenField
                      id={`${base}-value`}
                      flow={flow}
                      value={c.value}
                      onChange={(value) => set(gi, ci, { value }, `${c.id}:value`)}
                      vars={vars.filter((v) => !v.list)}
                      placeholder="Value, or type @"
                      labelledBy={`${base}-vlabel`}
                    />
                  </>
                )}
              </div>
            );
          })}
          <button
            type="button"
            className="btn btn-sm btn-ghost"
            onClick={() =>
              onChange(groups.map((x, i) => (i === gi ? [...x, emptyCondition()] : x)))
            }
          >
            <Icon name="plus" size={14} /> Add
          </button>
        </div>
      ))}
      <button
        type="button"
        className="btn btn-sm"
        onClick={() => onChange([...groups, [emptyCondition()]])}
      >
        <Icon name="plus" size={14} /> Or
      </button>
    </div>
  );
}

function BranchForm({
  step,
  flow,
  vars,
  editStep,
}: {
  step: Step & { type: 'branch' };
  flow: Flow;
  vars: Var[];
  editStep: (fn: (x: Step) => Step, key?: string) => void;
}) {
  const setPaths = (fn: (paths: BranchPath[]) => BranchPath[], key?: string) =>
    editStep((x) => (x.type === 'branch' ? { ...x, paths: fn(x.paths) } : x), key);
  const patch = (pid: string, change: Partial<BranchPath>, key?: string) =>
    setPaths((ps) => ps.map((pp) => (pp.id === pid ? { ...pp, ...change } : pp)), key);
  const swap = (i: number, j: number) =>
    setPaths((ps) => {
      const next = ps.slice();
      const a = next[i];
      const b = next[j];
      if (!a || !b) return ps;
      next[i] = b;
      next[j] = a;
      return next;
    });

  return (
    <div className={s.paths}>
      <p className={s.lead}>Paths are checked top to bottom. The first one that matches runs.</p>
      {step.paths.map((path, i) => (
        <section key={path.id} className={s.pathBox} aria-labelledby={`${path.id}-h`}>
          <div className={s.pathTop}>
            <h3 id={`${path.id}-h`} className={s.pathTitle}>
              {path.fallback ? 'Fallback' : `Path ${i + 1}`}
            </h3>
            <button
              type="button"
              className="btn btn-ghost btn-icon btn-sm"
              onClick={() => swap(i, i - 1)}
              disabled={i === 0}
              aria-label={`Move ${path.name} up`}
            >
              <Icon name="up" size={15} />
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-icon btn-sm"
              onClick={() => swap(i, i + 1)}
              disabled={i === step.paths.length - 1}
              aria-label={`Move ${path.name} down`}
            >
              <Icon name="down" size={15} />
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-icon btn-sm"
              onClick={() => setPaths((ps) => ps.filter((x) => x.id !== path.id))}
              disabled={step.paths.length <= 1}
              aria-label={`Remove ${path.name}`}
            >
              <Icon name="trash" size={15} />
            </button>
          </div>
          <div className={s.field}>
            <label htmlFor={`${path.id}-name`}>Name</label>
            <input
              id={`${path.id}-name`}
              className="input"
              value={path.name}
              onChange={(e) => patch(path.id, { name: e.target.value }, `${path.id}:name`)}
            />
          </div>
          <div className={s.field}>
            <label htmlFor={`${path.id}-type`}>Condition type</label>
            <select
              id={`${path.id}-type`}
              className="select"
              value={path.fallback ? 'fallback' : 'conditions'}
              onChange={(e) => {
                const fallback = e.target.value === 'fallback';
                patch(path.id, { fallback, groups: fallback ? [] : [[emptyCondition()]] });
              }}
            >
              <option value="conditions">Conditions</option>
              <option value="fallback">Fallback</option>
            </select>
          </div>
          {!path.fallback && (
            <Conditions
              idPrefix={path.id}
              flow={flow}
              groups={path.groups}
              vars={vars}
              onChange={(groups, key) => patch(path.id, { groups }, key)}
            />
          )}
          <p className={s.help}>
            {path.steps.length === 0
              ? 'No steps on this path yet. Use Add Step on the canvas.'
              : `${path.steps.length} ${path.steps.length === 1 ? 'step' : 'steps'} on this path.`}
          </p>
        </section>
      ))}
      <button
        type="button"
        className="btn btn-sm"
        disabled={step.paths.length >= MAX_PATHS}
        onClick={() =>
          setPaths((ps) => {
            const fallbackAt = ps.findIndex((x) => x.fallback);
            const n = ps.filter((x) => !x.fallback).length + 1;
            const fresh: BranchPath = {
              id: uid('p'),
              name: `Path ${n}`,
              fallback: false,
              groups: [[emptyCondition()]],
              steps: [],
            };
            const next = ps.slice();
            next.splice(fallbackAt === -1 ? ps.length : fallbackAt, 0, fresh);
            return next;
          })
        }
      >
        <Icon name="plus" size={14} /> Add path
      </button>
      {step.paths.length >= MAX_PATHS && (
        <p className={s.help}>
          A Branch holds up to {MAX_PATHS} paths. Set the last one to Fallback and add another
          Branch on it.
        </p>
      )}
    </div>
  );
}

function LoopForm({
  step,
  flow,
  vars,
  editStep,
  invalid,
}: {
  step: Step & { type: 'loop' };
  flow: Flow;
  vars: Var[];
  editStep: (fn: (x: Step) => Step, key?: string) => void;
  invalid: boolean;
}) {
  const lists = vars.filter((v) => v.list);
  const setSource = (source: (Step & { type: 'loop' })['source'], key?: string) =>
    editStep((x) => (x.type === 'loop' ? { ...x, source } : x), key);
  return (
    <div className={s.loop}>
      <fieldset className={s.radios}>
        <legend>Variable</legend>
        <label>
          <input
            type="radio"
            name={`${step.id}-mode`}
            checked={step.source.mode === 'variable'}
            onChange={() => setSource({ mode: 'variable', ref: lists[0]?.ref ?? '' })}
          />
          Link to variable
        </label>
        <label>
          <input
            type="radio"
            name={`${step.id}-mode`}
            checked={step.source.mode === 'list'}
            onChange={() => setSource({ mode: 'list', items: ['First item', 'Second item'] })}
          />
          Manual list
        </label>
      </fieldset>
      {step.source.mode === 'variable' ? (
        <div className={s.field}>
          <label htmlFor={`${step.id}-src`}>List to loop over</label>
          <VarSelect
            id={`${step.id}-src`}
            flow={flow}
            value={step.source.ref}
            vars={vars}
            onChange={(ref) => setSource({ mode: 'variable', ref })}
            label="List to loop over"
            only={(v) => !!v.list}
          />
          {lists.length === 0 && (
            <p className={s.help} data-invalid={invalid || undefined}>
              No list is available here. Add a Find tasks step above this Loop.
            </p>
          )}
          {lists.length > 0 && (
            <p className={s.help}>
              Steps inside the loop can use @Current item to reach each entry.
            </p>
          )}
        </div>
      ) : (
        <div className={s.field}>
          <label htmlFor={`${step.id}-items`}>Items, one per line</label>
          <textarea
            id={`${step.id}-items`}
            className="input"
            rows={5}
            value={step.source.items.join('\n')}
            onChange={(e) =>
              setSource({ mode: 'list', items: e.target.value.split('\n') }, 'items')
            }
          />
        </div>
      )}
    </div>
  );
}
