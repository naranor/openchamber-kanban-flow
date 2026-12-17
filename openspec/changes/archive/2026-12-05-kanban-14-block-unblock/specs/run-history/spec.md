# run-history Specification

## MODIFIED Requirements

### Requirement: Run attempt writers and leave-from-running outcomes

Open attempts MUST be created **only** by successful `startCardSession`, appending `{ startedAtIso: nowIso, sessionId: input.sessionId }`. Plain `moveCard` into `running` MUST NOT open an attempt.

On leave-from-`running`: if an open attempt exists, it MUST be closed; if none exists, the domain MUST NOT append a synthetic row.

| Path | Attempt effect |
| --- | --- |
| `startCardSession` success | Append open `{ startedAtIso, sessionId }`; set `assigneeSessionId` verbatim |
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

#### Scenario: Dependency todo from running abandons without summary

- **WHEN** `blockCard` with `blockType: 'dependency'` runs from `running` with an open parent
- **THEN** the open attempt closes with `outcome: 'abandoned'` and no `summary` key

#### Scenario: Unblock does not touch attempts

- **WHEN** `unblockCard` succeeds on a blocked card with closed `runAttempts`
- **THEN** `runAttempts` is unchanged and no `card.run_ended` is emitted

---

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