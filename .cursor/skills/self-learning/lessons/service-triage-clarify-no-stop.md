# Triage clarify must not stop the agent session

- **Слой:** `service`
- **Триггер / Контекст:** Triage agent calls `kanban_clarify` then dies with «Tool execution interrupted» / cannot reach `kanban_decompose`; or `specifyTriageCard` leaves triage before decompose

## Как не надо делать

After a successful `specifyTriageCard` / `kanban_clarify`, call `sessions.stop` on the card’s `assigneeSessionId` and/or expand specify with `leaveTriageToTodo`. That kills the same OpenCode turn that still needs `kanban_decompose`, and moves the card out of `triage` so decompose rejects with `Card is not in triage`.

## Как надо делать

- `specifyTriageCard`: only `updateCard` + `recordTriageSpecified`; stay in `triage`; keep `assigneeSessionId`; do **not** `sessions.stop`.
- `decomposeTriageCard` kind `decompose`: leave triage, clear agent fields, then best-effort `sessions.stop`.
- Guest Specify UI: after specify, apply wire `leaveTriageToTodo` so humans still land in todo without children.
- Agent crash / `turn-finished` / `turn-failed` without successful decompose is an **accident**: card stays in `triage` with `triageAgentError` (or blocks at the failure limit). Never treat that as a successful leave to `todo`.

## Почему

Clarify and decompose are two tools in one agent turn. Stopping the assignee session mid-turn surfaces as tool interrupt even when nobody aborted. Leaving triage on clarify makes the second tool impossible and parks a failed turn in `todo` as if triage succeeded.

## Чем проверено

`bun test tests/triageDecomposeJoin.test.ts tests/service.test.ts` and `bun run check` (clarify→decompose keeps session through specify, stops only after decompose).
