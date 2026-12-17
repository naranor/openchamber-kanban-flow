## ADDED Requirements

### Requirement: Show exposes schedule and dispatch failure count

`kanban_show` MUST include `Scheduled at: <scheduledAtIso>` when `scheduledAtIso` is set and MUST include `Dispatch failures: <n>` when `dispatchFailureCount` is set; both lines MUST be omitted when those keys are absent. Plugin tool count remains twelve. Service `APPLY_TYPES` length twenty-seven is asserted by `board-service`; the plugin MUST NOT register `releaseStaleDispatchClaim` as a tool.

#### Scenario: Show includes schedule line when set

- **WHEN** `kanban_show` runs for a card with `scheduledAtIso: '2099-01-01T00:00:00.000Z'`
- **THEN** content includes `Scheduled at: 2099-01-01T00:00:00.000Z`

#### Scenario: Heartbeat remains lease signal without board field mutation

- **WHEN** `kanban_heartbeat` succeeds
- **THEN** board fields stay deep-equal and a `card.heartbeat` event is appended
