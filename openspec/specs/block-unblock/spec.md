# block-unblock Specification

## Purpose

Typed block and unblock commands with dedicated card fields, same-reason triage after unblock, dependency-aware routing, agent tools, and product UI prompts — without overloading completion, review, or run-attempt fields.

## Requirements

### Requirement: Block field model on TaskCard

`BlockType` MUST be exactly `'needs_input' | 'dependency' | 'capability'`. `TaskCard` MAY carry these optional keys only under the rules below; they MUST NOT reuse `completionSummary`, `reviewSummary`, `workReport`, or attempt `handoff`.

- `blockType?: BlockType` — present **only** while `columnId === 'blocked'`. Same-reason triage landings MUST omit `blockType` on the card. Serialize MUST omit when not in `blocked`.
- `blockReason?: string` — verbatim last typed block reason for same-reason detection after unblock. When present after a typed block episode, MUST pair with `blockRetryCount >= 1` on parse (store pairing invariant).
- `blockRetryCount?: number` — finite non-negative integer; omit when `0` or never set. After a successful typed block into `blocked`, value MUST be `>= 1`. Unblock MUST NOT reset it. Successful `completeCard` MUST omit it.
- `blockedFromReview?: true` — present only as literal `true` when the current block episode entered from column `review`; MUST never store `false`. Cleared when leaving `blocked` via typed unblock or when landing in triage via same-reason rule.

Omitted wire/domain `blockType` on `blockCard` input MUST be treated as `needs_input` and MUST NOT introduce any other implicit default.

#### Scenario: blockType only while column is blocked

- **WHEN** a card is in `blocked` after typed `blockCard` with kind `capability`
- **THEN** the card carries `blockType: 'capability'`, and after typed `unblockCard` the resulting card omits `blockType` while retaining `blockReason` and `blockRetryCount` when set

#### Scenario: Parse rejects blockType outside blocked

- **WHEN** stored JSON has `columnId: 'todo'` and `blockType: 'needs_input'`
- **THEN** deserialization throws `Invalid task record: malformed fields`

#### Scenario: Pairing invariant rejects orphan reason or count

- **WHEN** a task has `blockReason` set without a finite `blockRetryCount >= 1`, or `blockRetryCount >= 1` without `blockReason`
- **THEN** deserialization throws `Invalid task record: malformed fields`

---

### Requirement: Domain function blockCard

The domain MUST export `BlockCardInput`, `UnblockCardInput`, `blockCard` and `unblockCard`. `BlockCardInput` MUST contain readonly `id`, `reason`, `nowIso` strings and optional `blockType: BlockType`. The service MUST inject `nowIso`, not accept it on the wire. Validate missing card, blank reason, invalid explicit type, already Blocked, Done or Archived, then blank timestamp in that order. Errors MUST be `Card not found: <id>`, `Block reason is required`, `Invalid block type`, `Card is already blocked`, `Card cannot be blocked from Done or Archived`, or `Timestamp is required` respectively, without mutation.

Typed blocking MUST retain the supplied valid type, including `dependency`, and use the existing `needs_input` rule only for an omitted type. A dependency reason MUST NOT become a second graph. A typed block always enters Blocked, never Triage based on repeated reason or parent status. Store the verbatim reason, increment the informational `blockRetryCount`, set `blockedFromReview: true` only from Review, and preserve the project. Leaving Review clears `reviewSummary` and `workReport`. Leaving Running MUST clear the session and close an existing open attempt as `blocked` with `nowIso` and the verbatim reason, never synthesize a run. This MUST NOT alter the separate awaiting-input path that retains a session.

Append `card.run_ended` if a run closed, `card.blocked` with its effective type and destination `blocked`, then the primary `card.moved` and applicable cascades. Repeated delivery of the same operation MUST NOT apply the command again.

The following historical scenario names identify regression cases. Their THEN clauses specify the corrected behavior.

#### Scenario: First block of reason R lands blocked with count one

- **WHEN** the first typed block supplies reason R without a type
- **THEN** the card enters Blocked with `needs_input`, reason R and count one

#### Scenario: Dependency block records needs_input blocked

- **WHEN** a worker explicitly blocks with `dependency` and evidence of an obstacle it cannot resolve
- **THEN** the type and evidence survive, no human question is fabricated, and the open attempt ends before the blocked and moved events

#### Scenario: Same reason after unblock routes to triage not blocked

- **WHEN** an unblocked card is genuinely blocked again for the same reason
- **THEN** its informational count increases and it stays Blocked rather than automatically entering Triage

#### Scenario: Exact match treats spaced reason as different

- **WHEN** a reason differs only in surrounding spaces
- **THEN** the new verbatim reason is retained and spacing alone does not trigger Triage

#### Scenario: Already in triage same reason reapplies without count change

- **WHEN** Triage confirms a prior reason and issues a new terminal block
- **THEN** the card enters Blocked and its informational count increases without another automatic origin turn

#### Scenario: Dependency same reason lands blocked

- **WHEN** a real later attempt blocks on the same dependency
- **THEN** its new block retains `dependency` without automatically starting Triage

#### Scenario: Already blocked rejects with exact error

- **WHEN** a new typed block targets a blocked card
- **THEN** `Card is already blocked` is returned without mutation

#### Scenario: Block from done or archived rejects with exact error

- **WHEN** a typed block targets a closed card or supplies a blank reason
- **THEN** the corresponding validation error leaves the board and journal unchanged

#### Scenario: Invalid block type rejects with exact error

- **WHEN** a typed block has an unknown type
- **THEN** `Invalid block type` is returned without mutation

#### Scenario: Different reason after unblock starts new streak

- **WHEN** an unblocked card receives a new reason
- **THEN** the new reason is retained and the informational count increments independently of reason equality

#### Scenario: Leave running clears session id

- **WHEN** a Running worker explicitly blocks
- **THEN** the worker session is detached and the existing attempt records its reason

---

### Requirement: Domain function unblockCard

`UnblockCardInput` MUST be `{ readonly id: string; readonly nowIso: string }`.

`unblockCard(board, input)` MUST validate in order: missing card → `Card not found: <id>`; column not `blocked` → `Card must be in Blocked to unblock`.

It MUST compute the living destination (`review` when `blockedFromReview === true`, else `ready`), then replace it with `triage` when `triageSpecified` is not `true`, or with `todo` when that destination is `ready` and the card has unfinished direct children. Parent openness MUST NOT change the destination. It MUST NOT use the active-error row.

On success the command MUST move with the same cascade rules as `moveCard` into that column; MUST omit `blockType` and `blockedFromReview`; MUST keep `blockReason` and `blockRetryCount` unchanged; MUST NOT restore `reviewSummary`; MUST NOT open or close run attempts; MUST set `updatedAtIso = nowIso`; and MUST preserve assignee fields.

Event append order MUST be `card.unblocked`, then primary `card.moved`, then cascaded `card.moved` with `cascade: true` in the same child order as `moveCard`.

#### Scenario: Unblock from review returns review without summary

- **WHEN** a specified leaf blocked from `review` has no unfinished direct children and `unblockCard` succeeds
- **THEN** the card is in `review` without `reviewSummary` and without `workReport`

#### Scenario: Unblock keeps reason and count

- **WHEN** a specified blocked leaf with no unfinished direct children has `blockReason: "a"`, `blockRetryCount: 1` and `unblockCard` succeeds to `ready`
- **THEN** the card omits `blockType` and `blockedFromReview`, retains `blockReason: "a"` and `blockRetryCount: 1`

#### Scenario: Unblock of an unspecified card lands in Triage

- **WHEN** `unblockCard` runs for a blocked card without `triageSpecified`
- **THEN** `columnId` becomes `triage`

#### Scenario: Unblock skips Ready while a child is open

- **WHEN** a specified blocked card has a direct child in `todo` and `unblockCard` succeeds
- **THEN** `columnId` is `todo`, not `ready`

---

### Requirement: completeCard clears block memory

Successful `completeCard` MUST clear all block memory fields and MAY complete from `blocked` without prior unblock, per the MODIFIED `board-persistence` requirement `Domain function completeCard`. `approveReview`, `rejectReview`, `heartbeatCard`, filters, comments, link parents, plain `moveCard`, and `unblockCard` MUST NOT reset `blockRetryCount`. `approveReview` and `rejectReview` MUST NOT create or increment block-retry fields.

#### Scenario: rejectReview does not touch counter

- **WHEN** a review card carries `blockRetryCount: 2` and `blockReason: "r"` and `rejectReview` to `todo` succeeds
- **THEN** the destination card still has `blockRetryCount: 2` and `blockReason: "r"`

---

### Requirement: Raw moveCard block parity

Raw `moveCard` into `blocked` MUST stay allowed when placement allows it, MUST close an open run as `blocked` without a summary, and MUST NOT set block fields. Raw leave of an active block MUST be allowed only to `triage`, MUST NOT emit `card.unblocked`, and MUST keep `blockReason` and `blockRetryCount`. Product UI MUST use that Triage `moveCard`. Other exits MUST use unblock, except complete to `done` and the service-internal `resumeBlockedSession` (Blocked to Running, only for a card with `awaitingInput`, see `waiting-input-session-resume`). `resumeBlockedSession` MUST NOT be reachable from product UI, agent tools, or `POST /v1/apply`.

#### Scenario: Raw move to blocked leaves retry fields untouched

- **WHEN** raw `moveCard` moves a specified running leaf with an open attempt to `blocked`
- **THEN** the attempt closes as `blocked` with no `summary`, and the card has no block retry fields set

#### Scenario: Raw move out of blocked keeps memory without card.unblocked

- **WHEN** raw `moveCard` moves a card from `blocked` to `triage` with `blockReason` and `blockRetryCount` set
- **THEN** the journal has no `card.unblocked`, and the card keeps `blockReason` and `blockRetryCount`

#### Scenario: Raw move out of blocked to Ready is refused

- **WHEN** raw `moveCard` moves that card to `ready`
- **THEN** it throws `Cannot move card out of Blocked until the error is resolved`

#### Scenario: Raw move out of blocked to Running is refused

- **WHEN** raw `moveCard` moves a card with `awaitingInput` from `blocked` to `running`
- **THEN** it throws `Cannot move card out of Blocked until the error is resolved`

### Requirement: Block and unblock board events

`BoardEvent` MUST add:
- `card.blocked` `{ kind, cardId, reason, blockType, timestamp, destination: 'blocked' | 'triage' }` — for typed landings in `blocked` or same-reason `triage` only (not dependency→todo). `blockType` in the payload MUST be `effectiveType` at decision time.
- `card.unblocked` `{ kind, cardId, columnId, timestamp }` — `columnId` is the destination after unblock.

Timeline labels MUST be: typed block → blocked: `Blocked (<blockType>): <reason>`; typed block → triage: `Blocked → triage: <reason>`; unblock: `Unblocked → <Column title>`.

`BoardCommand` MUST include `blockCard` and `unblockCard` (eighteen commands total). `applyBoardCommand` MUST dispatch both with the locked append orders above.

#### Scenario: Typed block emits blocked before moved

- **WHEN** `applyBoardCommand` succeeds for typed `blockCard` into `blocked` from `running` with an open attempt
- **THEN** events begin `[card.run_ended, card.blocked, card.moved, …cascades]` in that order

#### Scenario: Unblock emits unblocked before moved

- **WHEN** `applyBoardCommand` succeeds for `unblockCard`
- **THEN** events begin `[card.unblocked, card.moved, …cascades]`

---

### Requirement: Block unblock acceptance matrix

Both surfaces MUST use the same prompts, intercepts and service-backed commands. A reason is required, omitted type means `needs_input`, invalid types are rejected and explicit `dependency` is retained. Each genuine typed block MUST increment the informational count and enter Blocked regardless of reason equality. A running attempt closes with its reason. Explicit unblock or resolution MUST respect review/triage placement and unfinished children. A successful completion clears block memory. `boardReady` MUST use `applyAndSave`, never a direct `saveBoard`.

#### Scenario: Matrix spot-check same-reason triage

- **WHEN** a worker blocks again with the same reason after a real unblock
- **THEN** both surfaces show Blocked with the updated count, not an automatic Triage pass

#### Scenario: Guest boardReady has zero saveBoard call sites

- **WHEN** guest blocking and unblocking paths are inspected
- **THEN** `boardReady` uses `applyAndSave` without any `saveBoard` call

### Requirement: Block and unblock commands use boardSlug

`blockCard` and `unblockCard` MUST `POST /v1/apply` with required top-level `boardSlug` for the selected board. Block/unblock UI MUST operate on that board’s card only.

#### Scenario: Block sends boardSlug

- **WHEN** the user blocks a card on selected board `ops`
- **THEN** apply includes `boardSlug: "ops"` and only that board’s card receives block fields

### Requirement: Dispatcher park reuses blockCard semantics

When the existing dispatch failure policy parks a card the dispatcher MUST use `blockCard` with the last failure reason. A machine failure MUST use `capability` with the machine cause, not a fabricated human question. Repeated reason text MUST NOT send the card to Triage.

#### Scenario: Same-reason park after unblock goes to triage

- **WHEN** a provider error parks a card after the same error occurred previously
- **THEN** the card is Blocked with that diagnostic and no new decomposition is requested

### Requirement: Bulk block one shared prompt then blockCard

When bulk status targets `blocked`, the UI MUST collect one shared `blockType` and `reason` (living block intercept), then apply sequential `blockCard` with that shared payload among frozen visible targets in `board.tasks` order. Each `blockCard` MUST apply living same-reason→triage routing independently for that card.

#### Scenario: Shared block fields applied per card

- **WHEN** the user completes one bulk block prompt with `blockType` `B` and `reason` `R` for targets `a` and `b`
- **THEN** `blockCard` runs for `a` then `b` each with `B` and `R`

---

### Requirement: Bulk status does not unblock

Generic bulk change status MUST NOT move cards out of `blocked`. Cards in `blocked` MUST be unblocked only via card detail (living unblock path). Bulk bar MUST NOT offer bulk unblock. When a frozen target is `blocked` and the bulk status target is not `blocked`, that id MUST be listed on the failure list with message `Unblock from card detail first` and MUST NOT be applied.

#### Scenario: Blocked source not moved by bulk todo target

- **WHEN** a selected card is `blocked` and bulk status targets `todo`
- **THEN** that card is not moved and the failure list includes it with `Unblock from card detail first`

### Requirement: Block and unblock preserve runtime pin

`blockCard` and `unblockCard` MUST preserve `skills`, `model`, and `modelProvider` when present.

#### Scenario: Block keeps pin

- **WHEN** a card with `model: 'm1'` is blocked
- **THEN** the card still has `model: 'm1'`

### Requirement: Judge block uses needs_input and preserves goal flag

Judge unreachable and move-limit exhaustion paths MUST call `blockCard` with type `needs_input` and the judge reason text. Block/unblock commands that are not clearing goal MUST preserve `goal` and `goalMoveLimit`. Leaving `running` via block MUST clear goal runtime count/status/hashes.

#### Scenario: Unreachable blocks as needs_input

- **WHEN** `applyGoalJudge` runs with `verdict: 'unreachable'` and reason `cannot meet`
- **THEN** the card is `blocked` with type `needs_input` and that reason

### Requirement: Block prompt mounts in chrome dialog

Human block path MUST open `div.card-block-prompt` (type select, reason textarea, Confirm, Cancel, error) inside `dialog.board-chrome-dialog` per `surface-form-chrome`. Confirm MUST call `onBlockCard` with the selected `blockType` literal. The prompt MUST NOT mount inside `section.card-detail`. Unblock remains an immediate detail action.

#### Scenario: Block dialog on Move to Blocked

- **WHEN** Move to Blocked is chosen
- **THEN** the block prompt appears in a chrome dialog and Confirm is primary

### Requirement: Block reason is labeled and required

The block prompt reason textarea MUST have a visible label whose text includes `Reason` and `required`. The type select and `blockType` wire value MUST stay as in the living block prompt. Errors MUST use `role="alert"` on `.card-block-prompt-error` and MUST mark the reason field invalid and described by that error. Unblock MUST stay an immediate detail action.

#### Scenario: Reason label is visible

- **WHEN** the block prompt opens
- **THEN** the reason textarea has a visible label that includes `Reason` and `required`

#### Scenario: Blank reason alerts inside the dialog

- **WHEN** the user confirms with a blank reason
- **THEN** the prompt stays open, `.card-block-prompt-error` has `role="alert"`, and no `blockCard` apply runs

---

### Requirement: Block Cancel stays available while busy

Cancel MUST stay enabled while block apply is in flight. Cancel MUST dismiss the prompt without apply and MUST ignore that in-flight result. The dialog MUST follow `surface-form-chrome` for accessible name and card title in the heading.

#### Scenario: Cancel during block apply

- **WHEN** block Confirm is in flight and the user activates Cancel
- **THEN** the prompt closes and that in-flight request does not block the card

### Requirement: Block type labels stay human-readable in view and prompt

Stored block type `needs_input` MUST display as `Needs input` (or the same human label already used in the block-type select) in view-mode block memory and in any block prompt summary. Raw enum ids MUST NOT be the only visible label.

#### Scenario: View shows Needs input

- **WHEN** a blocked card with type `needs_input` is open in view mode
- **THEN** the visible block type text includes `Needs input` and does not show only `needs_input`

---

### Requirement: Block prompt primary names the action

The block gate primary control MUST use action-named copy such as `Confirm block`, not bare `Confirm`.

#### Scenario: Confirm block label

- **WHEN** the block prompt is open
- **THEN** the primary control text includes `block` (case-insensitive)

### Requirement: Block retry count is informational on tile and show

`blockRetryCount` MUST NOT trigger automatic column moves. When the key is set on a card, both surfaces MUST show it on the board tile (human-readable label naming the count) and `kanban_show` MUST continue to include `Block retry count: <n>`. Unblock, reject review, and approve review MUST NOT clear or reset `blockRetryCount`. `completeCard` MUST clear block memory including `blockRetryCount` per existing `completeCard clears block memory`.

#### Scenario: Tile shows count without auto triage

- **WHEN** a blocked card has `blockRetryCount: 3`
- **THEN** the tile displays the count and the card remains in `blocked`

### Requirement: Domain function resolveBlockedCard

The domain MUST export `ResolveBlockedCardInput` and `resolveBlockedCard`. `ResolveBlockedCardInput` MUST be `{ readonly id: string; readonly decision: string; readonly nowIso: string; readonly assigneeProjectId?: string | null }`. Callers on the wire MUST omit `nowIso`.

`resolveBlockedCard` MUST validate in order: missing card → `Card not found: <id>`; blank `nowIso` → `Timestamp is required`; column not `blocked` → `Card must be in Blocked to unblock`; `blockType` other than `needs_input` or `dependency`, including `capability` and a missing `blockType` → `Block type cannot be resolved here`; `decision.trim()` empty → `Decision is required`.

On success it MUST run the living `unblockCard` destination rules, then omit `assigneeSessionId` on that card, then when `assigneeProjectId` is present store it with the same null-clears and blank-rejects rule as `editCardFields`, then append an agent comment whose `author` is `orchestrator`, `authorKind` is `agent`, and `text` is the decision verbatim. It MUST NOT change `unblockCard`. Events MUST be the unblock events, then `card.commented` for the decision.

#### Scenario: Needs input resolve lands ready and records the decision

- **WHEN** a specified blocked card with `blockType` `needs_input` and no unfinished children receives `resolveBlockedCard` with decision `use p2` and `assigneeProjectId` `p2`
- **THEN** the card is in `ready`, omits `blockType`, `awaitingInput`, and `assigneeSessionId`, has `assigneeProjectId` `p2`, and has an agent comment `use p2` by `orchestrator`

#### Scenario: Capability is refused

- **WHEN** `resolveBlockedCard` runs on a blocked card with `blockType` `capability`
- **THEN** it throws `Block type cannot be resolved here` and the board is unchanged

#### Scenario: Dependency resolve lands per unblock rules

- **WHEN** a specified blocked card with `blockType` `dependency` and an open direct parent receives `resolveBlockedCard` with a non-blank decision
- **THEN** the card lands in the living `unblockCard` destination (`ready` or `todo` when unfinished children block `ready`, or `review` when `blockedFromReview`) and the decision comment is present

#### Scenario: Blank decision is refused

- **WHEN** `resolveBlockedCard` runs with decision `   `
- **THEN** it throws `Decision is required` and the board is unchanged

### Requirement: Acknowledgement is not resolution

An orchestrator that confirms an unresolved obstacle MUST use `kanban_comment` without unblocking. A comment MUST NOT change the block occurrence, eligibility, session, or dispatch state. `kanban_resolve_blocked` remains a deliberate resolution, not a way to acknowledge a notification. Explicit recovery through Blocked → Triage MUST preserve the card ID, block reason, prior attempts, work results and decisions. The service MUST NOT infer resolution or trigger a split by interpreting free text.

#### Scenario: Waiting for evidence

- **WHEN** an orchestrator comments that inputs are still missing
- **THEN** the card remains Blocked, with no unblock, Triage claim or worker start

#### Scenario: A repair cannot remove the obstacle

- **WHEN** Triage reports the same unresolved obstacle after inspecting the tree
- **THEN** the card is Blocked with the explanation, the original occurrence is retained for notification deduplication, and the attempted repair has not spawned a child

#### Scenario: New evidence

- **WHEN** a later explicit correction requests Triage for the blocked card
- **THEN** the next claim receives the correction and the previous attempts, not a blank assignment
