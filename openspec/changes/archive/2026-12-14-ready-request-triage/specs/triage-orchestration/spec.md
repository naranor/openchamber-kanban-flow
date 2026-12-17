## MODIFIED Requirements

### Requirement: Timeline labels for triage events

`section.card-events` MUST render read-only labels for triage card events when `eventsForCard` includes them: `card.triage_specified` as `Triage specified`, `card.triage_decomposed` as `Triage decomposed: <n> children` where `<n>` is `childIds.length`, and `card.triage_requested` as `Triage requested: <reason>` where `<reason>` is the event reason. `board.auto_decompose_set` MUST NOT appear in per-card timelines. Labels MUST follow the same reverse append-order display as other card events and MUST ignore `seq` in visible text.

#### Scenario: Timeline shows triage specified label

- **WHEN** a card detail timeline includes `card.triage_specified` for that card
- **THEN** one row reads `Triage specified` with no interactive controls

#### Scenario: Timeline shows decomposed child count

- **WHEN** a card has `card.triage_decomposed` with `childIds: ['c1','c2']`
- **THEN** the timeline row reads `Triage decomposed: 2 children`

#### Scenario: Timeline shows triage requested reason

- **WHEN** a card detail timeline includes `card.triage_requested` with reason `Ambiguous scope`
- **THEN** one row reads `Triage requested: Ambiguous scope`

## ADDED Requirements

### Requirement: requestTriage and move into triage do not auto-decompose

Auto-decompose MUST remain create-only for new triage ids after seed. Applying `requestTriage` or public `moveCard` into `triage` for an existing card MUST NOT enqueue «Decompose», even when `autoDecompose === true`.

#### Scenario: requestTriage does not enqueue decompose

- **WHEN** `autoDecompose` is true and `requestTriage` moves a ready card into `triage`
- **THEN** no auto «Decompose» orchestration is enqueued for that card

#### Scenario: Move into triage does not enqueue decompose

- **WHEN** `autoDecompose` is true and an existing `todo` card is moved to `triage`
- **THEN** no auto «Decompose» runs for that card
