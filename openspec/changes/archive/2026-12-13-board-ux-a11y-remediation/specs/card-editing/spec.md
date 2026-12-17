## ADDED Requirements

### Requirement: Card detail has an accessible name

`section.card-detail` MUST have an accessible name that includes the open card title. The name MUST come from `aria-labelledby` pointing at the visible title, or from `aria-label` that includes that title. View and edit modes MUST both expose the name.

#### Scenario: View detail names the card

- **WHEN** detail is open in view mode for a card titled `Ship notes`
- **THEN** the detail section accessible name includes `Ship notes`

---

### Requirement: Repeat activation closes the same card

When view-mode detail for a card is already open and `holdsDrafts` is false, a second click, Enter, or Space on that card MUST close the detail and MUST NOT call `submitOpenSession` or `onOpenCardSession`. Opening a session MUST stay on the existing `Open session` button. This requirement MUST replace the living second-press clauses that call `submitOpenSession`.

#### Scenario: Second click closes detail

- **WHEN** detail for card `a` is open in view mode with no drafts and the user clicks card `a` again
- **THEN** detail is closed and `onOpenCardSession` is not called

#### Scenario: Session id does not reopen on second click

- **WHEN** card `a` has `assigneeSessionId` set, detail is open without drafts, and the user presses Enter on card `a`
- **THEN** detail closes and `onOpenCardSession` is not called

#### Scenario: Open session button still opens

- **WHEN** the user activates `Open session` in detail
- **THEN** `onOpenCardSession` runs once

#### Scenario: Drafts block the second click

- **WHEN** detail is open with a non-empty comment draft and the user clicks the same card
- **THEN** detail stays open and the draft remains

---

### Requirement: Repeat press keeps draft and replacement rules

Edit mode and `holdsDrafts` MUST still ignore a card press so drafts are not dropped. A press on a different card with no drafts MUST still replace the panel.

#### Scenario: Another card still replaces a clean detail

- **WHEN** detail for card `a` is open in view mode with no drafts and the user clicks card `b`
- **THEN** one panel exists for `b`

### Requirement: Agent skills hint is one per line

The Skills field in agent settings MUST show a visible hint that skills are entered one per line. An empty skills field MUST NOT invent a skill list. Other agent fields MUST NOT gain numeric defaults. Priority MUST stay a free integer field.

#### Scenario: Skills hint is visible in edit mode

- **WHEN** the user opens Agent settings in edit mode
- **THEN** the Skills field shows a visible hint that each skill is one line

#### Scenario: Empty skills save omits a list

- **WHEN** the user saves with the skills field empty
- **THEN** the apply does not add a skill list that the card did not already have from that empty field
