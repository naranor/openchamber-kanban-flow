# background-run-tracking Specification

## Purpose
TBD - created by archiving change fix-autonomous-execution-loop. Update Purpose after archive.

## Requirements

### Requirement: Keep current session turn handling

This change MUST keep the current session turn, idle review and gone-session handling. It MUST NOT add a separate background-run tracker.

#### Scenario: Deferred tracker is not introduced

- **WHEN** a worker or Triage session is running
- **THEN** settlement still uses turn events, idle review and gone-session reclaim, without a new background-run tracker
