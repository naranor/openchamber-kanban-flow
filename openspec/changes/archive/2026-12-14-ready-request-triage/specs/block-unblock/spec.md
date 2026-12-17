## ADDED Requirements

### Requirement: Same-reason block triage stays distinct from requestTriage

Living same-reason typed `blockCard` that lands in `triage` MUST continue to emit `card.blocked` with `destination: 'triage'` and MUST NOT emit `card.triage_requested`. Living `unblockCard` for a card without `triageSpecified` MUST continue to choose destination `triage` and MUST NOT be redirected to Ready by this change.

#### Scenario: Same-reason block does not emit triage_requested

- **WHEN** a card with prior matching `blockReason` and `blockRetryCount: 1` receives typed `blockCard` with the same reason and lands in `triage`
- **THEN** events include `card.blocked` with `destination: 'triage'` and do not include `card.triage_requested`

#### Scenario: Unmarkeds unblock still goes to triage

- **WHEN** `unblockCard` runs for a blocked card without `triageSpecified`
- **THEN** the card lands in `triage`
