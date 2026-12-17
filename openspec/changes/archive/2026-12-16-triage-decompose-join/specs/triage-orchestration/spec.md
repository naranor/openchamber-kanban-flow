## MODIFIED Requirements

### Requirement: Auto-decompose board setting and create-only trigger

`BoardState.autoDecompose` MUST be stored only as `true` when the key is set and MUST be omitted when unset (never `false`). Wire `setBoardAutoDecompose` with `{ enabled: boolean }` MUST set or omit the key and append `board.auto_decompose_set`. The dispatcher, claim selection, and service triage start MUST NOT read `autoDecompose`. Guest code MUST NOT call `host.generate` because a card was created in `triage` or because the surface loaded triage cards. Moving a card into `triage` MUST NOT call `host.generate` for auto-decompose. Manual «Specify» and «Decompose» MUST still use guest `host.generate` and the composite apply path.

#### Scenario: Omitted flag does not block service triage

- **WHEN** a board omits `autoDecompose`, `maxConcurrentRunning` is set, and a card is in `triage` without `triageDecomposedChildIds`
- **THEN** a claim pass may start a triage agent session for that card

#### Scenario: Stored true does not change claim

- **WHEN** a board has `autoDecompose: true` and the same triage card and cap as the omitted case
- **THEN** claim selection treats that card the same as when the key is omitted

#### Scenario: Create while the surface is closed does not call host.generate

- **WHEN** a card is created in `triage` and no surface is open
- **THEN** guest code does not call `host.generate` for that card

#### Scenario: Move into triage does not call host.generate

- **WHEN** an existing card is moved into `triage`
- **THEN** no `host.generate` for auto-decompose runs for that card

#### Scenario: Enabling switch does not retroactively decompose

- **WHEN** triage cards already exist and `setBoardAutoDecompose` sets `autoDecompose` true
- **THEN** those existing cards are not decomposed by that command

#### Scenario: Create into triage with auto on runs decompose

- **WHEN** `autoDecompose` is true and a new card is created in `triage`
- **THEN** the guest does not enqueue `host.generate` for that card; a service claim pass may start it when `maxConcurrentRunning` is set

#### Scenario: Move into triage does not auto-decompose

- **WHEN** an existing non-triage card is moved into `triage` while `autoDecompose` is true
- **THEN** no `host.generate` for auto-decompose runs for that card

### Requirement: Closed surface and slug change reset known triage seed

The guest MUST NOT keep a per-slug seed of triage ids for the purpose of starting decompose. Closing the surface, opening it again, or changing `kanban-flow.selected-board-slug` MUST NOT start `host.generate` for cards already in `triage`. Service claim catch-up on process start is specified by `board-dispatcher` and MUST NOT depend on a surface being open.

#### Scenario: Re-open does not generate for existing triage

- **WHEN** triage card `t` exists, the surface closes, and the same board is opened again
- **THEN** no auto «Decompose» `host.generate` runs for `t`

#### Scenario: Board switch does not generate from the seed

- **WHEN** the user switches selected board from `default` to `ops` and `ops` already has a triage card
- **THEN** opening `ops` does not call `host.generate` for that card

#### Scenario: Re-open ready re-seeds without auto on existing triage

- **WHEN** triage card `t` exists, the surface closes, and the same board is opened again with `autoDecompose` true
- **THEN** no auto «Decompose» `host.generate` runs for `t`

#### Scenario: Board switch seeds per slug

- **WHEN** the user switches selected board from `default` to `ops`
- **THEN** the guest does not start `host.generate` from triage ids of either board

### Requirement: Auto-decompose control in board-settings dialog

The «Auto-decompose» switch MUST NOT be mounted on either surface, including `dialog.board-settings-dialog` and `section.board-filters`. Domain storage of `autoDecompose`, wire `setBoardAutoDecompose`, and event `board.auto_decompose_set` MUST remain so existing documents still load and apply.

#### Scenario: Settings dialog has no Auto-decompose switch

- **WHEN** the user opens Board settings on the panel or the page
- **THEN** no control labeled Auto-decompose is in the dialog

#### Scenario: Closed settings do not show the switch

- **WHEN** the settings dialog is closed
- **THEN** the filter toolbar does not show Auto-decompose

#### Scenario: Auto-decompose visible only in settings dialog

- **WHEN** the settings dialog is closed or open
- **THEN** no control labeled Auto-decompose is mounted on the panel or the page
