## ADDED Requirements

### Requirement: Interactive control inventory includes attachment controls

The `board-columns` interactive control inventory MUST document dual-surface attachment controls in card detail: Add attachment, Remove attachment (per id), and download/open when offered, plus the board settings `maxAttachmentBytes` field. Inventory MUST note that attachment controls appear only in view mode under `section.card-attachments` and that edit mode omits them.

#### Scenario: Inventory lists attachment actions

- **WHEN** the board-columns spec control inventory is read after kanban-20
- **THEN** it names Add/Remove/download attachment controls and the `maxAttachmentBytes` settings field

---

### Requirement: Dual-surface attachment mounts

Panel and full-page board surfaces MUST each mount `section.card-attachments` behavior from `card-attachments` / `card-editing` when a card detail is open in view mode.

#### Scenario: Page and panel both expose attachment section

- **WHEN** the same card with attachments is opened on panel and on page
- **THEN** each surface mounts `section.card-attachments`
