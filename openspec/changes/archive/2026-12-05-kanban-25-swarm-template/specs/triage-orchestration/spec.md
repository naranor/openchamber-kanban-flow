## ADDED Requirements

### Requirement: Swarm reuses triage project resolution helpers

Swarm guest project gating MUST reuse `resolveProjectName` and the same ProjectsState not-ready Error strings as triage decompose. Triage specify/decompose behavior MUST NOT change in this slice beyond sharing those helpers.

#### Scenario: Shared ambiguous project error text

- **WHEN** swarm resolve hits zero or multiple name matches for `"Alpha"`
- **THEN** the error text is `Ambiguous project name: Alpha`
