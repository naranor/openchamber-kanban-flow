## ADDED Requirements

### Requirement: Foreign board-changed preserves in-flight search draft

When `kanban-flow.board-changed` reloads the selected document into `renderBoard`, persisted document `filters` MUST replace saved filter fields on `BoardState` without bumping `filterGeneration` and without disposing `section.board-filters` solely for that reload. In-flight `searchDraft`, `searchSeq`, and `filterErrors.search` MUST remain until the current search request settles per the living async filter rules. While `searchDraft !== undefined`, the Search input MUST display `searchDraft` and columns MUST reflect `state.filters?.search` from the last saved board (including the reloaded document’s saved search).

#### Scenario: board-changed reload keeps pending searchDraft

- **WHEN** Search has `searchDraft: 'ab'` in flight and a foreign apply changes another card, emitting `board-changed`
- **THEN** after reload the Search input still shows `ab`, `filterGeneration` is unchanged by the reload alone, and columns reflect the document’s saved filters
