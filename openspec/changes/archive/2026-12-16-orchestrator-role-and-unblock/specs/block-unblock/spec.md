## ADDED Requirements

### Requirement: Domain function resolveBlockedCard

The domain MUST export `ResolveBlockedCardInput` and `resolveBlockedCard`. `ResolveBlockedCardInput` MUST be `{ readonly id: string; readonly decision: string; readonly nowIso: string; readonly assigneeProjectId?: string | null }`. Callers on the wire MUST omit `nowIso`.

`resolveBlockedCard` MUST validate in order: missing card → `Card not found: <id>`; blank `nowIso` → `Timestamp is required`; column not `blocked` → `Card must be in Blocked to unblock`; `blockType` other than `needs_input` or `dependency`, including `capability` and a missing `blockType` → `Block type cannot be resolved here`; `decision.trim()` empty → `Decision is required`.

On success it MUST run the living `unblockCard` destination rules, then omit `assigneeSessionId` on that card, then when `assigneeProjectId` is present store it with the same null-clears and blank-rejects rule as `editCardFields`, then append an agent comment whose `author` is `orchestrator`, `authorKind` is `agent`, and `text` is the decision verbatim. It MUST NOT change `unblockCard`. Events MUST be the unblock events, then `card.commented` for the decision.

#### Scenario: Needs input resolve lands ready and records the decision

- **WHEN** a specified blocked card with `blockType` `needs_input`, no open parents, and no unfinished children receives `resolveBlockedCard` with decision `use p2` and `assigneeProjectId` `p2`
- **THEN** the card is in `ready`, omits `blockType`, `awaitingInput`, and `assigneeSessionId`, has `assigneeProjectId` `p2`, and has an agent comment `use p2` by `orchestrator`

#### Scenario: Capability is refused

- **WHEN** `resolveBlockedCard` runs on a blocked card with `blockType` `capability`
- **THEN** it throws `Block type cannot be resolved here` and the board is unchanged

#### Scenario: Dependency resolve keeps unblock destination

- **WHEN** a specified blocked card with `blockType` `dependency` and an open parent receives `resolveBlockedCard` with a non-blank decision
- **THEN** the card is in `todo` and the decision comment is present

#### Scenario: Blank decision is refused

- **WHEN** `resolveBlockedCard` runs with decision `   `
- **THEN** it throws `Decision is required` and the board is unchanged
