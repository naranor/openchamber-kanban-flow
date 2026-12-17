# request-triage Specification

## Purpose

Explicit recovery into Triage with a documented reason via domain `requestTriage`, apply events, and the `kanban_request_triage` tool — distinct from typed `blockCard` and from column-only guest moves.

## Requirements

### Requirement: Domain requestTriage command

The domain MUST export `requestTriage(board, input)` with `input = { id: string, reason: string, nowIso: string }`. Missing card MUST throw `Card not found: <id>` with no mutation. Blank trimmed `reason` MUST throw `Block reason is required` with no mutation. On success the card MUST have `columnId` `triage`, `blockReason` equal to `reason`, MUST omit `blockType` and `blockedFromReview`, MUST omit `triageSpecified`, MUST preserve `blockRetryCount` when already set, and MUST preserve `assigneeProjectId`, `assigneeSessionId`, `skills`, `model`, and `modelProvider` when present. From `done` or `archived` it MUST NOT reopen children or undo completion cascades. When already in `triage`, it MUST update reason and clear the marker without throwing already-in-column. Callers MUST apply via `applyBoardCommand` so events are appended.

#### Scenario: Ready card requests triage with reason

- **WHEN** `requestTriage` runs for a `ready` card with reason `needs rewrite`
- **THEN** the card is in `triage` with `blockReason` `needs rewrite`, omits `triageSpecified` and `blockType`, and the board is otherwise consistent

#### Scenario: Blank reason refuses

- **WHEN** `requestTriage` runs with reason `"  "`
- **THEN** it throws `Block reason is required` and the board is unchanged

#### Scenario: Already in triage updates reason

- **WHEN** `requestTriage` runs for a `triage` card that already has `triageSpecified: true` with reason `again`
- **THEN** the card stays in `triage`, omits `triageSpecified`, and has `blockReason` `again`

### Requirement: requestTriage apply events

`applyBoardCommand` for `requestTriage` MUST append `card.triage_requested` with `cardId`, `reason`, and `timestamp` from `nowIso`. When leaving `running` with an open attempt, event order MUST be `card.run_ended`, then `card.triage_requested`, then primary `card.moved`. When the column changes without leave-running, order MUST be `card.triage_requested` then `card.moved`. When the column is already `triage`, it MUST append `card.triage_requested` and MUST NOT append `card.moved`.

#### Scenario: Cross-column emits triage_requested then moved

- **WHEN** `applyBoardCommand` applies `requestTriage` moving a `todo` card to `triage`
- **THEN** events include `card.triage_requested` then `card.moved` with contiguous `seq`

#### Scenario: Same-column emits triage_requested only

- **WHEN** `applyBoardCommand` applies `requestTriage` on a card already in `triage`
- **THEN** events include `card.triage_requested` and do not include `card.moved` for that apply

#### Scenario: Missing card refuses

- **WHEN** `requestTriage` runs with an unknown id
- **THEN** it throws `Card not found: <id>` and the board is unchanged

#### Scenario: From done preserves history without reopening children

- **WHEN** `requestTriage` runs for a `done` card that has a direct child in `todo`
- **THEN** the parent is in `triage` and the child column is unchanged

### Requirement: Guest move into triage is column-only

Public `moveCard` into `triage` MUST NOT set `blockReason` and MUST NOT emit `card.triage_requested`. Documented recovery with a reason MUST use `requestTriage` / `kanban_request_triage`.

#### Scenario: Move into triage leaves reason unset

- **WHEN** a `todo` leaf without `blockReason` is moved to `triage` via public `moveCard`
- **THEN** the card is in `triage`, still omits `blockReason`, and no `card.triage_requested` is produced by that move apply
