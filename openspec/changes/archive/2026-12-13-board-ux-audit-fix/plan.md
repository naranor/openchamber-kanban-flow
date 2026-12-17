# Board UX Audit Fix Implementation Plan

> **For agentic workers:** Use superpowers:subagent-driven-development to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Close every dual-agent UI/UX audit finding on the guest board and forms: readable button tokens, no detail remount on session ticks, progressive disclosure, filter/header IA, and shared a11y/copy polish — without changing domain or host contracts.

**Architecture:** Prefer SDK button semantics (`primary-text` on tint, or solid+`--oc-primary-fg`). Session projections patch meta/`card-session` in place. Density via `<details>` / disclosures. Page lifecycle joins panel behind Board actions. Specs live under `openspec/changes/board-ux-audit-fix/specs/`.

**Tech Stack:** TypeScript strict, Bun, `@openchamber/sdk/ui`, `panel/style.css`, `bun:test`

## Global Constraints

- Guest UI only. Do not change `src/domain/`, `src/service/`, `src/plugin/`, persistence, or host command contracts.
- No invented numeric defaults, timeouts, retry caps, or priority whitelists. Empty dispatcher fields stay null/omitted.
- Colors only from host `--oc-*`. Do not reintroduce `#3b82f6` or `--oc-danger`.
- Keep living refuse strings exact where already locked.
- Keep existing test selectors unless a delta renames UX copy (update tests with the copy).
- English code comments. Do not weaken Biome/TS. Do not commit dotfiles.
- Commits only if the operator asks.

## File structure

- Modify `panel/style.css` — button tokens, ghost resting, drop-target, errors, muted note, markdown links, disclosures layout, loading.
- Modify `src/ui/surfaceRenderer.ts` — session patch, detail disclosures, Escape, header Board actions on page, empty-column filter copy, variants, loading, complete optional disclosure, runs copy, hotspot confirm.
- Modify `src/ui/boardFilters.ts` — Filters disclosure, Clear filters, SDK Select cards / settings open.
- Modify `src/ui/boardDispatcherSettings.ts` — grouping/helpers; muted note via CSS.
- Modify `src/ui/swarmTemplateForm.ts` — step N/3, validate Next, role note, SDK toggle.
- Modify `src/ui/bulkCardRunner.ts` / `bulkCardActions.ts` — explicit apply, panel naming/focus, Select cards copy.
- Modify `src/ui/chromeConfirm.ts` — initial focus Cancel when destructive.
- Modify `src/ui/cardDependencies.ts` — Remove variant + alert.
- Modify `src/ui/markdownView.ts` / CSS — themed links.
- Modify `src/ui/boardReady.ts` / `panel.ts` / `page.ts` — loading status before first paint if not already present.
- Tests: extend existing guest tests; add focused style/behavior tests for tokens, session patch, filters disclosure, swarm Next validation.

---

### Task 1: Button tokens and shared chrome CSS

Maps `tasks.md` §1.

**Files:** `panel/style.css`, `tests/boardUxAuditStyles.test.ts` (new)

- [ ] **Step 1.1:** Write failing tests that `panel/style.css` must not contain solid `--oc-primary` with `color: var(--oc-primary-text)`, must not pair solid `--oc-error` with `--oc-error-text`, must not reference `--oc-danger` or `--oc-muted-fg`, and drop-target empty must use `--oc-primary`.
- [ ] **Step 1.2:** Run the style test; confirm fail.
- [ ] **Step 1.3:** Fix CSS: remove bad solid overrides or use `--oc-primary-fg`; leave SDK tint where possible; ghost resting border/raised; fix note/error/drop-target/markdown link rules.
- [ ] **Step 1.4:** Re-run style test; pass. Run `bun test tests/boardUxAuditStyles.test.ts`.

---

### Task 2: Control language and confirm focus

Maps `tasks.md` §2.

**Files:** `surfaceRenderer.ts`, `boardFilters.ts`, `swarmTemplateForm.ts`, `chromeConfirm.ts`, `cardDependencies.ts`, related tests

- [ ] **Step 2.1:** Failing tests: Board actions / Select cards / swarm toggle have `oc-sdk-btn`; destructive confirm focuses Cancel; hotspot path does not call `window.confirm`.
- [ ] **Step 2.2:** Implement SDK classes/`mountButton`; `chromeConfirm` focuses Cancel when `destructive`; route hotspot through `openChromeConfirm`.
- [ ] **Step 2.3:** Unblock/Unassign/Remove use non-primary variants; Edit stays default.
- [ ] **Step 2.4:** Run affected guest tests.

---

### Task 3: Session paint integrity

Maps `tasks.md` §3.

**Files:** `surfaceRenderer.ts`, session/live presentation tests

- [ ] **Step 3.1:** Failing test: open detail with comment draft; fire session projection; draft text unchanged and detail node identity stable (or comment input still present with same value).
- [ ] **Step 3.2:** Refactor `setSessionProjections` (or equivalent) to patch meta + `section.card-session` without full `paint()`.
- [ ] **Step 3.3:** Run live/session guest tests.

---

### Task 4: Detail and edit density

Maps `tasks.md` §4.

**Files:** `surfaceRenderer.ts`, card editing/guest tests

- [x] **Step 4.1:** Failing tests: Agent settings not forced open; Schedule/Dependencies/Attachments/Events start collapsed; Escape cancels Edit; child progress includes `children`.
- [x] **Step 4.2:** Implement disclosures; priority helper; Escape handlers; humanize runs/block labels.
- [x] **Step 4.3:** Run card detail/edit tests.

---

### Task 5: Filters, empty columns, page header

Maps `tasks.md` §5.

**Files:** `boardFilters.ts`, `surfaceRenderer.ts`, filter/column/multi-board tests

- [x] **Step 5.1:** Failing tests: with no filters, project/tenant/archived/select inside collapsed Filters; Clear filters clears search+project+tenant+archived; filtered empty column copy; page header has Board actions not three always-visible lifecycle buttons.
- [x] **Step 5.2:** Implement disclosure + Clear filters; empty-column branch; page Board actions menu (reuse panel pattern).
- [x] **Step 5.3:** Run filter/multi-board guest tests.

---

### Task 6: Gates, bulk, swarm, dispatcher

Maps `tasks.md` §6.

**Files:** `surfaceRenderer.ts`, `bulkCardRunner.ts`, `swarmTemplateForm.ts`, `boardDispatcherSettings.ts`, related tests

- [x] **Step 6.1:** Failing tests: complete optional fields collapsed; Confirm labels include action; bulk select Ready does not apply until Apply; swarm empty root blocks Next; step shows 1 of 3.
- [x] **Step 6.2:** Implement disclosures, bulk explicit apply + named panel focus, swarm validation/indicator/role note, dispatcher grouping/helpers.
- [x] **Step 6.3:** Run gate/bulk/swarm/dispatcher tests.

---

### Task 7: a11y errors, loading, attachments, comments, markdown

Maps `tasks.md` §7.

**Files:** `surfaceRenderer.ts`, `markdownView.ts`/`style.css`, `boardReady.ts`, comment/attachment tests

- [x] **Step 7.1:** Failing tests: listed error nodes `role="alert"`; file input labeled; loading status before first paint; Escape blurs comment; markdown link CSS present.
- [x] **Step 7.2:** Implement alerts, labels, loading, Escape blur-first, link CSS.
- [x] **Step 7.3:** Run comment/attachment/ready tests.

---

### Task 8: Full verify and build

Maps `tasks.md` §8.

- [ ] **Step 8.1:** `bun test`
- [ ] **Step 8.2:** `bun run check`
- [ ] **Step 8.3:** `bun run build` (commit IIFE artifacts with source when operator requests commit)

---

## Spec coverage checklist

| Spec delta | Tasks |
|------------|-------|
| surface-form-chrome | 1, 2, 7 |
| live-board / session-start | 3, 5, 7 |
| card-editing | 4 |
| board-filters / board-columns / multi-board | 5 |
| swarm / bulk / run-history / block / review / dispatcher | 6 |
| attachments / comments / markdown / move / assignee / triage / deps / hotspot | 2, 4, 7 |
