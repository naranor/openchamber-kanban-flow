## MODIFIED Requirements

### Requirement: Live refresh preserves search draft and open overlays

Slice 16 MUST NOT own or re-implement the `kanban-flow.board-changed` document reload path (owned by prior slices). After that existing reload succeeds, the guest MUST only resync session subscriptions and (on panel) recompute the badge. Filter/`searchDraft` preservation on that reload MUST follow `board-filters` (foreign board-changed requirement). Open overlays `detail`, `move`, `review`, `complete`, and `block` MUST follow existing `paint()` eligibility (kept when the card exists and column guards hold; dropped otherwise). While triage specify or decompose generate+apply is in flight for the open detail card (`holdsDrafts` includes triage busy per `triage-orchestration`), foreign `board-changed` reload MUST keep `section.card-detail` mounted for that `cardId` when the card still exists, preserving triage busy and in-section error or notice text until the flow settles or the user closes detail.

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

- **WHEN** detail is open on triage card `t` with «Уточнить» in flight and a foreign apply updates another card
- **THEN** after reload `section.card-detail` for `t` remains open with triage buttons disabled and busy state preserved