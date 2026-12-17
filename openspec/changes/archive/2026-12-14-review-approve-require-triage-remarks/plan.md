# Review approve / reject with reviewer report Implementation Plan

> **For agentic workers:** Use superpowers:subagent-driven-development
> to implement this plan task-by-task.

**Goal:** Let a reviewer approve a Review card to Done (summary optional for humans, mandatory for agents) or send it to Triage / To Do / Ready with mandatory remarks. The worker's reply lives in `workReport`; the reviewer's text lives in `reviewSummary`; `returnFromReview` and `reviewReturnReason` are removed.

**Architecture:** Pure domain commands `approveReview` / `rejectReview` and field `workReport` in `src/domain/board.ts`; events in `src/domain/events.ts`; persistence and a tolerant event-log loader in `src/store/boardRepository.ts`; wire types in `src/service/app.ts`; tools in `src/plugin/index.ts`; the review prompt shell in `src/ui/surfaceRenderer.ts` gains `approve` and `reject` actions. `blockReason` is never written by a reviewer.

**Tech Stack:** TypeScript (strict), Bun (`bun:test`), Biome. Specs: `specs/review-approval`, `specs/review-handoff`, `specs/session-turn-review`, `specs/event-log-loading` in this change; decisions in `design.md`.

Rules: one command per Shell call with `required_permissions: ["all"]`; no linter weakening or `--no-verify`; code comments in English; commit only the paths named in the step; never stage dotfiles.

---

## Task 1: `workReport` and `requestReview` (tasks 1.1)

**Files:** `src/domain/board.ts`, `tests/reviewHandoffDomain.test.ts`

- [ ] **Step 1:** In `tests/reviewHandoffDomain.test.ts` change the first test to expect `workReport: '  ready for QA  '` and `reviewSummary` undefined. Run `bun test tests/reviewHandoffDomain.test.ts` → FAIL.
- [ ] **Step 2:** In `src/domain/board.ts` add `readonly workReport?: string;` (comment: the worker's last reply, set when a card is sent for review) after `reviewSummary` in `TaskCard`; add `withoutWorkReport`; in `requestReview` write `workReport: input.summary` and `withoutReviewSummary`; in `moveCardInternal` drop `reviewSummary` for non-review targets and drop `workReport` for targets other than `review`, `done`, `archived` (an approved card keeps it for dependents); in `blockCard` (from review) drop both. Add a test: a card with `workReport` moved to `archived` keeps it, moved to `todo` loses it.
- [ ] **Step 3:** Run the test → PASS. Commit `src/domain/board.ts tests/reviewHandoffDomain.test.ts` (`feat(domain): store worker report in workReport`).

## Task 2: `approveReview` (1.2)

**Files:** `src/domain/board.ts`, `src/domain/index.ts`, `tests/reviewApprovalDomain.test.ts` (new)

- [ ] **Step 1:** New test file (helpers like `tests/reviewHandoffDomain.test.ts`): approve with summary `'  verified  '` → `done`, verbatim `reviewSummary`, `workReport` kept, no `completionSummary`, `runAttempts` identical; without summary → no `reviewSummary` key; validation order `Card not found: x` / `Card must be in Review to approve` / `Review approval summary must not be blank` / open-parent Done gate, board unchanged each time; child in `todo` released to `ready`. Run → FAIL.
- [ ] **Step 2:** Implement in `src/domain/board.ts`:
  ```ts
  export interface ApproveReviewInput {
    readonly id: string;
    readonly summary?: string;
    readonly nowIso: string;
  }

  // Pure command: reviewer confirms a review card and closes it as done.
  export function approveReview(board: BoardState, input: ApproveReviewInput): BoardState {
    const card = board.tasks.find((task) => task.id === input.id);
    if (card === undefined) throw new Error(`Card not found: ${input.id}`);
    if (card.columnId !== 'review') throw new Error('Card must be in Review to approve');
    if (input.summary !== undefined && input.summary.trim() === '') {
      throw new Error('Review approval summary must not be blank');
    }
    if (input.nowIso.trim() === '') throw new Error('Timestamp is required');
    const moved = moveCardInternal(
      board,
      { id: input.id, columnId: 'done', nowIso: input.nowIso },
      false,
      { skipLeaveRunningRunClose: true },
    );
    const tasks = moved.tasks.map((task) =>
      task.id === input.id && input.summary !== undefined
        ? { ...task, reviewSummary: input.summary }
        : task,
    );
    return { ...moved, columns: BOARD_COLUMNS, tasks };
  }
  ```
  Export from `src/domain/index.ts`.
- [ ] **Step 3:** Run the new test → PASS. Commit (`feat(domain): approveReview`).

## Task 3: `rejectReview`, guards, remove return (1.3–1.5)

**Files:** `src/domain/board.ts`, `src/domain/index.ts`, `tests/reviewApprovalDomain.test.ts`, `tests/reviewHandoffDomain.test.ts`, `tests/requestTriage.test.ts`

- [ ] **Step 1:** Tests: `rejectReview` to `triage` (no `workReport`, no `triageSpecified`, no `blockReason` key, `reviewSummary` = reason), to `todo`, to `ready` (no unfinished children); `ready` with an unfinished child throws `Cannot move card to Ready while direct children are not Done: …`; block memory (`blockReason: 'old'`, `blockRetryCount: 1`) preserved; validation order (`Card not found`, `Card must be in Review to reject`, `Review can only be rejected to triage, todo, or ready`, `Review remarks are required`); `requestTriage` on review throws `Use rejectReview to send a card in Review to triage`; `completeCard` on a review card throws `Use approveReview to leave Review` and still works from `running`; `moveCard` review → `triage|todo|ready|done` throws `Use approveReview or rejectReview to leave Review`; `columnPlacementTargets` of a review card without children is `['triage','todo','ready','done']` (in `BOARD_COLUMNS` order) and without `ready` when a child is unfinished. Remove the `returnFromReview` tests from `tests/reviewHandoffDomain.test.ts` (lines using `returnFromReview`). Run → FAIL.
- [ ] **Step 2:** Implement `RejectReviewInput { id; columnId: 'triage' | 'todo' | 'ready'; reason; nowIso }` and `rejectReview` (validation order as in the spec; move through `moveCardInternal(..., false, { skipLeaveRunningRunClose: true, enforcePlacement: false })`; then map the card to `{ ...withoutBlockedFromReview(task), reviewSummary: input.reason }` and, for `triage`, also `withoutTriageSpecified`). In `requestTriage` throw the redirect error when the card is in `review`. In `completeCard`, before moving, throw `Use approveReview to leave Review` when the card is in `review`. In `placementColumnIds` return the four targets for `review` (drop `ready` when `unfinishedDirectChildren(board, card.id).length > 0`). In `moveCardInternal`, when `options?.enforcePlacement === true && old.columnId === 'review'` and the target is one of the four, throw `Use approveReview or rejectReview to leave Review` before `assertColumnPlacement`. Delete `returnFromReview`, `ReturnFromReviewInput`, `reviewReturnReason`, `withoutReviewReturnReason`, and their `index.ts` exports; export the new command and type.
- [ ] **Step 3:** Run `bun test tests/reviewApprovalDomain.test.ts tests/requestTriage.test.ts tests/reviewHandoffDomain.test.ts`; fix tests in other files that used `returnFromReview` (`rg returnFromReview tests`). → PASS for the touched files. Commit the touched src/test paths (`feat(domain): rejectReview, review exit guards, remove returnFromReview`).

## Task 4: Events and timeline (2.1)

**Files:** `src/domain/events.ts`, `src/ui/cardEvents.ts`, `tests/reviewApprovalEvents.test.ts` (new), `tests/reviewHandoffDomain.test.ts`

- [ ] **Step 1:** Tests via `applyBoardCommand`: approve → `['card.review_approved','card.moved']` (+ child `card.moved` when released), `summary` key omitted when absent; reject → `['card.review_rejected','card.moved']` with `toColumnId` equal to the target and no `card.triage_requested`; `eventsForCard` includes both; timeline labels `Review approved: ok`, `Review approved`, `Review rejected: tests missing`. Run → FAIL.
- [ ] **Step 2:** In `src/domain/events.ts` replace the `card.review_returned` union member with the two new ones; in `applyBoardCommand` replace the `returnFromReview` case with `approveReview` (shape of `completeCard`: event, moved, `cascadeDirectChildren`) and `rejectReview` (event, moved); update `BoardCommand` and `eventsForCard`; update `src/ui/cardEvents.ts` labels.
- [ ] **Step 3:** Run the tests → PASS. Commit (`feat(events): review approved and rejected`).

## Task 5: Persistence and tolerant loader (2.2, 2.3)

**Files:** `src/store/boardRepository.ts`, `src/domain/events.ts`, `tests/reviewHandoffStore.test.ts`, `tests/reviewApprovalStore.test.ts` (new), `tests/boardPersistenceStore.test.ts`

- [ ] **Step 1:** Tests: `workReport` round-trips verbatim and blank / non-string is rejected on load (mirror the `reviewSummary` cases in `tests/reviewHandoffStore.test.ts`); a stored card with `reviewReturnReason: 'old'` loads without the key and re-serializes without it; both new events parse and serialize (`summary` optional, unknown keys stripped, blank `reason` rejected); a log with `card.created` (seq 1), `card.review_returned` (seq 2), `card.moved` (seq 3) loads as two events with `seq` 1 and 2; a malformed known event and a `null` entry are skipped without throwing; stored `seq` 1,1,5 loads as 1,2,3; a string or a record without `events` loads as `[]`; `saveBoard` over a log with a malformed entry succeeds and appends with the next `seq`; `serializeEventLog` with kind `card.unknown` still throws. Rewrite every existing loader test that expects a throw (including the `{ kind: 'card.unknown', … }` item in the `malformed` list of `tests/boardPersistenceStore.test.ts`, line ~254, and the non-contiguous-seq / bad-seq cases) to expect skipping or renumbering; keep strict checks only for `serializeEventLog`. Run → FAIL.
- [ ] **Step 2:** In `src/domain/events.ts` export `BOARD_EVENT_KINDS` (every `BoardEvent['kind']`) typed `as const satisfies readonly BoardEvent['kind'][]` plus a type-level check that no kind is missing (`type _Missing = Exclude<BoardEvent['kind'], (typeof BOARD_EVENT_KINDS)[number]>` assigned to `never`). In `boardRepository.ts`: mirror every `reviewSummary` site for `workReport`; delete every `reviewReturnReason` site and the `card.review_returned` cases; add the two new event kinds beside `card.review_requested` in parse and `eventToJson`; rewrite `deserializeEventLog` so it never throws: return `[]` when the value is not a record with an `events` array; parse each entry in a `try`/`catch` that skips it on failure (unknown kind, non-object, malformed fields); return `renumberEventSeqs(parsedDrafts)` always. Make the catalog loader use the same function. Keep `serializeEventLog` strict.
- [ ] **Step 3:** Run `bun test tests/reviewHandoffStore.test.ts tests/reviewApprovalStore.test.ts tests/boardPersistenceStore.test.ts` → PASS. Commit (`feat(store): workReport, review verdict events, tolerant event log`).

## Task 6: Service wire and card show (3.1, 3.3)

**Files:** `src/service/app.ts`, `tests/reviewApprovalService.test.ts` (new), `tests/serviceSessionEvents.test.ts`, `tests/service.test.ts`

- [ ] **Step 1:** In `tests/serviceSessionEvents.test.ts` change the three `reviewSummary` assertions (lines ~213, 327, 341) to `workReport` and add a `reviewSummary` undefined check at the first. New service tests (harness style of `tests/service.test.ts`): apply `approveReview` `{id}` and `{id, summary}` → 200, `done`, one emit each; `{id, summary: 5}` / `{id, extra: 1}` → 400 `Invalid apply wire`; `rejectReview` `{id, columnId: 'todo', reason}` → `todo` with `reviewSummary`; `{id, reason}` and `{id, columnId: 'todo', reason: 1}` → 400 `Invalid apply wire`; `returnFromReview` → 400 `returnFromReview`; show JSON of a review card has `workReport` and never `reviewReturnReason`; show JSON of a child whose parent was approved has `parents[0].workReport` and no `completionSummary`. Update any `service` test that applied `returnFromReview`. Run → FAIL.
- [ ] **Step 2:** In `APPLY_TYPES` replace `'returnFromReview'` with `'approveReview'`, `'rejectReview'`; replace the `toCommand` case; replace the wire-shape block near line 1204 (the old block checks `requestReview` / `returnFromReview` keys): keep it for `requestReview` and add checks for the two new types (keys, string types, `columnId` one of the three); show JSON: add `workReport`, drop `reviewReturnReason`; in the `parents` map (~line 1858) add `workReport` for a done/archived parent that has one.
- [ ] **Step 3:** Run `bun test tests/reviewApprovalService.test.ts tests/serviceSessionEvents.test.ts tests/service.test.ts` → PASS. Commit (`feat(service): approveReview and rejectReview apply types`).

## Task 7: Plugin tools (3.2)

**Files:** `src/plugin/index.ts`, `tests/plugin.test.ts`

- [ ] **Step 1:** Tests: `kanban_approve_review` blank summary → `Review summary is required`, no apply, valid → applies `approveReview`; `kanban_reject_review` blank reason → `Review remarks are required`, invalid `columnId` rejected by schema enum, valid → applies `rejectReview`; `kanban_return_from_review` is not registered (update the tool-id list assertion in `tests/plugin.test.ts`); `kanban_move` to `done` / `triage` / `todo` / `ready` for a card with status `review` returns the redirect messages from the spec; `kanban_show` text has `Work report: …`. Run → FAIL.
- [ ] **Step 2:** Replace `kanban_return_from_review` with the two new tools; in `kanban_move` fetch the card and redirect for status `review` before the existing `done`/`triage` handling; add `workReport` to the show type (~line 115) and text (~185), remove `reviewReturnReason` there; print `Work report` under each parent (next to the `Completion summary` line ~170).
- [ ] **Step 3:** Run `bun test tests/plugin.test.ts` → PASS. Commit (`feat(plugin): approve and reject review tools`).

## Task 8: UI prompts and interception (4.1, 4.2)

**Files:** `src/ui/surfaceRenderer.ts`, `src/ui/boardReady.ts`, `tests/reviewApprovalUi.test.ts` (new), `tests/movePrompt.test.ts`, `tests/support/dom.ts`

- [ ] **Step 1:** Tests (follow `tests/movePrompt.test.ts`): a review card shows `Approve`, `Send to Triage`, `Send to To Do`, `Send to Ready`; `Send to Ready` hidden with an unfinished child; Approve with empty text calls `onApproveReview(id, undefined)`, with text passes it; each `Send to …` with blank text shows `Review remarks are required` (role alert) and does not call the handler; with text calls `onRejectReview(id, columnId, text)`; drag or `Move to` from review onto Done / To Do / Triage opens the matching prompt and sends no raw move; request-review label contains `Work report` and `required`; `.card-review-work-report` and `.card-review-summary` render verbatim; no `Request changes` or `.card-review-return-reason`. Update old assertions (`rg "Request changes|Return reason|Review summary|onReturnFromReview" tests`). Run → FAIL.
- [ ] **Step 2:** In `surfaceRenderer.ts`: `ReviewState` `{ action: 'request' | 'approve' | 'reject'; targetColumnId?: 'triage' | 'todo' | 'ready' }`; handler interface drops `onReturnFromReview`, adds `onApproveReview` and `onRejectReview`; `paintReviewSection` shows the buttons per the spec and the two text blocks; `paintReviewPrompt` picks title, caption (`Work report (required)`, `Approval note (optional)`, `Remarks (required)`), and button label per action; `submitReview` skips the blank check for `approve`, uses `Review remarks are required` for `reject`, routes to the right handler; `requestMove` intercepts the four targets from `review` and calls `requestReview`-style opener with the action and target; adjust `offeredMoveColumns` only if a target is missing after Task 3. In `boardReady.ts` replace the `onReturnFromReview` wiring (~544) with `approveReview` / `rejectReview` applies (include `boardSlug`).
- [ ] **Step 3:** Run `bun test tests/reviewApprovalUi.test.ts tests/movePrompt.test.ts` and the rest of the UI tests → PASS. Commit (`feat(ui): approve and send-back prompts for review cards`).

## Task 9: Check, build, sweep (5.1–5.3)

- [ ] **Step 1:** Run `bun run check`; fix failures by refactoring code (no lint suppression).
- [ ] **Step 2:** Run `bun run build`, then `bun run check` again → green. Commit rebuilt bundles that changed (`panel/main.js`, `panel/page.js`, `service/main.js`, `plugin/index.js`) with `build: rebuild bundles for review approve/reject`.
- [ ] **Step 3:** Sweep stale names in the nine living specs listed in task 5.3 with StrReplace edits (replace `returnFromReview` with `approveReview`/`rejectReview` in wake and wire lists, drop `reviewReturnReason` from field lists and canonical key order, `kanban_return_from_review` with `kanban_approve_review`, `kanban_reject_review` and update tool counts, remove the `block-unblock` scenario `returnFromReview does not touch counter`), then `openspec validate --specs`. Commit the spec paths only.
- [ ] **Step 4:** Tick every box in `tasks.md`.
