# Detach triage UI ops Implementation Plan

> **For agentic workers:** Use superpowers:subagent-driven-development to implement this plan task-by-task. Use superpowers:executing-plans only where subagents are unavailable. Track steps here and completed outcomes in [tasks.md](tasks.md).

**Goal:** Кнопки «Specify» и «Decompose» запускают сервисную triage-сессию; операция не зависит от UI и не блокирует поверхность.

**Architecture:** Guest только постит `POST /v1/triage/run`. Сервис делает тот же two-phase triage claim, что диспетчер, стартует `sessions.start` и не вызывает модель. UI не ждёт ход агента, не ставит generate-busy lock и не останавливает сессию при Close. Автоclaim по-прежнему требует `maxConcurrentRunning`.

**Tech Stack:** Strict TypeScript, Bun, `bun:test`, Biome, OpenSpec SuperSpec.

## Global constraints

- Follow [proposal](proposal.md), [design](design.md), and delta specs in this change.
- Apply only on a user feature branch after `/opsx:apply`. Do not commit unless the user asks. Do not stage dotpaths.
- TDD: failing assertion first, then the smallest code change. Use `bun test` and `bun run check`.
- No new defaults, fallbacks, or limits.
- Service and plugin MUST NEVER call a model. Goal-loop may keep `generateText`.
- Parent Ready only when every direct child is Done or Archived. Child start ignores parent status.

---

## Task 1: Service `POST /v1/triage/run`

**Contract:** [board-service](specs/board-service/spec.md), [board-dispatcher](specs/board-dispatcher/spec.md)

**Files:**
- Modify: `tests/service.test.ts` (or a new `tests/triageRunService.test.ts`)
- Modify: `src/service/app.ts`
- Modify: `src/domain/board.ts` if specify-mode prompt helper is added
- Modify: `src/service/dispatcher.ts` only to reuse claim helpers, not to gate the manual route on cap

- [ ] **Step 1:** Add a failing test: valid `{ boardSlug, cardId, mode: 'specify' }` on a triage card with project starts a session, card stays in `triage`, fake host records `sessions.start`, no generate.
- [ ] **Step 2:** Run `bun test tests/service.test.ts` (or the new file). Expect FAIL because the route does not exist.
- [ ] **Step 3:** Add `POST /v1/triage/run` in `src/service/app.ts`. Parse only `{ boardSlug, cardId, mode }`. Reject bad body with `Invalid apply wire`.
- [ ] **Step 4:** Under the catalog mutex, require triage, reject pending/session with `Triage is already running: <id>`, resolve project or `defaultProjectId`, set `triageAgentPending`. Call `sessions.start` outside the mutex. Attach on success. Do not read `maxConcurrentRunning` as a reject for this route.
- [ ] **Step 5:** `mode: 'decompose'` uses `buildTriageAgentPrompt`. `mode: 'specify'` appends an instruction not to create children and to finish by clarifying the same card.
- [ ] **Step 6:** Add failing tests for unset cap still starts, second run rejected, todo card `Card is not in triage: <id>`, missing project `Project is required to start`. Implement until those pass.
- [ ] **Step 7:** Add a test that a claim pass with unset cap still starts nothing. Run `bun test tests/service.test.ts`.

## Task 2: Guest buttons post the service route

**Contract:** [triage-orchestration](specs/triage-orchestration/spec.md)

**Files:**
- Modify: `src/ui/boardReady.ts`
- Modify: `tests/triagePromptsGuest.test.ts`
- Modify: `src/ui/surfaceRenderer.ts` only if handlers signatures stay `Promise<void>`

- [ ] **Step 1:** Change `tests/triagePromptsGuest.test.ts` so Specify/Decompose expect `serviceRequest` to `/v1/triage/run` and expect `generateText` not to be called. Run it and confirm FAIL.
- [ ] **Step 2:** In `onTriageSpecify` / `onTriageDecompose`, remove `generateText`, parse, and composite apply. POST `/v1/triage/run` with the matching mode. Return after HTTP success.
- [ ] **Step 3:** Keep start errors thrown to the section. Do not send prompt or model in the body.
- [ ] **Step 4:** Run `bun test tests/triagePromptsGuest.test.ts tests/triageGuest.test.ts`. Guest JSON helper unit tests may stay; button tests must not require generate.

## Task 3: UI is not blocked and does not own the run

**Contract:** [card-editing](specs/card-editing/spec.md), [live-board](specs/live-board/spec.md), [triage-orchestration](specs/triage-orchestration/spec.md)

**Files:**
- Modify: `src/ui/surfaceRenderer.ts`
- Modify: `tests/cardDetail.test.ts`
- Modify: live-board / guest tests that assert `triageBusy` holds Escape or abandons late generate

- [ ] **Step 1:** Add a failing test: after Specify click, Escape closes detail and another card can open. Run it and confirm FAIL on current `holdsDrafts`.
- [ ] **Step 2:** Stop setting `detail.triageBusy` on click. Remove triage from `holdsDrafts` and from the Escape short-circuit. Close must not cancel the service session.
- [ ] **Step 3:** Paint disable only for the open triage card when `triageAgentPending` or `assigneeSessionId` is set. Show `triageAgentError` in `section.card-triage`.
- [ ] **Step 4:** Update live reload tests: detail stays open if the card exists; no generate-busy restore.
- [ ] **Step 5:** Run `bun test tests/cardDetail.test.ts tests/guestErrorAlerts.test.ts`.

## Task 4: Full verification and bundles

**Files:**
- Modify: remaining tests that still click Specify and expect `host.generate`
- Rebuild: `panel/main.js`, `panel/page.js`, `service/main.js`

- [ ] **Step 1:** Search tests and `src/ui` for leftover guest triage generate and `triageBusy` abandon. Update each assertion to the service-run contract.
- [ ] **Step 2:** Run `bun test`. Fix remaining failures without weakening specs.
- [ ] **Step 3:** Run `bun run check`. Rebuild committed bundles.
- [ ] **Step 4:** Confirm `src/service` and `src/plugin` still do not import `generateText`.
