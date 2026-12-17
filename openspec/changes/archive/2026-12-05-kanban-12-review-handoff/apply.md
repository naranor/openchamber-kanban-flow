# Apply Receipt — `kanban-12-review-handoff`

**Branch**: `kanban-12-review-handoff`
**Worktree**: none; implementation ran directly on the feature branch.

## Red → green log

- Domain red: review commands and exports were absent; added domain tests and implemented request/return transitions.
- Store/event red: review fields and event kinds were absent; added storage/event coverage and canonical serialization.
- Service red: apply allowlist was 14 and review wires were absent; added the two exact wires, fields, mutex path, and show fields.
- Guest red: review controls and running-to-review interception were absent; added both-surface prompts, handlers, and styling.
- Plugin red: tool discovery exposed 6 tools; added the two review tools, local blank validation, move gate, and formatted show fields.
- Green: `bun test`, `bun run typecheck`, `bun run lint`, `bun run format`, and `bun run build` passed.

## Downstream notes

- Slice 13 owns run history and structured handoff fields.
- Slice 14 owns block/unblock and `blockRetryCount`; return-for-changes never creates or increments it.
- `completionSummary` remains reserved for completion and is not overloaded.
