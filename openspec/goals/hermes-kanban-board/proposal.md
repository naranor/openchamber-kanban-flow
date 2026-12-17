## Why

This change is the target, not the build. OpenChamber can start agent sessions, but a handoff, a review, a retry, or a human block dies with the chat. The goal is a Hermes-style Kanban of 27 slices. Each slice is a later OpenSpec change, implemented in order. This change adds no spec and no code.

## What Changes

**Board**
- From: a rail panel and a full-screen page that only show a placeholder.
- To: one multi-agent Kanban with statuses `triage`, `todo`, `ready`, `running`, `blocked`, `review`, `done`, and `archived`.
- Reason: the user asked for the Hermes board, including the slices first set aside.
- Impact: non-breaking. The extension manifest gains capabilities only in the slice that uses them.

The behavior is the brainstorm queue, slices 1 through 27, described in `queue.md`. Humans use the panel and the page. From slice 11 a service is the only writer and agents use an OpenCode plugin. Slice 18 adds dispatcher behavior. Slice 20 stores attachment bytes in the service data directory. Slices 1–10 keep card JSON in `host.storage`.

No spec is written in this change. The next change to open is `kanban-01-board-columns`.

Left out: systemd cgroups, a SQLite file shared across machines, an unauthenticated REST API, chat-platform subscriptions, and the unused Hermes fields `workflow_template_id` and `current_step_key`.

## Capabilities

### New Capabilities

None. This change is the goal. Do not add `specs/` here.

### Modified Capabilities

None.

## Later changes

One OpenSpec change per slice, in this order. The slice text is `queue.md`.

1. `kanban-01-board-columns`
2. `kanban-02-card-creation`
3. `kanban-03-card-editing`
4. `kanban-04-card-drag`
5. `kanban-05-card-comments`
6. `kanban-06-card-assignee`
7. `kanban-07-board-filters`
8. `kanban-08-card-dependencies`
9. `kanban-09-board-persistence`
10. `kanban-10-card-session-start`
11. `kanban-11-agent-board-tools`
12. `kanban-12-review-handoff`
13. `kanban-13-run-history`
14. `kanban-14-block-unblock`
15. `kanban-15-multi-board`
16. `kanban-16-live-board`
17. `kanban-17-triage-orchestration`
18. `kanban-18-board-dispatcher`
19. `kanban-19-bulk-card-actions`
20. `kanban-20-card-attachments`
21. `kanban-21-idempotent-create`
22. `kanban-22-tenant-filter`
23. `kanban-23-card-runtime-pin`
24. `kanban-24-goal-loop`
25. `kanban-25-swarm-template`
26. `kanban-26-pr-completion-contract`
27. `kanban-27-hotspot-comments`

## Impact

This change does not modify product code. The later slice changes do:

- `src/domain`, `src/store`, `src/ui`, `src/panel.ts`, and `src/page.ts` grow with each slice.
- Slice 11 adds `src/plugin`, `plugin/index.js`, `src/service`, and `service/main.js`. Slice 18 adds dispatcher behavior inside that service.
- `package.json` `openchamber.contributes` gains `sessions` and `prompt` at slice 10, `opencodePlugin` and `service` at slice 11, and `model` at slice 17.
- `panel/main.js` and `panel/page.js` are rebuilt and kept in the repo.
- Tests cover domain rules and the manifest for each slice.
