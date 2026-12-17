# board-columns Specification

## ADDED Requirements

### Requirement: Review text does not change board columns

The domain and both renderers MUST keep exactly the eight existing columns in their existing order and MUST treat review summaries and return reasons as card text only. Adding, clearing, or displaying either review field MUST NOT add, remove, rename, reorder, or implicitly hide a column. An empty board MUST still render the existing empty headings and no review text or review controls.

#### Scenario: Empty board remains unchanged

- **WHEN** an empty board is rendered with no review cards
- **THEN** it renders the existing eight-column model and no review text or review control is mounted

#### Scenario: Review text stays inside cards

- **WHEN** a card in `review` has `reviewSummary` or a returned card has `reviewReturnReason`
- **THEN** the same eight columns remain, and the text appears only in the card detail/body surfaces

