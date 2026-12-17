# Plan — kanban-27-hotspot-comments

Branch `kanban-27-hotspot-comments` from `master`; no worktree. Planning commit then test-first implementation per `tasks.md`.

## Phase B

- [ ] **B:** Confirm dirty only under change dir; branch; commit planning specs (exclude `.openspec.yaml`).

## Phase C — implementation order

### Step 0 — Pre-flight

- [ ] **0:** `apply.md` stub; baseline `bun test`.

### Step 1 — Domain (`tasks.md` §1)

- [ ] **1:** Red `tests/hotspotCommentsDomain.test.ts` → `src/domain/hotspotComments.ts` + exports; lineage on comment commands.

### Step 2 — Service (`tasks.md` §2)

- [ ] **2:** Red `tests/hotspotCommentsService.test.ts` → `hotspotWire.ts`, `app.ts` composite + idempotent lookup; `APPLY_TYPES` 36; rebuild `service/main.js`; fix length assertions in living service tests.

### Step 3 — UI (`tasks.md` §3)

- [ ] **3:** Red `tests/hotspotCommentsGuest.test.ts` → `surfaceRenderer`, `boardReady`, `panel/style.css`; rebuild panel bundles.

### Step 4 — Store (`tasks.md` §4)

- [ ] **4:** Add store tests only if idempotency round-trip gap; otherwise skip implementation.

### Step 5 — Quality (`tasks.md` §5)

- [ ] **5:** Full test + format + typecheck + lint.

### Step 6 — Verify commit (`tasks.md` §6)

- [ ] **6:** `bun run check`, `verify.md`, `openspec validate`, `bun run build`, feat commit.

## Phase D

- [ ] **7:** Merge `--no-ff` to `master`; archive; chore sync commit; `bun run check` on master.

## Tasks cross-check (post-plan)

Dual-review alignment: every spec scenario in `specs/` maps to a test bullet in `tasks.md` §1–3; `APPLY_TYPES` 36 called in §2.1 and Step 2; UI exact label in §3.1; Phase D archive in §7. No open findings.