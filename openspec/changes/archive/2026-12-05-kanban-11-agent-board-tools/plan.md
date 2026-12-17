# Agent Board Tools Implementation Plan

> **For agentic workers:** Use tasks.md checkboxes as the source of truth; this plan expands each into TDD micro-steps. No worktree. No push/PR.

**Goal:** Make a keep-running host service the sole writer of one data-dir board+events document, migrate both guest storage keys via atomic guest-courier migrate, and expose six OpenCode plugin tools (create/show/comment/move/complete/heartbeat) while open guests reload on `kanban-flow.board-changed`.

**Architecture:** Pure domain gains `CommentAuthorKind` `'agent'`, `addAgentComment`, `completeCard`, `heartbeatCard`, and `completionSummary` clear/preserve on `moveCard`. Shared store serializers feed both migrate reads and the service’s single write helper for `board-document.json`. Guest `boardReady` drops all `saveBoard(` and talks only via `host.serviceRequest` after migrate. Plugin discovers the service through `OPENCHAMBER_SERVICE_DATA_DIR`/`listen.json` with Bearer auth.

**Tech Stack:** TypeScript strict, Bun, `bun:test`, `@openchamber/sdk@2.8.2` (`createServiceHost`, `serviceRequest`, `onServiceEvent`, `OPENCHAMBER_SERVICE_*`), Biome, OpenCode plugin folder (`plugin/`).

## Global Constraints

- Capabilities stay `['sessions','prompt']`; add `contributes.service` (`entry: service/main.js`, `runtime: host`, `keepRunning: true`) and `opencodePlugin: 'plugin'`.
- Filenames: `board-document.json`, `listen.json` under `OPENCHAMBER_SERVICE_DATA_DIR`.
- Wire types (14): `createCard|updateCard|moveCard|addComment|addAgentComment|setUserLabel|setCardAssignee|clearCardAssignee|startCardSession|linkCardParent|unlinkCardParent|setBoardFilters|completeCard|heartbeatCard`. Wire omits `nowIso` always; create omits `id` (service injects); `startCardSession` includes `id`/`projectId`/`sessionId`. Apply 200 body `{ board, events }`. Emit `kanban-flow.board-changed` `{ at: nowIso }`.
- Document created **only** by migrate exclusive create; apply on missing doc → exact 404 text.
- Plugin move gate only (not raw apply): `done` names `kanban_complete`; `blocked|archived` → slice 14.
- `boardReady.ts`: **zero** `saveBoard(`. Service: one write helper + mutex. Purity/`focus(` contracts unchanged.
- Dirty ignore: `queue.md`, `dev/`, `.agents/`, `.cursor/`, archive yaml. Stage explicit pathspecs only.
- One Shell = one command; `required_permissions: ["all"]`; `block_until_ms >= 90000`.

---

## Group 0: Pre-flight

### Task 0.1
- [ ] Confirm branch `kanban-11-agent-board-tools`, committed planning artifacts, no unexpected dirty under `src/`/`tests/`/`panel/`, `bun test` green. Tick `0.1`.

---

## Group 1: Domain

### Task 1.1 (red)
- [ ] Extend/create domain tests covering every assert listed in `tasks.md` §1.1. Run targeted domain tests; observe red; record.

### Task 1.2 (green)
- [ ] Implement `CommentAuthorKind`, `addAgentComment`, `completeCard`, `heartbeatCard`, `completionSummary` on `TaskCard`, `moveCard` clear/preserve, event kinds, `applyBoardCommand` branches, barrel exports.
- [ ] Domain tests + `bun run lint` green. Tick `1.1`–`1.2`.

---

## Group 2: Store

### Task 2.1 (red)
- [ ] Extend store tests per `tasks.md` §2.1; observe red; record.

### Task 2.2 (green)
- [ ] Update parse/serialize for `completionSummary`, authorKind coerce, new events; extract shared pure helpers for service reuse; green + lint. Tick `2.1`–`2.2`.

---

## Group 3: Service

### Task 3.1 (red)
- [ ] Author service tests per `tasks.md` §3.1 (auth, migrate matrix, apply allowlist, show, mutex, write helper). Observe red; record.

### Task 3.2 (green)
- [ ] Implement `src/service/main.ts` HTTP server: health, document, cards/:id, migrate, apply; `listen.json`; `createServiceHost().emit`; mutex; single write.
- [ ] Ensure `scripts/build.ts` builds `service/main.js`. Service tests + lint green. Tick `3.1`–`3.2`.

---

## Group 4: Guest

### Task 4.0
- [ ] Extend `tests/support/host.ts` (and panel helpers) for service APIs only. Defer purity flip + contributes asserts to 4.2/6.1. Keep lint green.

### Task 4.1 (red)
- [ ] Restate living guest/command scenarios onto service SoT per `tasks.md` §4.1 (migrate `events: []`, Retry, session Phase1/3, orphan wrap, live reload, cardEvents labels). Observe red; record.

### Task 4.2 (green)
- [ ] Implement service client + rewrite `applyAndSave`/`ready`/session paths; remove unused deps; update `cardEvents.ts`. Guest suites + lint green. Tick `4.0`–`4.2`.

---

## Group 5: Plugin

### Task 5.1 (red)
- [ ] Plugin tests per `tasks.md` §5.1 matrix. Observe red; record.

### Task 5.2 (green)
- [ ] Implement self-contained plugin + `plugin/package.json`; build `plugin/index.js`. Plugin tests green. Tick `5.1`–`5.2`.

---

## Group 6: Manifest & full quality

### Task 6.1
- [ ] Update `package.json` contributes; rebuild all artifacts; update named purity/allowed-controls/manifest tests.

### Task 6.2
- [ ] `bun test`, `bun run format`, `bun run typecheck`, `bun run lint` all exit 0. Tick `6.1`–`6.2`.

---

## Group 7: Apply / verify / commit

### Task 7.1–7.4
- [ ] `bun run check` green.
- [ ] Write `apply.md` with red→green log and downstream notes (12/13/14/16/18/15/20) from `tasks.md` §7.2.
- [ ] Write `verify.md` with Purpose strings for `agent-board-tools` and `board-service`; validate change; tick checkboxes.
- [ ] Stage explicit pathspecs; commit `feat(kanban-11): host service sole writer and agent board tools`. Tick `7.1`–`7.4`.

---

## Group 8: Phase D

### Task 8.1–8.3
- [ ] Checkout master; merge `--no-ff` with locked message.
- [ ] Archive; fix TBD Purpose; verify merged specs.
- [ ] Commit `chore(kanban-11): sync specs and archive change` (never stage foreign files); `bun run check` on master. Tick `8.1`–`8.3`.
