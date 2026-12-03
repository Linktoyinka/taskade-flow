'use client';

import { useEffect, useRef, useState } from 'react';
import { TRIGGERS } from '@/domain/catalog';
import { SAMPLES } from '@/domain/seed';
import type { Flow, LogEntry, Run, RunStatus, Value } from '@/domain/types';
import { Icon, type IconName } from './Icon';
import { seconds, when } from './meta';
import s from './Runs.module.css';

const STATUS: Record<RunStatus, { label: string; icon: IconName }> = {
  succeeded: { label: 'Succeeded', icon: 'check' },
  stopped: { label: 'Stopped', icon: 'stop' },
  failed: { label: 'Failed', icon: 'alert' },
};

export function StatusBadge({ status }: { status: RunStatus }) {
  return (
    <span className={s.badge} data-status={status}>
      <Icon name={STATUS[status].icon} size={13} />
      {STATUS[status].label}
    </span>
  );
}

function show(v: Value): string {
  if (typeof v === 'string') return v || '(empty)';
  return `${v.length} ${v.length === 1 ? 'item' : 'items'}: ${v.map((x) => x.title ?? '').join(', ')}`;
}

export function LogTree({ entries, level = 0 }: { entries: LogEntry[]; level?: number }) {
  return (
    <ol className={s.log} data-level={level}>
      {entries.map((e) => (
        <li key={e.id} className={s.entry} data-status={e.status}>
          <span className={s.dot} aria-hidden="true">
            <Icon
              name={
                e.status === 'error'
                  ? 'alert'
                  : e.status === 'stopped'
                    ? 'stop'
                    : e.status === 'skipped'
                      ? 'skip'
                      : 'check'
              }
              size={12}
            />
          </span>
          <div className={s.entryBody}>
            <span className={s.entryTitle}>
              {e.title}
              <span className="sr-only">, {e.status === 'done' ? 'done' : e.status}</span>
            </span>
            {e.detail && <span className={s.entryDetail}>{e.detail}</span>}
            {e.outputs && Object.keys(e.outputs).length > 0 && (
              <details className={s.data}>
                <summary>Data</summary>
                <dl>
                  {Object.entries(e.outputs).map(([k, v]) => (
                    <div key={k}>
                      <dt>{k}</dt>
                      <dd>{show(v)}</dd>
                    </div>
                  ))}
                </dl>
              </details>
            )}
            {e.children && e.children.length > 0 && (
              <LogTree entries={e.children} level={level + 1} />
            )}
          </div>
        </li>
      ))}
    </ol>
  );
}

export function TestPanel({
  flow,
  run,
  playing,
  onRun,
  onClose,
  onOpenHistory,
  onBack,
}: {
  flow: Flow;
  run: Run | null;
  playing: boolean;
  onRun: (input: Record<string, string>) => void;
  onClose: () => void;
  onOpenHistory: (runId: string) => void;
  onBack: () => void;
}) {
  const samples = SAMPLES[flow.trigger.kind] ?? [];
  const outputs = TRIGGERS[flow.trigger.kind].outputs;
  const [sample, setSample] = useState(0);
  const [input, setInput] = useState<Record<string, string>>(() => samples[0]?.input ?? {});
  const head = useRef<HTMLHeadingElement>(null);
  const result = useRef<HTMLDivElement>(null);

  useEffect(() => {
    head.current?.focus({ preventScroll: true });
  }, []);

  // A new trigger type brings its own sample data.
  useEffect(() => {
    const first = SAMPLES[flow.trigger.kind]?.[0]?.input ?? {};
    setSample(0);
    setInput(
      flow.trigger.kind === 'schedule' ? { date: new Date().toISOString().slice(0, 10) } : first,
    );
  }, [flow.trigger.kind]);

  useEffect(() => {
    if (run && !playing) result.current?.focus({ preventScroll: false });
  }, [run, playing]);

  return (
    <div className={s.panel}>
      <header className={s.head}>
        <div className={s.headText}>
          <span className={s.kind}>Test</span>
          <h2 ref={head} tabIndex={-1}>
            Run with sample data
          </h2>
        </div>
        <button
          type="button"
          className="btn btn-ghost btn-icon"
          onClick={onClose}
          aria-label="Close test"
        >
          <Icon name="x" />
        </button>
      </header>
      <div className={s.body}>
        {flow.trigger.kind === 'form_submitted' && (
          <fieldset className={s.samples}>
            <legend>Sample request</legend>
            <div className={s.sampleRow}>
              {samples.map((sm, i) => (
                <label key={sm.label} className={s.sample} data-on={i === sample || undefined}>
                  <input
                    type="radio"
                    name="sample"
                    className="sr-only"
                    checked={i === sample}
                    onChange={() => {
                      setSample(i);
                      setInput(sm.input);
                    }}
                  />
                  {sm.label}
                </label>
              ))}
            </div>
          </fieldset>
        )}
        <div className={s.fields}>
          {outputs.map((o) => (
            <div key={o.key} className={s.field}>
              <label htmlFor={`test-${o.key}`}>{o.label}</label>
              {o.key === 'message' ? (
                <textarea
                  id={`test-${o.key}`}
                  className="input"
                  rows={3}
                  value={input[o.key] ?? ''}
                  onChange={(e) => setInput({ ...input, [o.key]: e.target.value })}
                />
              ) : (
                <input
                  id={`test-${o.key}`}
                  className="input"
                  type={o.key === 'date' ? 'date' : 'text'}
                  value={input[o.key] ?? ''}
                  onChange={(e) => setInput({ ...input, [o.key]: e.target.value })}
                />
              )}
            </div>
          ))}
        </div>
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => onRun(input)}
          disabled={playing}
        >
          <Icon name="play" size={14} /> {playing ? 'Running…' : 'Run test'}
        </button>
        <p className={s.note}>
          Test runs use sample data. Nothing is sent to Slack, Gmail or your projects.
        </p>

        <div aria-live="polite" className={s.liveRegion}>
          {run && !playing && (
            <div className={s.result} ref={result} tabIndex={-1}>
              <div className={s.resultHead}>
                <StatusBadge status={run.status} />
                <span className={s.muted}>{seconds(run.ms)}</span>
                <button
                  type="button"
                  className="btn btn-sm btn-ghost"
                  onClick={() => onOpenHistory(run.id)}
                >
                  Open in History
                </button>
              </div>
              <LogTree entries={run.log} />
              <div className={s.doneRow}>
                <button type="button" className="btn" onClick={onBack}>
                  Back to editing
                </button>
                <button type="button" className="btn btn-ghost" onClick={() => onRun(input)}>
                  <Icon name="retry" size={15} /> Run again
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function runLabel(run: Run): string {
  return run.input.company || run.input.name || run.input.date || 'Run';
}

export function History({
  flow,
  runs,
  open,
  onOpen,
  onRetry,
}: {
  flow: Flow;
  runs: Run[];
  open: string | null;
  onOpen: (id: string | null) => void;
  onRetry: (run: Run) => void;
}) {
  const list = runs.filter((r) => r.flowId === flow.id);
  const current = list.find((r) => r.id === open) ?? null;
  const detail = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (current) detail.current?.focus({ preventScroll: true });
  }, [current]);

  return (
    <div className={s.history} data-open={current ? 'detail' : 'list'}>
      <section className={s.runList} aria-labelledby="runs-h">
        <h2 id="runs-h" className={s.h2}>
          Runs <span className={s.count}>{list.length}</span>
        </h2>
        {list.length === 0 ? (
          <p className={s.emptyText}>
            No runs yet. Use Test to run this automation with sample data.
          </p>
        ) : (
          <ul className={s.rows}>
            {list.map((r) => (
              <li key={r.id}>
                <button
                  type="button"
                  className={s.row}
                  aria-current={r.id === open || undefined}
                  onClick={() => onOpen(r.id)}
                >
                  <StatusBadge status={r.status} />
                  <span className={s.rowMain}>
                    <span className={s.rowTitle}>{runLabel(r)}</span>
                    <span className={s.muted}>{when(r.at)}</span>
                  </span>
                  <span className={s.muted}>{seconds(r.ms)}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className={s.runDetail} aria-labelledby="run-h">
        {current ? (
          <>
            <div className={s.detailHead}>
              <button
                type="button"
                className={`btn btn-sm btn-ghost ${s.back}`}
                onClick={() => onOpen(null)}
              >
                All runs
              </button>
              <h2 id="run-h" ref={detail} tabIndex={-1} className={s.h2}>
                {runLabel(current)}
              </h2>
              <StatusBadge status={current.status} />
              <span className={s.spacer} />
              <button type="button" className="btn btn-sm" onClick={() => onRetry(current)}>
                <Icon name="retry" size={15} /> Retry
              </button>
            </div>
            <p className={s.muted}>
              {when(current.at)} · {seconds(current.ms)} · Retry runs the same data through the
              automation as it is now.
            </p>
            <LogTree entries={current.log} />
          </>
        ) : (
          <p id="run-h" className={s.emptyText}>
            Pick a run to see each step, the path it took and the data it used.
          </p>
        )}
      </section>
    </div>
  );
}
