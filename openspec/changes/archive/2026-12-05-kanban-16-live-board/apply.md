# Apply log — kanban-16-live-board

- Branch: `kanban-16-live-board`
- Worktree: none (SFF on branch)
- Baseline: `bun test` exit 0 on planning commit before seq edits (591 pass)

## Red → green

| Task | Red | Green |
|------|-----|-------|
| 1. Event `seq` | Existing fixtures lacked `seq` (typecheck/store failures) | Domain `stampEventSeqs` + store require contiguous seq; service `openCatalog` upgrade; guest rejects missing seq |
| 2. Sessions helper + surface deps | Style bans forbade `listSessions` everywhere; `createBoardReady` optional unused arg | `subscribeHostSessions`; `BoardReadyDeps.surface`; style allowlist `sessions.ts` only |
| 3. Unread badge | No `setBadge` / cursors | Panel clear-once + multi-document unread math; page never badge |
| 4. Live session UI | Static session id only | Registry from selected-board `running` cards; tile + detail projections; no board mutation on session end |
| 5. Live refresh hooks | N/A ownership | Post-reload: paint → session resync → panel clear (once) → badge recompute; reload path unchanged |

## Downstream notes

- Slice 17: triage LLM
- Slice 18: dispatcher
- Slice 19: prune MUST renumber `seq` to `1..n`
- Do not re-own `kanban-flow.board-changed` document reload
