## 1. Domain

- [x] 1.1 Add `deleteCards` domain command: descendants-before-ancestors among selected ids, atomic missing-id, journal prune, same cascade as single delete; no host calls
- [x] 1.2 Wire through `BoardCommand` / `applyBoardCommand` (priorEvents required, like `deleteCard`)
- [x] 1.3 Tests: order child→parent, atomic miss, cascade, open attempt abandoned

## 2. Service host stop

- [x] 2.1 Extend `ServiceSessionControl` with `stop`; wire `host.sessions.stop` in `main.ts`
- [x] 2.2 After successful `deleteCard` / `deleteCards` persist, best-effort stop distinct pre-mutate session ids; log failures without session content
- [x] 2.3 On dispatcher `raceSkipped` after start, best-effort `sessions.stop(started.sessionId)`
- [x] 2.4 `wakeModeAfterApply('deleteCards', …)` same predicate as `deleteCard`
- [x] 2.5 Tests: stop on single/batch delete; stop failure still 200; race-skip calls stop; one wake for batch

## 3. Apply wire and bulk UI

- [x] 3.1 Add `deleteCards` to `APPLY_TYPES` (37); guest wire validation; one write/emit/GC/stop
- [x] 3.2 Bulk delete confirm → one `deleteCards` apply with frozen ids
- [x] 3.3 Agent allowlist / triage command count updated for `deleteCards`
- [x] 3.4 `bun run format`, `bun run check`; rebuild bundles
