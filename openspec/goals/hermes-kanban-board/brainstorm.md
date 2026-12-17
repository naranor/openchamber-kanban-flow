## Design Summary

Build an OpenChamber extension that reproduces the Hermes multi-agent Kanban as a rail panel plus a full-screen page. The board is the durable work queue. Humans drive it from the UI. Agents drive the same cards through an OpenCode plugin. A later host service dispatches `ready` cards into OpenChamber sessions.

The product is delivered as 27 ordered slices. Each slice adds one visible behavior and stays usable without the slices after it. The reference is the Hermes Kanban guide (https://hermes-agent.nousresearch.com/docs/user-guide/features/kanban). Hermes profile names map to an OpenChamber project plus a linked session. Hermes SQLite maps to `host.storage` until the dispatcher service exists. Hermes `kanban_*` tools map to the OpenCode plugin.

Statuses are `triage`, `todo`, `ready`, `running`, `blocked`, `review`, `done`, and `archived`. `archived` is hidden until the archive filter is on.

Queue:

1. Empty board with those columns.
2. Create a card from a column header. A card created on Triage starts in `triage`.
3. Edit title, markdown description, and priority.
4. Drag between columns. Moves into `done`, `archived`, or `blocked` ask for confirmation.
5. Comment thread on a card.
6. Assignee is a project and, once started, the linked OpenChamber session.
7. Filters: text search, assignee, show archived.
8. Parent and child links, `N/M` progress, and a gate: a child stays in `todo` until every parent is `done`.
9. Persist the board and an append-only event log in `host.storage`.
10. Start one `ready` card: OpenChamber session in a worktree, card moves to `running`, opening the card opens that session.
11. Agent tools: show, comment, complete, block, heartbeat.
12. Review handoff: worker requests review; reviewer requests changes back to the implementer.
13. Run history: one row per attempt, with outcome, time, and summary. Completion carries structured handoff metadata for child cards.
14. Typed blocks (`needs_input`, `dependency`, `capability`) and unblock. The same block reason twice routes the card to `triage`.
15. Multiple boards: switch, create, archive. The slug does not change after create.
16. Live board: `running` follows session state. Terminal events (`done`, `blocked`) set the rail badge.
17. Triage specify (rewrite one card) and decompose (fan out children) through `host.generate`. Manual by default.
18. Dispatcher service: claim `ready` by priority then age, cap concurrent runs, honor `scheduled_at`, retry failures, and park the card after the failure limit.
19. Multi-select: status, archive, reassign, delete. Delete asks for confirmation.
20. File attachments. The card stores the file name and path. The bytes live on disk, written by the dispatcher service, because one `host.storage` value is 64 KiB and the board total is 2 MiB.
21. Idempotency key: a second create with the same key returns the existing card.
22. Tenant tag and a tenant filter.
23. Per-card skills list and model override, applied on the next start.
24. Goal loop: the worker continues until the card body is met or the card blocks. Judge is `host.generate`.
25. Swarm template: one action creates a completed root, parallel workers, a verifier gated on the workers, and a synthesizer gated on the verifier.
26. PR completion contract: `done` is refused unless the declared pull request has its required checks green. The card and the failure reason stay.
27. Hotspot comments: a `hotspot: <path>` comment is visible on the card. Two or more hotspots for the same path offer a follow-up card for that file.

Out of this change: systemd cgroups, a SQLite file shared across machines, an unauthenticated REST API, Telegram/Discord/Slack subscriptions, and the unused Hermes columns `workflow_template_id` and `current_step_key`.

## Alternatives Considered

### Alternative A: Hermes port

- **Approach**: Copy the Hermes board, SQLite file, CLI, and gateway dispatcher into the extension.
- **Pros**: Feature parity is literal. The Hermes document maps line for line.
- **Cons**: The panel runs in a sandboxed iframe and cannot own a SQLite file or spawn processes. OpenChamber already has sessions, worktrees, and storage.
- **Why not chosen**: The host would be fighting the platform instead of using it.

### Alternative B: Human board only

- **Approach**: Columns, cards, drag, and comments. The user starts sessions by hand outside the board.
- **Pros**: Small first release. No plugin and no service.
- **Cons**: Cards are not a work queue. There is no handoff, review, or retry. It is not the Hermes board.
- **Why not chosen**: The user asked for the multi-agent board, including the features first listed as later work.

### Alternative C: OpenChamber-native board in 27 slices

- **Approach**: Domain rules in `src/domain`, persistence in `src/store` over `host.storage`, UI in the panel and page, agent mutations through an OpenCode plugin, and dispatch through a host service. Ship the 27 slices in order.
- **Pros**: Each slice is visible. The iframe never touches the disk or the process table. Agent and human writes go through one domain model.
- **Cons**: The full board is a long queue. Early slices have no workers.
- **Why it won**: It is the only option that matches the platform and still covers all 27 slices.

## Agreed Approach

Alternative C. The extension keeps one board model. The panel, the page, the plugin, and the dispatcher service all call that model. A slice may add a field or a transition. It does not add a second store or a second status set.

This change is the target. It does not grow a spec, a task list, or code. Each queue item becomes its own OpenSpec change and is implemented only after the previous slice is in the tree. Slice N is done only when its behavior works on the panel and the full-screen page with the slices before it. The detail of every slice is `queue.md`.

## Key Decisions

- `hermes-kanban-board` is the goal. It stops at brainstorm, proposal, design, and `queue.md`. Specs, tasks, plan, apply, verify, and finalize are not produced here.
- Implementation is 27 later changes, in queue order, named `kanban-01-board-columns` through `kanban-27-hotspot-comments`. A later change does not start until the previous slice is implemented. None of the 27 slices are dropped.
- Status set and archive-as-filter match Hermes.
- Assignee is an OpenChamber project. After start, the card also stores the session id.
- Board data lives in `host.storage` for slices 1–17. Slice 18's service reads and writes that same storage. It does not introduce a private database.
- Manual triage is the starting mode. Auto-decompose is a switch on the board, off until slice 17, and it only runs when the user turns it on.
- A child linked to an open parent is `todo`. Completing the last parent promotes it to `ready`. Linking a `ready` child under an open parent demotes it to `todo`.
- Completion of a card with open parents is refused. The error names those parents.
- Review is a status, not a block. Request-changes returns the card to the implementer and does not count as a block loop.
- The goal-loop judge is the user's Small Model via `host.generate`. A failed judge call does not mark the card done and does not block it.
- The PR contract reads check status. It does not push, merge, or write to GitHub.
- Capabilities are declared only in the slice that uses them: `sessions` and `prompt` at slice 10, the OpenCode plugin at slice 11, `model` at slice 17, `service` at slice 18. Slice 20 reuses that service for attachment bytes. It does not put file bytes in `host.storage`.

## Open Questions

None. The queue, the status set, the storage choice, and the Hermes features left out are decided.
