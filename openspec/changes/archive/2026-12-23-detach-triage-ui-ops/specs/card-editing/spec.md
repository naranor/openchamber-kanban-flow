## MODIFIED Requirements

### Requirement: DetailState triageBusy in holdsDrafts and detail DOM order

`DetailState` MUST track optional `triageError: string | undefined` and `triageNotice: string | undefined` for the open detail card. `holdsDrafts(state, detail)` MUST NOT treat a Specify or Decompose click, `triageAgentPending`, or a triage `assigneeSessionId` as a draft hold. Card press and `Escape` MUST work while a triage session is running. In view mode, `div.card-detail-description` MUST mount early in detail; `section.card-triage` MUST mount after description and after `section.card-session` when present (or after `section.card-assignee` / schedule when session is omitted). `Close`, switching `detailId`, `clear()`, and `renderError()` MUST clear `triageError` and `triageNotice` and MUST NOT stop a started triage session. `Edit` MUST remain available unless another living busy flag holds drafts.

#### Scenario: triageBusy holds card press and Escape

- **WHEN** detail is open on triage card `a` after «Specify» was accepted and the session is still running
- **THEN** pressing another card opens that card and `Escape` closes detail

#### Scenario: Close clears triage busy

- **WHEN** «Decompose» was accepted and the user clicks `Close`
- **THEN** the triage section unmounts and the service session is not stopped or discarded by that close

#### Scenario: DOM order description then session then triage

- **WHEN** detail opens a `triage` card with session strip shown
- **THEN** DOM order inside `section.card-detail` includes description early, then assignee → session → card-triage
