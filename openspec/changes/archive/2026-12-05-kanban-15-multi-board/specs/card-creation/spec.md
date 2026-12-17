## MODIFIED Requirements

### Requirement: Two surfaces may write

After multi-board support, the panel and the page MUST both be able to run the create command and the edit command through the **same keep-running service writer** (`POST /v1/apply` with required top-level `boardSlug` for the selected board, serialized in the service mutex per `board-service`). Each guest command MUST still queue on the per-surface `tail`, but persistence ordering is defined by the service single-writer mutex, not guest `storage.set` last-writer-wins. The slice MUST NOT merge distinct board catalogs in the guest and MUST refresh an open surface when `kanban-flow.board-changed` fires or after its own apply resolves, loading the selected board’s document only.

#### Scenario: Sequential creates on two surfaces

- **WHEN** the panel creates a card on `default` and finishes, and then the page creates a card on `default`
- **THEN** the `default` board document contains both cards

#### Scenario: Other surface is not refreshed

- **WHEN** the panel creates a card while the page has a painted board and the page has not yet received `kanban-flow.board-changed` or its own command result
- **THEN** the page keeps its prior painted board until reload or apply on that surface

#### Scenario: Overlapping creates

- **WHEN** both surfaces issue creates for the same `boardSlug` while the service mutex serializes applies
- **THEN** that board’s document contains both cards in apply order without guest storage writes for board/events SoT

#### Scenario: Edit after a create on the other surface

- **WHEN** the panel creates card `x` on the shared selected board and finishes, and then the page edits card `a` after reload or service event
- **THEN** that board’s document contains both `x` and the edited `a`

---

## ADDED Requirements

### Requirement: Create command boardSlug scope

The create command path MUST `POST /v1/apply` with top-level `boardSlug` equal to the surface’s selected board and MUST NOT omit it or invent `default` when another board is selected.

#### Scenario: Create applies to selected board

- **WHEN** the selected board is `ops` and the user creates a card from a column header
- **THEN** apply includes `boardSlug: "ops"` and the new card appears only on the `ops` board
