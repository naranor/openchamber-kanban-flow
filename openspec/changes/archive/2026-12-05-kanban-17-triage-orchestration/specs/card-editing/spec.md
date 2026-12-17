## ADDED Requirements

### Requirement: DetailState triageBusy in holdsDrafts and detail DOM order

`DetailState` MUST track `triageBusy: boolean` (initially `false`) and optional `triageError: string | undefined` and `triageNotice: string | undefined` for the open detail card. `holdsDrafts(state, detail)` MUST include `detail.triageBusy === true` alongside existing busy and prompt guards (`triageError` and `triageNotice` alone MUST NOT hold navigation or `Escape`). Card press MUST do nothing when another card’s open view-mode panel has `holdsDrafts` true including `triageBusy`. In view mode, `section.card-triage` MUST mount immediately after `section.card-session` when present (or after `section.card-assignee` when session is omitted) and before `div.card-detail-description`, matching `session-start` session placement extended with triage. `Close`, switching `detailId`, `clear()`, and `renderError()` MUST set `triageBusy = false` and clear `triageError` and `triageNotice`. Root `handleEscape` MUST NOT close detail while `triageBusy` is true (same precedence as other `holdsDrafts` busy flags). `Edit` MUST be blocked while `triageBusy` is true.

#### Scenario: triageBusy holds card press and Escape

- **WHEN** detail is open with `triageBusy: true` on card `a`
- **THEN** pressing another card does not open a second detail, `Escape` does not close detail, and both triage buttons stay disabled

#### Scenario: Close clears triage busy

- **WHEN** «Разложить» is in flight and the user clicks `Close`
- **THEN** `triageBusy` becomes false, triage section unmounts, and any late generate result is ignored for apply

#### Scenario: DOM order session then triage then description

- **WHEN** detail opens a `triage` card in `ready` with session strip shown
- **THEN** DOM order inside `section.card-detail` is assignee → session → card-triage → description

---

### Requirement: Triage composites update card title and description via updateCard in chain

`specifyTriageCard` MUST expand to `updateCard` with `{ id, title, description, priorityText }` where `priorityText` is `String(card.priority)` when priority is set else `''` (same encoding as living single-card update apply). `decomposeTriageCard` `kind: 'specify'` MUST use the same expand. `decomposeTriageCard` `kind: 'decompose'` MAY include an initial parent `updateCard` when optional `parent.title` and/or `parent.description` are provided, always passing full `priorityText` from the current parent card; when only description is provided, title MUST remain the current card title. Each created child MUST use `createCard` with description `''` and, when model/agent supplied a non-empty trimmed child description, a subsequent `updateCard` on that child with `priorityText: ''`. These updates MUST occur inside the composite chain only (one service write).

#### Scenario: Specify updates title and description atomically

- **WHEN** `specifyTriageCard` applies with title `T` and description `D` on a triage card with priority `2`
- **THEN** one write persists title `T`, description `D`, unchanged priority `2`, and a `card.updated` event with canonical `changedFields` before move events

#### Scenario: Decompose child description uses post-create updateCard

- **WHEN** decompose creates child with title `C` and non-empty description `Desc`
- **THEN** events include `card.created` then `card.updated` for that child id with description `Desc` before link events