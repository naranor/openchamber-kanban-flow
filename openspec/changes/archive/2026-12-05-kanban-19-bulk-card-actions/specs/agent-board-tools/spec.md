## ADDED Requirements

### Requirement: Agent APPLY_TYPES count twenty-eight

Plugin agent board tools MUST recognize service `APPLY_TYPES` length twenty-eight including `deleteCard`. Documentation for agent apply coverage MUST state twenty-eight types after kanban-19.

#### Scenario: Agent tool allowlist includes deleteCard type

- **WHEN** agent apply validation compares command type to `APPLY_TYPES`
- **THEN** `deleteCard` is a listed apply type

---

### Requirement: No new agent delete or bulk tools

This change MUST NOT add a dedicated agent tool for `deleteCard` or for bulk multi-card operations. Humans use bulk UI for multi-select. Agents MAY still send a single-card `deleteCard` through the living generic apply/tool path that already maps to `APPLY_TYPES` when that path accepts the new type, but MUST NOT gain a bulk multi-id tool.

#### Scenario: Plugin tool inventory unchanged for delete

- **WHEN** the OpenCode plugin tool list is inspected after kanban-19
- **THEN** there is no new dedicated bulk-apply agent tool and no new multi-id delete tool