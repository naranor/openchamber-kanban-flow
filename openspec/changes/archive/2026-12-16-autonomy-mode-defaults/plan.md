# Autonomy Mode Defaults Implementation Plan

> **For agentic workers:** Implement in this checkout on branch `autonomy-mode-defaults`. Do not create a git worktree.

**Goal:** Add an explicit autonomy profile apply that writes the owner-locked four fields and leaves `defaultProjectId` alone.

**Architecture:** One domain constant `AUTONOMY_MODE_PROFILE` feeds `applyAutonomyProfile`, which patches via `setBoardDispatcherSettings` and emits `board.dispatcher_settings_set`. Service and board-settings UI call that command. README names the action without digits.

**Tech Stack:** TypeScript, Bun, existing board settings dialog, `bun:test`.

---

## Task 1: Domain profile and command

- [ ] **Step 1:** Add failing tests for `AUTONOMY_MODE_PROFILE` values and for `applyAutonomyProfile` (four fields set; unset project stays unset; existing project kept; `createEmptyBoard` still omits the four fields). Prefer a new `tests/autonomyProfile.test.ts` next to domain board tests.
- [ ] **Step 2:** In `src/domain/board.ts` (or a small sibling module re-exported from `src/domain/index.ts`), export:

```ts
export const AUTONOMY_MODE_PROFILE = {
  maxConcurrentRunning: 5,
  waitingInputPollSeconds: 10,
  dispatchFailureLimit: 3,
  reviewPolicy: 'agent-review',
} as const;
```

- [ ] **Step 3:** Implement `applyAutonomyProfile(board, { nowIso })` as `setBoardDispatcherSettings(board, { ...AUTONOMY_MODE_PROFILE, nowIso })` with no `defaultProjectId` key.
- [ ] **Step 4:** Wire `BoardCommand` type and `applyBoardCommand` case in `src/domain/events.ts`; export from `src/domain/index.ts`.
- [ ] **Step 5:** Run the new unit tests until green.

## Task 2: Service apply

- [ ] **Step 1:** Add `applyAutonomyProfile` to `APPLY_TYPES` in `src/service/app.ts`.
- [ ] **Step 2:** Validate wire input `{ nowIso: string }` the same way other nowIso-only commands do; reject missing/invalid nowIso.
- [ ] **Step 3:** Add a service test (extend an existing dispatcher settings service test or add a focused case) that applies the command and asserts the four fields plus omitted `defaultProjectId`.
- [ ] **Step 4:** Run that service test until green.

## Task 3: UI and README

- [ ] **Step 1:** In `src/ui/boardDispatcherSettings.ts` (and the surface wiring in `surfaceRenderer.ts` / `boardReady.ts`), add a secondary/primary control labeled `Apply autonomy profile` that calls apply with `{ type: 'applyAutonomyProfile', input: { nowIso } }` for the selected board. Share busy/disable with Save. On success, refresh drafts via `draftsFromBoard`.
- [ ] **Step 2:** Do not change Default project draft on apply unless the board already had a project (refresh shows the saved value).
- [ ] **Step 3:** Update `README.md` Autonomous mode: name `Apply autonomy profile`, state it sets the four non-project fields from the owner-approved profile and leaves `defaultProjectId` for the owner / model steps stay owner-driven until set. No digit in the section.
- [ ] **Step 4:** Extend `tests/autonomyE2e.test.ts` README assertions to require the action name and still forbid `/\d/`.

## Task 4: Check

- [ ] **Step 1:** `bun test` for the new/changed test files
- [ ] **Step 2:** `bun run check`
- [ ] **Step 3:** Mark `tasks.md` checkboxes. Do not stage `dev/hermes-kanban-prompt-re/`.
