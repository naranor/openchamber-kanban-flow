## ADDED Requirements

### Requirement: Agent settings start collapsed

In view mode and edit mode, the Agent settings disclosure MUST start closed (`open` MUST NOT be forced true on paint). The user MAY open it; a later unrelated paint MUST NOT force it open again while the same detail session remains active unless the user left it open.

#### Scenario: View mode agent settings closed by default

- **WHEN** the user opens a card in view mode
- **THEN** Agent settings is collapsed until the user expands it

#### Scenario: Edit mode agent settings closed by default

- **WHEN** the user enters Edit on a card with empty agent drafts
- **THEN** Agent settings is collapsed until the user expands it

---

### Requirement: Secondary work sections start collapsed

In view mode, Schedule, Dependencies, Attachments, and Events MUST each start inside a collapsed disclosure (or equivalent collapsed section) so they are not all expanded at once. The user MAY expand any section. Primary title, description, and primary actions MUST remain visible without expanding those sections.

#### Scenario: Schedule starts collapsed

- **WHEN** view-mode detail opens for a card with no schedule
- **THEN** Schedule controls are not all visible until the user expands Schedule

#### Scenario: Events start collapsed

- **WHEN** view-mode detail opens
- **THEN** the events list is behind a collapsed disclosure until expanded

---

### Requirement: Unblock is not a second primary

When Unblock is shown beside Edit, Edit MUST be the sole primary (`default`) action in that row and Unblock MUST use a quieter variant (`secondary`, `outline`, or `ghost`). Both MUST remain readable under the surface-form-chrome token rules.

#### Scenario: Unblock is quieter than Edit

- **WHEN** a Blocked card is open in view mode
- **THEN** Edit uses the primary variant and Unblock does not

---

### Requirement: Priority field explains empty and integer rules

The priority field MUST show a visible helper that empty means no priority and the value MUST be a positive integer when set. The helper MUST NOT invent a whitelist of allowed ranks.

#### Scenario: Priority helper visible in edit

- **WHEN** card edit mode is open
- **THEN** a helper near Priority states that empty means none and a set value must be a positive integer
