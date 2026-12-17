## ADDED Requirements

### Requirement: Swarm create-as-done remains ungated by PR contract

`applySwarmTemplate` MUST continue to create the root in `done` through `createCard` without invoking `PrCompletionChecksPort`. Swarm expand MUST NOT set `prCompletionContract` or `prBoundUrl` on created cards. Existing swarm topology and wake rules MUST remain unchanged.

#### Scenario: Swarm root done without port

- **WHEN** a valid `applySwarmTemplate` succeeds
- **THEN** the root is in `done`, created cards omit PR fields, and the checks port was not called
