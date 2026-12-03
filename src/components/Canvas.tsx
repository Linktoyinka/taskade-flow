'use client';

import {
  DndContext,
  PointerSensor,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
} from '@dnd-kit/core';
import { SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { useEffect, useRef, useState } from 'react';
import { ACTIONS, CONTROLS } from '@/domain/catalog';
import type { NewStep } from '@/domain/editor';
import { ROOT, locate, pathContainer } from '@/domain/tree';
import type { BranchStep, Flow, LoopStep, Step } from '@/domain/types';
import { stepTitles } from '@/domain/vars';
import { Icon } from './Icon';
import { conditionText, stepApp, stepIcon, summary, triggerSummary, triggerTitle } from './meta';
import s from './Canvas.module.css';

export type Mark = 'ran' | 'error' | 'stopped';

interface Props {
  flow: Flow;
  selected: string | null;
  /** Worst issue per step id (and `trigger`). */
  issues: Map<string, 'error' | 'warning'>;
  /** After a test run: what happened at each step and which paths were taken. */
  marks: Map<string, Mark> | null;
  onSelect: (id: string) => void;
  onAdd: (cid: string, index: number, kind: NewStep) => void;
  onMove: (cid: string, from: number, to: number) => void;
  /** Keyboard move from the drag handle: one place up or down in the same list. */
  onShift: (id: string, dir: -1 | 1) => void;
  onNotice: (text: string) => void;
}

/**
 * Only steps in the same list are drop targets, and the step whose top edge is
 * nearest the dragged card's top wins. Comparing centres or corners fails for a
 * Branch, whose paths make it far taller than the cards around it.
 */
const sameList: CollisionDetection = ({
  active,
  collisionRect,
  droppableContainers,
  droppableRects,
}) => {
  const list = active.data.current?.sortable?.containerId;
  let best: (typeof droppableContainers)[number] | null = null;
  let bestGap = Infinity;
  for (const c of droppableContainers) {
    if (c.data.current?.sortable?.containerId !== list) continue;
    const rect = droppableRects.get(c.id);
    if (!rect) continue;
    const gap = Math.abs(rect.top - collisionRect.top);
    if (gap < bestGap) {
      bestGap = gap;
      best = c;
    }
  }
  return best ? [{ id: best.id, data: { droppableContainer: best, value: bestGap } }] : [];
};

const ADD_GROUPS: { label: string; items: { kind: NewStep; title: string; blurb: string }[] }[] = [
  {
    label: 'Actions',
    items: (['ask_agent', 'add_task', 'find_tasks', 'slack_message', 'send_email'] as const).map(
      (a) => ({
        kind: { type: 'action', action: a },
        title: ACTIONS[a].title,
        blurb: ACTIONS[a].blurb,
      }),
    ),
  },
  {
    label: 'Control',
    items: (['branch', 'loop', 'filter'] as const).map((c) => ({
      kind: { type: c },
      title: CONTROLS[c].title,
      blurb: CONTROLS[c].blurb,
    })),
  },
];

function kindIcon(kind: NewStep) {
  return kind.type === 'action'
    ? stepIcon({ id: '', type: 'action', action: kind.action, fields: {} })
    : kind.type;
}

function kindApp(kind: NewStep) {
  return kind.type === 'action' ? ACTIONS[kind.action].app : 'control';
}

export function Canvas(p: Props) {
  const titles = stepTitles(p.flow);
  const [adding, setAdding] = useState<{ cid: string; index: number } | null>(null);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    const from = locate(p.flow.steps, String(active.id));
    const to = locate(p.flow.steps, String(over.id));
    if (!from || !to) return;
    if (from.cid !== to.cid) {
      p.onNotice(
        'Drag moves a step within its own path or loop. To move it elsewhere, duplicate it there.',
      );
      return;
    }
    p.onMove(from.cid, from.index, to.index);
  };

  const ctx = { ...p, titles, adding, setAdding };

  return (
    <div className={s.canvas}>
      <div className={s.column}>
        <button
          type="button"
          className={s.card}
          data-kind="trigger"
          data-selected={p.selected === 'trigger' || undefined}
          data-issue={p.issues.get('trigger')}
          data-mark={p.marks ? 'ran' : undefined}
          onClick={() => p.onSelect('trigger')}
        >
          <span className={s.tile} data-app={p.flow.trigger.kind === 'schedule' ? 'clock' : 'form'}>
            <Icon name={p.flow.trigger.kind === 'schedule' ? 'clock' : 'form'} size={17} />
          </span>
          <span className={s.text}>
            <span className={s.eyebrow}>Trigger</span>
            <span className={s.title}>{triggerTitle(p.flow)}</span>
            <span className={s.sub}>{triggerSummary(p.flow)}</span>
          </span>
          <Status issue={p.issues.get('trigger')} mark={p.marks ? 'ran' : undefined} />
        </button>

        <DndContext
          id="flow-dnd"
          sensors={sensors}
          collisionDetection={sameList}
          onDragEnd={onDragEnd}
        >
          <StepList cid={ROOT} steps={p.flow.steps} ctx={ctx} />
        </DndContext>

        <div className={s.end} aria-hidden="true">
          End
        </div>
      </div>
    </div>
  );
}

type Ctx = Props & {
  titles: Map<string, string>;
  adding: { cid: string; index: number } | null;
  setAdding: (a: { cid: string; index: number } | null) => void;
};

function StepList({ cid, steps, ctx }: { cid: string; steps: Step[]; ctx: Ctx }) {
  return (
    <SortableContext id={cid} items={steps.map((x) => x.id)} strategy={verticalListSortingStrategy}>
      <ol className={s.list} data-empty={steps.length === 0 || undefined}>
        <li className={s.gapItem}>
          <Connector cid={cid} index={0} ctx={ctx} label={steps.length === 0} />
        </li>
        {steps.map((step, i) => (
          <SortableStep
            key={step.id}
            step={step}
            ctx={ctx}
            after={<Connector cid={cid} index={i + 1} ctx={ctx} />}
          />
        ))}
      </ol>
    </SortableContext>
  );
}

function Connector({
  cid,
  index,
  ctx,
  label,
}: {
  cid: string;
  index: number;
  ctx: Ctx;
  label?: boolean;
}) {
  const open = ctx.adding?.cid === cid && ctx.adding.index === index;
  return (
    <div className={s.connector}>
      <span className={s.line} aria-hidden="true" />
      <button
        type="button"
        className={label ? `${s.add} ${s.addLabel}` : s.add}
        aria-label={label ? undefined : 'Add Step here'}
        aria-expanded={open}
        aria-haspopup="menu"
        onClick={() => ctx.setAdding(open ? null : { cid, index })}
      >
        <Icon name="plus" size={14} />
        {label && 'Add Step'}
      </button>
      {open && (
        <AddMenu
          onPick={(kind) => {
            ctx.setAdding(null);
            ctx.onAdd(cid, index, kind);
          }}
          onClose={() => ctx.setAdding(null)}
        />
      )}
    </div>
  );
}

function AddMenu({ onPick, onClose }: { onPick: (k: NewStep) => void; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.querySelector<HTMLButtonElement>('button')?.focus();
    const away = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) onClose();
    };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [onClose]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    const items = [...(ref.current?.querySelectorAll<HTMLButtonElement>('button') ?? [])];
    const i = items.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const d = e.key === 'ArrowDown' ? 1 : -1;
      items[(i + d + items.length) % items.length]?.focus();
    }
  };

  return (
    <div className={s.menu} ref={ref} role="menu" aria-label="Add a step" onKeyDown={onKeyDown}>
      {ADD_GROUPS.map((g) => (
        <div key={g.label} role="group" aria-label={g.label}>
          <span className={s.menuGroup}>{g.label}</span>
          {g.items.map((it) => (
            <button
              key={it.title}
              type="button"
              role="menuitem"
              className={s.menuItem}
              onClick={() => onPick(it.kind)}
            >
              <span className={s.tile} data-app={kindApp(it.kind)}>
                <Icon name={kindIcon(it.kind)} size={15} />
              </span>
              <span>
                <span className={s.menuTitle}>{it.title}</span>
                <span className={s.menuBlurb}>{it.blurb}</span>
              </span>
            </button>
          ))}
        </div>
      ))}
    </div>
  );
}

function Status({ issue, mark }: { issue?: 'error' | 'warning'; mark?: Mark }) {
  if (mark === 'error')
    return <Icon name="alert" size={16} className={s.markError} title="Failed in the test run" />;
  if (mark === 'stopped')
    return <Icon name="stop" size={15} className={s.markStopped} title="Stopped the test run" />;
  if (mark === 'ran')
    return <Icon name="check" size={16} className={s.markRan} title="Ran in the test run" />;
  if (issue === 'error')
    return (
      <span className={s.issue} data-level="error" title="Needs fixing" aria-label="Needs fixing" />
    );
  if (issue === 'warning')
    return (
      <span
        className={s.issue}
        data-level="warning"
        title="Has a warning"
        aria-label="Has a warning"
      />
    );
  return null;
}

function SortableStep({ step, ctx, after }: { step: Step; ctx: Ctx; after: React.ReactNode }) {
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({
    id: step.id,
  });
  const title = ctx.titles.get(step.id) ?? '';
  const mark = ctx.marks?.get(step.id);
  const dim = ctx.marks !== null && !mark;
  return (
    <li
      ref={setNodeRef}
      className={s.item}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      data-dragging={isDragging || undefined}
    >
      <div
        className={s.card}
        data-kind={step.type}
        data-selected={ctx.selected === step.id || undefined}
        data-issue={ctx.issues.get(step.id)}
        data-mark={mark}
        data-dim={dim || undefined}
      >
        <button
          type="button"
          ref={setActivatorNodeRef}
          className={s.handle}
          {...attributes}
          {...listeners}
          aria-label={`Move ${title}. Drag, or use the up and down arrow keys.`}
          aria-roledescription="draggable step"
          onKeyDown={(e) => {
            if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
              e.preventDefault();
              ctx.onShift(step.id, e.key === 'ArrowUp' ? -1 : 1);
            }
          }}
        >
          <Icon name="grip" size={14} />
        </button>
        <button
          type="button"
          className={s.main}
          onClick={() => ctx.onSelect(step.id)}
          aria-current={ctx.selected === step.id || undefined}
        >
          <span className={s.tile} data-app={stepApp(step)}>
            <Icon name={stepIcon(step)} size={17} />
          </span>
          <span className={s.text}>
            <span className={s.title}>{title}</span>
            <span className={s.sub}>{summary(ctx.flow, step)}</span>
          </span>
        </button>
        <Status issue={ctx.issues.get(step.id)} mark={mark} />
      </div>
      {step.type === 'branch' && <Paths step={step} ctx={ctx} />}
      {step.type === 'loop' && <LoopBody step={step} ctx={ctx} />}
      {after}
    </li>
  );
}

function Paths({ step, ctx }: { step: BranchStep; ctx: Ctx }) {
  return (
    <div className={s.paths} style={{ '--n': step.paths.length } as React.CSSProperties}>
      {step.paths.map((path, i) => {
        const taken = ctx.marks?.get(pathContainer(step.id, path.id)) !== undefined;
        return (
          <section
            key={path.id}
            className={s.path}
            aria-label={`${path.fallback ? 'Fallback' : `Path ${i + 1}`}: ${path.name}`}
            data-taken={ctx.marks ? (taken ? 'yes' : 'no') : undefined}
          >
            <button type="button" className={s.pathHead} onClick={() => ctx.onSelect(step.id)}>
              <span className={s.pathName}>
                <span className={s.pathTag} data-fallback={path.fallback || undefined}>
                  {path.fallback ? 'Fallback' : `Path ${i + 1}`}
                </span>
                {path.name}
              </span>
              <span className={s.pathRule}>
                {path.fallback
                  ? 'When no path above matches'
                  : conditionText(ctx.flow, path.groups)}
              </span>
            </button>
            <StepList cid={pathContainer(step.id, path.id)} steps={path.steps} ctx={ctx} />
          </section>
        );
      })}
    </div>
  );
}

function LoopBody({ step, ctx }: { step: LoopStep; ctx: Ctx }) {
  return (
    <div className={s.loop}>
      <span className={s.loopLabel}>
        <Icon name="loop" size={13} /> For each item
      </span>
      <StepList cid={step.id} steps={step.steps} ctx={ctx} />
    </div>
  );
}
