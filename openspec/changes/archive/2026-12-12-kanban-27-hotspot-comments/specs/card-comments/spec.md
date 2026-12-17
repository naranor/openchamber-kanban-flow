## ADDED Requirements

### Requirement: Hotspot comment presentation

When rendering a card’s comment list, each comment whose text is a hotspot per `hotspot-comments` MUST be distinguished from ordinary comments with class `card-comment-hotspot` on the row and `data-testid="hotspot-comment"` on the row element. Ordinary comments MUST NOT receive those markers.

#### Scenario: Hotspot row is marked

- **WHEN** a comment has text `hotspot:src/a.ts`
- **THEN** its row includes class `card-comment-hotspot` and `data-testid="hotspot-comment"`

#### Scenario: Ordinary row is not marked

- **WHEN** a comment has text `see hotspot:src/a.ts`
- **THEN** its row does not include `hotspot-comment`

---

### Requirement: Lineage preserved on comment append

`addComment` and `addAgentComment` MUST preserve every optional field on the target card that living slices 22–26 define (`tenant`, `skills`, `model`, `modelProvider`, `goal`, `goalMoveLimit`, goal runtime hashes, `prCompletionContract`, `prBoundUrl`) when those fields are present before append.

#### Scenario: PR fields survive human comment

- **WHEN** a card has `prCompletionContract` and `prBoundUrl` set and `addComment` appends a comment
- **THEN** both PR fields remain unchanged on the card