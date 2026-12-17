## ADDED Requirements

### Requirement: Active-board unread fetches without changing selection

Panel unread clear and badge recompute MUST use `GET /v1/boards` and, for each entry with `archived === false`, `GET /v1/document?boardSlug=` without writing `kanban-flow.selected-board-slug` and without treating those fetches as a board switch. Archived boards MUST remain out of unread scope. Card apply/document for the working board MUST continue to use the selected slug preference unchanged.

#### Scenario: Clear protocol leaves selection preference alone

- **WHEN** the panel clear protocol fetches documents for active boards `default` and `ops` while selection preference is `ops`
- **THEN** after clear the preference remains `ops` and the painted selected board remains `ops`
