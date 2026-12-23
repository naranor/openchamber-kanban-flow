## MODIFIED Requirements

### Requirement: Live refresh preserves search draft and open overlays

Slice 16 MUST NOT own or re-implement the `kanban-flow.board-changed` document reload path (owned by prior slices). After that existing reload succeeds, the guest MUST only resync session subscriptions and (on panel) recompute the badge. Filter/`searchDraft` preservation on that reload MUST follow `board-filters` (foreign board-changed requirement). Open overlays `detail`, `move`, `review`, `complete`, and `block` MUST follow existing `paint()` eligibility (kept when the card exists and column guards hold; dropped otherwise). A foreign `board-changed` reload MUST keep `section.card-detail` mounted for the open `cardId` when the card still exists. Reload MUST NOT restore a triage busy lock and MUST NOT require Specify/Decompose to stay disabled for a guest generate. If the reloaded card is still in `triage` with `triageAgentPending` or `assigneeSessionId`, that card’s triage buttons MAY stay disabled; the rest of the surface MUST stay interactive.

#### Scenario: Service reload keeps eligible detail open

- **WHEN** detail is open on card `a` and a foreign apply updates another card on the same board
- **THEN** after reload `section.card-detail` for `a` remains open

#### Scenario: Service reload drops ineligible move prompt

- **WHEN** `section.card-move` is open for a `ready` card and a foreign apply moves that card out of `ready`
- **THEN** after reload the move prompt is dropped

#### Scenario: Post-reload hooks do not add a second fetch owner

- **WHEN** `board-changed` fires on an open surface
- **THEN** selected-board document load still uses the pre-existing reload path once, and session/badge work runs only after that load succeeds

#### Scenario: Triage busy holds detail across reload

- **WHEN** detail is open on triage card `t` after «Specify» was accepted and a foreign apply updates another card
- **THEN** after reload `section.card-detail` for `t` remains open if `t` still exists, triage buttons are not locked by guest generate busy, and Escape still closes detail

### Requirement: Dispatcher does not re-own live reload

Dispatcher mutations MUST emit `kanban-flow.board-changed` through the existing single write helper path (one emit per write-helper call; a guest apply plus a later mutating pass MAY emit twice). This change MUST NOT introduce a second document-reload owner; panel/page continue to reload per living live-board rules. While `scheduleBusy` or `dispatcherSettingsBusy` is set, live reload MUST preserve those in-flight UI states. Running cards started by the dispatcher MUST use the existing live session status projection. Triage sessions started by `/v1/triage/run` MUST appear through the same document reload and MUST NOT introduce a generate-busy overlay.

#### Scenario: Claim emit reloads open surfaces

- **WHEN** a dispatcher claim mutates a board while a surface is open
- **THEN** a `board-changed` emit occurs for that write and the open surface reloads through the living listener
