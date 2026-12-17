## ADDED Requirements

### Requirement: Board dispatcher settings strip

Both surfaces MUST mount `section.board-dispatcher-settings` inside `section.board-filters` after the auto-decompose control. The strip MUST edit the four optional board numbers (empty clears / omits). Saving MUST apply `setBoardDispatcherSettings` with required `boardSlug`. While save is in flight, filters UI MUST set `dispatcherSettingsBusy` and disable the settings controls (same pattern as auto-decompose busy). When per-project cap is set without global, the UI MUST show that the global concurrent cap is required for claiming. Dispatcher settings MUST NOT be stored inside `BoardFilters`. Wire input for settings MUST be `{ type: 'setBoardDispatcherSettings', input: { maxConcurrentRunning?: number | null, maxConcurrentRunningPerProject?: number | null, dispatchFailureLimit?: number | null, claimTtlMs?: number | null } }` with extra keys rejected as invalid wire.

#### Scenario: Settings strip saves maxConcurrentRunning

- **WHEN** the user sets global concurrent running to `2` and saves on panel and on page
- **THEN** each surface applies `setBoardDispatcherSettings` once for the selected boardSlug and the board document stores `maxConcurrentRunning: 2`

#### Scenario: Settings busy disables controls

- **WHEN** `setBoardDispatcherSettings` apply is in flight
- **THEN** dispatcher settings controls are disabled until the apply settles
