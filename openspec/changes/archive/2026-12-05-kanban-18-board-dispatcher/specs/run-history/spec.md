## ADDED Requirements

### Requirement: Stale dispatch claim closes as abandoned

`releaseStaleDispatchClaim` MUST close an open run attempt with `outcome: 'abandoned'` and MUST omit `summary`. When no open attempt exists, it MUST NOT synthesize a run row. This MUST NOT introduce a fourth `RunOutcome`.

#### Scenario: Stale close matches leave-running abandoned without summary

- **WHEN** stale release runs on a running card with an open attempt
- **THEN** the attempt ends as `abandoned` without a `summary` key
