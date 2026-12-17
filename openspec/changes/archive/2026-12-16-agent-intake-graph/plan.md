# Agent intake graph Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An agent can list boards and projects, create an idempotent card graph with description, priority, and project, and edit or link cards, with an orchestrator protocol the model can read.

**Architecture:** Domain commands stay pure and id-free. The service injects ids and time, replays graph keys before `newId`, and holds the project catalog in memory. The plugin is a self-contained HTTP client. Guest surfaces publish host projects; they do not become a board default.

**Tech Stack:** TypeScript strict, Bun test, OpenChamber service HTTP, existing `applyBoardCommand` and `boardRepository`.

## Global Constraints

- No hard-coded default board slug and no board default project.
- No `listProjects` or `listWorktrees` identifier under `src/`.
- No new numeric limit, timeout, or retry loop.
- Human `createCard` without `agentPlacement: true` still demotes open-parent `ready` to `todo`.
- `kanban_link` still uses `linkCardParent` demotion. `createCardGraph` does not call it.
- Plugin bundle must not import packages or `../` modules. Copy `ORCHESTRATOR_PROTOCOL` into `src/plugin/index.ts` and lock it with a test.
- Do not create a git worktree. Do not commit per task. One implementation commit lands after task 8, together with `apply.md`.
- Specs: `openspec/changes/agent-intake-graph/specs/`. Design: `design.md`.

---

### Task 1: Protocol and agent create fields

**Files:**
- Modify: `src/domain/board.ts` (`SESSION_START_PROTOCOL`, `CreateCardInput`, `createCard`)
- Modify: `src/domain/index.ts`
- Test: `tests/agentIntakeGraph.test.ts`

**Interfaces:**
- Produces: `ORCHESTRATOR_PROTOCOL: string`; `createCard` accepts `description?`, `priority?: number | null`, `assigneeProjectId?: string | null`, `agentPlacement?: true`.

- [ ] **Step 1: Write the failing protocol and gate tests**

```ts
import { createCard, createEmptyBoard, ORCHESTRATOR_PROTOCOL, buildSessionStartPrompt } from '../src/domain/index.ts';

test('worker prompt has three intake lines and not the orchestrator header', () => {
  const board = createEmptyBoard();
  const withCard = createCard(board, { id: 'c', title: 'T', columnId: 'todo', nowIso: 'n' });
  const card = withCard.tasks[0];
  if (card === undefined) throw new Error('missing');
  const prompt = buildSessionStartPrompt(withCard, card, 'alpha');
  expect(prompt).toContain('Before other board actions, call kanban_show for this card.');
  expect(prompt).toContain('Do not call a terminal tool while the work described on this card is unfinished.');
  expect(prompt).toContain('Follow-up work is a new card via kanban_create or kanban_create_graph.');
  expect(prompt).not.toContain('Orchestrator protocol:');
  expect(ORCHESTRATOR_PROTOCOL.startsWith('Orchestrator protocol:\n')).toBe(true);
});
```

- [ ] **Step 2: Run `bun test tests/agentIntakeGraph.test.ts` and confirm the export is missing**

- [ ] **Step 3: Add the constant and the three lines after the heartbeat sentence in `SESSION_START_PROTOCOL`**

- [ ] **Step 4: Write failing create tests for verbatim description, priority `2`, project `p1`, agent ready without project, agent ready with an open parent, human demotion, and running/done/review messages**

- [ ] **Step 5: Implement the fields in `createCard` in the check order in `specs/card-creation/spec.md`**

- [ ] **Step 6: Re-export `ORCHESTRATOR_PROTOCOL` from `src/domain/index.ts` if it is not already exported via `export *`**

- [ ] **Step 7: Run `bun test tests/agentIntakeGraph.test.ts` and confirm pass**

### Task 2: editCardFields

**Files:**
- Modify: `src/domain/board.ts`
- Modify: `src/domain/events.ts` (`BoardCommand`, `applyBoardCommand`)
- Test: `tests/agentIntakeGraph.test.ts`

**Interfaces:**
- Produces: `editCardFields(board, input)`; command `{ type: 'editCardFields', input }`.

- [ ] **Step 1: Write failing tests for description patch, null priority, empty edit, and open-run clear**

- [ ] **Step 2: Run the test file and confirm fail**

- [ ] **Step 3: Implement `editCardFields` by copying the assignee rules from `setCardAssignee` and `clearCardAssignee` and the priority rules from `parsePriority`’s integer check for numbers**

- [ ] **Step 4: In `applyBoardCommand`, emit `card.updated` when a content key is present, then `card.assigned` or `card.unassigned` when the project id changes**

- [ ] **Step 5: Run the test file and confirm pass**

### Task 3: createCardGraph

**Files:**
- Create: `src/domain/agentGraph.ts`
- Modify: `src/domain/index.ts`
- Modify: `src/domain/events.ts`
- Modify: `src/domain/board.ts` (`BoardState.graphIdempotencyKeys`)
- Test: `tests/agentIntakeGraph.test.ts`

**Interfaces:**
- Produces: `createCardGraph(board, { nodes, ids, nowIso, idempotencyKey? })`.
- Consumes: `createCard` with `agentPlacement: true` for each node, then a parent-id write that does not call `linkCardParent`.

- [ ] **Step 1: Write the three-node acceptance test and the ready-child rejection test from `specs/agent-card-graph/spec.md`**

- [ ] **Step 2: Run the test file and confirm fail**

- [ ] **Step 3: Implement validation, create-without-parents, then set `parentIds` on the returned cards. Record `graphIdempotencyKeys` on a null-prototype object**

- [ ] **Step 4: Add command case that calls `createCardGraph` and emits one `card.created` per node in input order using the final column**

- [ ] **Step 5: Run the test file and confirm pass**

### Task 4: Persistence and delete cleanup

**Files:**
- Modify: `src/store/boardRepository.ts`
- Modify: the `deleteCard` implementation (domain)
- Test: `tests/agentIntakeGraph.test.ts`

- [ ] **Step 1: Write a round-trip test and a delete test using the living parse/serialize helpers**

- [ ] **Step 2: Run it and confirm fail**

- [ ] **Step 3: Mirror the `idempotencyKeys` parse/serialize block for `graphIdempotencyKeys` with the rejection rules in `specs/board-persistence/spec.md`**

- [ ] **Step 4: When `deleteCard` removes id `c1`, drop every graph key that lists `c1`, and omit the map when empty**

- [ ] **Step 5: Run the test file and confirm pass**

### Task 5: Service routes and apply

**Files:**
- Modify: `src/service/app.ts`
- Test: `tests/agentIntakeGraph.test.ts` using the same in-memory app helper pattern as `tests/service.test.ts`

**Interfaces:**
- Consumes: `createCardGraph`, `editCardFields`, `parsePriority`.
- Produces: apply types, `GET /v1/boards/:slug/cards`, `POST /v1/project-catalog`, `GET /v1/projects`, show JSON fields.

- [ ] **Step 1: Write service tests: graph replay does not call `newId`; catalog 503 then 200; card list includes a running card; show JSON has priority and project; string priority `" 4 "` stores `4`**

- [ ] **Step 2: Run those tests and confirm fail**

- [ ] **Step 3: Add the two apply types (length 41). Graph hit returns `graphCards` with no write and no emit. Miss assigns `options.newId()` per node once**

- [ ] **Step 4: Add the routes. Catalog state is a `let` inside `createServiceApp`, not on the board**

- [ ] **Step 5: Run the test file and confirm pass**

### Task 6: Plugin tools

**Files:**
- Modify: `src/plugin/index.ts`
- Test: `tests/plugin.test.ts`, `tests/agentIntakeGraph.test.ts`

- [ ] **Step 1: Update `tests/plugin.test.ts` expected ids to the twenty-two names in `specs/agent-board-tools/spec.md` (this fails until the tools exist)**

- [ ] **Step 2: Add a plugin test that `kanban_list` description starts with `ORCHESTRATOR_PROTOCOL`, that omitted slug hits `/v1/boards`, and that `kanban_create` body includes `agentPlacement: true` plus description**

- [ ] **Step 3: Implement the six tools. Do not route `kanban_list` or `kanban_projects` through `tool()` that forces `boardSlug`. Duplicate the protocol string; do not import the domain from the plugin**

- [ ] **Step 4: Add `Priority:` and `Project:` to `showContent` when the JSON has those keys**

- [ ] **Step 5: Run `bun test tests/plugin.test.ts tests/agentIntakeGraph.test.ts`**

### Task 7: Guest publish

**Files:**
- Modify: `src/ui/boardReady.ts`
- Test: a focused test if `boardReady` is unit-tested; otherwise a source-level test that `loading` does not call the catalog path and `ready` posts `/v1/project-catalog`

- [ ] **Step 1: Find the existing service POST helper in `boardReady.ts` and the `setProjects` / subscribe callback**

- [ ] **Step 2: POST `{ projects }` on `ready` and `{ unavailable: true, message }` on `error`. Do not POST on `loading`. Do not retry**

- [ ] **Step 3: Run the related UI or source test**

### Task 8: Length assertions, full test, bundle

**Files:**
- Modify: `tests/service.test.ts`, `tests/hotspotCommentsService.test.ts`, `tests/goalLoopService.test.ts`, `tests/swarmTemplateService.test.ts`, `tests/prCompletionContractService.test.ts` (`toHaveLength(39)` → `41`)
- Modify: `plugin/index.js` via build

- [ ] **Step 1: Update the five length assertions and any prose that says thirty-nine in those tests**

- [ ] **Step 2: Run `bun test`**

- [ ] **Step 3: Run `bun run build` and confirm `plugin/index.js` contains `kanban_create_graph` and `ORCHESTRATOR_PROTOCOL`’s first line**

- [ ] **Step 4: Do not commit here. The pipeline commit includes code, tests, `plugin/index.js`, `tasks.md` checkboxes, and `apply.md`**
