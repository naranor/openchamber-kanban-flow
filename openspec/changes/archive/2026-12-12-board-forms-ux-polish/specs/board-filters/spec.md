## ADDED Requirements

### Requirement: Board settings opens from filter chrome

`section.board-filters` MUST expose a control that opens the board-settings chrome dialog defined by `surface-form-chrome`. Auto-decompose and dispatcher settings MUST NOT remain children of an in-flow `details.board-settings` under `section.board-filters`. Sync of Auto-decompose checked state after `board-changed` MUST update the control inside the settings dialog (or its draft) without remounting `section.board-filters`.

#### Scenario: Filters section has settings opener

- **WHEN** the board paints ready
- **THEN** `section.board-filters` includes a Board settings opener and does not expand Auto-decompose inline above columns

## MODIFIED Requirements

### Requirement: Board dispatcher settings strip

Both surfaces MUST mount `section.board-dispatcher-settings` inside `dialog.board-chrome-dialog.board-settings-dialog` after the auto-decompose control. The strip MUST edit the optional board numbers (empty clears / omits) with human-readable labels: `Max concurrent running`, `Max concurrent per project`, `Dispatch failure limit`, `Claim hold time (milliseconds)`, and `Max attachment size (bytes)`. Saving MUST apply `setBoardDispatcherSettings` with required `boardSlug` via a Save control labeled `Save dispatcher settings` styled as a primary action. While save is in flight, filters UI MUST set `dispatcherSettingsBusy` and disable the settings controls (same pattern as auto-decompose busy). When per-project cap is set without global, the UI MUST show note text `Global concurrent cap is required for claiming when a per-project cap is set.` Dispatcher settings MUST NOT be stored inside `BoardFilters`. Wire input for settings MUST be `{ type: 'setBoardDispatcherSettings', input: { maxConcurrentRunning?: number | null, maxConcurrentRunningPerProject?: number | null, dispatchFailureLimit?: number | null, claimTtlMs?: number | null } }` with extra keys rejected as invalid wire.

#### Scenario: Settings strip saves maxConcurrentRunning

- **WHEN** the user opens Board settings, sets global concurrent running to `2`, and saves on panel and on page
- **THEN** each surface applies `setBoardDispatcherSettings` once for the selected boardSlug and the board document stores `maxConcurrentRunning: 2`

#### Scenario: Settings busy disables controls

- **WHEN** `setBoardDispatcherSettings` apply is in flight
- **THEN** dispatcher settings controls are disabled until the apply settles
