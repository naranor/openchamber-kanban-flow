## ADDED Requirements

### Requirement: Triage preserves goal fields and stays guest-LLM

Specify/decompose and related triage expands MUST preserve `goal`, `goalMoveLimit`, and goal runtime fields on surviving cards via spread. Triage MUST continue to use guest `generateText` only; goal-loop MUST reuse that adapter and MUST NOT add a service LLM.

#### Scenario: Specify preserves goal flag

- **WHEN** a `triage` card with `goal: true` is specified to `todo`
- **THEN** the card still has `goal: true`
