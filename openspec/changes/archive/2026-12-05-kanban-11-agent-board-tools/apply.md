# Apply Receipt — `kanban-11-agent-board-tools`

> Generated at the end of the apply phase to mark code-implementation
> complete and provide verify with the state it needs.

**Change**: `kanban-11-agent-board-tools`
**Iteration**: `1`
**Applied at**: `2026-12-05 09:30`
**Executor**: `openspec-sff`

---

## Workspace

- **Worktree**: `none (direct branch workflow)`
- **Branch**: `kanban-11-agent-board-tools` (specs commit `31922ed`)

---

## Commits

- **Baseline**: `31922ed` (`docs(kanban-11): add specs and plan for agent board tools and keepRunning service`)
- **Implementation**: `feat(kanban-11): host service sole writer and agent board tools` (`7.4`)
- **Count**: `2` on feature branch after Phase C commit

---

## Tasks

- **Completed**: checkboxes in `tasks.md` flipped to `- [x]` (`0.1`–`7.4`)
- **Remaining**: Phase D `8.x` on `master`

---

## Red → Green Evidence Log

| Task | Test Suite | Red Observation | Green Verification |
| --- | --- | --- | --- |
| `1.1` → `1.2` | `tests/agentBoardDomain.test.ts` | Missing `addAgentComment`/`completeCard`/`heartbeatCard`/`completionSummary` clear-preserve | Domain suite green + lint |
| `2.1` → `2.2` | `tests/agentBoardStore.test.ts`, `tests/commentStore.test.ts` | Missing `completionSummary` key order / authorKind coerce / agent events | Store + domain green + lint |
| `3.1` → `3.2` | `tests/service.test.ts` | Missing `src/service/main.ts` routes/auth/mutex/show/migrate | Service suite green; `service/main.js` built |
| `4.0` → `4.2` | guest command/panel suites + `tests/support/host.ts` | Living suites still asserted guest `saveBoard`/storage SoT/clocks | Guest suites restated onto `serviceRequest` migrate/apply/reload; `saveBoard(` count = 0 |
| `5.1` → `5.2` | `tests/plugin.test.ts` | Missing `src/plugin/index.ts` tools/discovery | Plugin suite green; `plugin/index.js` built |
| `6.1` → `6.2` | `tests/manifest.test.ts`, purity asserts | Manifest lacked service/plugin; purity still expected `saveBoard(` = 1 | Manifest contributes + purity 0; format/typecheck/lint/test green |
| `7.1` | `bun run check` | — | Exit `0` on feature branch |

---

## Deviations, Spec Notes & Design Decisions

1. Guest `boardReady` uses migrate response then re-`GET /v1/document` after migrate (design Decision 3).
2. Live service writes do not enforce `GUEST_STORAGE_VALUE_BYTES`; repository/courier tests keep the guard.
3. Plugin move gate (`done`/`blocked`/`archived`) is plugin-only; raw `/v1/apply` `moveCard` retains full human column rules.
4. Fake host harness mirrors service document into storage for `eventsOf` helpers without counting guest `storage.set`.

---

## Downstream Slice Guidance

- **12 / 13**: do not overload `completionSummary`; add their own review/run fields.
- **14**: owns block/unblock tools; plugin already rejects `blocked`/`archived` naming slice 14.
- **16**: must not re-own board reload on `kanban-flow.board-changed` (badges + session status only).
- **18**: derives claim TTL from last `card.heartbeat` (no lease fields here).
- **15 / 20**: keep `board-document.json` at data-dir root.

---

## Next step

Phase D on `master`: merge `--no-ff`, `openspec archive`, replace TBD Purpose, chore commit, `bun run check`.
