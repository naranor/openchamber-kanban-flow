## Purpose

Slice 25 adds an atomic swarm template: one guest form and one `applySwarmTemplate` composite apply create a done root (shared note), ready workers under the root, a todo verifier gated on workers, and a todo assembler gated on the verifier. Project names resolve on the guest; missing projects create zero cards. Journal event `card.swarm_template_applied` records the fan-out; afterward ordinary dependency and dispatcher rules apply with no swarm mode.

Covered capabilities: `swarm-template`, `board-service`, `board-persistence`, `board-dispatcher`, `card-creation`, `card-editing`, `card-assignee`, `card-dependencies`, `multi-board`, `live-board`, `triage-orchestration`, `goal-loop`.

## Verification

- [x] Domain `recordSwarmTemplateApplied` + deleteCard prune
- [x] Store round-trip for `card.swarm_template_applied`
- [x] Service expand order, APPLY_TYPES 35, rejects, wake
- [x] Guest form testid / label / BOARD_COLUMNS
- [x] `bun test` green
- [x] `bun run format` / `typecheck` / `lint` / `check` green

## Notes

Implementation ran on branch `kanban-25-swarm-template` without a git worktree (SFF). Downstream: recommend optional user-approved max-N for swarm workers (not installed). Slices 26–27 unchanged.
