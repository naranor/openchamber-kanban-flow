## ADDED Requirements

### Requirement: Origin subscription fields round-trip

`TaskCard` MAY carry optional non-blank `originSessionId`. `BoardState` MAY carry optional non-empty `originSubscriptions`, each `{ originSessionId: string, rootCardId: string }` with non-blank strings, and optional non-empty `originDeliveredSeqs` of positive integers. Serialize MUST omit each key when unset or empty. Deserialize MUST accept documents that omit them. A blank `originSessionId`, an empty subscription array, a blank subscription field, a non-integer seq, or a seq less than 1 MUST throw `Invalid board payload in storage` from serialize and `Invalid task record: malformed fields` or `Invalid board payload in storage` from deserialize, using the task error for a malformed card field and the board error for a malformed board field.

#### Scenario: New keys survive a save

- **WHEN** a board with one card `originSessionId` `origin-1`, one subscription for root `c1`, and `originDeliveredSeqs` `[4]` is serialized and parsed
- **THEN** those values come back unchanged and no extra keys are invented

#### Scenario: Absent keys stay absent

- **WHEN** a document written before this change is parsed and serialized
- **THEN** the payload omits `originSessionId`, `originSubscriptions`, and `originDeliveredSeqs`

#### Scenario: Blank origin is rejected

- **WHEN** a task has `originSessionId` ` ` or a subscription has an empty `rootCardId`
- **THEN** deserialize throws and does not return a board
