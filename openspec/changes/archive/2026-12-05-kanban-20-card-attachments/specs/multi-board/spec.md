## ADDED Requirements

### Requirement: Attachment routes are boardSlug scoped

`POST /v1/attachments`, `GET /v1/attachments/:id`, `removeCardAttachment`, and attachment-aware show MUST require `boardSlug` and MUST validate that `cardId` (and attachment membership) belong to that board’s `tasks`. An attachment id present only on another board MUST 404 for the requested boardSlug/cardId pair without mutating either board. Root SoT filename MUST remain `board-document.json` at the data-dir root. GC MUST NOT unlink a file while any board in the catalog still references that attachment id.

#### Scenario: Cross-board read is forbidden

- **WHEN** GET attachment is called with boardSlug `a` and an attachment that exists only on board `b`
- **THEN** the response is 404 and both boards’ documents and files are unchanged

#### Scenario: GC respects other board refs

- **WHEN** board `a` removes its last ref to id `x` while board `b` still references `x`
- **THEN** `$DATA_DIR/attachments/x` remains on disk
