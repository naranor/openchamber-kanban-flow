## ADDED Requirements

### Requirement: Goal loop does not change column inventory

Column ids and order MUST remain the living eight statuses. Guest model calls for goal judge MUST go only through `src/host/generate.ts` (same purity rule as triage).

#### Scenario: Columns unchanged

- **WHEN** the board renders after goal-loop is implemented
- **THEN** columns are still triage, todo, ready, running, blocked, review, done, archived in that order
