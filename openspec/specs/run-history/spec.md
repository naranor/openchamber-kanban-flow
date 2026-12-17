# run-history Specification

## Purpose

Per-card run attempt history with structured completion handoff on completed attempts, multi-attempt restart without erasing provenance, parent last-completed run context at child session start, journal mirror events without handoff payloads, and product Done via `completeCard` — without overloading `completionSummary` or review fields.

## Requirements

### Requirement: Run attempt and handoff field model

`TaskCard` MAY carry `readonly runAttempts?: readonly CardRunAttempt[]`; the key MUST be omitted when the array is empty or never present. `completionSummary`, `reviewSummary`, and `workReport` MUST remain owned only by their existing commands; structured completion handoff MUST live on a **completed** attempt as `handoff?: CompletionHandoff`, not inside `completionSummary` and not as review fields.

`RunOutcome` MUST be exactly `'completed' | 'blocked' | 'abandoned'`. `CompletionHandoff` MUST be `Readonly<Record<string, unknown>>` with no required keys; recommended product keys `changedFiles`, `howVerified`, and `remainingRisk` are documented only and MUST NOT be schema-enforced. Arbitrary extra keys MUST be kept. Non-object handoff (`null`, array, primitive) MUST throw `Completion handoff must be an object`. Nested values MUST be stored as given; the board MUST NOT scan or redact secrets. Empty object `{}` MUST be accepted and stored when the caller sends it.

`CardRunAttempt` MUST carry:
- `startedAtIso: string` — required when the attempt opens;
- `endedAtIso?: string` — omitted while open; set on close;
- `outcome?: RunOutcome` — omitted while open; one of the three literals when closed;
- `summary?: string` — omitted while open or when no reason text; verbatim on close when set (trim used only for emptiness checks where required);
- `sessionId?: string` — set from start input when the attempt opens (verbatim); preserved on close;
- `handoff?: CompletionHandoff` — only when `outcome === 'completed'` and a handoff object was supplied; MUST be omitted otherwise.

At most one open attempt per card. If any attempt lacks `endedAtIso`, it MUST be the **last** array element; otherwise parse MUST throw `Invalid task record: malformed fields`. More than one open attempt MUST throw the same malformed error. Closed attempts (`endedAtIso` set) MUST include `outcome` ∈ enum; open attempts MUST omit `outcome`, `summary`, and `handoff`. `handoff` present with any other outcome or on an open attempt MUST throw `Invalid task record: malformed fields`.

#### Scenario: Open attempt must be last element

- **WHEN** a task has `runAttempts` where a closed attempt follows an open attempt in the array
- **THEN** deserialization throws `Invalid task record: malformed fields` without storage writes

#### Scenario: Handoff only on completed closed attempts

- **WHEN** a stored attempt has `handoff` with `outcome: 'abandoned'` or without `endedAtIso`
- **THEN** deserialization throws `Invalid task record: malformed fields`

#### Scenario: Non-object handoff rejects at domain complete

- **WHEN** `completeCard` receives `handoff` that is an array or string
- **THEN** it throws `Completion handoff must be an object` without mutating the board

### Requirement: Run attempt writers and leave-from-running outcomes

Open attempts MUST be created **only** by successful `startCardSession`, appending `{ startedAtIso: nowIso, sessionId: input.sessionId }`, and by successful `resumeBlockedSession`, appending `{ startedAtIso: nowIso, sessionId: <the card's existing assigneeSessionId> }`. Plain `moveCard` into `running` MUST NOT open an attempt.

On leave-from-`running`: if an open attempt exists, it MUST be closed; if none exists, the domain MUST NOT append a synthetic row.

| Path | Attempt effect |
| --- | --- |
| `startCardSession` success | Append open `{ startedAtIso, sessionId }`; set `assigneeSessionId` verbatim |
| `resumeBlockedSession` success | Append open `{ startedAtIso, sessionId }` with the existing `assigneeSessionId`; `assigneeSessionId` unchanged |
| `blockAwaitingInput` | Close open (if any) → `blocked`, `summary` = `Waiting for user input: <kind>` |
| `completeCard` | See complete algorithm requirement; MUST omit all block memory fields on success |
| `blockCard` typed blocked/triage path | Close open (if any) → `blocked`, `summary` = verbatim block reason |
| `blockCard` dependency→`todo` from `running` | Close open (if any) → `abandoned`, `summary` omitted |
| `unblockCard` | MUST NOT open or close attempts |
| `moveCard` `running`→`blocked` | Close open (if any) → `blocked`, `summary` omitted |
| `moveCard` other leave-`running` | Close open (if any) → `abandoned`, `summary` omitted |
| `requestReview` | Close open (if any) → `abandoned`, `summary` = review summary verbatim |
| `clearCardAssignee` with open attempt | Throw `Card has an open run attempt; leave running first` |
| Return-from-review, heartbeat, filters, comments, link parents | MUST NOT open or close attempts; return-from-review MUST NOT touch `blockRetryCount` |

Only `completeCard` MUST yield `outcome: 'completed'`. Raw `moveCard` to `done` from `running` MUST close an open attempt as `abandoned` (and MUST NOT set `completionSummary`).

#### Scenario: Start appends open attempt only via startCardSession

- **WHEN** `startCardSession` succeeds on a ready card and when plain `moveCard` moves a card into `running`
- **THEN** the start path appends one open attempt with `sessionId` verbatim and no `outcome`, and the plain move does not append or change `runAttempts`

#### Scenario: Resume appends an open attempt on the existing session

- **WHEN** `resumeBlockedSession` succeeds on a blocked card with `assigneeSessionId: 'ses-1'` and one closed attempt
- **THEN** `runAttempts` has two entries, the last is open with `sessionId: 'ses-1'`, and the first is unchanged

#### Scenario: Leave to blocked closes as blocked without summary

- **WHEN** a card in `running` with an open attempt is moved to `blocked` via `moveCard`
- **THEN** the last attempt closes with `outcome: 'blocked'`, `endedAtIso: nowIso`, and no `summary` key

#### Scenario: Leave without open attempt is silent

- **WHEN** a card in `running` with no open attempt (empty or absent `runAttempts`) is moved to `todo`
- **THEN** the move succeeds, `runAttempts` is unchanged, and no synthetic attempt row is appended

#### Scenario: Request review closes with abandoned and review summary

- **WHEN** `requestReview` runs on a running card with an open attempt and summary `"Ship it"`
- **THEN** the open attempt closes with `outcome: 'abandoned'`, `summary: "Ship it"`, and the card moves to `review` with `reviewSummary` set separately

#### Scenario: Typed block from running sets blocked summary

- **WHEN** `blockCard` succeeds on a running card with an open attempt and reason `"Need creds"`
- **THEN** the last attempt closes with `outcome: 'blocked'`, `summary: "Need creds"`, and events include `card.run_ended` before `card.blocked`

#### Scenario: Dependency block from running closes attempt as blocked

- **WHEN** `blockCard` with `blockType: 'dependency'` runs from `running` with a block reason
- **THEN** the open attempt closes with `outcome: 'blocked'` and `summary` equal to the block reason

#### Scenario: Unblock does not touch attempts

- **WHEN** `unblockCard` succeeds on a blocked card with closed `runAttempts`
- **THEN** `runAttempts` is unchanged and no `card.run_ended` is emitted

### Requirement: completeCard and re-complete algorithm

`CompleteCardInput` MUST be `{ readonly id: string; readonly summary: string; readonly nowIso: string; readonly handoff?: CompletionHandoff }`. `completeCard(board, input)` MUST execute in exact order:

1. If `input.summary.trim()` is empty → throw `Completion summary is required`; if `handoff` key is present and value is not a plain object → throw `Completion handoff must be an object`.
2. Run `moveCardInternal(..., 'done', allowSameColumn: true)` (missing card, placement when enforced on other entry points).
3. Set card `completionSummary` to verbatim `input.summary`.
4. Attempts — exactly one of:
   - **Open exists** → close it as `completed` with `endedAtIso: nowIso`, `summary`, and `handoff` present only when input included `handoff` (else omit `handoff` on that attempt). Emit `card.run_ended`.
   - **Else last attempt has `outcome === 'completed'`** (re-complete) → replace that attempt's `summary`; if input included `handoff`, replace `handoff` (including `{}`); if input omitted `handoff`, **omit** `handoff` on that attempt (clear — no merge). Do **not** emit `card.run_ended`.
   - **Else** (no open attempt and no prior `completed` attempt) → **append** closed attempt `{ startedAtIso: nowIso, endedAtIso: nowIso, outcome: 'completed', summary, sessionId?: card.assigneeSessionId if set, handoff?: if input included }`. Emit `card.run_ended`.
5. Events via `applyBoardCommand`: always `card.completed`; then `card.run_ended` when step 4 says so; then primary `card.moved`; then cascades.

Every successful `completeCard` MUST leave a `completed` attempt row that can hold summary and optional handoff.

#### Scenario: Complete closes open attempt with handoff

- **WHEN** a running card with an open attempt is completed with summary `"Done"` and handoff `{ changedFiles: "a.ts" }`
- **THEN** the attempt closes as `completed` with that summary and handoff, `completionSummary` is `"Done"`, and events are `[card.completed, card.run_ended, card.moved, …cascades]`

#### Scenario: Re-complete patches last completed without run_ended

- **WHEN** card `a` is already `done` with a closed `completed` attempt and `completeCard` runs with summary `"New"` omitting `handoff`
- **THEN** the last `completed` attempt's `summary` becomes `"New"`, `handoff` is omitted on that attempt, `completionSummary` is `"New"`, and events are `[card.completed, card.moved, …cascades]` with no `card.run_ended`

#### Scenario: Complete after review appends closed completed row

- **WHEN** a card in `review` after an abandoned close from `requestReview` has no open attempt and no prior `completed` attempt, and `completeCard` succeeds
- **THEN** a new closed attempt is appended with `startedAtIso` and `endedAtIso` equal to `nowIso`, `outcome: 'completed'`, and `card.run_ended` is emitted

### Requirement: Multi-attempt restart gate

`validateCardReadyToStart(board, cardId)` check 3 MUST apply **only when** `card.runAttempts` is defined: if any element of `card.runAttempts` lacks `endedAtIso` → throw `Card already has an open run attempt`. When `runAttempts` is absent or undefined on the card, check 3 MUST pass without inspecting attempts. The error `Card already has session: <id>` MUST NOT be thrown from `validateCardReadyToStart`. A `ready` card that left `running` (attempt closed, prior `assigneeSessionId` still present) MUST be allowed to start again; a new session MUST overwrite `assigneeSessionId`; prior attempts MUST keep their historical `sessionId`.

#### Scenario: Ready with prior session and no runAttempts passes check 3

- **WHEN** a `ready` card has `assigneeSessionId: 'ses-old'`, no `runAttempts` key, assigned project, and closed parents
- **THEN** `validateCardReadyToStart` passes check 3 and `startCardSession` may succeed

#### Scenario: Closed attempts allow restart with prior session id on card

- **WHEN** a `ready` card has closed `runAttempts`, `assigneeSessionId: 'ses-old'`, and assigned project, and `startCardSession` runs with a new session id
- **THEN** validation passes, a new open attempt appends, and `assigneeSessionId` becomes the new session id verbatim

#### Scenario: Open attempt blocks restart

- **WHEN** `card.runAttempts` is defined and the last entry lacks `endedAtIso` and `validateCardReadyToStart` runs
- **THEN** it throws `Card already has an open run attempt` without mutating the board

### Requirement: Parent last-completed run context at child start

`buildSessionStartPrompt` MUST keep the existing header and optional `Parents:` line. After the header section and before `Description:`, for each parent from `parentCardsOf(board, card.id)` in `parentIds` order, it MUST emit a parent-run block when either (a) the parent has at least one attempt with `outcome === 'completed'` — use the **last** such attempt's `summary` and `handoff`, or (b) fallback: no such attempt, but parent has `completionSummary` set and `columnId` is `done` or `archived` — use that summary and omit Handoff. Format:

```
Parent run (<id> "<title>"):
Summary: <text>
Handoff:
<JSON.stringify(handoff, null, 2)>
```

Skip the `Summary:` line when summary is absent; skip the `Handoff:` block when handoff is absent. Handoff serialization MUST be exactly `JSON.stringify(value, null, 2)`. If the full prompt exceeds `GUEST_ATTACH_TEXT_MAX` after build, existing `validateStartSessionInput` MUST reject before `host.startSession` with the living oversize error — **no silent truncate** and no omitting Handoff as a soft fallback.

#### Scenario: Parent run block uses last completed attempt regardless of column

- **WHEN** a parent has two closed attempts, the first `completed` with summary `"First"` and a later `abandoned`, and the parent is currently in `todo`
- **THEN** the prompt uses summary `"First"` and that attempt's handoff if present

#### Scenario: Legacy parent uses completionSummary fallback only when done or archived

- **WHEN** a parent in `done` has `completionSummary` but no `completed` attempt
- **THEN** the prompt includes `Summary:` from `completionSummary` and no `Handoff:` block

#### Scenario: Todo parent with completionSummary but no completed attempt omits parent-run block

- **WHEN** a parent in `todo` has `completionSummary` set and no attempt with `outcome === 'completed'`
- **THEN** `buildSessionStartPrompt` emits no `Parent run (` block for that parent

### Requirement: Bulk per-card summary product rule for slice 19

Queue entry 13 forbids closing a batch with one shared summary. Every `completeCard` call MUST carry its own required `summary` now. Multi-select bulk complete and apply-time rejection of a multi-card batch sharing one summary are owned by slice 19; this slice MUST NOT add a batch apply API. Specs MUST record that enforceability waits for slice 19.

#### Scenario: Each complete call requires its own summary today

- **WHEN** two sequential `completeCard` applies run with distinct summaries
- **THEN** each succeeds independently with its own `completionSummary` and completed attempt row

### Requirement: Run journal events and append orders

The event model MUST add `card.run_started` and `card.run_ended` as in prior slices plus honor `block-unblock` `card.blocked` and `card.unblocked` append orders. Timeline labels for `card.run_ended` MUST include `Run ended (blocked): <summary>` when `outcome: 'blocked'` and `summary` is present.

Per-command append order MUST include:
- `blockCard` typed path: `card.run_ended?`, `card.blocked`, primary `card.moved`, cascades.
- `blockCard` dependency→todo: `card.run_ended?`, primary `card.moved`, cascades (no `card.blocked`).
- `unblockCard`: `card.unblocked`, primary `card.moved`, cascades.

#### Scenario: Request review without open attempt emits no run_ended

- **WHEN** `requestReview` succeeds on a `running` card with absent or closed-only `runAttempts`
- **THEN** appended events are `[card.review_requested, card.moved]` in that order with no `card.run_ended`

#### Scenario: Start emits session_started then run_started then moved

- **WHEN** `applyBoardCommand` succeeds for `startCardSession`
- **THEN** events are `[card.session_started, card.run_started, card.moved]` in that order

#### Scenario: Run ended event never carries handoff key

- **WHEN** an event log contains `card.run_ended` with an extra `handoff` property
- **THEN** deserialization throws `Invalid event record: malformed fields`

#### Scenario: Run ended blocked label includes summary when set

- **WHEN** the journal contains `card.run_ended` with `outcome: 'blocked'` and `summary: "Need creds"`
- **THEN** `eventsForCard` timeline text includes `Run ended (blocked): Need creds`

---

### Requirement: Run history and complete UI on both surfaces

View mode MUST mount `section.card-runs` immediately after `section.card-review`, then optional `section.card-block` when block memory keys are set (per `card-editing`), then `section.card-dependencies`; edit mode MUST omit runs and block sections. Human Done path MUST bypass move confirmation for target `done` as in prior slices. Panel and page MUST share the same block prompt, Unblock control, and intercept rules via the common surface renderer.

Human block path MUST bypass `section.card-move` / generic move confirmation for target `blocked`: drag or Move-to targeting `blocked` MUST open `div.card-block-prompt` (type select `.card-block-prompt-type` with options `needs_input`, `dependency`, `capability`; textarea `.card-block-prompt-reason`; Confirm; Cancel; error `.card-block-prompt-error`). Confirm MUST call `onBlockCard(cardId, reason, blockType)` → `blockCard` apply. The UI MUST always send the selected `blockType` literal on confirm. Cancel MUST be a no-op. Blank reason MUST stay in the prompt. When `columnId === 'blocked'`, an Unblock control MUST be visible regardless of whether block memory keys are set (including after raw `moveCard` into `blocked`) and MUST call `onUnblockCard(cardId)` immediately with in-flight disable (`blockBusy` true while pending).

Among former confirm-on-move targets, only `archived` MUST remain on the move-confirmation path; `blocked` MUST NOT use `section.card-move` confirmation.

`BoardHandlers` MUST expose `onBlockCard(cardId: string, reason: string, blockType: BlockType): Promise<BoardState>` and `onUnblockCard(cardId: string): Promise<BoardState>`. Guest writes MUST use `applyAndSave` only with **zero** `saveBoard(` call sites.

Product UI drag and Move-to from `blocked` to any other column MUST NOT call generic `moveCard`; MUST surface Unblock or reject the generic path (complete-to-done via `completeCard` remains allowed).

#### Scenario: Done drag bypasses move confirm and calls completeCard

- **WHEN** a card in `review` is dragged to the Done column and the user confirms the complete prompt with non-blank summary
- **THEN** no `section.card-move` confirmation appears, `onCompleteCard` applies `completeCard`, and the card becomes `done` with `completionSummary` set

#### Scenario: Human UI omits handoff key when all three fields blank

- **WHEN** the user confirms complete with summary only and all three handoff fields empty or whitespace
- **THEN** the apply wire includes `summary` only and does not include `handoff`

#### Scenario: Blocked Move-to opens block prompt not move confirm

- **WHEN** a card in `todo` selects `Blocked` from `Move to` and confirms the block prompt with non-blank reason
- **THEN** no `section.card-move` confirmation appears, `onBlockCard` applies `blockCard`, and the card becomes `blocked` with retry fields set

#### Scenario: Blocked removed from confirm columns

- **WHEN** `CONFIRMED_MOVE_COLUMNS` is read after this change
- **THEN** it deep-equals `['done', 'archived']`, `moveNeedsConfirmation('blocked')` is `false`, and human UI targeting `blocked` uses the block prompt instead of `section.card-move`

### Requirement: Run history and complete prompt styles

`panel/style.css` MUST define minimal layout rules for run and complete UI (zero `px` tokens, zero `--*:` property definitions, and zero pre-selector comments in these rule blocks): `.card-runs` and `.card-complete-prompt` each with `display: flex`, `flex-direction: column`, `gap: var(--board-gap)`, `min-width: 0`, and `overflow-wrap: anywhere`; `.card-run-item` with `min-width: 0` and `overflow-wrap: anywhere`; `.card-complete-prompt-summary` and the three handoff field classes (`.card-complete-prompt-changed-files`, `.card-complete-prompt-how-verified`, `.card-complete-prompt-remaining-risk`) with `min-width: 0`; `.card-complete-prompt-error` with `color: var(--oc-error-text)`, `min-width: 0`, and `overflow-wrap: anywhere`. Dialog chrome wrapping the complete prompt MUST reuse `.board-chrome-dialog` rules. `@media (pointer: coarse)` MUST include `min-height: 2.75rem` for primary actions inside `.card-complete-prompt` using existing `.oc-sdk-btn` selectors in the same coarse block as other board controls.

#### Scenario: Run and complete prompt styles stay minimal

- **WHEN** `panel/style.css` is inspected
- **THEN** `.card-runs`, `.card-run-item`, `.card-complete-prompt`, handoff field classes, and `.card-complete-prompt-error` declare the required properties with no `px`, no `--*:`, and no pre-selector comments in those blocks

### Requirement: Complete and run-history paths use boardSlug

`completeCard` and other run-history writers on the guest path MUST `POST /v1/apply` with required top-level `boardSlug` for the selected board. Parent last-completed-run context MUST be computed from parents on that same board only.

#### Scenario: Complete sends boardSlug

- **WHEN** the user completes a card on selected board `ops`
- **THEN** apply includes `boardSlug: "ops"` and run attempts update only on that board’s card

### Requirement: Stale dispatch claim closes as abandoned

`releaseStaleDispatchClaim` MUST close an open run attempt with `outcome: 'abandoned'` and MUST omit `summary`. When no open attempt exists, it MUST NOT synthesize a run row. This MUST NOT introduce a fourth `RunOutcome`.

#### Scenario: Stale close matches leave-running abandoned without summary

- **WHEN** stale release runs on a running card with an open attempt
- **THEN** the attempt ends as `abandoned` without a `summary` key

### Requirement: deleteCard abandons open run attempt

When `deleteCard` (or batch `deleteCards` for that card) runs on a card with an open run attempt, the domain MUST close that attempt as `abandoned` without `summary` before removing the task. Removal of the task MUST remove embedded `runAttempts` from persisted board state. Domain delete helpers MUST NOT call `sessions.stop` or any host session API. Host session stop after delete is a service responsibility defined in `board-service` / `board-dispatcher`.

#### Scenario: Open attempt abandoned without summary on delete

- **WHEN** `deleteCard` runs on a card with an open attempt
- **THEN** the closed attempt has status `abandoned`, omits `summary`, and the task row is absent afterward

#### Scenario: Domain delete does not touch the host

- **WHEN** domain `deleteCard` or `deleteCards` runs
- **THEN** no `sessions.stop` (or other host session) call is made from domain code

---

### Requirement: Bulk complete shared summary refuse

Bulk-done flows MUST refuse a per-card `completeCard` apply when the trimmed summary equals any summary already successfully applied earlier in the same bulk-done batch, using exact message `Cannot complete multiple cards with the same summary`. Earlier successful completions in that batch MUST NOT roll back. Distinct per-card summaries in sequential prompts remain allowed.

#### Scenario: Second identical summary refused

- **WHEN** bulk-done already completed card `a` with summary `Fix` and the user enters `Fix` for card `b`
- **THEN** `b` is refused with `Cannot complete multiple cards with the same summary` and `a` remains done

---

### Requirement: Bulk shared-summary defer note superseded by kanban-19

Any prior deferred note that bulk completion might share one summary across multiple cards MUST be updated to state that change `kanban-19` enforces per-card distinct summaries in bulk-done via `Cannot complete multiple cards with the same summary`.

#### Scenario: Spec defers to kanban-19 bulk rule

- **WHEN** run-history documentation describes multi-card complete in bulk UI
- **THEN** it cites the kanban-19 refuse string and sequential distinct prompts

### Requirement: Run-history oversize uses WithPin prompt

Session-start oversize and parent-handoff prompt scenarios MUST measure the assembled `buildSessionStartPromptWithPin` text (skills header included) against `GUEST_ATTACH_TEXT_MAX`. Living run-attempt open/close rules are otherwise unchanged.

#### Scenario: Skills header counted in oversize

- **WHEN** a card’s skills header plus living prompt body exceeds `GUEST_ATTACH_TEXT_MAX`
- **THEN** start bounds reject before host create and no open run attempt is written

### Requirement: Goal runtime resets with run attempt lifecycle

Opening a new run attempt and any leave of `running` MUST omit `goalMoveCount`, `goalJudgeStatus`, `goalLastJudgedReplyHash`, and `goalContinueFailedReplyHash` while preserving `goal` and `goalMoveLimit`.

#### Scenario: Attempt close clears goal runtime

- **WHEN** a goal card’s open run attempt closes because the card left `running`
- **THEN** goal runtime count/status/hashes are omitted and `goal` remains true when it was set

### Requirement: completeCard subject to PR gate before run close

`completeCard` on a card with `prCompletionContract` and/or `prBoundUrl` MUST pass the PR completion gate before the done transition and run-attempt close are written. When the gate rejects, the service MUST NOT close the run attempt as completed and MUST NOT set `completionSummary` from that attempt.

#### Scenario: Rejected complete leaves run open state unchanged

- **WHEN** a contracted `running` card is completed and the port returns inaccessible
- **THEN** the card is not in `done` and no successful completion run close from that apply is recorded

### Requirement: Complete prompt mounts in chrome dialog

Human Done path MUST open `div.card-complete-prompt` inside `dialog.board-chrome-dialog` per `surface-form-chrome`. Field set (Summary, Changed files, How verified, Remaining risk), Confirm/Cancel, handoff blank omission, and `onCompleteCard` apply MUST remain as in living run-history requirements. The prompt MUST NOT mount inside `section.card-detail`.

#### Scenario: Complete dialog hosts four fields

- **WHEN** the complete prompt opens
- **THEN** Summary, Changed files, How verified, and Remaining risk fields exist inside an open chrome dialog and Confirm is primary

### Requirement: Complete prompt marks required and optional fields

The complete prompt MUST keep the fields Summary, Changed files, How verified, and Remaining risk. The Summary label MUST include `Summary` and `required`. Each handoff label MUST include its field name (`Changed files`, `How verified`, or `Remaining risk`) and `optional`. Blank handoff omission and `onCompleteCard` apply MUST stay as in the living complete prompt.

#### Scenario: Summary is required and handoff is optional

- **WHEN** the complete prompt opens
- **THEN** the summary label includes `Summary` and `required`, and each handoff label includes its field name and `optional`

#### Scenario: Blank handoff stays omitted

- **WHEN** the user confirms with a summary only and the three handoff fields empty
- **THEN** the apply wire includes `summary` only and does not include `handoff`

---

### Requirement: Complete prompt alerts and keeps Cancel

The complete prompt MUST follow `surface-form-chrome` for dialog name, card title in the heading, `role="alert"` on `.card-complete-prompt-error`, invalid summary association, and Cancel while busy.

#### Scenario: Error alerts and Cancel stays available

- **WHEN** Confirm is in flight after a non-blank summary
- **THEN** Cancel stays enabled and an apply error is shown with `role="alert"` on `.card-complete-prompt-error`

### Requirement: Optional complete fields start collapsed

In the complete gate dialog, the required summary field MUST be visible immediately. Changed files, how verified, and remaining risk MUST start inside a collapsed disclosure labeled for optional handoff detail. Confirm MUST remain reachable without expanding that disclosure. Confirm button text MUST name the action (for example `Confirm complete`), not bare `Confirm`.

#### Scenario: Optional handoff starts collapsed

- **WHEN** the complete prompt opens
- **THEN** summary is visible and the three optional handoff fields are behind a collapsed disclosure

#### Scenario: Confirm names the action

- **WHEN** the complete prompt is open
- **THEN** the primary control text includes `complete` (case-insensitive) rather than only `Confirm`

---

### Requirement: Run history uses human display times

Card run entries MUST show times through the same human display formatter used for comments (`formatDisplayTime` or equivalent). Handoff payloads MUST NOT be shown as a raw `JSON.stringify` dump; each present handoff field MUST render as a labeled line.

#### Scenario: Run time is human-readable

- **WHEN** a card with a prior run is open and Runs is visible
- **THEN** the run timestamp is not a raw ISO-only dump without formatting

#### Scenario: Handoff is not JSON.stringify

- **WHEN** a run has handoff summary text
- **THEN** the UI does not display the exact output of `JSON.stringify` on the handoff object as the only presentation

---

### Requirement: Child index and tool-fetch directive at parent session start

`buildSessionStartPrompt(board, card, boardSlug)` and `buildSessionStartPromptWithPin(board, card, boardSlug)` MUST accept a non-blank `boardSlug` string and MUST pass it through unchanged into the prompt body. When `childCardsOf(board, card.id)` is empty, the prompt MUST NOT contain a `Children:` section and MUST NOT contain the child tool-fetch directive. When the card has one or more direct children, after any parent-run blocks and before the `Description:` section (or before `Comments:` when description is blank), the prompt MUST emit, in order:

1. A `Children:` line listing every direct child from `childCardsOf` in that function's order as `"<title>" (<id>)` joined with `, `.
2. A blank-line-separated instruction block whose exact text MUST be:

```
Child results:
You MUST obtain each listed child's work results with the board tools before finishing this card. Call kanban_show with boardSlug "<boardSlug>" and cardId set to that child's id to read workReport, completionSummary, comments, runAttempts, and other show fields. Do not assume the Children list alone is the work product — process those fetched results as this card's job.
```

where `<boardSlug>` is the `boardSlug` argument verbatim. The start prompt MUST NOT embed any child's `workReport`, `completionSummary`, `reviewSummary`, run attempt bodies, handoff JSON, or comment text. Parent-run blocks for parents of the started card MUST remain as specified in `Parent last-completed run context at child start`. Oversize handling MUST stay: if the built prompt exceeds `GUEST_ATTACH_TEXT_MAX`, `validateStartSessionInput` MUST reject with the living oversize error and MUST NOT truncate. Every product call site (guest start, dispatcher, service session start) MUST pass the active board slug into `buildSessionStartPromptWithPin`.

#### Scenario: Parent with two children gets index and directive only

- **WHEN** card `p` has direct children `c1` titled `Alpha` and `c2` titled `Beta`, both `done` with non-blank `workReport` values, and `buildSessionStartPrompt` runs with `boardSlug: "ops"`
- **THEN** the prompt contains `Children: "Alpha" (c1), "Beta" (c2)`, contains `boardSlug "ops"` inside the Child results instruction, contains the MUST obtain/process directive naming `kanban_show`, and does not contain either child's `workReport` text

#### Scenario: Card without children omits child sections

- **WHEN** `buildSessionStartPrompt` runs for a card with no direct children
- **THEN** the prompt has no `Children:` line and no `Child results:` block

#### Scenario: Child index does not omit open children

- **WHEN** a parent has one child in `todo` and one in `done`
- **THEN** both appear on the `Children:` line in `childCardsOf` order
