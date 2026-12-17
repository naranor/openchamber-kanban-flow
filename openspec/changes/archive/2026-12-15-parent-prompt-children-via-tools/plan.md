# Parent prompt children via tools — Implementation Plan

> **For agentic workers:** Use superpowers:subagent-driven-development
> or execute sequentially. Do not commit unless the owner asks.

**Goal:** Parent session-start prompts list direct children by id/title and require fetching each child's results via `kanban_show`, without embedding report bodies.

**Architecture:** Extend pure `buildSessionStartPrompt(board, card, boardSlug)` to emit a Children index + fixed Child results directive when `childCardsOf` is non-empty. Pass `boardSlug` from every start call site. Add a lightweight `children` array on `GET /v1/cards/:id` and print it from `kanban_show`. Child card show continues to expose `workReport` / comments for on-demand fetch.

**Tech Stack:** TypeScript strict, Bun tests, domain in `src/domain/board.ts`, service show in `src/service/app.ts`, plugin format in `src/plugin/index.ts`.

**Specs:** `openspec/changes/parent-prompt-children-via-tools/specs/{run-history,board-service,agent-board-tools}/spec.md`

---

## Task 1: Domain prompt + call sites

**Files:**
- Modify: `src/domain/board.ts` (`buildSessionStartPrompt`, `buildSessionStartPromptWithPin`)
- Modify: `src/domain/index.ts` if signatures are re-exported with types
- Modify: `src/ui/boardReady.ts`, `src/service/dispatcher.ts`, `src/service/app.ts` (pass `boardSlug`)
- Test: `tests/sessionStartDomain.test.ts` (+ any callers that assert the two-arg form)

- [ ] **Step 1:** Write failing tests covering: two children → `Children: "Alpha" (c1), "Beta" (c2)` using the same ref format as `Parents:`; exact `Child results:` block with `boardSlug "ops"` and `kanban_show`; child `workReport` strings absent; no children → no Children/Child results; one todo + one done child → both listed.
- [ ] **Step 2:** Run `bun test tests/sessionStartDomain.test.ts` — expect RED.
- [ ] **Step 3:** Implement signature `(board, card, boardSlug)`, emit sections per delta; reuse `formatCardRef` for children list consistency with parents.
- [ ] **Step 4:** Update `WithPin` to forward `boardSlug`; update boardReady / dispatcher / app session-start call sites with the active slug.
- [ ] **Step 5:** Fix compile/test fallout from the signature change; run `bun test tests/sessionStartDomain.test.ts` — expect GREEN.

## Task 2: Show JSON children

**Files:**
- Modify: `src/service/app.ts` (`GET /v1/cards/:id`)
- Test: existing service/show tests (e.g. `tests/service.test.ts` or dedicated show test file)

- [ ] **Step 1:** Failing tests: parent with two children → `children: [{id,title,columnId},…]` in `childCardsOf` order, no report keys; leaf → no `children` key; child GET still returns `workReport` when set.
- [ ] **Step 2:** Implement mapping via `childCardsOf(entry.board, card.id)`.
- [ ] **Step 3:** GREEN for those tests.

## Task 3: kanban_show Children section

**Files:**
- Modify: `src/plugin/index.ts` (show text formatter)
- Test: `tests/plugin.test.ts`

- [ ] **Step 1:** Failing tests for Children section lines `"title" (id) [columnId]` and absence of child report text in that section; child show still has `Work report:`.
- [ ] **Step 2:** Format from show JSON `children` when non-empty.
- [ ] **Step 3:** GREEN; rebuild `plugin/index.js` via `bun run build` if required by repo practice.

## Task 4: Check gate

- [ ] **Step 1:** `bun run check`
- [ ] **Step 2:** Grep for stale two-arg `buildSessionStartPrompt` / `WithPin` call sites; fix any leftovers.
- [ ] **Step 3:** Mark `tasks.md` checkboxes done when each group lands.

---

## Done when

- Parent start prompt indexes children and directs tool fetch without embedding reports.
- Show API + `kanban_show` expose the same lightweight index.
- `bun run check` passes.
