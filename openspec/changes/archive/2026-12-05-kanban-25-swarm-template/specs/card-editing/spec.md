## ADDED Requirements

### Requirement: Swarm root note via updateCard

Swarm expand MUST set the root shared note through a chained `updateCard` after root `createCard`, with `title` equal to the trimmed root title, `description` equal to the submitted `rootDescription` (empty string allowed), and `priorityText: ''`. Living `CreateCardInput` MUST NOT gain a `description` field in this change.

#### Scenario: Root description equals shared note

- **WHEN** `applySwarmTemplate` succeeds with `rootDescription: "Shared plan"`
- **THEN** the root card description is `Shared plan`
