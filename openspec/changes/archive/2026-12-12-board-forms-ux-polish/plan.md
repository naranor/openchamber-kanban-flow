# Board Forms UX Polish Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Restructure guest board chrome and forms so columns stay primary, settings/prompts use chrome dialogs, detail is grouped, and all forms share one primary/secondary action language.

**Architecture:** Guest-only changes in `src/ui/*` and `panel/style.css`. Board settings and Complete/Block/Review prompts mount in `dialog.board-chrome-dialog` variants. Detail view wraps existing sections in group containers. Swarm keeps one apply payload with client-only steps. Domain and service wire stay untouched.

**Tech Stack:** TypeScript strict, `@openchamber/sdk/ui`, Bun tests, Biome, `panel/style.css` host tokens (`--oc-*`).

## Global Constraints

- No hard-coded colors; only `--oc-*` / existing board CSS variables.
- No new limits, timeouts, or invented dispatcher defaults.
- No domain/wire changes; presentation + guest UI tests only.
- Do not silence linters; rebuild IIFE via `bun run build`.
- Comments in code in English; user-facing copy human-readable.

## File map

| File | Responsibility |
|------|----------------|
| `panel/style.css` | Primary/secondary actions, settings/gate dialogs, detail groups, bulk touch targets |
| `src/ui/boardFilters.ts` | Settings opener; drop in-flow `details.board-settings` |
| `src/ui/boardDispatcherSettings.ts` | Mount target becomes settings dialog host |
| `src/ui/surfaceRenderer.ts` | Detail groups, gate dialog mounts, header lifecycle layout, create/lifecycle button classes |
| `src/ui/swarmTemplateForm.ts` | Stepped Root → Workers → Verifier/Assembler UI |
| `src/ui/bulkCardRunner.ts` | Primary/secondary on bulk bar/panels |
| `tests/*Panel*.ts` / related | Assert dialog parents, groups, settings placement |

---

## Task 1: Shared chrome action language

**Files:** `panel/style.css`, `src/ui/surfaceRenderer.ts`, `src/ui/bulkCardRunner.ts`, create-form paint path

- [ ] **Step 1:** Write/extend a presentation test asserting Create board Save has primary class and Cancel secondary (or equivalent SDK class hooks).
- [ ] **Step 2:** Run the test; confirm it fails.
- [ ] **Step 3:** Add CSS classes (e.g. `.board-action-primary` / `.board-action-secondary`) mapped to `--oc-*` and `oc-sdk-btn` look.
- [ ] **Step 4:** Apply classes on Create/Rename dialog buttons, create form Create/Cancel, bulk bar/panel buttons.
- [ ] **Step 5:** Re-run targeted tests; pass.
- [ ] **Step 6:** Commit when the user asks (do not commit unprompted).

---

## Task 2: Board settings dialog

**Files:** `src/ui/boardFilters.ts`, `src/ui/boardDispatcherSettings.ts`, `src/ui/surfaceRenderer.ts`, `panel/style.css`, filter/triage panel tests

- [ ] **Step 1:** Add failing tests: settings closed → no Auto-decompose in toolbar; opener opens `dialog.board-settings-dialog` hosting Auto-decompose + dispatcher Save.
- [ ] **Step 2:** Run tests; fail.
- [ ] **Step 3:** Remove in-flow `details.board-settings`; add opener + dialog; move auto-decompose + `mountDispatcherSettings` into dialog.
- [ ] **Step 4:** Compact `.board-filters-controls` CSS; ensure columns sit under toolbar.
- [ ] **Step 5:** Fix inventory/button-count tests that assumed in-flow settings.
- [ ] **Step 6:** Run filter/dispatcher/triage panel tests; pass.

---

## Task 3: Card detail section groups + copy

**Files:** `src/ui/surfaceRenderer.ts` (`paintDetailView`), `panel/style.css`, detail panel tests

- [ ] **Step 1:** Add failing test for `.card-detail-primary|work|relations|discussion` order and that Comments live under discussion.
- [ ] **Step 2:** Add failing assertion that goal true does not render `Goal: true`.
- [ ] **Step 3:** Implement group wrappers; rehome existing section mounts; humanize goal copy.
- [ ] **Step 4:** Style groups lightly (gap only; no new colors).
- [ ] **Step 5:** Run detail/card-editing panel tests; pass.

---

## Task 4: Gate prompt dialogs

**Files:** `src/ui/surfaceRenderer.ts` (complete/block/review paint), `panel/style.css`, move/complete/block/review tests

- [ ] **Step 1:** Failing tests: targeting Done/Blocked/Request review mounts prompt inside `dialog.board-chrome-dialog` and not under `section.card-detail`.
- [ ] **Step 2:** Implement dialog host helper; mount `paintCompletePrompt` / `paintBlockPrompt` / `paintReviewPrompt` into it; keep state machine.
- [ ] **Step 3:** Wire Cancel/backdrop/`dialog.close` to existing cancel* methods; preserve Escape order.
- [ ] **Step 4:** Update selectors in panel tests from detail descendants to dialog descendants.
- [ ] **Step 5:** Run movePrompt / complete / block / review panel tests; pass.

---

## Task 5: Swarm steps + header lifecycle

**Files:** `src/ui/swarmTemplateForm.ts`, `src/ui/surfaceRenderer.ts` (header), swarm/multi-board tests

- [ ] **Step 1:** Failing tests for three swarm steps and Apply only on final step; drafts retained across steps.
- [ ] **Step 2:** Implement step state in `swarmTemplateForm.ts`; same field set and submit payload.
- [ ] **Step 3:** Primary Apply / secondary Cancel; error stays on submit step.
- [ ] **Step 4:** Reposition Restore with Create/Rename cluster in header CSS/DOM order.
- [ ] **Step 5:** Run swarm + multi-board presentation tests; pass.

---

## Task 6: Build and quality gate

- [ ] **Step 1:** `bun run build`
- [ ] **Step 2:** `bun run check`
- [ ] **Step 3:** Fix any regressions without weakening Biome/TS.
- [ ] **Step 4:** Manual harness smoke: settings dialog, detail groups, complete/block/review dialogs, swarm steps, create board buttons.

---

## Done when

- All tasks in `tasks.md` checked.
- Specs under `openspec/changes/board-forms-ux-polish/specs/` satisfied by guest UI.
- `bun run check` green.
