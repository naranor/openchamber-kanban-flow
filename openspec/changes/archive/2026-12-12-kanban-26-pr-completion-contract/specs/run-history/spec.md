## ADDED Requirements

### Requirement: completeCard subject to PR gate before run close

`completeCard` on a card with `prCompletionContract` and/or `prBoundUrl` MUST pass the PR completion gate before the done transition and run-attempt close are written. When the gate rejects, the service MUST NOT close the run attempt as completed and MUST NOT set `completionSummary` from that attempt.

#### Scenario: Rejected complete leaves run open state unchanged

- **WHEN** a contracted `running` card is completed and the port returns inaccessible
- **THEN** the card is not in `done` and no successful completion run close from that apply is recorded
