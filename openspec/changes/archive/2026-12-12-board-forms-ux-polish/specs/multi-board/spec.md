## ADDED Requirements

### Requirement: Board lifecycle actions share primary secondary language

Create board and Rename board dialogs MUST style Save/submit as primary and Cancel as secondary per `surface-form-chrome`. `button.board-restore-open` MUST remain available but MUST sit with Create/Rename lifecycle controls in `header.board-header` (not isolated as a far-end hero CTA). Restore dialog listing and empty message semantics MUST remain unchanged.

#### Scenario: Create dialog primary Save

- **WHEN** Create board dialog is open
- **THEN** Save is primary and Cancel is secondary

#### Scenario: Restore grouped with lifecycle

- **WHEN** the board header is painted
- **THEN** Restore board is adjacent to Create/Rename lifecycle controls rather than alone at the far trailing edge as the strongest CTA
