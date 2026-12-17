## Context

Slices 11–13 delivered the sole-writer host service, review handoff, and run attempts. Blocking is still raw `moveCard` into `blocked` (no required reason/kind, no retry counter, no agent tools). Slice 13 closes leave-to-blocked attempts without `summary` and deferred typed block tools and blocked-attempt summaries to this change. `returnFromReview` must keep never mutating a block-retry counter.

Working-tree queue §14 and locked `brainstorm.md` / `proposal.md` define the target. Living exact-count contracts today: `APPLY_TYPES` length **16**, plugin tools **8**, BoardCommand variants **16**.

Constraints: zero `saveBoard(` in `boardReady.ts`; single service write helper + mutex; wire omits `nowIso`; no new manifest capabilities; no hardcodes / implicit defaults / new limits; foreign dirty files never staged. Field ownership: never overload `completionSummary`, `reviewSummary`, `reviewReturnReason`, or attempt `handoff` for block reason.

## Goals / Non-Goals

**Goals:**
- Domain `blockCard` / `unblockCard` with own card fields and exact errors.
- Kinds `needs_input` | `dependency` | `capability`; omit≡`needs_input`; dependency+open parents → `todo` without retry mutation / without `card.blocked`.
- Same-reason→`triage` only when `priorCount >= 1` and `priorReason === input.reason` (verbatim) while the card is **not** already in `blocked` (validation rejects already-blocked). First typed block of reason R always lands in `blocked` with count `1`. Typical path: unblock (memory kept) → second typed block with same R → `triage`.
- Unblock keeps reason+count; `completeCard` clears all block fields.
- Unblock routing: review if blocked-from-review and parents closed; else ready if parents closed; else todo.
- Typed block from `running` sets attempt `summary` to reason (`outcome: blocked`); dependency→todo from running closes as `abandoned` without summary.
- Both-surface block prompt + unblock; `blocked` out of move-confirm columns; product/agent **column** exit from `blocked` only via unblock (complete from `blocked` still allowed via `completeCard` / Done prompt).
- Tools `kanban_block` / `kanban_unblock` (8→10); APPLY/BoardCommand 16→18; events `card.blocked` / `card.unblocked`.
- Guest apply-only; specs/tests for the acceptance matrix in brainstorm §15.

**Non-Goals:**
- Dispatcher / lease / park-after-failure (18).
- Bulk actions (19).
- Secret scanning; new OpenChamber capabilities; inventing limits/debounce.
- Changing archived product archive flow beyond clarifying `kanban_move`→archived reject text is not a slice-14 deferral.

## Decisions

### 1. Block fields and store invariant

```ts
type BlockType = 'needs_input' | 'dependency' | 'capability';
// on TaskCard:
blockType?: BlockType;           // only while columnId === 'blocked'
blockReason?: string;            // verbatim; paired with count >= 1 after typed block
blockRetryCount?: number;        // omit when 0; >= 1 after typed block into blocked
blockedFromReview?: true;        // true-only; set when blocking from review
```

- Canonical task key order (locked, matches living persistence): `id, title, description, columnId, createdAtIso, updatedAtIso, priority, comments, assigneeProjectId, assigneeSessionId, completionSummary, reviewSummary, reviewReturnReason, runAttempts, blockType, blockReason, blockRetryCount, blockedFromReview, parentIds`.
- Parse:
  - `blockReason` present ⇒ non-empty after trim check for validity, stored **verbatim**, and `blockRetryCount` MUST be a finite integer `>= 1`; reject orphan reason (reason without valid count) and orphan count-only `>= 1` without reason.
  - `blockRetryCount` alone with value `0` is invalid to persist (omit on serialize); if present must be finite integer `>= 0`.
  - `blockType` ∈ three literals when present.
  - `blockedFromReview` must be `true` when present.
  - If `columnId !== 'blocked'` and `blockType` or `blockedFromReview` is present → malformed (reject). Reason/count may remain outside `blocked` after unblock / triage / raw leave.
- Serialize: omit unset / omit count `0`; omit `blockedFromReview` unless `true`; omit `blockType` unless in `blocked`.

### 2. `blockCard` algorithm

Validation order (exact messages):
1. Missing card → `Card not found: <id>`
2. `reason.trim()` empty → `Block reason is required`
3. `blockType` key present and not one of three literals → `Invalid block type`
4. Already `blocked` → `Card is already blocked`
5. `done` or `archived` → `Card cannot be blocked from Done or Archived`

`effectiveType = input.blockType ?? 'needs_input'`.

**Dependency + open parents:** move to `todo` via same cascade as `moveCard`→todo; preserve existing block memory fields unchanged; if leaving `running`, close open attempt as `abandoned` (summary omitted); events: `run_ended?` → primary `moved` → cascades; **no** `card.blocked`.

**Else typed landing:**
- Remap dependency with no open parents → `effectiveType = 'needs_input'`.
- If `priorCount >= 1` and `priorReason === input.reason` (exact verbatim equality; spaces significant after emptiness trim): destination `triage`; keep reason+count; omit `blockType` / `blockedFromReview` on card; if already in `triage`, same-column move; event `card.blocked` still carries `blockType: effectiveType` and `destination: 'triage'`.
- Else destination `blocked`; set reason, `blockType=effectiveType`, `blockedFromReview` iff source was `review`; set `blockRetryCount = 1` (same-reason with `priorCount >= 1` already took triage; a new/different reason or cleared memory always starts at 1).
- Leaving review: omit `reviewSummary`; keep `reviewReturnReason`.
- Leaving running (typed blocked/triage path): close open as `blocked` with `summary` = verbatim reason.
- Preserve assignee; preserve `runAttempts` except explicit close.
- Events: `run_ended?` → `card.blocked` → primary `moved` → cascades.

### 3. `unblockCard` algorithm

Validation order (exact messages):
1. Missing card → `Card not found: <id>`
2. Column not `blocked` → `Card must be in Blocked to unblock`

Destination: `blockedFromReview && !openParents` → `review`; else `!openParents` → `ready`; else `todo`. Omit `blockType` / `blockedFromReview`; keep reason+count; do not restore `reviewSummary`; no attempt open/close; cascades as `moveCard`. Events: `card.unblocked` → primary `moved` → cascades.

### 4. Complete / return / raw move

- Successful `completeCard`: omit all four block keys (in addition to existing complete behavior). Allowed from `blocked` (Done / `kanban_complete` do not require prior unblock).
- `returnFromReview`, heartbeat, filters, comments, link parents, plain `moveCard`: MUST NOT reset/increment `blockRetryCount`.
- Raw `moveCard`→`blocked`: close open as `blocked` without summary; do not touch retry fields.
- Raw `moveCard` out of `blocked`: no `card.unblocked`; keep reason+count; omit type/from-review when destination ≠ `blocked`. Because memory is kept, a later typed `blockCard` with the same reason and `priorCount >= 1` still routes to `triage` (same rule as after typed unblock).
- Product/agent **column** leave from `blocked`: only via unblock / `kanban_unblock` (not generic move/drag).

### 5. Service / plugin

- `APPLY_TYPES` **18**: add `blockCard`, `unblockCard`.
- Wire (no `nowIso`):
  - `blockCard` input keys **only** `{ id: string, reason: string, blockType?: BlockType }`
  - `unblockCard` input keys **only** `{ id: string }`
  Extra keys / wrong types → `Invalid apply wire`.
- Tools **10**: `kanban_block`, `kanban_unblock`; local reject blank reason / invalid type; show content order locked: … → review fields → **block fields** → **run attempts** (reorder living show so runs come after review+block).
- `kanban_move`→`blocked` → name `kanban_block`; source `blocked` → name `kanban_unblock`; `archived` → permanent not-available wording (not “wait for slice 14”).
- Single write helper + mutex + Bearer unchanged. Guest `applyAndSave` only.

### 6. UI (panel + page)

- Remove `blocked` from `CONFIRMED_MOVE_COLUMNS` / `moveNeedsConfirmation('blocked') === false`.
- `requestMove` / drop target `blocked` → `requestBlockCard()` before confirm path (mirror Done complete / running→review).
- When `card.columnId === 'blocked'`, drag and Move-to to any other column MUST NOT call `moveCard` (surface Unblock / reject); only `onUnblockCard` / typed unblock changes column (complete-to-done remains via complete prompt).
- `div.card-block-prompt`: type select (always send selected `blockType`), reason textarea, Confirm/Cancel, error; UI default selection `needs_input`. Detail state: `blockPrompt` / `blockBusy`; Close clears prompt; edit mode mounts no mutating block controls.
- Unblock button when `columnId === 'blocked'`; immediate apply; in-flight disable; unblock busy also blocks competing moves.
- `canMove` / `requestMove` / drag MUST refuse while `blockPrompt` is open or `blockBusy` / unblock in-flight (parity with complete prompt).
- `section.card-block` after `section.card-runs` when any block memory key set (including outside blocked).
- Escape stack MUST be rebuilt to: complete → review → block → move (insert block; also fix living order so complete closes before review before move).
- Minimal CSS for `.card-block-prompt`. Handlers → `applyAndSave` only; exclude block controls from allowed-controls.

### 7. Events and labels

| Kind | Fields |
| --- | --- |
| `card.blocked` | `kind`, `cardId`, `reason`, `blockType`, `timestamp`, `destination: 'blocked' \| 'triage'` |
| `card.unblocked` | `kind`, `cardId`, `columnId`, `timestamp` |

Exact labels:
- Typed block → blocked: `Blocked (<blockType>): <reason>`
- Typed block → triage: `Blocked → triage: <reason>`
- Unblock: `Unblocked → <Column title>`
- `card.run_ended` with `outcome: 'blocked'` and present `summary`: `Run ended (blocked): <summary>` (extend living run-ended label rule in `cardEvents.ts` / `board-persistence` + `run-history` deltas)

### 8. Alternatives rejected

- Plain move + comment — no kinds/retry/tools.
- Overload completion/review fields — forbidden by 11–13.
- Making raw move-out-of-blocked equivalent to unblock — would force destination routing on raw apply; product/agent typed unblock is enough; raw keeps parity without `card.unblocked`.

## Risks / Trade-offs

- [Raw move out of blocked bypasses unblock routing] → Product/agent forbid that path; raw parity documented; retry memory kept so next typed block still sees triage rule.
- [Exact string match for same-reason treats `"wait"` ≠ `" wait "`] → Locked; emptiness uses trim only; acceptance matrix covers it.
- [Unblock into review without reviewSummary] → Matches leave-review clear on block; living review rules already allow review without summary from plain moves.
- [Store pairing / column≠blocked+blockType reject on hand-edited JSON] → Fail closed on parse.
- [UI always sends `blockType` while wire omit≡needs_input] → Explicit UI choice; agent may omit; both valid.
- [Show content reorder puts runs after review+block] → One-time plugin format change; specs restate order.

## Migration Plan

- No data migration script: boards without block keys remain valid.
- Deploy by rebuilding `panel/*.js`, `service/main.js`, `plugin/index.js` and shipping with the extension.
- Rollback: revert the change; prefer complete/clear paths so orphan block fields are not required by older readers.

## Open Questions

None. Queue §14, goals design, and cross-reviewed brainstorm/proposal lock behavior.
