## 1. Domain session-start prompt

- [x] 1.1 Add failing tests for `buildSessionStartPrompt` / `WithPin`: children index, exact Child results directive with boardSlug, no embedded child reports, omit when no children, both open and done children listed
- [x] 1.2 Extend `buildSessionStartPrompt(board, card, boardSlug)` and `WithPin` per `run-history` delta; update barrel if signatures change
- [x] 1.3 Update all call sites (guest start, dispatcher, service session start) to pass active `boardSlug`

## 2. Show API and agent tools

- [x] 2.1 Add failing service tests: `GET /v1/cards/:id` returns lightweight `children` or omits key
- [x] 2.2 Implement `children` on show JSON from `childCardsOf`
- [x] 2.3 Add failing plugin/show tests for Children section without report bodies; child show still prints Work report
- [x] 2.4 Format `kanban_show` Children index per `agent-board-tools` delta

## 3. Quality gate

- [x] 3.1 `bun run check` green; rebuild bundles if plugin/panel sources changed
- [x] 3.2 Sweep any living docs/tests that hard-code the old two-arg prompt signature
