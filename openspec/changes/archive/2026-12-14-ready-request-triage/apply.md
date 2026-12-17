# Apply Receipt

**Change**: `ready-request-triage`
**Applied at**: `2026-12-14`
**Branch**: `ready-request-triage` (in-repo; no worktree)

## Summary

- Ready create/move/Start no longer require `triageSpecified`.
- Public placement exits from Triage are empty; Specify/Decompose use `leaveTriageToTodo`.
- Added `requestTriage` + `card.triage_requested` + `kanban_request_triage`.
- `bun run check` green after implementation.
