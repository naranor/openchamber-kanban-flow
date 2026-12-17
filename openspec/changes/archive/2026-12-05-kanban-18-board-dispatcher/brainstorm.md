## Design Summary

Slice 18 (`kanban-18-board-dispatcher`) adds **automatic dispatch** inside the existing keep-running sole-writer host service: on each **claim pass** it selects `ready` cards with **closed direct parents** (`openParentsOf(board, id).length === 0`), ordered exactly as `cardsInColumn('ready')` / shared `compareCards` (lower priority first, then older `createdAtIso`; missing priority after numbered), skips cards whose `scheduledAtIso` is still in the future relative to `nowIso`, and for each eligible card creates an OpenChamber session via `contributes.sessionControl` + domain apply, moving the card to `running`.

Board-level settings (explicit, omit-when-unset — **no invented product numbers**):

- `maxConcurrentRunning` — global cap of `running` cards on that board. **Unset → claim pass does not start any card** (still may run stale-release when `claimTtlMs` is set).
- `maxConcurrentRunningPerProject` — per-`assigneeProjectId` cap, applied **together with** the global cap only when global is set. Unset → no per-project gate. Per-project alone without global → no claiming (UI states that the global cap is required).
- `dispatchFailureLimit` — after this many consecutive start failures, **park** through the **same** typed-block path as slice 14 (`blockCard` with `blockType: 'needs_input'`, reason = last error). Same-reason streak may land in `triage` instead of `blocked` per slice 14. Unset → never park; also **do not write/increment** `dispatchFailureCount`.
- `claimTtlMs` — max age of a claim without a fresh heartbeat; stale claim returns the card to `ready` via dedicated domain command (below). Unset → never stale-release.

Claim lease clock for a `running` card:

- With an open run attempt: latest `card.heartbeat` event with `timestamp >= attempt.startedAtIso`, else `attempt.startedAtIso`.
- With **no** open attempt (legacy / plain move into running): use `card.updatedAtIso` when `claimTtlMs` is set so concurrency slots cannot stick forever.

No lease fields on the card (slice 11).

Multi-board: each catalog entry has its own settings; passes are keyed by `boardSlug`. Guests edit settings and schedule through service apply. Live board (16) keeps owning `board-changed` reload; this slice does not re-own reload.

Authoritative goal text: working-tree `openspec/goals/hermes-kanban-board/queue.md` entry 18 (queue term `scheduled_at` maps to persisted camelCase `scheduledAtIso`), plus locked notes from archived kanban-08/10/11/13/14/16/17.

## Alternatives Considered

### Alternative A: Separate dispatcher process / second store

- **Approach**: New process or SQLite/queue file independent of `board-document.json`.
- **Pros**: Isolation from HTTP apply latency.
- **Cons**: Goals `design.md` forbids a second store at slice 18; sole writer is the service since slice 11.
- **Why not chosen**: Conflicts with locked architecture.

### Alternative B: Guest-only auto-start while a surface is open

- **Approach**: Panel/page starts sessions like manual Start; service stays apply-only.
- **Pros**: Reuses guest `startHostSession` verbatim.
- **Cons**: Queue requires the **service** to claim; closed panel stops the queue.
- **Why not chosen**: Misses closed-panel obligation.

### Alternative C: Service dispatcher + board settings + sessionControl (chosen)

- **Approach**: Domain pick/order/stale helpers; service orchestration on existing catalog mutex for reads/writes only; `sessionControl` for `sessions.start`; wake via post-apply enqueue + `POST /v1/dispatcher/tick`; no invented cron.
- **Pros**: Matches queue 18 and prior slice gates; explicit unset semantics; multi-board.
- **Cons**: Idle TTL without apply/tick traffic needs a later user-approved `service.schedule` cron.
- **Why it won**: Only approach that keeps sole-writer dispatch without hardcodes or a second store.

## Agreed Approach

Alternative C. Slice 18 owns dispatcher selection/ordering, concurrency gates, `scheduledAtIso`, start-failure counting and park (via slice-14 `blockCard`), claim TTL from heartbeat (or attempt start / `updatedAtIso`), service-side session start, guest UI for board dispatcher settings and card schedule, `setBoardDispatcherSettings` / `setCardSchedule` apply types, and `POST /v1/dispatcher/tick`. It does not invent numeric defaults, does not add `service.schedule` until a cron is user-approved, and does not re-own live reload.

## Key Decisions

### Manifest and living-spec deltas

- Add `contributes.sessionControl: {}` (no `content` / `answers`). Guest `capabilities` remain `['sessions', 'prompt', 'model']`.
- Keep `service.keepRunning: true`. Do **not** add `service.schedule` in this slice.
- **MODIFY** `board-service`: allow `sessionControl`; extend `APPLY_TYPES` with `setBoardDispatcherSettings` and `setCardSchedule`; add `POST /v1/dispatcher/tick`; keep “no `schedule`” until a later approved cron.
- **MODIFY** `board-columns` source purity: allow `sessions.start` / service-host session calls only under `src/service/**` (single adapter, e.g. `src/service/hostSessions.ts`); guest path stays `src/host/sessions.ts` only for `HostClient.startSession`.

### Board and card fields (omit-when-unset)

```ts
// BoardState — top-level, NEVER inside BoardFilters
maxConcurrentRunning?: number;           // positive integer
maxConcurrentRunningPerProject?: number; // positive integer
dispatchFailureLimit?: number;           // positive integer
claimTtlMs?: number;                     // positive integer milliseconds

// TaskCard
scheduledAtIso?: string;                 // ISO-8601; queue “scheduled_at”
dispatchFailureCount?: number;           // omit when 0; only when limit is set
```

- Serialize/deserialize: reject non-positive / non-integer caps/limits/TTL; invalid ISO for `scheduledAtIso`.
- Lowering caps does not stop already running sessions.

### Selection and ordering (pure domain)

1. Claim only when `maxConcurrentRunning` is set; otherwise skip claiming (stale-release may still run).
2. Candidates: `ready`, `openParentsOf.length === 0`, and (`scheduledAtIso` absent OR `scheduledAtIso <= nowIso`).
3. Order: identical to filtering `cardsInColumn(board, 'ready')` by the eligibility predicate (reuse `compareCards`).
4. Caps: `runningCount < maxConcurrentRunning`; if per-project set, also `runningCountFor(projectId) < maxConcurrentRunningPerProject`. Missing project fails `validateCardReadyToStart` and is not claimed.

### Service session start contract (vs guest Start)

| Concern | Guest (slice 10) | Dispatcher (slice 18) |
|--------|------------------|------------------------|
| Prompt | `buildSessionStartPrompt` | **Same** |
| Ready gate | `validateCardReadyToStart` | **Same** (includes `openParentsOf`) |
| Text limits before host | `validateStartSessionInput` / `GUEST_ATTACH_*` | **Same guest upper bounds** before `sessions.start` (no silent use of larger `SERVICE_PROMPT_MAX`) |
| Host API | `HostClient.startSession` + `worktree: true`, provider attach URL | `ServiceHost.sessions.start({ prompt, projectId, title })` via `sessionControl`; host returns `{ sessionId, directory }`. SDK `ServiceSessionStart` has **no** `worktree` flag — intentional API difference; queue “как Старт” means same domain gates, prompt, and `startCardSession` outcome, not the guest HostClient wire |
| Link / sent warnings | Surfaced on card | Not applicable on service path; success still applies `startCardSession` |
| Project catalog preflight | `ProjectsState` | **Non-goal** to mirror; unavailable project surfaces as host start failure |
| Concurrent guest Start | `inFlightStarts` lock | Re-validate under mutex before apply; skip if card left ready / gained open attempt / already has `assigneeSessionId` |

### Start failure / orphan phases

1. Preflight / text-limit failure **before** `sessions.start`: card stays `ready`; if `dispatchFailureLimit` set → increment `dispatchFailureCount`; else leave count untouched.
2. `sessions.start` throws / no `sessionId`: same as (1).
3. `sessionId` obtained but `startCardSession` apply fails: card stays `ready`; error content MUST include orphan `sessionId` (and `directory` when present); if limit set → increment `dispatchFailureCount` (prevents infinite re-claim creating more orphans without park).
4. When limit set and `dispatchFailureCount >= dispatchFailureLimit` → `blockCard` `{ blockType: 'needs_input', reason: <last error> }` (slice 14 triage-on-same-reason applies).
5. Successful `startCardSession` (dispatcher or manual) omits/resets `dispatchFailureCount`.
6. Zero inner retry loops in one pass beyond continuing to the next candidate.

### Stale release (`releaseStaleDispatchClaim`)

Dedicated domain command (MUST NOT be raw `moveCard`):

- Preconditions: card `running`; lease age `> claimTtlMs` when that setting is set.
- Close open attempt (if any) as `abandoned` with **no** `summary` key; if no open attempt, still move to `ready` without synthesizing a run row.
- Set `columnId: 'ready'`, **omit** `assigneeSessionId` (differs from drag leave-running, so the card can be claimed again under `validateCardReadyToStart`), preserve `assigneeProjectId`.
- **Do not** increment `dispatchFailureCount`.
- **Non-goal**: host `sessions.stop` / terminate of the orphaned OpenChamber session (board-only release). Document orphan risk. SDK prompt quota 60/hour: 429 treated as host start failure, no silent retry.

### Wake / pass triggers (no invented interval)

- **Claim+stale pass** after mutating apply that changes readiness or running capacity (create into ready, set/clear assignee on ready, `updateCard` priority on ready, move/cascades, start, complete, block, unblock, link/unlink, `requestReview`, `returnFromReview`, dispatcher settings, schedule, triage composites that move columns, etc.). **Exclude** comment-only and other board-deep-equal mutations.
- **Stale-only pass** after `heartbeatCard` (advances lease clock; does not claim).
- `POST /v1/dispatcher/tick` `{ boardSlug? }`: one slug or every catalog entry that is **not archived**; unknown slug → same error as document routes; missing document → same 404 as apply.
- Mutex: hold catalog mutex only for read/write/apply. **Host `sessions.start` runs outside the mutex** (snapshot → start → apply under mutex). Coalesce at most one pending pass per `boardSlug` per wave; no recursive pass scheduling from mid-pass without coalesce.

### Guest UI

- Board settings: edit the four optional dispatcher numbers (empty = unset) via `setBoardDispatcherSettings`.
- Card detail: `scheduledAtIso` via **`setCardSchedule`** `{ id, scheduledAtIso: string | null }` (`null` clears / omits). **MUST NOT** extend `updateCard`.
- Both panel and page.

### Non-goals

- Invented defaults for concurrency, TTL, failure limit, poll interval, or cron.
- Fourth run outcome for stale (`abandoned` only).
- Lease fields on cards; `sessions.stop` on stale; project-list mirror on service; attachments/bulk/goal-loop.
- Foreign dirty staging.

## Open Questions

1. **Idle wake**: Acceptance for `claimTtlMs` / claiming with zero apply traffic requires either manual/`tick` traffic or a later **user-approved** `service.schedule` cron. Slice 18 verify MUST exercise tick and post-apply wakes; it MUST NOT assert unattended idle TTL without an approved schedule. Recommended cron string is not installed until the user explicitly approves existence and value.
