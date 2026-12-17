# Verification — `kanban-13-run-history`

## Purpose

Run attempt history records each agent session try on a card (`runAttempts`), with outcomes `completed`, `blocked`, or `abandoned` and optional structured `handoff` on completion only. Leaving **Running** closes an open attempt; **Done** uses `completeCard` (UI complete prompt + service/plugin wire) without overloading `completionSummary` or review fields. Restart is gated on an **open** attempt (not merely `assigneeSessionId`). Child **Start** prompts include parent **last completed run** context (`lastCompletedRun` / `JSON.stringify(handoff, null, 2)`). Timeline events `card.run_started` and `card.run_ended` append in locked orders. Show surfaces expose `runAttempts` and parent `lastCompletedRun`. Slice **19** bulk same-summary rules are downstream; slice 13 does not add a batch API.

## Verification checklist

- [x] Domain: open attempt invariants, leave-running, `completeCard` / re-complete, restart gate, unassign while open, `buildSessionStartPrompt` parent block.
- [x] Store/events: `runAttempts` serialization order; reject malformed attempts; `run_ended` handoff on event log rejected; timeline labels.
- [x] Service: `APPLY_TYPES` length **16**; `completeCard` wire with optional handoff; show JSON matrix for runs and parent `lastCompletedRun`.
- [x] Plugin: **8** tools; `kanban_complete` handoff validation; show formatting aligned with service.
- [x] UI: `section.card-runs`, complete prompt CSS/classes, Done bypasses move confirm, Unassign disabled when open attempt, prior-session note on Ready, zero `saveBoard(` in `boardReady`.
- [x] Artifacts: `panel/main.js`, `panel/page.js`, `service/main.js`, `plugin/index.js` rebuilt from TypeScript.
- [x] `bun run check` exit 0 on `kanban-13-run-history`.
- [x] `openspec validate kanban-13-run-history`.

## Notes

- Complete UI state is renderer-level (`this.complete`) for Done moves without open detail; behavior matches spec scenarios for prompts, drafts, and handlers.