## ADDED Requirements

### Requirement: Dual-surface selection checkboxes

Panel and full-page board surfaces MUST each mount a selection checkbox on every painted card from `visibleCardsInColumn`. Checkboxes MUST use the same selection set and bulk bar module on both surfaces.

#### Scenario: Page and panel both expose checkbox

- **WHEN** the same board is shown on panel and page
- **THEN** each visible painted card on either surface has a selection checkbox

---

### Requirement: Interactive control inventory includes bulk controls

The `board-columns` interactive control inventory MUST document selection checkboxes on cards and bulk-bar controls: Clear, change status, archive, change project, delete. Inventory entries MUST note `stopPropagation` on checkboxes.

#### Scenario: Inventory lists checkbox and bar actions

- **WHEN** the board-columns spec control inventory is read after kanban-19
- **THEN** it names checkboxes and the bulk bar action set