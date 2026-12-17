## Why

After slices 10–12, a card can start a session, go to review, and complete, but the board keeps no durable run attempt history and completion carries only a plain `completionSummary`. Queue entry 13 needs one row per attempt (outcome, times, summary), structured handoff for children, multi-attempt restart without erasing provenance, and parent last-completed run context in the start prompt — without overloading `completionSummary` or review fields.

## What Changes

**Run attempts on the card**
- From: No `runAttempts`; leave-from-`running` only changes column/time; restart blocked by `Card already has session`.
- To: `runAttempts[]` oldest→newest. Open attempt **only** on successful `startCardSession` (plain `moveCard` into `running` does not open). Close on `completeCard` (`completed`), leave-to-`blocked` (`blocked`), or other leave-from-`running` including `requestReview` (`abandoned` — queue §4 “withdrawn” maps here for non-block leaves). Open-attempt gate replaces the session-id restart gate. Unassign while open rejects. Commands that are not start/complete/leave-running writers preserve `runAttempts` verbatim; unassign never deletes history.
- Reason: Queue 13 + entry 4 + slice-10 multi-attempt deferral.
- Impact: Domain, store, events, session-start, card-move, card-assignee, review-handoff.

**Structured completion handoff**
- From: `completeCard` takes only `summary`; parents expose `completionSummary` text only; human Done uses generic move confirm.
- To: Optional `handoff` object on `completeCard` (arbitrary keys; no secret scanning); every successful complete lands summary±handoff on a `completed` attempt (close open, patch last completed, or append closed row after abandoned/legacy). Child start prompt and show include each parent's last completed run summary+handoff (`completionSummary` fallback for legacy closed parents). Product Done: `card-complete-prompt` bypasses move confirm for `done` → `completeCard` from any source column; handoff keys only when non-blank.
- Reason: Queue 13; slices 11–12 field ownership; complete-after-review must still produce a completed row.
- Impact: Domain complete input, service wire, plugin args/show, UI, `buildSessionStartPrompt`.

**Events and surfaces**
- From: No run journal kinds; no runs section.
- To: `card.run_started` / `card.run_ended` (no handoff on events) with locked append orders (start: `session_started`→`run_started`→`moved`; complete with close/append: `completed`→`run_ended`→`moved`→cascades; re-complete patch: `completed`→`moved`→cascades; requestReview: `run_ended?`→`review_requested`→`moved`; leave-running move: `run_ended?`→`moved`→cascades). Detail `section.card-runs` + `cardEvents.ts` labels. APPLY_TYPES **16** and **eight** tools unchanged in count (extended complete args + show formatting only).
- Reason: Timeline + sole-writer parity.
- Impact: Persistence, UI, plugin; rebuild panel/service/plugin bundles.

**Bulk same-summary (queue §13 wording)**
- From: Unstated in code.
- To: Specs record that each attempt/complete has its own summary; **apply-time rejection of a multi-card batch sharing one summary** is slice 19 (no batch API in 13). Per-call `summary` remains required now.
- Reason: Queue text lives in 13; enforcement needs bulk actions (19).
- Impact: Spec note only in 13.

## Capabilities

### New Capabilities
- `run-history`: Attempt open/close rules, outcomes, handoff ownership, complete/re-complete algorithm, parent last-run context, detail runs list and complete prompt, event kinds/order/labels, unassign-vs-open-attempt, restart gate, preserve matrix, bulk-rule note for 19.

### Modified Capabilities
- `session-start`: Open-attempt gate; prompt parent-run sections; UI copy `Prior session is kept; Start opens a new run`.
- `agent-board-tools`: `kanban_complete` handoff; show `runAttempts` / parent `lastCompletedRun`; event-order restatement for complete.
- `board-service`: Complete wire `handoff?`; show JSON fields; counts stay 16.
- `board-persistence`: Parse/serialize `runAttempts`; new event kinds; canonical key order; event-order scenarios.
- `card-move`: Leave-`running` closes open attempt (restate “Move out of running”); Done UI bypasses move confirm → complete prompt; `blocked`/`archived` confirm unchanged.
- `card-dependencies`: Canonical order includes `runAttempts` before `parentIds`; parent-run reads via `parentCardsOf`.
- `card-editing`: `section.card-runs` / `card-complete-prompt` DOM (detail only; column tiles unchanged).
- `card-assignee`: Unassign rejected while open attempt exists; `runAttempts` preserved.
- `review-handoff`: `requestReview` closes open attempt as `abandoned` with review summary; event order includes `run_ended` when closed.

## Impact

- `src/domain`, `src/store`, `src/service`, `src/plugin`, `src/ui`, tests; rebuild `panel/*.js`, `service/main.js`, `plugin/index.js`.
- Non-goals: typed block reason/summary (14 — agent blocked attempts wait for 14; human/raw leave-to-blocked only in 13); queue §18 “stale” as a fourth outcome (18 maps to `abandoned` or amends later); bulk same-summary apply rejection (19 — queue §13 product rule recorded in specs; enforceability tracked in kanban-19 / queue amend); secret scanning; new manifest capabilities; foreign dirty staging; run list on column card tiles.
