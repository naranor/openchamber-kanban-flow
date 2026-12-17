## MODIFIED Requirements

### Requirement: Agent APPLY_TYPES count twenty-eight

Plugin agent board tools MUST recognize service `APPLY_TYPES` length thirty-seven including `deleteCard`, `deleteCards`, `setMaxAttachmentBytes`, and `removeCardAttachment`. Documentation for agent apply coverage MUST state thirty-seven types.

#### Scenario: Agent tool allowlist includes deleteCard type

- **WHEN** agent apply validation compares command type to `APPLY_TYPES`
- **THEN** `deleteCard` is a listed apply type

#### Scenario: Apply types length documented as thirty

- **WHEN** agent-board-tools documentation of apply coverage is inspected
- **THEN** it states thirty-seven APPLY_TYPES including `deleteCards` and the attachment commands

#### Scenario: Agent tool allowlist includes deleteCards type

- **WHEN** agent apply validation compares command type to `APPLY_TYPES`
- **THEN** `deleteCards` is a listed apply type and length is 37

### Requirement: No new agent delete or bulk tools

This change MUST NOT add a dedicated agent tool for `deleteCard`, `deleteCards`, or for bulk multi-card operations. Humans use bulk UI for multi-select. Agents MAY still send `deleteCard` or `deleteCards` through the living generic apply/tool path that maps to `APPLY_TYPES`, but MUST NOT gain a bulk multi-id tool.

#### Scenario: Plugin tool inventory unchanged for delete

- **WHEN** the OpenCode plugin tool list is inspected after this change
- **THEN** there is no new dedicated bulk-apply agent tool and no new multi-id delete tool
