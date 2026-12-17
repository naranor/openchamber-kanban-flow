## ADDED Requirements

### Requirement: Swarm uses create-time parents only

Swarm expand MUST establish all parent edges through `createCard` `parentIds` and MUST NOT emit `linkCardParent` commands in the swarm chain. After a successful apply, ordinary dependency gates MUST apply: verifier and assembler stay in `todo` while their parents are open; completing all worker parents MUST allow the verifier to become `ready` under living rules.

#### Scenario: No linkCardParent in swarm chain

- **WHEN** a valid `applySwarmTemplate` apply is expanded to primitive commands
- **THEN** no command has `type: 'linkCardParent'`

#### Scenario: Verifier gated on workers after apply

- **WHEN** a swarm was applied and workers remain not closed
- **THEN** the verifier card remains in `todo` with open worker parents
