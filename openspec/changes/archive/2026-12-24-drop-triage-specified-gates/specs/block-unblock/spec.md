## MODIFIED Requirements

### Requirement: Domain function unblockCard

`UnblockCardInput` MUST be `{ readonly id: string; readonly nowIso: string }`.

`unblockCard(board, input)` MUST validate in order: missing card → `Card not found: <id>`; column not `blocked` → `Card must be in Blocked to unblock`; blank `nowIso` → `Timestamp is required`.

The destination MUST be `triage` for every successful call. The command MUST NOT read `triageSpecified`, MUST NOT return to `review` because `blockedFromReview` is set, and MUST NOT choose `ready` or `todo` because of unfinished direct children or parent status. It MUST NOT use the active-error row.

On success the command MUST move with the same cascade rules as `moveCard` into `triage`; MUST omit `blockType` and `blockedFromReview`; MUST keep `blockReason` and `blockRetryCount` unchanged; MUST NOT restore `reviewSummary`; MUST NOT open or close run attempts; MUST set `updatedAtIso = nowIso`; and MUST preserve assignee fields. It MUST NOT set or clear `triageSpecified`.

Event append order MUST be `card.unblocked`, then primary `card.moved`, then cascaded `card.moved` with `cascade: true` in the same child order as `moveCard`.

#### Scenario: Unblock from review returns review without summary

- **WHEN** a leaf blocked from `review` has no unfinished direct children and `unblockCard` succeeds
- **THEN** the card is in `triage` without `reviewSummary` and without `workReport`

#### Scenario: Unblock keeps reason and count

- **WHEN** a blocked leaf with no unfinished direct children has `blockReason: "a"`, `blockRetryCount: 1` and `unblockCard` succeeds
- **THEN** the card is in `triage`, omits `blockType` and `blockedFromReview`, and retains `blockReason: "a"` and `blockRetryCount: 1`

#### Scenario: Unblock of an unspecified card lands in Triage

- **WHEN** `unblockCard` runs for a blocked card without `triageSpecified`
- **THEN** `columnId` becomes `triage`

#### Scenario: Unblock skips Ready while a child is open

- **WHEN** a blocked card has a direct child in `todo` and `unblockCard` succeeds
- **THEN** `columnId` is `triage`

### Requirement: Domain function resolveBlockedCard

The domain MUST export `ResolveBlockedCardInput` and `resolveBlockedCard`. `ResolveBlockedCardInput` MUST be `{ readonly id: string; readonly decision: string; readonly nowIso: string; readonly assigneeProjectId?: string | null }`. Callers on the wire MUST omit `nowIso`.

`resolveBlockedCard` MUST validate in order: missing card → `Card not found: <id>`; blank `nowIso` → `Timestamp is required`; column not `blocked` → `Card must be in Blocked to unblock`; `blockType` other than `needs_input` or `dependency`, including `capability` and a missing `blockType` → `Block type cannot be resolved here`; `decision.trim()` empty → `Decision is required`.

On success it MUST run the living `unblockCard` destination rules, then omit `assigneeSessionId` on that card, then when `assigneeProjectId` is present store it with the same null-clears and blank-rejects rule as `editCardFields`, then append an agent comment whose `author` is `orchestrator`, `authorKind` is `agent`, and `text` is the decision verbatim. It MUST NOT change `unblockCard`. Events MUST be the unblock events, then `card.commented` for the decision. The card MUST land in `triage`.

#### Scenario: Needs input resolve lands ready and records the decision

- **WHEN** a blocked card with `blockType` `needs_input` and no unfinished children receives `resolveBlockedCard` with decision `use p2` and `assigneeProjectId` `p2`
- **THEN** the card is in `triage`, omits `blockType`, `awaitingInput`, and `assigneeSessionId`, has `assigneeProjectId` `p2`, and has an agent comment `use p2` by `orchestrator`

#### Scenario: Capability is refused

- **WHEN** `resolveBlockedCard` runs on a blocked card with `blockType` `capability`
- **THEN** it throws `Block type cannot be resolved here` and the board is unchanged

#### Scenario: Dependency resolve lands per unblock rules

- **WHEN** a blocked card with `blockType` `dependency` and an open direct parent receives `resolveBlockedCard` with a non-blank decision
- **THEN** the card lands in `triage` and the decision comment is present

#### Scenario: Blank decision is refused

- **WHEN** `resolveBlockedCard` runs with decision `   `
- **THEN** it throws `Decision is required` and the board is unchanged
