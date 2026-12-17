## ADDED Requirements

### Requirement: BoardCommand includes requestTriage

`BoardCommand` MUST include `{ readonly type: 'requestTriage'; readonly input: RequestTriageInput }` alongside living primitives. `applyBoardCommand` MUST dispatch `requestTriage` and MUST append `card.triage_requested` per `request-triage`. The living primitive count in the union MUST increase by exactly one for this type. Serialize/deserialize of the journal MUST round-trip `card.triage_requested` with `cardId`, `reason`, and `timestamp`. `eventsForCard` MUST include those events for the matching card. Timeline rendering for `card.triage_requested` MUST show `Triage requested: <reason>`.

#### Scenario: requestTriage is a BoardCommand primitive

- **WHEN** the `BoardCommand` union and `applyBoardCommand` dispatch are inspected
- **THEN** `requestTriage` is present and handled

#### Scenario: Timeline shows triage requested

- **WHEN** a card detail timeline includes `card.triage_requested` with reason `needs rewrite`
- **THEN** one row reads `Triage requested: needs rewrite`
