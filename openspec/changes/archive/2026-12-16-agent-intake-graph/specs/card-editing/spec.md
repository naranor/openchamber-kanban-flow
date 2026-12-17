## ADDED Requirements

### Requirement: Agent partial card edit

The domain module and the domain barrel MUST export `editCardFields(board, input)`. `input` MUST include `id` and `nowIso` and at least one of `title`, `description`, `priority`, or `assigneeProjectId`. If none of those four keys is present it MUST throw `Edit field is required` and MUST NOT mutate `board`. A missing card MUST throw `Card not found: <id>`. `title`, when present, MUST be trimmed and a blank trim MUST throw `Card title is required`. `description`, when present, MUST replace the stored description verbatim. `priority`, when present as `null`, MUST remove the key. `priority`, when present as an integer number, MUST be stored, with `-0` stored as `0`. Any other number MUST throw `Priority must be an integer`. Omitted keys MUST keep the previous title, description, priority, and project. `columnId` and `createdAtIso` MUST be kept. `assigneeProjectId` `null` MUST apply the living `clearCardAssignee` rules, including `Card has an open run attempt; leave running first` and clearing `assigneeSessionId`. A non-blank string MUST be stored as given, using the same blank check as `setCardAssignee` (`Project id is required`). The input board MUST NOT be mutated.

`editCardFields` MUST be an apply type. The service MUST inject `nowIso` and MUST reject a guest `nowIso` with `400` `Invalid apply wire`. Events MUST be `card.updated` when `title`, `description`, or `priority` is present (with `changedFields` when those values differ), then `card.assigned` when the stored project id changes to a new non-empty id, or `card.unassigned` when a project is cleared. A project id that does not change MUST NOT emit `card.assigned`.

#### Scenario: Description and priority patch leaves the title

- **WHEN** `editCardFields` sets `description` to `Next` and `priority` to `1` and omits `title` and `assigneeProjectId` on a card titled `Keep`
- **THEN** the title is still `Keep`, the description is `Next`, `priority` is `1`, and a `card.updated` event is recorded

#### Scenario: Null priority removes the key

- **WHEN** a card with `priority` `4` is edited with `priority: null` and no other field
- **THEN** the card omits `priority` and every other field except `updatedAtIso` is unchanged

#### Scenario: Clear project rejects an open run

- **WHEN** `editCardFields` sets `assigneeProjectId` to `null` on a card with an open run attempt
- **THEN** it throws `Card has an open run attempt; leave running first` and the board is unchanged

#### Scenario: Empty edit is rejected

- **WHEN** `editCardFields` is called with only `id` and `nowIso`
- **THEN** it throws `Edit field is required` and the board is unchanged
