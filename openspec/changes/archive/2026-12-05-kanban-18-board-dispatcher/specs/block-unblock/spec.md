## ADDED Requirements

### Requirement: Dispatcher park reuses blockCard semantics

When `dispatchFailureLimit` is reached, the dispatcher MUST park via `blockCard` with `blockType: 'needs_input'` and `reason` equal to the last start error. Destination MUST follow living `blockCard` rules including same-reason streak routing to `triage`.

#### Scenario: Same-reason park after unblock goes to triage

- **WHEN** a card was previously blocked with reason `R`, unblocked, then reaches the dispatch failure limit again with reason `R`
- **THEN** park lands in `triage` per slice-14 same-reason rules
