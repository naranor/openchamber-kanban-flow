## ADDED Requirements

### Requirement: requestTriage closes open running attempt as blocked

When `requestTriage` runs for a card in `running` with an open run attempt, the domain MUST close that attempt with the same `outcome`, `endedAtIso`, and `summary` rules as typed `blockCard` leave-running for that reason (`outcome: 'blocked'`, `endedAtIso` = `nowIso`, `summary` = the reason string passed after blank checks). `applyBoardCommand` MUST emit `card.run_ended`, then `card.triage_requested`, then `card.moved`.

#### Scenario: Running card requestTriage ends attempt

- **WHEN** `applyBoardCommand` applies `requestTriage` for a `running` card with an open attempt and reason `Need rewrite`
- **THEN** the last attempt closes with `outcome: 'blocked'` and `summary: "Need rewrite"`, the card is in `triage`, and events are `card.run_ended`, then `card.triage_requested`, then `card.moved`
