## Context

Slices 11–17 delivered the sole-writer keep-running service, agent tools, multi-board, live status, run history, typed blocks, and triage. Manual «Старт» (slice 10) still owns session creation on the guest. Queue §18 moves claiming into the service without a second store.

Living counts today (post-17): `APPLY_TYPES` length **25**, `BoardCommand` primitives **22**, plugin tools **12**, capabilities `['sessions','prompt','model']`, service has `keepRunning: true` and no `sessionControl` / `schedule`.

Constraints: no hardcodes / implicit defaults / unapproved limits; foreign dirty never staged; guests talk only via `host.serviceRequest`; service never calls a model; live reload owned by slice 16.

## Goals / Non-Goals

**Goals:**
- Service claim+stale / stale-only passes with board-configured caps, TTL, failure park.
- Reuse `validateCardReadyToStart`, `buildSessionStartPrompt`, guest `GUEST_ATTACH_*` preflight bounds, `startCardSession`, `blockCard`, run-history leave close.
- `sessionControl` + service session adapter; tick route; guest settings/schedule UI on both surfaces.
- `APPLY_TYPES` 25→27; `BoardCommand` 22→25.

**Non-Goals:**
- Invented numeric defaults or `service.schedule` cron (recommend only until user yes).
- `sessions.stop` on stale; project-list mirror; fourth run outcome; lease fields on cards.
- Bulk/attachments/goal-loop; re-owning `board-changed` reload; foreign dirty staging.

## Decisions

### 1. Manifest

- `contributes.sessionControl: {}` (no content/answers).
- Capabilities array unchanged. No `service.schedule`.
- Rebuild service + panel (+ plugin if show/allowlist tests require).

### 2. Fields and commands

```ts
// BoardState (top-level)
maxConcurrentRunning?: number;
maxConcurrentRunningPerProject?: number;
dispatchFailureLimit?: number;
claimTtlMs?: number;

// TaskCard
scheduledAtIso?: string;
dispatchFailureCount?: number; // omit when 0; write/increment only when dispatchFailureLimit set
```

| Command | Kind | Notes |
|---------|------|-------|
| `setBoardDispatcherSettings` | BoardCommand + wire | Partial patch of four optional numbers; empty/null clears that key; reject non-positive/non-integer with board-persistence error style |
| `setCardSchedule` | BoardCommand + wire | `{ id, scheduledAtIso: string \| null }`; invalid ISO → error, no write |
| `releaseStaleDispatchClaim` | BoardCommand only | Service pass; not in APPLY_TYPES |

Events: `board.dispatcher_settings_set`, `card.schedule_set`. Stale with open attempt: `card.run_ended` (abandoned, no summary) then `card.moved` running→ready. Stale without open attempt: only `card.moved` (no synthetic run row).

### 3. Pass orchestration

Candidate preconditions: `columnId === 'ready'`, `openParentsOf(board,id).length === 0`, (`scheduledAtIso` absent OR `<= nowIso`). Order = `cardsInColumn` / `compareCards` among eligibles.

```
enqueuePass(slug, mode: 'claim+stale' | 'stale-only')
  coalesce pending per slug
  under mutex: load board
  if claimTtlMs set: release each running card whose lease age > claimTtlMs
    lease = latest card.heartbeat with timestamp >= openAttempt.startedAtIso
            else openAttempt.startedAtIso
            else (no open attempt) card.updatedAtIso
  if claim+stale and maxConcurrentRunning set:
    for each candidate while capacity:
      preflight validateCardReadyToStart + buildSessionStartPrompt + GUEST_ATTACH_* bounds
      snapshot → release mutex → sessions.start({ prompt, projectId, title })
      → acquire mutex → revalidate:
        skip (no increment, next candidate) if not ready / open attempt / assigneeSessionId set / no longer eligible
        else startCardSession or record failure/park (orphan message if sessionId known)
```

Wake matrix:
- **claim+stale**: create→ready; set/clear assignee on ready; `updateCard` when priority changes on a ready card; move/cascade; `startCardSession`; complete; block; unblock; `linkCardParent`/`unlinkCardParent`; `requestReview`; `returnFromReview`; settings; schedule; triage composites changing columns.
- **stale-only**: `heartbeatCard`.
- **neither**: comment-only / other board-deep-equal applies.
- **tick**: Bearer like other routes; `{ boardSlug? }`; all non-archived or one; unknown slug / missing doc → same errors as `/v1/document`.

### 4. Caps and failures

- Claim requires `maxConcurrentRunning`. Per-project gate only with global. Lowering caps does not stop running. Park destination follows slice-14 `blockCard` rules (`blocked` or `triage`).
- Failure phases when `dispatchFailureLimit` set (else no count writes):
  1. Pre-host / text-limit fail → stay ready, increment.
  2. Host start fail / no sessionId → stay ready, increment.
  3. sessionId ok, apply fail → stay ready, increment, error MUST include orphan `sessionId` (+ `directory` when present).
- At count ≥ limit → `blockCard` needs_input with last error. Successful start clears count. No inner retry of same card in one pass.

### 5. Stale vs moveCard

`releaseStaleDispatchClaim` omits `assigneeSessionId` (restartable). Raw `moveCard` leave-running still preserves session id. No host session stop (orphan accepted).

### 6. Guest UI

- `section.board-dispatcher-settings` inside filters strip after auto-decompose; copy when per-project set without global.
- Card detail schedule → `setCardSchedule`.
- `holdsDrafts` while settings/schedule busy.

### 7. Named queue rules (limits)

All four board numbers and card schedule are **user-set board data**, not code defaults. Unset = that aspect off. Poll/cron: **recommended only**, not installed.

## Risks / Trade-offs

- [Idle board, no tick/apply] → TTL/claim stall until approved schedule or manual tick → verify policy.
- [No worktree flag on ServiceSessionStart] → intentional SDK gap vs guest → document in session-start delta.
- [Orphan sessions] → error includes sessionId; no stop API in scope.
- [SDK 60 prompts/hour] → 429 = start failure; no silent retry.
- [Long start outside mutex] → revalidate under mutex before apply.

## Migration Plan

Additive omit-when-unset fields; old documents load unchanged. Rollback removes sessionControl + pass code.

## Open Questions

None. Recommended later: user-approved `service.schedule` cron for unattended wakes.
