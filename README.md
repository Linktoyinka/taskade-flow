# Taskade automation flow editor (concept)

Live demo: https://taskade-flow-concept.vercel.app

The automation builder behind a Taskade Genesis app, built from Taskade's public help docs: a trigger, then steps, with Branch, Loop and Filter Data. You build the flow on a canvas, insert data from earlier steps with @, run it against sample data, and read every run in History.

Concept build. Sample data, runs in your browser. Not affiliated with Taskade.

## What it does

- **Canvas.** Trigger and steps in a column, with Add Step between every pair. Branch paths sit side by side and show their rule; a Loop holds its steps inside a frame. On a phone the paths stack and settings open as a bottom sheet.
- **Drag to reorder.** Drag a step by its handle, or focus the handle and use the up and down arrow keys. Steps move within their own list, so a step never lands inside a path by accident.
- **Data with @.** Text fields take plain text and data chips. Type @ (or press the @ button) to pick from what the step can use: the trigger, steps that finish before it on its route, and the current item inside a Loop. Outputs from inside a Branch path are not offered after the Branch, because that path may not run.
- **Branch, as Taskade documents it.** Up to 7 paths, checked top to bottom, first match wins, with a Fallback for everything else. Conditions are matches, contains, starts with, ends with, is empty and their opposites, combined with AND inside a group and OR between groups.
- **Loop and Filter Data.** Loop over a list from Find tasks or a manual list. Filter Data stops the run, or inside a Loop skips just that item.
- **Checks while you build.** Required fields, missing conditions, a Fallback that is not last, and data used before it exists. Drag the Branch above Ask Agent and it is flagged at once, with the chip struck through. A flow with errors cannot be switched on, and saving one that is on switches it off.
- **Test runs.** Pick a sample request (site down, invoice question, general question), run it, and watch the path it takes light up on the canvas. The log shows what each step did and the data it produced. Back to editing, Esc, or clicking a step returns to the editor.
- **History.** Every run with its status, time and duration. Retry runs the same data through the flow as it is now, so a fix can be checked against the run that failed.
- **Editing.** Undo and redo (Ctrl+Z, Ctrl+Shift+Z), with typing in one field kept as one undo step. Save changes and Discard, Duplicate, Delete, and a warning before leaving with unsaved edits.

## How it is built

Next.js 15 (static export), React 19, TypeScript in strict mode, CSS Modules, and dnd-kit for dragging. The flow model and the run engine are plain TypeScript with no UI, so they are tested on their own.

```
src/domain      flow types, tree edits, @ variables and their scope, validation,
                the run engine, editor state with undo and redo (pure, tested)
src/components  canvas, step settings, @ data field, test panel, history, app shell
e2e             Playwright flows on desktop and phone
```

The run engine is deterministic: the same flow and input give the same run. Ask Agent is a stand-in that reads keywords, so each sample request takes a known path; the real product would call the agent.

## Tests

- 27 unit tests (Vitest): tree edits, variable scope, validation, every condition operator, Branch and Fallback, Loop with a Filter that skips one item, and the editor's undo, save and on/off rules.
- 18 end-to-end tests (Playwright, desktop and phone): test runs and their paths, leaving test mode, keyboard and mouse reordering, adding a step and filling it with @ data, saving across a reload, the switch refusing a broken flow, and no sideways scroll at 360px.
- PageSpeed: performance 100 on mobile and desktop.

## Run it

```
npm install
npm run dev          # http://localhost:4670
npm test             # unit tests
npm run build && npm run test:e2e
```
