## Design Summary

Slice 13 (`kanban-13-run-history`) adds per-card run attempt history and structured completion handoff on top of the sole-writer service (slice 11) and review fields (slice 12). Every successful `startCardSession`, every `completeCard`, every leave-from-`running` into `blocked`, and every other leave-from-`running` writes or closes a run attempt row with outcome, start/end time, and (when supplied) summary. Attempts list oldest→newest on the card. Completion accepts structured handoff (changed files, how verified, remaining risk; arbitrary keys kept; board does not search/mask secrets). A child started after parents close sees each parent's last completed run summary + handoff in the start context. `completionSummary`, `reviewSummary`, and `reviewReturnReason` stay owned by their existing commands — run/handoff fields are separate.

It resolves every slice-13 obligation from working-tree `openspec/goals/hermes-kanban-board/queue.md` entry 13 (+ entry 4 leave-running note), goals `design.md` (domain owns runs and handoff metadata), and archived slices 10–12 (`completionSummary` not overloaded; multi-attempt restart without erasing provenance; parent handoffs via `parentCardsOf` in `parentIds` order; extend `buildSessionStartPrompt`). Stale goals brainstorm storage-through-17 wording remains superseded by slice-11 service SoT.

**Queue §4 vs §13:** Entry 4 says a move out of `running` closes the current attempt as withdrawn when attempts already exist. Entry 13 also names block as its own writer. Locked interpretation: leave into `blocked` closes with `outcome: 'blocked'`; every other leave-from-`running` that is not `completeCard` closes with `outcome: 'abandoned'`; only `completeCard` yields `outcome: 'completed'`. Entry 4’s “withdrawn” wording is satisfied by `abandoned` for non-block leaves; for `blocked`, entry 13’s distinct outcome wins.

1. **Own run fields — never overload `completionSummary` / review fields**: `TaskCard.runAttempts?: readonly CardRunAttempt[]` (omit when empty / never present). Each attempt is its own object. Structured handoff lives on the **completed** attempt as `handoff?: CompletionHandoff` (JSON object), not inside `completionSummary` and not as review fields. Card-level `completionSummary` remains the plain-text Done summary set only by `completeCard` (unchanged ownership).

2. **`CardRunAttempt` shape** (all string times are caller `nowIso` / prior start stamps; no domain clocks):
   - `startedAtIso: string` — required; set when the attempt opens on successful `startCardSession`.
   - `endedAtIso?: string` — omitted while open; set when the attempt closes.
   - `outcome?: RunOutcome` — omitted while open; set on close. Locked enum (exactly three): `'completed' | 'blocked' | 'abandoned'`.
   - `summary?: string` — omitted while open / when no reason text; set on close when text exists (verbatim; trim only for emptiness checks where required).
   - `sessionId?: string` — set from start input when the attempt opens (verbatim); preserved on close.
   - `handoff?: CompletionHandoff` — only when `outcome === 'completed'` and a handoff object was supplied; omit otherwise. Parse rejects `handoff` present with any other outcome / with open attempt (`Invalid task record: malformed fields`).
   - `CompletionHandoff` = `Readonly<Record<string, unknown>>` with no required keys. Recommended product keys (documented, not schema-enforced): `changedFiles`, `howVerified`, `remainingRisk`. Arbitrary extra keys kept. Non-object handoff (null/array/primitive) → domain error `Completion handoff must be an object`. Nested values stored as given; board never scans or redacts secrets. Empty object `{}` is a valid object and is stored when the caller sends it.

3. **Open vs closed attempts**: At most one open attempt per card. If any attempt lacks `endedAtIso`, it MUST be the **last** array element; otherwise `Invalid task record: malformed fields`. More than one open → same malformed error. Closed attempts (`endedAtIso` set) MUST include `outcome` ∈ enum; open attempts MUST omit `outcome` / `summary` / `handoff`. Open attempts are created **only** by successful `startCardSession` (append `{ startedAtIso: nowIso, sessionId: input.sessionId }`). Plain `moveCard` into `running` does **not** open an attempt. On leave-from-`running`: if an open attempt exists, close it; if none exists (legacy `running` with no/empty `runAttempts`, or `running` entered via plain `moveCard`), do **not** append a synthetic row and do **not** throw solely for a missing open attempt.

4. **When rows are written / closed**:
   - **Start** (`startCardSession` success): append open attempt; set card `assigneeSessionId` to the new session id (verbatim). Prior closed attempts keep their own `sessionId`.
   - **Complete** (`completeCard`): see re-complete algorithm in §4a. Sets card `completionSummary`; moves to `done` with existing cascades/gates.
   - **Leave to `blocked`** via `moveCard` from `running`: close open attempt (if any) with `outcome: 'blocked'`, `endedAtIso: nowIso`, `summary` omitted (no reason yet). Slice 14’s typed `blockCard` will require a reason and set `summary`; this slice only prepares the outcome.
   - **Other leave-from-`running`** (plain `moveCard` to any non-blocked column including raw `done`/`review`/`todo`/…, and `requestReview`): close open attempt (if any) with `outcome: 'abandoned'`, `endedAtIso: nowIso`. Summary: `requestReview` → review summary verbatim; plain `moveCard` (including raw `running`→`review` without creating `reviewSummary`) → `summary` omitted. Raw human `moveCard` to `review` stays allowed under review-handoff parity and does not set `reviewSummary`.
   - **Only `completeCard` yields `completed`**. Raw `moveCard` to `done` from `running` closes as `abandoned` (and still moves to done without `completionSummary` — existing raw parity). Product UI never uses that raw path for Done.
   - **Return-from-review / heartbeat / filters / comments / link parents**: do **not** open or close attempts.
   - **Unassign (`clearCardAssignee`)**: does **not** delete `runAttempts`. If an open attempt exists, reject with `Card has an open run attempt; leave running first` (no write). If all attempts are closed (or absent), clear project+session as today and preserve `runAttempts`.

4a. **Complete / re-complete algorithm** (single locked path for `completeCard` — every successful complete that should carry handoff lands on a `completed` attempt row):
   1. Validate blank summary → `Completion summary is required`; if `handoff` key present and not a plain object → `Completion handoff must be an object`.
   2. Run existing `moveCardInternal(..., 'done', allowSameColumn: true)` open-parent / missing-card path.
   3. Set card `completionSummary` to verbatim `summary`.
   4. Attempts (exactly one of):
      - **Open exists** → close it as `completed` with `endedAtIso: nowIso`, `summary`, and `handoff` present only when input included `handoff` (else omit `handoff` on that attempt). Emit `card.run_ended`.
      - **Else last attempt has `outcome === 'completed'`** (re-complete) → replace that attempt’s `summary`; if input included `handoff`, replace `handoff` (including `{}`); if input omitted `handoff`, **omit** `handoff` on that attempt (clear — no merge). Do **not** emit `card.run_ended`.
      - **Else** (no open attempt and no prior `completed` attempt — e.g. `start`→`requestReview` abandoned→complete from `review`, or legacy card) → **append** a closed attempt `{ startedAtIso: nowIso, endedAtIso: nowIso, outcome: 'completed', summary, sessionId?: card.assigneeSessionId if set, handoff?: if input included }`. Emit `card.run_ended`. This guarantees every successful `completeCard` yields a `completed` row that can hold handoff (queue §13).
   5. Events: always emit `card.completed` with the new summary; then `card.run_ended` when step 4 says so; then primary `card.moved`; then cascades.

5. **Multi-attempt restart (unlocks slice-10 deferral)**: Replace `validateCardReadyToStart` check 3. Old: any `assigneeSessionId` → `Card already has session: <id>`. New: if last `runAttempts` entry exists and lacks `endedAtIso` → `Card already has an open run attempt`. A `ready` card that left `running` (attempt closed, prior `assigneeSessionId` still present) **may** start again; new session overwrites `assigneeSessionId`; prior attempts keep their `sessionId`. UI copy in `section.card-session` when `columnId === 'ready'` and `assigneeSessionId` is set: replace «Unassign to clear session before starting again» with exact English string `Prior session is kept; Start opens a new run`. Opening an existing session while `columnId === 'running'` stays as today.

6. **Structured handoff on `completeCard`**: `CompleteCardInput` gains optional `handoff?: CompletionHandoff`. Service wire `{ type:'completeCard', input:{ id, summary, handoff? } }` — no `nowIso`; if `handoff` present must be object else `Invalid apply wire` (or domain error after well-typed object check). Plugin `kanban_complete` accepts optional `handoff` object; local reject non-object; blank summary still local-reject before HTTP. Empty `{}` on wire is stored. Human UI does **not** send the `handoff` key when all three prompt fields are blank (does not send `{}`).

7. **Parent context at child start**: `buildSessionStartPrompt` keeps existing header/`Parents:` list. After the header section (before Description), for each parent from `parentCardsOf` in `parentIds` order, emit a parent-run block when either (a) the parent has at least one attempt with `outcome === 'completed'` — use the **last** such attempt’s summary + handoff, or (b) fallback: no such attempt, but parent has `completionSummary` set and `columnId` is `done` or `archived` — use that summary and omit Handoff. Format:
   ```
   Parent run (<id> "<title>"):
   Summary: <text>
   Handoff:
   <JSON.stringify(handoff, null, 2)>
   ```
   Skip the `Summary:` line when summary is absent; skip the `Handoff:` block when handoff is absent. Handoff serialization is exactly `JSON.stringify(value, null, 2)` (UTF-8). If the full prompt exceeds `GUEST_ATTACH_TEXT_MAX` after build, existing `validateStartSessionInput` rejects before `host.startSession` with the living oversize error — **no silent truncate**, no omitting Handoff as a soft fallback.

   Show API / `kanban_show`: each parent object gains optional `lastCompletedRun?: { summary?: string, handoff?: CompletionHandoff }` using the same last-completed-attempt (any parent column) or `completionSummary`-fallback (done/archived only) rule (omit when neither applies; never null). Keep existing parent `completionSummary?` for Done/archived. Card show JSON includes top-level `runAttempts` when set (omit when absent). Plugin `kanban_show` formats card run attempts (oldest→newest) and each parent’s `lastCompletedRun` after the existing parents block; handoff text only inside those structures — no top-level card `handoff` field.

8. **Bulk same-summary rule**: Queue forbids closing a batch with one shared summary. Slice 19 owns multi-select complete. This slice locks: every `completeCard` call carries its own `summary` (already required); no batch apply API is added. Specs record the product rule for slice 19.

9. **UI (panel + page)**:
   - `section.card-runs` after `section.card-review` and before `section.card-dependencies` (view mode only; omitted in edit). Lists attempts oldest→newest (outcome, times, summary, handoff JSON when present). Exclude from allowed-controls like session/review/deps.
   - Human Done path mirrors review prompt and **bypasses** `section.card-move` / `CONFIRMED_MOVE_COLUMNS` for `done`: drag or Move-to targeting `done` MUST NOT open the generic move confirmation; it opens `div.card-complete-prompt` (title `Complete card`, textarea `.card-complete-prompt-summary`, optional fields `.card-complete-prompt-changed-files` / `.card-complete-prompt-how-verified` / `.card-complete-prompt-remaining-risk`, Confirm / Cancel, error `.card-complete-prompt-error`). Confirm → `onCompleteCard(cardId, summary, handoff?)` → apply `completeCard` (not raw `moveCard`). Cancel no-op. Blank summary stays in prompt. In-flight disables Confirm; apply failure keeps draft + error. Closing detail cancels prompt. Intercept applies from **any** source column targeting `done`. Handoff assembly: include only keys whose trimmed field text is non-empty (`changedFiles` / `howVerified` / `remainingRisk`); if the resulting object has no keys, omit the `handoff` argument entirely (do not send `{}`). `blocked` and `archived` stay on the existing move-confirmation path. Raw `POST /v1/apply` `moveCard` to `done` remains.
   - Leave-running via drag to other columns: domain `moveCard` closes attempt per §4.
   - Guest writes only via `applyAndSave`; **zero** `saveBoard(`; single service write helper unchanged.

10. **Events** (attempt rows also live on the card; journal mirrors timeline — **handoff is not duplicated on events**):
    - `card.run_started` `{ kind, cardId, sessionId, timestamp }` — all required; `sessionId`/`cardId` non-empty trim verbatim.
    - `card.run_ended` `{ kind, cardId, outcome, timestamp, summary? }` — `outcome` one of the three literals; optional `summary` when set; **no `handoff` field** (handoff only on `runAttempts` + UI `section.card-runs` + show/prompt).
    - Malformed `card.run_*` → reject deserialize of the event log with `Invalid event record: malformed fields` (same style as other kinds).
    - Per-command append order:
      - `startCardSession`: `card.session_started`, then `card.run_started`, then `card.moved`.
      - `completeCard` closing an open attempt: `card.completed`, then `card.run_ended`, then primary `card.moved`, then cascades.
      - `completeCard` without closing an open attempt (re-complete patch / legacy): `card.completed`, then primary `card.moved`, then cascades (no `run_ended`).
      - `requestReview`: `card.run_ended` (if open closed), then `card.review_requested`, then `card.moved`.
      - `moveCard` leaving `running`: `card.run_ended` (if open closed), then `card.moved`, then cascades when applicable.
    - `cardEvents.ts` labels: `Run started`; `Run ended (completed|blocked|abandoned)` plus `: ${summary}` when summary present. For abandoned closes that carry a review summary, the summary text is enough context (no fourth outcome).
    - Included in `eventsForCard` by `cardId`.

11. **Store / canonical keys**: Parse `runAttempts` as optional array with rules in §2–3; empty array on disk → omit on serialize. Unknown task keys stripped on serialize. Canonical task key order: `…, completionSummary, reviewSummary, reviewReturnReason, runAttempts, parentIds`.

12. **Service / plugin counts**: `APPLY_TYPES` stays **16** (extend `completeCard` wire only). Plugin tools stay **8** (extend `kanban_complete` args + show formatting). Restate those counts in specs. Modified capabilities include `card-assignee` (unassign vs open attempt), `session-start` (gate + prompt + UI copy), `card-move` (leave-running mutates `runAttempts`; restates “Move out of running” scenario), `agent-board-tools`, `board-service`, `board-persistence`, `card-editing`, `board-columns`, `review-handoff` (additive close-on-leave note only).

13. **card-move leave-running restatement**: Moving out of `running` still preserves assignee project/session ids and other non-run fields as today, **and** may rewrite `runAttempts` by closing the open attempt per §4. The living scenario that only `columnId` and `updatedAtIso` differ is replaced by that rule.

14. **Out of scope**: typed block/unblock + `blockRetryCount` + blocked-attempt required summary (14); dispatcher lease (18) — stale-lease close MUST use `outcome: 'abandoned'` (no fourth outcome in slice 13; changing the enum later requires queue amend); bulk multi-complete same-summary enforcement (19); secret scanning; inventing limits/debounce/hardcodes/implicit defaults; staging foreign dirty files.

### Capabilities, Spec Amendments & Build

- **New**: `run-history`.
- **Modified** (full restatements; keep scenario names where possible): `session-start`, `agent-board-tools`, `board-service`, `board-persistence`, `card-move`, `card-dependencies` (canonical key order + parent-run reads), `card-editing`, `card-assignee`, `review-handoff` (additive leave-running close + event order). `board-columns` unchanged at tile level (no run list on `div.board-card`); run history is detail-only via `card-editing` / `run-history`.
- **Manifest**: no new capabilities; rebuild `panel/*.js`, `service/main.js`, `plugin/index.js`.

### Contract sketch

**Domain errors (exact, additive)**

- `Completion handoff must be an object`
- `Card already has an open run attempt` (replaces session-id restart gate)
- `Card has an open run attempt; leave running first` (unassign while open)
- Existing: `Completion summary is required`, open-parent Done/Review/start messages, `Card not found: <id>`, etc.

**Removed gate text**

- `Card already has session: <id>` is no longer thrown from `validateCardReadyToStart`.

**UI handlers**

- `onCompleteCard(cardId: string, summary: string, handoff?: CompletionHandoff): Promise<BoardState>`
- Display `section.card-runs`; `card-complete-prompt` classes locked above.

## Alternatives Considered

### Alternative A: Overload `completionSummary` / encode handoff as JSON string
- **Approach**: Stuff structured handoff into `completionSummary` or reuse review fields.
- **Pros**: No new fields.
- **Cons**: Forbidden by slices 11–12; breaks show/parent plain-text contract.
- **Why not chosen**: Explicitly disallowed.

### Alternative B: Journal-only attempts (no `runAttempts` on card)
- **Approach**: Derive history only from `BoardEvent` kinds.
- **Pros**: No card schema growth.
- **Cons**: Unstable UI listing; child start scans full journal; conflicts with “list on the card”.
- **Why not chosen**: Queue wants attempts on the card; events stay additive mirrors without handoff payloads.

### Alternative C: Card-owned `runAttempts` + close-on-leave + own handoff object (chosen)
- **Approach**: Append/open on `startCardSession` only; close on complete/block/leave; structured `handoff` on completed attempts; restart when no open attempt; extend prompt/show; product Done uses `completeCard`; unassign blocked while open.
- **Pros**: Matches queue 13, unlocks multi-attempt from slice 10, preserves field ownership, sole-writer path unchanged.
- **Cons**: Touches move/review/complete/start/unassign paths.
- **Why it won**: Only approach that satisfies queue + prior-slice obligations without overloading reserved fields.

## Agreed Approach

Alternative C. One domain module owns run attempts and completion handoff. Panel, page, and plugin go through the host service apply path. Slice 14 will require block reason and set blocked-attempt summaries via typed `blockCard`. Slice 18 stale-lease closes as `abandoned`.

## Key Decisions

- Fields: `runAttempts[]` + per-attempt `handoff`; never overload `completionSummary` / review fields.
- Outcomes: exactly `completed` | `blocked` | `abandoned` (slice 18 stale → `abandoned`).
- Open only via `startCardSession`; close on complete / leave-to-blocked / other leave-from-running; never throw solely for missing open attempt on leave.
- `requestReview` closes as `abandoned` with review summary text; raw move to review omits summary.
- Raw `moveCard` to `done` from `running` → `abandoned`; only `completeCard` → `completed`.
- Complete/re-complete: single algorithm in §4a (close open / patch last completed / append completed after abandoned or legacy); absent `handoff` clears prior handoff on patch; `run_ended` when closing open or appending.
- Restart: open-attempt gate replaces `Card already has session`; UI copy locked.
- Unassign while open attempt → reject with exact error.
- Parent start context: last completed attempt, else `completionSummary` fallback for closed parents; `JSON.stringify(_, null, 2)`; oversize fails closed via living prompt limit.
- Handoff not stored on journal events.
- Human Done: `card-complete-prompt` bypasses move confirm for `done` → `completeCard`; partial handoff keys only when non-blank; `section.card-runs` detail-only placement locked.
- APPLY_TYPES 16 / tools 8 unchanged in count; wire/tool args extended.
- No secret scanning; arbitrary handoff keys kept; `{}` allowed on wire; human UI omits key when blank.
- Bulk same-summary reject deferred to slice 19 with rule recorded.
- Guest apply-only; zero `saveBoard(`; foreign dirty files never staged.

## Open Questions

None.
