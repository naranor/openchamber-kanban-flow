## Design Summary

The board can store an optional default project. Agent create into `ready` uses the agent's project, otherwise that default, otherwise the existing rejection. Before a claim, a ready card that still has no project receives the default when it is set. `maxConcurrentRunning` stays unset until a person sets it. A domain idle report names why nothing starts (unset cap, missing project, open parent, future schedule) and the board UI plus `kanban_diagnostics` show that report.

## Alternatives Considered

### Alternative A: Claim-only default
- **Approach**: Keep W1's create rejection when the agent omits `assigneeProjectId`. Stamp `defaultProjectId` only inside `prepareNextClaim`.
- **Pros**: Smaller change to `createCard` / `createCardGraph`. Acceptance "card without project starts" still holds.
- **Cons**: D5=C says the create path itself resolves the default. The agent would still see `Project is required to create a ready card` after the person set a default.
- **Why not chosen**: Contradicts the locked resolution order.

### Alternative B: Default the concurrency cap
- **Approach**: `createEmptyBoard` sets `maxConcurrentRunning` to a small integer so the dispatcher always runs.
- **Pros**: Ready cards start without a settings visit.
- **Cons**: The owner forbade a cap default. An empty cap is the off switch, and G13 wants that reason to be visible.
- **Why not chosen**: Explicit non-goal. No numeric default is introduced.

### Alternative C: Board default project plus idle reasons
- **Approach**: Optional `BoardState.defaultProjectId` (omit when unset). Resolve it on agent ready-create and again before claim. Export `explainDispatchIdle`. Show it on the board and through `kanban_diagnostics`. Leave `APPLY_TYPES` at 41.
- **Pros**: Matches D5=C, G7, G13, and the G27 base. Reuses `setBoardDispatcherSettings`, `setCardAssignee`, and the existing claim loop.
- **Cons**: The orchestrator protocol sentence that says this version has no board default must change. At-capacity is still not explained.
- **Why not chosen**: This is the chosen approach.

## Agreed Approach

Alternative C. Decision D5=C from `openspec/goals/agent-board-autonomy/queue.md` is locked: agent project, else board default, else reject create into `ready`. Empty default means off. Empty `maxConcurrentRunning` means the dispatcher starts nothing and the agent tool says the dispatcher is off because that setting is unset.

## Key Decisions

- `defaultProjectId` is an optional board string, not a filter and not a catalog field. `null` on `setBoardDispatcherSettings` omits it. A blank string is invalid on the wire and in the domain.
- Agent-specified non-blank `assigneeProjectId` wins over the default for `createCard` (`agentPlacement`) and `createCardGraph`. Non-ready columns do not receive the default.
- `prepareNextClaim` calls `setCardAssignee` with the default only for a claim candidate that has no project, then runs the existing preflight. No default leaves the existing `Project is required to start` failure path.
- Idle reasons are exactly four codes: `dispatcher_off`, `missing_project`, `open_parent`, `future_schedule`. A ready card whose project will be filled by the default is not `missing_project`. Cap-full is deferred.
- `kanban_diagnostics` is a GET tool. It does not add an apply type.
- UI: text field `Default project` inside the existing dispatcher settings section, and `section.board-dispatch-idle` on the board when the report is non-empty.

## Open Questions

- None for this change. Explaining a full cap, repeated start failures, and children waiting on a parent beyond the open-parent line stays in the later G27 expansion.
