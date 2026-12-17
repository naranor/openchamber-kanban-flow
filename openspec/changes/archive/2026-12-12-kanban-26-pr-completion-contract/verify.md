## Purpose

Slice 26 adds an optional pull-request completion contract on cards (`prCompletionContract` / sticky `prBoundUrl`). The host service owns a required `PrCompletionChecksPort` gate before existing-card transitions into `done`: green binds once, rejected/inaccessible journals `card.pr_completion_rejected` and returns HTTP 400 without moving. Production wires an unavailable adapter (always inaccessible). Guests edit the contract via `updateCard`; plugin show/complete surface fields and errors. Swarm create-as-done and empty-contract cards stay ungated. Fields from slices 22–25 are preserved.

Covered capabilities: `pr-completion-contract`, `board-service`, `board-persistence`, `card-editing`, `card-move`, `agent-board-tools`, `bulk-card-actions`, `live-board`, `multi-board`, `goal-loop`, `swarm-template`, `run-history`.

## Verification

- [x] Domain fields, update shape, `recordPrCompletionRejected` BoardCommandResult
- [x] Store round-trip for PR fields and rejection events
- [x] Service port required; APPLY_TYPES 35 omits reject command; gate + bind + 400 carve-out
- [x] Guest detail testid / bound URL / timeline / zero `saveBoard(`
- [x] Plugin show lines and complete inaccessible reason; create omits PR keys
- [x] `bun test` green
- [x] `bun run format` / `typecheck` / `lint` / `check` green

## Notes

Implementation ran on branch `kanban-26-pr-completion-contract` without a git worktree (SFF). Downstream: hotspot comments (27); real PR-checks adapter later when the host exposes one.
