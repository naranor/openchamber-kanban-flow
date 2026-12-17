## ADDED Requirements

### Requirement: Swarm template journal event

The domain MUST add primitive `BoardCommand` `recordSwarmTemplateApplied` with input `{ rootId, workerIds, verifierId, assemblerId, nowIso }` where `workerIds.length >= 1`. Applying it MUST leave tasks unchanged and append exactly one `card.swarm_template_applied` event with payload `{ cardId: rootId, workerIds, verifierId, assemblerId, timestamp }` (`timestamp` = `nowIso`). Store serialize/deserialize MUST round-trip the event and MUST reject malformed payloads with the existing invalid-board error style. `eventsForCard(rootId)` MUST include the event.

#### Scenario: Record appends swarm event on root

- **WHEN** `recordSwarmTemplateApplied` runs with two worker ids
- **THEN** board tasks are unchanged and events include `card.swarm_template_applied` with those worker ids on `cardId` equal to `rootId`

#### Scenario: Empty workerIds rejected

- **WHEN** `recordSwarmTemplateApplied` is called with `workerIds: []`
- **THEN** it throws a named error and appends no event

---

### Requirement: deleteCard prunes swarm template events

When deleting a card, `deleteCard` MUST prune `card.swarm_template_applied` as follows: if `cardId` equals the deleted id, drop the event; else if `verifierId` or `assemblerId` equals the deleted id, drop the event; else filter the deleted id from `workerIds` and drop the event when `workerIds` becomes empty. `eventReferencesDeletedId` MUST treat worker, verifier, and assembler id references as references to the deleted id.

#### Scenario: Deleting a worker prunes workerIds

- **WHEN** a worker id listed in `card.swarm_template_applied.workerIds` is deleted and other workers remain
- **THEN** the event remains with that id removed from `workerIds`

#### Scenario: Deleting verifier drops swarm event

- **WHEN** the verifier id of a `card.swarm_template_applied` event is deleted
- **THEN** that event is removed from the journal

#### Scenario: Deleting root drops swarm event

- **WHEN** the root `cardId` of a `card.swarm_template_applied` event is deleted
- **THEN** that event is removed from the journal

#### Scenario: Deleting last listed worker drops swarm event

- **WHEN** the only remaining id in `workerIds` of a `card.swarm_template_applied` event is deleted
- **THEN** that event is removed from the journal

#### Scenario: Malformed swarm event rejected on deserialize

- **WHEN** a board document event has `kind: 'card.swarm_template_applied'` with empty `workerIds` or missing `verifierId`
- **THEN** deserialize fails with the existing invalid-board error style
