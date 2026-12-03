'use client';

import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import {
  STORE_KEY,
  cloneStep,
  current,
  initialState,
  isDirty,
  makeStep,
  reducer,
  seedRuns,
  uid,
} from '@/domain/editor';
import { runFlow } from '@/domain/run';
import { SEED, WORKSPACE } from '@/domain/seed';
import { findStep, getContainer, insertStep, locate, moveStep, removeStep } from '@/domain/tree';
import type { Flow, LogEntry, Run } from '@/domain/types';
import { errorsOf, validate } from '@/domain/validate';
import { stepTitles } from '@/domain/vars';
import { Canvas, type Mark } from './Canvas';
import { Icon } from './Icon';
import { Inspector } from './Inspector';
import { History, TestPanel } from './Runs';
import s from './App.module.css';

const STEP_MS = 320;

function marksFor(run: Run, upto: number): Map<string, Mark> {
  const status = new Map<string, Mark>();
  const visit = (entries: LogEntry[]) => {
    for (const e of entries) {
      const prev = status.get(e.id);
      const m: Mark = e.status === 'error' ? 'error' : e.status === 'stopped' ? 'stopped' : 'ran';
      if (prev !== 'error') status.set(e.id, prev === 'stopped' && m === 'ran' ? 'stopped' : m);
      if (e.children) visit(e.children);
    }
  };
  visit(run.log);
  const out = new Map<string, Mark>();
  for (const id of run.path.slice(0, upto)) out.set(id, status.get(id) ?? 'ran');
  return out;
}

function reducedMotion(): boolean {
  return (
    typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

export function App() {
  const [state, dispatch] = useReducer(reducer, undefined, initialState);
  const flow = current(state);
  const issues = useMemo(() => validate(flow), [flow]);
  const errors = errorsOf(issues);
  const dirty = isDirty(state);
  const [panel, setPanel] = useState<'settings' | 'test' | null>(null);
  const [replay, setReplay] = useState<{ run: Run; upto: number } | null>(null);
  const [testRun, setTestRun] = useState<Run | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Saved flows and runs live in this browser.
  useEffect(() => {
    let flows: Flow[] = SEED;
    let runs: Run[] = [];
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (raw) {
        const data = JSON.parse(raw) as { flows?: Flow[]; runs?: Run[] };
        if (Array.isArray(data.flows) && data.flows.length) flows = data.flows;
        if (Array.isArray(data.runs)) runs = data.runs;
      } else runs = seedRuns(new Date());
    } catch {
      runs = seedRuns(new Date());
    }
    dispatch({ type: 'load', flows, runs });
  }, []);

  useEffect(() => {
    if (!state.ready) return;
    try {
      localStorage.setItem(
        STORE_KEY,
        JSON.stringify({ flows: Object.values(state.saved), runs: state.runs }),
      );
    } catch {
      /* storage full or blocked: the session still works */
    }
  }, [state.ready, state.saved, state.runs]);

  // Leaving with unsaved edits asks first, like the real editor.
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const stopReplay = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    setReplay(null);
  }, []);

  /** Leaves test mode: clears the run from the canvas and closes the Test panel. */
  const exitTest = useCallback(() => {
    stopReplay();
    setPanel(null);
  }, [stopReplay]);

  const edit = useCallback(
    (fn: (f: Flow) => Flow, key?: string, select?: string | null) => {
      stopReplay();
      dispatch({ type: 'edit', fn, key, select });
    },
    [stopReplay],
  );

  const select = (id: string | null) => {
    dispatch({ type: 'select', id });
    setPanel(id ? 'settings' : null);
  };

  const play = (run: Run) => {
    stopReplay();
    setTestRun(run);
    dispatch({ type: 'run', run });
    const total = run.path.length;
    if (reducedMotion()) {
      setReplay({ run, upto: total });
      return;
    }
    let i = 1;
    setReplay({ run, upto: 1 });
    const tick = () => {
      i += 1;
      setReplay({ run, upto: i });
      if (i < total) timer.current = setTimeout(tick, STEP_MS);
      else timer.current = null;
    };
    timer.current = setTimeout(tick, STEP_MS);
  };

  const runTest = (input: Record<string, string>) => {
    play(runFlow(flow, input, { id: uid('r'), at: new Date().toISOString() }));
  };

  const replayRef = useRef(false);
  replayRef.current = replay !== null;
  const playing = replay !== null && replay.upto < replay.run.path.length;
  const marks = replay ? marksFor(replay.run, replay.upto) : null;

  // Keyboard: undo, redo, save, close.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      const native = t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT';
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (isDirty(state)) dispatch({ type: 'save' });
      } else if (mod && !native && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        stopReplay();
        dispatch({ type: e.shiftKey ? 'redo' : 'undo' });
      } else if (mod && !native && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        stopReplay();
        dispatch({ type: 'redo' });
      } else if (
        e.key === 'Escape' &&
        !e.defaultPrevented &&
        (panel || timer.current || replayRef.current)
      ) {
        stopReplay();
        setPanel(null);
        dispatch({ type: 'select', id: null });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [state, panel, stopReplay]);

  useEffect(() => {
    if (!state.notice) return;
    const id = setTimeout(() => dispatch({ type: 'notice', notice: null }), 4000);
    return () => clearTimeout(id);
  }, [state.notice]);

  // A step that was deleted (or undone away) closes its settings.
  const selected =
    state.selected && (state.selected === 'trigger' || findStep(flow.steps, state.selected))
      ? state.selected
      : null;
  const showPanel =
    state.tab === 'build' && (panel === 'test' || (panel === 'settings' && selected));

  const removeSel = (id: string) => {
    const title = stepTitles(flow).get(id) ?? 'Step';
    edit((f) => ({ ...f, steps: removeStep(f.steps, id) }), undefined, null);
    setPanel(null);
    dispatch({
      type: 'notice',
      notice: { tone: 'info', text: `${title} deleted. Press Ctrl+Z to undo.` },
    });
  };

  const duplicate = (id: string) => {
    const at = locate(flow.steps, id);
    const step = findStep(flow.steps, id);
    if (!at || !step) return;
    const copy = cloneStep(step);
    edit(
      (f) => ({ ...f, steps: insertStep(f.steps, at.cid, at.index + 1, copy) }),
      undefined,
      copy.id,
    );
  };

  const shift = (id: string, dir: -1 | 1) => {
    const at = locate(flow.steps, id);
    if (!at) return;
    const len = getContainer(flow.steps, at.cid)?.length ?? 0;
    const to = at.index + dir;
    const title = stepTitles(flow).get(id) ?? 'Step';
    if (to < 0 || to >= len) {
      dispatch({
        type: 'notice',
        notice: { tone: 'info', text: `${title} is already ${dir < 0 ? 'first' : 'last'} here.` },
      });
      return;
    }
    edit((f) => ({ ...f, steps: moveStep(f.steps, at.cid, at.index, to) }));
    dispatch({
      type: 'notice',
      notice: { tone: 'info', text: `${title} moved to position ${to + 1} of ${len}.` },
    });
  };

  const switchFlow = (id: string) => {
    if (id === flow.id) return;
    if (
      dirty &&
      !window.confirm('You have unsaved changes. Leave them and open another automation?')
    )
      return;
    if (dirty) dispatch({ type: 'discard' });
    stopReplay();
    setTestRun(null);
    setPanel(null);
    dispatch({ type: 'open', id });
  };

  return (
    <div className={s.app} data-panel={showPanel ? 'open' : undefined}>
      <aside className={s.side} aria-label="Automations">
        <div className={s.brand}>
          <span className={s.logo} aria-hidden="true">
            {WORKSPACE[0]}
          </span>
          <span className={s.workspace}>{WORKSPACE}</span>
        </div>
        <div className={s.sideHead}>
          <h2>Automations</h2>
          <button
            type="button"
            className="btn btn-ghost btn-icon btn-sm"
            aria-label="New automation"
            title="New automation"
            onClick={() => {
              if (
                dirty &&
                !window.confirm('You have unsaved changes. Leave them and start a new automation?')
              )
                return;
              if (dirty) dispatch({ type: 'discard' });
              stopReplay();
              setTestRun(null);
              dispatch({ type: 'new' });
              setPanel('settings');
            }}
          >
            <Icon name="plus" size={16} />
          </button>
        </div>
        <ul className={s.flows}>
          {state.flows.map((f) => (
            <li key={f.id}>
              <button
                type="button"
                className={s.flowItem}
                aria-current={f.id === flow.id || undefined}
                onClick={() => switchFlow(f.id)}
              >
                <Icon name="bolt" size={15} />
                <span className={s.flowName}>{f.name}</span>
                <span className={s.pill} data-on={f.enabled || undefined}>
                  {f.enabled ? 'On' : 'Off'}
                </span>
              </button>
            </li>
          ))}
        </ul>
        <p className={s.sideNote}>
          Concept by Abdullahi Afolabi. Sample data, runs in your browser. Not affiliated with
          Taskade.
        </p>
      </aside>

      <main className={s.main}>
        <header className={s.top}>
          <div className={s.titleRow}>
            <label className="sr-only" htmlFor="flow-picker">
              Open automation
            </label>
            <select
              id="flow-picker"
              className={`select ${s.picker}`}
              value={flow.id}
              onChange={(e) => switchFlow(e.target.value)}
            >
              {state.flows.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
            <h1 className="sr-only">{flow.name}</h1>
            <label className="sr-only" htmlFor="flow-name">
              Automation name
            </label>
            <input
              id="flow-name"
              className={s.name}
              value={flow.name}
              onChange={(e) => edit((f) => ({ ...f, name: e.target.value }), 'name')}
              onBlur={(e) => {
                if (!e.target.value.trim()) edit((f) => ({ ...f, name: 'Untitled automation' }));
              }}
            />
            {dirty && <span className={s.unsaved}>Unsaved</span>}
            <div className={s.undo}>
              <button
                type="button"
                className="btn btn-ghost btn-icon"
                onClick={() => {
                  stopReplay();
                  dispatch({ type: 'undo' });
                }}
                disabled={state.past.length === 0}
                aria-label="Undo"
                title="Undo (Ctrl+Z)"
              >
                <Icon name="undo" />
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-icon"
                onClick={() => {
                  stopReplay();
                  dispatch({ type: 'redo' });
                }}
                disabled={state.future.length === 0}
                aria-label="Redo"
                title="Redo (Ctrl+Shift+Z)"
              >
                <Icon name="redo" />
              </button>
            </div>
          </div>

          <div className={s.tabs} role="tablist" aria-label="Automation views">
            {(['build', 'history'] as const).map((t) => (
              <button
                key={t}
                type="button"
                role="tab"
                id={`tab-${t}`}
                aria-selected={state.tab === t}
                aria-controls={`view-${t}`}
                className={s.tab}
                onClick={() => dispatch({ type: 'tab', tab: t })}
              >
                {t === 'build' ? 'Build' : 'History'}
              </button>
            ))}
          </div>

          <div className={s.actions}>
            <button
              type="button"
              className="btn"
              aria-pressed={panel === 'test'}
              onClick={() => {
                dispatch({ type: 'tab', tab: 'build' });
                if (panel === 'test') exitTest();
                else setPanel('test');
              }}
            >
              <Icon name="play" size={13} /> Test
            </button>
            <label
              className={s.switch}
              title={errors.length && !flow.enabled ? 'Fix errors to turn on' : undefined}
            >
              <input
                type="checkbox"
                role="switch"
                aria-label="Automation on"
                checked={flow.enabled}
                onChange={() => dispatch({ type: 'toggle' })}
                aria-describedby={errors.length && !flow.enabled ? 'switch-why' : undefined}
              />
              <span className={s.track} aria-hidden="true" />
              <span className={s.switchText}>{flow.enabled ? 'On' : 'Off'}</span>
            </label>
            {errors.length > 0 && !flow.enabled && (
              <span id="switch-why" className="sr-only">
                {errors.length} errors to fix before this can turn on.
              </span>
            )}
            {dirty && (
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => dispatch({ type: 'discard' })}
              >
                Discard
              </button>
            )}
            <button
              type="button"
              className="btn btn-primary"
              disabled={!dirty}
              onClick={() => dispatch({ type: 'save' })}
            >
              Save<span className={s.long}> changes</span>
            </button>
          </div>
        </header>

        <div className={s.work}>
          {state.tab === 'build' ? (
            <section id="view-build" role="tabpanel" aria-labelledby="tab-build" className={s.view}>
              {(errors.length > 0 || issues.length > 0) && (
                <div className={s.check} data-level={errors.length ? 'error' : 'warning'}>
                  <Icon name="alert" size={15} />
                  <span>
                    {errors.length > 0
                      ? `${errors.length} ${errors.length === 1 ? 'error' : 'errors'} to fix`
                      : `${issues.length} ${issues.length === 1 ? 'warning' : 'warnings'}`}
                  </span>
                  <button
                    type="button"
                    className="btn btn-sm btn-ghost"
                    onClick={() => select((errors[0] ?? issues[0])!.at)}
                  >
                    Show
                  </button>
                </div>
              )}
              {marks && !playing && (
                <div className={s.check} data-level="run">
                  <span>Test run shown on the canvas</span>
                  <button type="button" className="btn btn-sm btn-ghost" onClick={exitTest}>
                    Back to editing
                  </button>
                </div>
              )}
              <Canvas
                flow={flow}
                selected={selected}
                issues={worst(issues)}
                marks={marks}
                onSelect={(id) => {
                  // Picking a step to edit leaves test mode.
                  stopReplay();
                  select(id);
                }}
                onAdd={(cid, index, kind) => {
                  const step = makeStep(kind);
                  edit(
                    (f) => ({ ...f, steps: insertStep(f.steps, cid, index, step) }),
                    undefined,
                    step.id,
                  );
                  setPanel('settings');
                }}
                onMove={(cid, from, to) =>
                  edit((f) => ({ ...f, steps: moveStep(f.steps, cid, from, to) }))
                }
                onShift={shift}
                onNotice={(text) => dispatch({ type: 'notice', notice: { tone: 'info', text } })}
              />
            </section>
          ) : (
            <section
              id="view-history"
              role="tabpanel"
              aria-labelledby="tab-history"
              className={s.view}
            >
              <History
                flow={flow}
                runs={state.runs}
                open={state.openRun}
                onOpen={(id) => dispatch({ type: 'tab', tab: 'history', openRun: id })}
                onRetry={(run) => {
                  const next = runFlow(flow, run.input, {
                    id: uid('r'),
                    at: new Date().toISOString(),
                  });
                  dispatch({ type: 'run', run: next });
                  dispatch({ type: 'tab', tab: 'history', openRun: next.id });
                }}
              />
            </section>
          )}

          {showPanel && (
            <aside
              className={s.panel}
              data-mode={panel === 'test' ? 'test' : 'settings'}
              aria-label={panel === 'test' ? 'Test' : 'Step settings'}
            >
              {panel === 'test' ? (
                <TestPanel
                  flow={flow}
                  run={testRun?.flowId === flow.id ? testRun : null}
                  playing={playing}
                  onRun={runTest}
                  onClose={exitTest}
                  onBack={exitTest}
                  onOpenHistory={(id) => {
                    exitTest();
                    dispatch({ type: 'tab', tab: 'history', openRun: id });
                  }}
                />
              ) : (
                selected && (
                  <Inspector
                    flow={flow}
                    selected={selected}
                    issues={issues}
                    edit={(fn, key) => edit(fn, key)}
                    onClose={() => select(null)}
                    onRemove={removeSel}
                    onDuplicate={duplicate}
                    onShift={shift}
                  />
                )
              )}
            </aside>
          )}
        </div>
      </main>

      <div className={s.toast} role="status" aria-live="polite">
        {state.notice && (
          <span className={s.toastInner} data-tone={state.notice.tone}>
            {state.notice.text}
          </span>
        )}
      </div>
    </div>
  );
}

function worst(issues: ReturnType<typeof validate>): Map<string, 'error' | 'warning'> {
  const m = new Map<string, 'error' | 'warning'>();
  for (const i of issues) if (m.get(i.at) !== 'error') m.set(i.at, i.level);
  return m;
}
