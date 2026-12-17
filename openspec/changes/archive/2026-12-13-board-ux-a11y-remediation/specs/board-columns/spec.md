## ADDED Requirements

### Requirement: Empty column exposes text in the DOM

A column with no visible cards MUST include a DOM element inside `div.board-cards` whose text is `No cards. Drag one here or press +`. That element MUST be in the accessibility tree. The empty state MUST NOT depend on a CSS `::before` content string alone. The stylesheet MUST NOT also put that same sentence in `::before` content.

#### Scenario: Empty column is readable without CSS content

- **WHEN** a visible column has no cards
- **THEN** `div.board-cards` contains an element with text `No cards. Drag one here or press +` and that text is not only a `::before` rule

#### Scenario: Populated column omits the empty text

- **WHEN** a column has at least one visible card
- **THEN** that empty-state text is not shown in the column
