# block-unblock Specification

## Purpose

Typed block and unblock commands with dedicated card fields, same-reason triage after unblock, dependency-aware routing, agent tools, and product UI prompts — without overloading completion, review, or run-attempt fields.

## ADDED Requirements

### Requirement: Block field model on TaskCard

`BlockType` MUST be exactly `'needs_input' | 'dependency' | 'capability'`. `TaskCard` MAY carry these optional keys only under the rules below; they MUST NOT reuse `completionSummary`, `reviewSummary`, `reviewReturnReason`, or attempt `handoff`.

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

The domain MUST export `BlockCardInput`, `UnblockCardInput`, `blockCard`, and `unblockCard` from `src/domain/index.ts`.

`BlockCardInput` MUST be `{ readonly id: string; readonly reason: string; readonly nowIso: string; readonly blockType?: BlockType }`. Callers on the wire MUST omit `nowIso`; the service injects it.

`blockCard(board, input)` MUST validate in this exact order:
1. Missing card → `Card not found: <id>`
2. `reason.trim()` empty → `Block reason is required`
3. `blockType` key present and not one of the three literals → `Invalid block type`
4. Card already in `blocked` → `Card is already blocked`
5. Card in `done` or `archived` → `Card cannot be blocked from Done or Archived`

Let `effectiveType = input.blockType ?? 'needs_input'`.

**Dependency + open parents:** when `effectiveType === 'dependency'` and `openParentsOf(board, input.id)` is non-empty, the command MUST move the card to `todo` via the same cascade path as `moveCard` into `todo`, MUST NOT set `blocked`, MUST NOT create or increment `blockRetryCount`, MUST NOT set or change `blockReason`, `blockType`, or `blockedFromReview` for this transition (prior block memory MUST remain unchanged), and MUST NOT emit `card.blocked`. If leaving `running`, it MUST close any open attempt as `abandoned` with `summary` omitted. Events MUST be `card.run_ended` (when applicable), primary `card.moved`, then cascaded `card.moved` with `cascade: true` in child order.

**Else typed landing:** when `effectiveType === 'dependency'` and `openParentsOf` is empty, rewrite `effectiveType` to `'needs_input'`. Let `priorReason = card.blockReason` when set and `priorCount = card.blockRetryCount ?? 0`.

- **Same-reason → triage:** when `priorCount >= 1` and `priorReason` is set and `priorReason === input.reason` (exact verbatim equality after the emptiness trim check; leading/trailing spaces in a non-empty reason are significant), destination MUST be `triage`. The card MUST keep `blockReason` and `blockRetryCount` unchanged. It MUST omit `blockType` and `blockedFromReview`. If already in `triage`, apply via same-column move with `allowSameColumn: true`. Emit `card.blocked` with `destination: 'triage'` and `blockType` equal to `effectiveType` at decision time even though the card omits `blockType`.
- **Else land in `blocked`:** set `blockReason` to verbatim `input.reason`, `blockType` to `effectiveType`, `blockedFromReview: true` iff source column was `review` else omit that key, and `blockRetryCount = 1` when reason is new/different or no prior reason (the same-reason triage path above handles `priorCount >= 1` with matching reason).

Leaving `review` via typed block MUST omit `reviewSummary` and MUST preserve `reviewReturnReason`. Leaving `running` on the typed blocked/triage path MUST close any open attempt with `outcome: 'blocked'`, `endedAtIso: nowIso`, and `summary` equal to verbatim block reason; when no open attempt exists, MUST NOT append a synthetic row.

`blockCard` MUST preserve `assigneeProjectId`, `assigneeSessionId`, and `runAttempts` except the explicit close when leaving `running`. Typed path event append order MUST be `card.run_ended` (if open closed), then `card.blocked`, then primary `card.moved`, then cascades when applicable.

#### Scenario: First block of reason R lands blocked with count one

- **WHEN** a card with no prior block memory receives typed `blockCard` with reason `"wait"` and omitted `blockType`
- **THEN** the card is in `blocked` with `blockType: 'needs_input'`, `blockReason: "wait"`, and `blockRetryCount: 1`

#### Scenario: Same reason after unblock routes to triage not blocked

- **WHEN** a card had `blockReason: "wait"`, `blockRetryCount: 1`, was unblocked keeping memory, then receives typed `blockCard` with reason `"wait"`
- **THEN** the card is in `triage` with `blockRetryCount: 1`, omits `blockType`, and does not enter `blocked`

#### Scenario: Exact match treats spaced reason as different

- **WHEN** prior memory has `blockReason: "wait"` and `blockRetryCount: 1` after unblock, then typed `blockCard` runs with reason `" wait "`
- **THEN** the card lands in `blocked` with `blockRetryCount: 1` for the new reason streak, not triage

#### Scenario: Dependency with open parent moves todo without card.blocked

- **WHEN** a card with prior `blockReason` and `blockRetryCount: 2` receives `blockCard` with `blockType: 'dependency'` while a direct parent is open
- **THEN** the card moves to `todo` with unchanged block memory, no `card.blocked` event, and cascades match `moveCard` to `todo`

#### Scenario: Dependency without open parent records needs_input blocked

- **WHEN** `blockCard` runs with `blockType: 'dependency'` and no open direct parents
- **THEN** the card lands in `blocked` with `blockType: 'needs_input'` on the card and effective type `needs_input` in `card.blocked`

#### Scenario: Already in triage same reason reapplies without count change

- **WHEN** a card in `triage` with `blockRetryCount: 1` and `blockReason: "x"` receives typed `blockCard` with reason `"x"`
- **THEN** it stays in `triage`, `blockRetryCount` remains `1`, and events still append

#### Scenario: Dependency without open parents same reason goes to triage

- **WHEN** a card with `blockReason: "wait"` and `blockRetryCount: 1` receives `blockCard` with `blockType: 'dependency'`, reason `"wait"`, and no open parents
- **THEN** effective type is `needs_input`, destination is `triage` (not `blocked`), and `card.blocked` carries `destination: 'triage'`

#### Scenario: Already blocked rejects with exact error

- **WHEN** `blockCard` runs on a card already in `blocked`
- **THEN** it throws `Card is already blocked` with no board mutation

#### Scenario: Block from done or archived rejects with exact error

- **WHEN** `blockCard` runs on a card in `done` or `archived`
- **THEN** it throws `Card cannot be blocked from Done or Archived` with no board mutation

#### Scenario: Invalid block type rejects with exact error

- **WHEN** `blockCard` runs with `blockType` set to a string that is not one of the three literals
- **THEN** it throws `Invalid block type` with no board mutation

#### Scenario: Different reason after unblock starts new streak

- **WHEN** a card was unblocked keeping `blockReason: "wait"` and `blockRetryCount: 1`, then receives typed `blockCard` with reason `"other"`
- **THEN** the card lands in `blocked` with `blockReason: "other"` and `blockRetryCount: 1`

---

### Requirement: Domain function unblockCard

`UnblockCardInput` MUST be `{ readonly id: string; readonly nowIso: string }`.

`unblockCard(board, input)` MUST validate in order: missing card → `Card not found: <id>`; column not `blocked` → `Card must be in Blocked to unblock`.

Destination MUST be: `review` when `blockedFromReview === true` and `openParentsOf` is empty; else `ready` when `openParentsOf` is empty; else `todo` (including `blockedFromReview` with open parents → `todo`).

On success the command MUST move with the same cascade rules as `moveCard` into that column; MUST omit `blockType` and `blockedFromReview`; MUST keep `blockReason` and `blockRetryCount` unchanged; MUST NOT restore `reviewSummary`; MUST NOT open or close run attempts; MUST set `updatedAtIso = nowIso`; and MUST preserve assignee fields.

Event append order MUST be `card.unblocked`, then primary `card.moved`, then cascaded `card.moved` with `cascade: true` in the same child order as `moveCard`.

#### Scenario: Unblock from review with closed parents returns review without summary

- **WHEN** a card blocked from `review` has closed parents and `unblockCard` succeeds
- **THEN** the card is in `review` without `reviewSummary`, with `reviewReturnReason` unchanged if it was set

#### Scenario: Unblock keeps reason and count

- **WHEN** a blocked card has `blockReason: "a"`, `blockRetryCount: 1` and `unblockCard` succeeds to `ready`
- **THEN** the card omits `blockType` and `blockedFromReview`, retains `blockReason: "a"` and `blockRetryCount: 1`

---

### Requirement: completeCard clears block memory

Successful `completeCard` MUST clear all block memory fields and MAY complete from `blocked` without prior unblock, per the MODIFIED `board-persistence` requirement `Domain function completeCard`. `returnFromReview`, `heartbeatCard`, filters, comments, link parents, plain `moveCard`, and `unblockCard` MUST NOT reset `blockRetryCount`. `returnFromReview` MUST NOT create or increment block-retry fields.

#### Scenario: returnFromReview does not touch counter

- **WHEN** a review card carries `blockRetryCount: 2` and `blockReason: "r"` and `returnFromReview` succeeds
- **THEN** the destination card still has `blockRetryCount: 2` and `blockReason: "r"`

---

### Requirement: Raw moveCard block parity

Raw `moveCard` into `blocked` MUST remain allowed. It MUST close an open run as `blocked` without `summary` and MUST NOT set or increment `blockReason`, `blockType`, `blockRetryCount`, or `blockedFromReview`.

Raw `moveCard` out of `blocked` MUST remain allowed. It MUST NOT emit `card.unblocked`, MUST NOT apply unblock destination routing, MUST NOT reset `blockReason` or `blockRetryCount`, and MUST omit `blockType` and `blockedFromReview` when the destination is not `blocked`.

Product UI and agent column changes out of `blocked` MUST use typed unblock only (except `completeCard` to `done`).

#### Scenario: Raw move to blocked leaves retry fields untouched

- **WHEN** raw `moveCard` moves a running card with an open attempt to `blocked`
- **THEN** the attempt closes as `blocked` with no `summary`, and the card has no block retry fields set

#### Scenario: Raw move out of blocked keeps memory without card.unblocked

- **WHEN** raw `moveCard` moves a card from `blocked` to `ready` with `blockReason` and `blockRetryCount` set
- **THEN** the journal has no `card.unblocked`, and the card keeps `blockReason` and `blockRetryCount`

---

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

The implementation MUST satisfy:

| Case | Required result |
| --- | --- |
| Block requires reason | `Block reason is required`; no write |
| Omitted type | `needs_input` effective type |
| Invalid type | `Invalid block type` |
| dependency + open parent | `todo`, memory preserved, no `card.blocked` |
| dependency + closed parents | Recorded as `needs_input` in `blocked`, or `triage` if same-reason memory |
| First reason R | `blocked`, `blockRetryCount: 1` |
| Same R after unblock memory | `triage`, not `blocked` |
| Exact `"wait"` vs `" wait "` | Different reasons; second lands `blocked` |
| Different S after unblock | `blocked`, `blockRetryCount: 1` |
| Unblock review path | `review` without `reviewSummary` when from review + closed parents |
| Unblock with open parents | `todo` even when `blockedFromReview` |
| completeCard | Clears all block fields |
| Typed block from running | Attempt `summary` = reason, outcome `blocked` |
| Product/agent leave blocked | Only `unblockCard` / `kanban_unblock` (complete-to-done allowed) |
| Both surfaces | Panel and page share block prompt, Unblock, and intercept rules |
| Guest writes | Zero `saveBoard(` in `boardReady` |

#### Scenario: Matrix spot-check same-reason triage

- **WHEN** the matrix row “Same R after unblock memory” is exercised end-to-end through unblock then second typed block
- **THEN** the second landing column is `triage` and `blockRetryCount` is unchanged from before the second block

#### Scenario: Guest boardReady has zero saveBoard call sites

- **WHEN** `src/ui/boardReady.ts` is inspected for write paths
- **THEN** it contains zero `saveBoard(` call sites and guest mutations use `applyAndSave` only