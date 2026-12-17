## ADDED Requirements

### Requirement: Swarm expand create-time parents keep workers ready

When swarm expand creates the root in `done` and then creates a worker with `columnId: 'ready'` and `parentIds: [rootId]`, `createCard` MUST persist the worker in `ready` because the root parent is closed. Swarm create steps MUST omit goal and runtime-pin fields. Optional wire `tenant` MUST be passed through to each `createCard` per slice-22 rules; when omitted, inheritance along `parentIds` MUST apply.

#### Scenario: Worker under done root stays ready

- **WHEN** a card is created with `columnId: 'ready'` and `parentIds` containing only a `done` parent
- **THEN** the persisted card `columnId` is `ready`
