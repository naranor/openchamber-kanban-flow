## ADDED Requirements

### Requirement: Search does not match attachment fields

Board text search MUST continue to match card title and description only. Attachment `name`, `relativePath`, and absolute paths MUST NOT participate in the search substring comparison.

#### Scenario: Attachment name alone does not match search

- **WHEN** a card’s only match for query `invoice` would be an attachment name and the title/description lack that substring
- **THEN** the card is filtered out of visible results
