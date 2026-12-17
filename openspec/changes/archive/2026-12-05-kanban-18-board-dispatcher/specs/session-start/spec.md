## ADDED Requirements

### Requirement: Dispatcher reuses domain start helpers and clears failure count

Manual and dispatcher starts MUST both use `validateCardReadyToStart` (including `openParentsOf.length === 0`) and `buildSessionStartPrompt`. Successful `startCardSession` MUST omit `dispatchFailureCount`. Guest Start continues to use `src/host/sessions.ts`; service dispatcher uses `src/service/**` `sessions.start` after the same guest `GUEST_ATTACH_*` preflight bounds. SDK service start has no `worktree` flag; shared outcome is domain apply parity, not HostClient wire identity.

#### Scenario: Manual start clears dispatchFailureCount

- **WHEN** a ready card with `dispatchFailureCount: 1` is started successfully via guest Start
- **THEN** the persisted card omits `dispatchFailureCount`
