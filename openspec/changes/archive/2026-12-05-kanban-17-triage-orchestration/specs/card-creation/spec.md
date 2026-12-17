## ADDED Requirements

### Requirement: Create into triage may trigger auto-decompose on open surfaces

After the per-`boardSlug` first settled document load seeds known triage ids without orchestration, when `onCreateCard` (or a foreign `board-changed` reload) results in a **new** task id with `columnId === 'triage'` and `board.autoDecompose === true`, the open guest surface MUST enqueue exactly one manual «Разложить» orchestration for that id on the existing `tail` queue (same generate+parse+`decomposeTriageCard` path as `onDecomposeTriageCard`). Moving an existing card into `triage` MUST NOT trigger auto-decompose. Cards already in triage at seed time (including cards created while the surface was closed) MUST NOT auto-decompose on that mount. Flipping «Авторазложение» on MUST NOT retroactively decompose existing triage cards.

#### Scenario: New triage create with auto on enqueues decompose

- **WHEN** the surface is seeded, `autoDecompose` is true, and `onCreateCard('triage', 'Raw idea')` succeeds
- **THEN** one decompose orchestration is queued for the new card id after `card.created` is visible

#### Scenario: Create while auto off does not enqueue

- **WHEN** `autoDecompose` is absent and a new card is created in `triage`
- **THEN** no `host.generate` runs for auto-decompose

#### Scenario: Move into triage does not enqueue

- **WHEN** auto-decompose is enabled and an existing `todo` card is moved to `triage`
- **THEN** no auto decompose orchestration runs for that id