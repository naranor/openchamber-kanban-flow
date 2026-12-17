## Context

Slice 12 left review fields and eight agent tools on the sole-writer host service. Cards still have no `runAttempts`. `validateCardReadyToStart` blocks restart whenever `assigneeSessionId` is set. `completeCard` accepts only a plain `summary`. `buildSessionStartPrompt` lists parents without completion handoff. Human Done uses the generic confirmed-move prompt and `moveCard`, so product UI never closes a run as `completed` with handoff.

Working-tree `queue.md` entry 13 (plus entry 4 leave-running) and locked `brainstorm.md` / `proposal.md` for this change define the target. Living exact-count contracts today: `APPLY_TYPES` length **16**, plugin tools **8**. This change keeps those counts and extends `completeCard` / `kanban_complete` / show only.

Constraints carried forward: zero `saveBoard(` in `boardReady.ts`; single service write helper; wire omits `nowIso`; no new manifest capabilities; no hardcodes / implicit defaults / new limits; foreign dirty files never staged. Field ownership: `completionSummary` / `reviewSummary` / `reviewReturnReason` unchanged; run/handoff are separate.

## Goals / Non-Goals

**Goals:**
- Domain `runAttempts` + open/close rules; outcomes `completed` | `blocked` | `abandoned`.
- Multi-attempt restart via open-attempt gate; unassign blocked while open.
- Structured `handoff` on `completeCard`; complete/re-complete algorithm always lands a `completed` row when needed.
- Parent last-completed run (or `completionSummary` fallback) in start prompt and show.
- Both-surface `card-complete-prompt` for Done; detail `section.card-runs`; run event kinds with locked orders.
- Specs + tests covering leave-running, complete-after-review, restart, handoff parse, prompt oversize fail-closed.

**Non-Goals:**
- Typed block reason/summary / `blockRetryCount` (14).
- Fourth outcome for stale lease (18 maps to `abandoned` or amends later).
- Bulk same-summary apply rejection (19; queue §13 product rule recorded in specs here; enforceability blocked until batch API in 19 — track in kanban-19 / queue amend).
- Agent typed block writing blocked attempts (14); human/raw leave-to-blocked only in 13.
- Secret scanning/masking; run list on column tiles; new APPLY/tool counts; new capabilities.

## Decisions

### 1. Attempt model and parse rules

```ts
type RunOutcome = 'completed' | 'blocked' | 'abandoned';
type CompletionHandoff = Readonly<Record<string, unknown>>;
interface CardRunAttempt {
  readonly startedAtIso: string;
  readonly endedAtIso?: string;
  readonly outcome?: RunOutcome;
  readonly summary?: string;
  readonly sessionId?: string;
  readonly handoff?: CompletionHandoff;
}
```

- Omit `runAttempts` when empty. At most one open attempt; if any attempt lacks `endedAtIso`, it MUST be the **last** array element (else malformed). >1 open → malformed.
- Closed attempt (`endedAtIso` set) MUST have `outcome` one of the three literals; open attempt MUST omit `outcome` / `summary` / `handoff`.
- `handoff` only with `outcome === 'completed'`; else malformed.
- Canonical task keys: `…, completionSummary, reviewSummary, reviewReturnReason, runAttempts, parentIds`.
- Preserve `runAttempts` on all commands except the writers in Decision 2.

### 2. Writers and outcomes

| Path | Attempt effect |
| --- | --- |
| `startCardSession` success | Append open `{ startedAtIso, sessionId }` |
| `completeCard` | § algorithm below → always a `completed` row for summary±handoff |
| `moveCard` `running`→`blocked` | Close open (if any) → `blocked`, summary omitted |
| `moveCard` other leave-`running` | Close open (if any) → `abandoned`, summary omitted |
| `requestReview` | Close open (if any) → `abandoned`, summary = review summary |
| `clearCardAssignee` with open | Throw `Card has an open run attempt; leave running first` |
| `clearCardAssignee` without open | Clear assignee; keep `runAttempts` |
| Plain `moveCard` into `running` | No open attempt |
| Leave with no open attempt | No synthetic row; no throw |

**`completeCard` algorithm:**
1. Blank summary → `Completion summary is required`; non-object handoff → `Completion handoff must be an object`.
2. `moveCardInternal` to `done` with `allowSameColumn: true`.
3. Set `completionSummary`.
4. Open → close as `completed` (+ optional handoff) and emit `run_ended`; else last `completed` → patch summary/handoff (absent handoff clears) without `run_ended`; else append closed `completed` (`startedAtIso`=`endedAtIso`=`nowIso`, optional `sessionId` from card) and emit `run_ended`.
5. Events: `card.completed` always; `card.run_ended` when step 4 says; primary `card.moved`; cascades.

Raw `moveCard` to `done` from `running` closes as `abandoned` (not `completed`). Product “completion writes a row” means `completeCard` / leave that closes an open attempt — not raw move without an open attempt.

Blocked attempts in this slice: human/raw `moveCard` to `blocked` only. Agent typed block (and blocked-attempt summary) wait for slice 14 (`kanban_move`→`blocked` still rejected).

### 3. Restart gate

`validateCardReadyToStart` check 3: if **any** `runAttempts` element lacks `endedAtIso` → `Card already has an open run attempt` (equivalent to “open must be last”; replaces `Card already has session: …`). UI copy when ready + prior session: `Prior session is kept; Start opens a new run`.

### 4. Parent context

`buildSessionStartPrompt`: after header, per `parentCardsOf` / `parentIds` order, emit Parent run section from the parent's **last** `outcome==='completed'` attempt **regardless of the parent's current column** (a parent may have returned to work after a prior complete); else fallback `completionSummary` when parent `columnId` is `done` or `archived`. Handoff via `JSON.stringify(h, null, 2)`. Oversize → living `GUEST_ATTACH_TEXT_MAX` reject before `host.startSession` (no silent truncate).

Show / `kanban_show`: optional `lastCompletedRun` on parents (same rule); card-level `runAttempts` when set. Format handoff only inside run-attempt / `lastCompletedRun` blocks — **no** top-level card `handoff` field.

### 5. Service / plugin

- `APPLY_TYPES` length **16**; complete wire `{ id, summary, handoff? }` — no `nowIso`.
- Handoff error layers: plugin local non-object → `Completion handoff must be an object` (no HTTP); service malformed body / non-object JSON value for `handoff` → `Invalid apply wire` (no write); well-typed object that fails domain (should not happen if plain object) → `Completion handoff must be an object`.
- Tools **8**; `kanban_complete` optional `handoff`; show formats `runAttempts` + parent `lastCompletedRun` (including handoff JSON when set).
- Single write helper + mutex unchanged.

### 6. UI

- Mount order (view): description → `section.card-review` → `section.card-runs` → `section.card-dependencies` → events. `card-runs` view-only; excluded from allowed-controls.
- Done: `moveNeedsConfirmation('done')` may stay true for consistency, but human drag/Move-to `done` **bypasses** `section.card-move` (same pattern as running→review → review prompt). Opens `card-complete-prompt` → `onCompleteCard`. DetailState holds `completePrompt`; include in `holdsDrafts`; clear on Close / `renderError`; in-flight disables Confirm and blocks competing drag/Move-to. `blocked`/`archived` keep move confirm.
- Unassign: domain reject while open → surface `assigneeError` with `Card has an open run attempt; leave running first`; when `columnId === 'running'` and an open attempt exists, disable Unassign (same error if somehow invoked).
- Handoff assembly: only non-blank trimmed fields among `changedFiles` / `howVerified` / `remainingRisk`; empty → omit key.
- Guest `applyAndSave` only; zero `saveBoard(`.

### 7. Events

| Kind | Required fields | Optional | Malformed if |
| --- | --- | --- | --- |
| `card.run_started` | `kind`, `cardId`, `sessionId`, `timestamp` (non-empty trim strings) | — | missing/wrong types; empty ids |
| `card.run_ended` | `kind`, `cardId`, `outcome` ∈ enum, `timestamp` | `summary` (non-empty trim when present) | bad outcome; empty cardId; handoff key present |

Append orders (brainstorm §10). Handoff not on journal events. Unknown keys stripped; malformed → `Invalid event record: malformed fields`. Labels: `Run started`; `Run ended (<outcome>)` + optional `: summary`. Restate `review-handoff` order: prepend `card.run_ended` when an open attempt closes.

### 8. Alternatives rejected

- Overload `completionSummary` — forbidden.
- Journal-only history — queue wants card list.
- Fourth outcome now — defer; 18 uses `abandoned`.
- Soft-omit handoff on oversize prompt — fail closed.

## Risks / Trade-offs

- [Complete after review appends a zero-duration completed attempt] → Accepted so handoff always has a home; times equal `nowIso`.
- [Raw move to done abandons rather than completes] → Product UI uses complete prompt; raw parity kept.
- [Leave without open attempt is silent] → Legacy / raw-enter-running; next Start begins history.
- [Prompt oversize with fat parent handoffs] → Fail before session create; user shortens handoff.
- [Unassign blocked while running] → Forces explicit leave first so attempts close.
- [Queue §13 bulk reject not enforceable without batch API] → Specs record the rule; kanban-19 enforces apply-time rejection.
- [Agent cannot write blocked attempts until 14] → Documented; human/raw path covers outcome `blocked` in 13.

## Migration Plan

1. Specs commit on branch `kanban-13-run-history` (no worktree).
2. Implement domain → store → service → plugin → UI test-first; rebuild bundles; keep counts 16/8.
3. No data migrate: absent `runAttempts` omit; old documents load; first Start begins history.
4. Rollback: remove run fields/UI/wire extensions; boards without keys stay valid.

## Open Questions

None.
