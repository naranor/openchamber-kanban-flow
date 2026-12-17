# run-history Specification

## Purpose

Per-card run attempt history with structured completion handoff on completed attempts, multi-attempt restart without erasing provenance, parent last-completed run context at child session start, journal mirror events without handoff payloads, and product Done via `completeCard` — without overloading `completionSummary` or review fields.

## ADDED Requirements

### Requirement: Run attempt and handoff field model

`TaskCard` MAY carry `readonly runAttempts?: readonly CardRunAttempt[]`; the key MUST be omitted when the array is empty or never present. `completionSummary`, `reviewSummary`, and `reviewReturnReason` MUST remain owned only by their existing commands; structured completion handoff MUST live on a **completed** attempt as `handoff?: CompletionHandoff`, not inside `completionSummary` and not as review fields.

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

Open attempts MUST be created **only** by successful `startCardSession`, appending `{ startedAtIso: nowIso, sessionId: input.sessionId }`. Plain `moveCard` into `running` MUST NOT open an attempt.

On leave-from-`running`: if an open attempt exists, it MUST be closed; if none exists (legacy `running` with no/empty `runAttempts`, or `running` entered via plain `moveCard`), the domain MUST NOT append a synthetic row and MUST NOT throw solely for a missing open attempt.

| Path | Attempt effect |
| --- | --- |
| `startCardSession` success | Append open `{ startedAtIso, sessionId }`; set `assigneeSessionId` verbatim |
| `completeCard` | See complete algorithm requirement |
| `moveCard` `running`→`blocked` | Close open (if any) → `blocked`, `summary` omitted |
| `moveCard` other leave-`running` | Close open (if any) → `abandoned`, `summary` omitted |
| `requestReview` | Close open (if any) → `abandoned`, `summary` = review summary verbatim |
| `clearCardAssignee` with open attempt | Throw `Card has an open run attempt; leave running first` |
| `clearCardAssignee` without open | Clear assignee keys; preserve `runAttempts` |
| Return-from-review, heartbeat, filters, comments, link parents | MUST NOT open or close attempts |

Only `completeCard` MUST yield `outcome: 'completed'`. Raw `moveCard` to `done` from `running` MUST close an open attempt as `abandoned` (and MUST NOT set `completionSummary`). Commands that are not the writers above MUST preserve `runAttempts` verbatim on the card.

#### Scenario: Start appends open attempt only via startCardSession

- **WHEN** `startCardSession` succeeds on a ready card and when plain `moveCard` moves a card into `running`
- **THEN** the start path appends one open attempt with `sessionId` verbatim and no `outcome`, and the plain move does not append or change `runAttempts`

#### Scenario: Leave to blocked closes as blocked without summary

- **WHEN** a card in `running` with an open attempt is moved to `blocked` via `moveCard`
- **THEN** the last attempt closes with `outcome: 'blocked'`, `endedAtIso: nowIso`, and no `summary` key

#### Scenario: Leave without open attempt is silent

- **WHEN** a card in `running` with no open attempt (empty or absent `runAttempts`) is moved to `todo`
- **THEN** the move succeeds, `runAttempts` is unchanged, and no synthetic attempt row is appended

#### Scenario: Request review closes with abandoned and review summary

- **WHEN** `requestReview` runs on a running card with an open attempt and summary `"Ship it"`
- **THEN** the open attempt closes with `outcome: 'abandoned'`, `summary: "Ship it"`, and the card moves to `review` with `reviewSummary` set separately

### Requirement: completeCard and re-complete algorithm

`CompleteCardInput` MUST be `{ readonly id: string; readonly summary: string; readonly nowIso: string; readonly handoff?: CompletionHandoff }`. `completeCard(board, input)` MUST execute in exact order:

1. If `input.summary.trim()` is empty → throw `Completion summary is required`; if `handoff` key is present and value is not a plain object → throw `Completion handoff must be an object`.
2. Run `moveCardInternal(..., 'done', allowSameColumn: true)` (open-parent gate, missing card).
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

The event model MUST add:
- `card.run_started` `{ kind, cardId, sessionId, timestamp }` — all required; non-empty trim verbatim strings;
- `card.run_ended` `{ kind, cardId, outcome, timestamp, summary? }` — `outcome` one of the three literals; optional `summary` when set; **`handoff` MUST NOT appear on events**.

Malformed `card.run_*` records MUST reject deserialization with `Invalid event record: malformed fields`. Handoff MUST exist only on `runAttempts`, detail `section.card-runs`, show JSON, and start prompt text.

Per-command append order:
- `startCardSession`: `card.session_started`, then `card.run_started`, then `card.moved`.
- `completeCard` closing an open attempt or appending closed `completed`: `card.completed`, then `card.run_ended`, then primary `card.moved`, then cascades.
- `completeCard` re-complete patch only: `card.completed`, then primary `card.moved`, then cascades (no `run_ended`).
- `requestReview`: when an open attempt was closed on that command, `card.run_ended` then `card.review_requested` then `card.moved`; when no open attempt existed, `card.review_requested` then `card.moved` only (no `card.run_ended`).
- `moveCard` leaving `running` when an open attempt closed: `card.run_ended`, then `card.moved`, then cascades when applicable.

`eventsForCard` MUST include run events by `cardId`. Timeline labels MUST be `Run started` and `Run ended (completed|blocked|abandoned)` plus `: ${summary}` when summary is present. Structured completion handoff MUST exist only on `runAttempts[].handoff`, detail `section.card-runs`, show/`lastCompletedRun` JSON, and parent-run prompt text — MUST NOT appear as a top-level `TaskCard` key or top-level show/tool card field named `handoff`.

#### Scenario: Request review without open attempt emits no run_ended

- **WHEN** `requestReview` succeeds on a `running` card with absent or closed-only `runAttempts`
- **THEN** appended events are `[card.review_requested, card.moved]` in that order with no `card.run_ended`

#### Scenario: Start emits session_started then run_started then moved

- **WHEN** `applyBoardCommand` succeeds for `startCardSession`
- **THEN** events are `[card.session_started, card.run_started, card.moved]` in that order

#### Scenario: Run ended event never carries handoff key

- **WHEN** an event log contains `card.run_ended` with an extra `handoff` property
- **THEN** deserialization throws `Invalid event record: malformed fields`

### Requirement: Run history and complete UI on both surfaces

View mode MUST mount `section.card-runs` immediately after `section.card-review` and before `section.card-dependencies`; edit mode MUST omit it. The section MUST list attempts oldest→newest (outcome, times, summary, handoff JSON when present). Run controls MUST be excluded from generic allowed-control counts like session, review, and dependencies.

Human Done path MUST bypass `section.card-move` / generic move confirmation for target `done` from **any** source column: drag or Move-to targeting `done` MUST open `div.card-complete-prompt` (title `Complete card`, textarea `.card-complete-prompt-summary`, optional fields `.card-complete-prompt-changed-files`, `.card-complete-prompt-how-verified`, `.card-complete-prompt-remaining-risk`, Confirm, Cancel, error `.card-complete-prompt-error`). Confirm MUST call `onCompleteCard(cardId, summary, handoff?)` → `completeCard` (not raw `moveCard`). Cancel MUST be a no-op. Blank summary MUST stay in the prompt. In-flight MUST disable Confirm; apply failure MUST keep draft and error. Closing detail MUST cancel the prompt. Handoff assembly MUST include only keys whose trimmed field text is non-empty among `changedFiles`, `howVerified`, `remainingRisk`; if the resulting object has no keys, the handler MUST omit the `handoff` argument entirely (MUST NOT send `{}`). `blocked` and `archived` MUST stay on the existing move-confirmation path.

When `columnId === 'ready'` and `assigneeSessionId` is set, `section.card-session` MUST show exact English `Prior session is kept; Start opens a new run` instead of unassign-before-restart copy.

`BoardHandlers` MUST expose `onCompleteCard(cardId: string, summary: string, handoff?: CompletionHandoff): Promise<BoardState>`. Guest writes MUST use `applyAndSave` only with **zero** `saveBoard(` call sites.

#### Scenario: Done drag bypasses move confirm and calls completeCard

- **WHEN** a card in `review` is dragged to the Done column and the user confirms the complete prompt with non-blank summary
- **THEN** no `section.card-move` confirmation appears, `onCompleteCard` applies `completeCard`, and the card becomes `done` with `completionSummary` set

#### Scenario: Human UI omits handoff key when all three fields blank

- **WHEN** the user confirms complete with summary only and all three handoff fields empty or whitespace
- **THEN** the apply wire includes `summary` only and does not include `handoff`

### Requirement: Run history and complete prompt styles

`panel/style.css` MUST define minimal layout rules for run and complete UI (zero `px` tokens, zero `--*:` property definitions, and zero pre-selector comments in these rule blocks): `.card-runs` and `.card-complete-prompt` each with `display: flex`, `flex-direction: column`, `gap: var(--board-gap)`, `min-width: 0`, and `overflow-wrap: anywhere`; `.card-run-item` with `min-width: 0` and `overflow-wrap: anywhere`; `.card-complete-prompt-summary` and the three handoff field classes (`.card-complete-prompt-changed-files`, `.card-complete-prompt-how-verified`, `.card-complete-prompt-remaining-risk`) with `min-width: 0`; `.card-complete-prompt-error` with `color: var(--oc-error-text)`, `min-width: 0`, and `overflow-wrap: anywhere`. `@media (pointer: coarse)` MUST include `min-height: 2.75rem` for primary actions inside `.card-complete-prompt` using existing `.oc-sdk-btn` selectors in the same coarse block as other board controls.

#### Scenario: Run and complete prompt styles stay minimal

- **WHEN** `panel/style.css` is inspected
- **THEN** `.card-runs`, `.card-run-item`, `.card-complete-prompt`, handoff field classes, and `.card-complete-prompt-error` declare the required properties with no `px`, no `--*:`, and no pre-selector comments in those blocks