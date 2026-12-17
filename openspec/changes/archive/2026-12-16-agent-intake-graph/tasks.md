## 1. Domain protocol and agent create

- [x] 1.1 Export `ORCHESTRATOR_PROTOCOL` and append the three worker lines to `SESSION_START_PROTOCOL` in `src/domain/board.ts` without putting the orchestrator text in `buildSessionStartPrompt`.
- [x] 1.2 Extend `createCard` with verbatim `description`, integer `priority`, `assigneeProjectId`, and `agentPlacement: true` rejection rules, keeping human ready-to-todo demotion when the flag is absent.
- [x] 1.3 Re-export any new domain symbols from `src/domain/index.ts`.

## 2. Partial edit

- [x] 2.1 Add `editCardFields` in `src/domain/board.ts` and the `editCardFields` branch in `applyBoardCommand` (`card.updated`, then `card.assigned` or `card.unassigned`).

## 3. Atomic graph

- [x] 3.1 Add `createCardGraph` in `src/domain/agentGraph.ts` with caller-supplied ids, agent column rules against the final parent set, parent ids set without `linkCardParent`, and `graphIdempotencyKeys`.
- [x] 3.2 Add the `createCardGraph` command and `card.created` events for each node.

## 4. Persistence

- [x] 4.1 Parse and serialize `graphIdempotencyKeys` in `src/store/boardRepository.ts`.
- [x] 4.2 Make `deleteCard` drop graph keys that mention the deleted card id.

## 5. Service

- [x] 5.1 Add `createCardGraph` and `editCardFields` to `APPLY_TYPES` and wire validation, id/`nowIso` injection, graph replay, and one write.
- [x] 5.2 Add `GET /v1/boards/:slug/cards`, in-memory `POST /v1/project-catalog` and `GET /v1/projects`, and priority plus project on card show JSON.
- [x] 5.3 Accept description, priority, and assignee on `createCard` wire, including string `priority` via `parsePriority`.

## 6. Plugin

- [x] 6.1 Register `kanban_list`, `kanban_projects`, `kanban_create_graph`, `kanban_edit`, `kanban_link`, and `kanban_unlink`. `kanban_list` description starts with `ORCHESTRATOR_PROTOCOL`. List and projects do not require `boardSlug`. `kanban_create` forwards the new fields and always sends `agentPlacement: true`.
- [x] 6.2 Extend `showContent` with priority and project lines.

## 7. Guest catalog

- [x] 7.1 POST the project snapshot from `src/ui/boardReady.ts` on `ready` and `error`, and skip `loading`.

## 8. Tests and bundle

- [x] 8.1 Update the plugin tool-id test and the five `APPLY_TYPES` length assertions from 39 to 41.
- [x] 8.2 Add tests for agent column gates, graph replay of three cards, catalog publish, edit, link, protocol text, and show fields.
- [x] 8.3 Run `bun test` and `bun run build` so `plugin/index.js` matches the source.
