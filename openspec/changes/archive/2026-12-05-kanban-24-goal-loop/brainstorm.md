## Design Summary

Slice 24 (`kanban-24-goal-loop`) adds an optional **goal loop** on a card: a **goal flag** and an optional **move limit**. While the flag is on, after each **worker turn** on the linked session, an **open** board surface (panel or page) calls guest `host.generate` (reuse `generateText` from slice 17) as a **judge** that compares the turn text to the card title and description. Match unlocks ordinary `done` / `review` commands. No match with no limit (or under the limit) continues the same session via service `sessions.send`. Limit reached or judge “unreachable” → `blocked` with the judge reason; unreachable cards MUST NOT go to `done`. Generate failure or unavailability leaves **`goalJudgeStatus: 'pending'`** and a waiting event; the next open of that board retries. A closed board never calls the judge. Tenant and runtime-pin fields stay preserved.

Authoritative product text: working-tree `openspec/goals/hermes-kanban-board/queue.md` entry 24. Locked architecture from goals `design.md`: judge = open-board `host.generate`; service does not call a model; pending when a judge call fails or cannot finish. Lineage: 11 sole writer, 15 `boardSlug`, 16 live activity (display + turn signal, still no auto-done), 17 guest generate, 18 dispatcher (running slots / wakes), 22 tenant preserve, 23 pin preserve.

**SDK facts (`@openchamber/sdk` 2.8.2 — inspected):**

- Guest `host.generate` already declared (`model`); thin adapter `src/host/generate.ts`.
- Service `sessions.send(sessionId, prompt)` needs `contributes.sessionControl` (already `{}`).
- Service `sessions.lastReply(sessionId)` needs `sessionControl: { content: true }` (adds `transcript`). Return shape is `{ reply: string | null }` — **no timestamp or reply id**.
- Guest has no `lastReply` / `sessions.send`.
- Live guest already sees session `activity` / `outcome` via `listSessions` + `onSessions` (slice 16); session end still MUST NOT alone move columns.

**Queue §24 interpretation (locked without editing queue.md):**

| Queue phrase | Locked meaning |
|--------------|----------------|
| Goal flag + move limit | Optional `goal: true` and optional positive integer `goalMoveLimit` on `TaskCard`; omit when unset/cleared. |
| “After a worker turn” | Open guest detects a `running` goal card’s linked session becoming **idle**, then loads `sessions.lastReply`. A turn is judged only when `reply` is a non-empty string whose SHA-256 hex digest differs from `goalLastJudgedReplyHash`. |
| “Предел не выбран / предел выбран” | Absent `goalMoveLimit` = unlimited continues on non-match. Present limit = budget of judged turns: after increment, a `continue` verdict with `goalMoveCount >= goalMoveLimit` blocks (no send). Example: `limit=1` → first non-match blocks; `limit=3` → two successful continues allowed, third non-match blocks. This is the locked reading of “предел ходов” as a numeric budget (not “any set limit ⇒ first non-match blocks regardless of value”). |
| Compare turn to title/description | Judge prompt includes title, description, and last-reply text. |
| Match → may `done`/`review` | Domain sets `goalJudgeStatus: 'match'`; `completeCard` / `requestReview` / moves into `done`/`review` succeed only when goal is off **or** status is `match`. Plugin uses the same domain gates. |
| No match → another turn | Service `sessions.send` with continue prompt; card stays `running` on the **same** open run attempt (no new `startCardSession`). |
| Unreachable → blocked, never `done` | Verdict `unreachable` → `blockCard` (`needs_input`) with reason; never set match. |
| Generate error → waiting event, retry on open | Set `goalJudgeStatus: 'pending'`, append `card.goal_judge_pending`; no complete/block/continue; next open retries. |
| Closed board does not judge | No guest generate while no surface for that selected `boardSlug` is mounted; service never generates. Unread idle replies while closed are **not** pre-written as pending; mount catch-up runs generate (reconciles goals `design.md` “pending” with queue: pending is for failed/unfinished judge calls; closed-board unread is catch-up, not a silent service write). |

**Intentional product clarifications:**

1. **Card fields (omit-when-unset)**  
   - `goal?: true` — store only when enabled; clear → omit.  
   - `goalMoveLimit?: number` — positive integer (≥ 1) when set; absent = unlimited continues.  
   - `goalMoveCount?: number` — judged turns on the current open run attempt; omit when 0.  
   - `goalJudgeStatus?: 'match' | 'pending'` — **single SoT** for waiting/unlock; omit = idle (not waiting, not matched). There is **no** separate `goalJudgePending` boolean.  
   - `goalLastJudgedReplyHash?: string` — lowercase hex SHA-256 of the exact lastReply string already handled (judge applied or continue send succeeded). Omit when none.  
   - Canonical task key order after pin: `…, tenant, skills, model, modelProvider, goal, goalMoveLimit, goalMoveCount, goalJudgeStatus, goalLastJudgedReplyHash`.  
   - Human `updateCard`: optional `goal?: boolean | null`, `goalMoveLimit?: number | null` only; absent preserves; null/false/empty clears. Runtime fields (`goalMoveCount`, `goalJudgeStatus`, `goalLastJudgedReplyHash`) are domain/service-only.  
   - Clearing `goal` clears all goal_* runtime fields and `goalMoveLimit`; MUST NOT wipe tenant/pin.  
   - All non-update commands MUST preserve goal + tenant + pin keys (spread pattern from slices 22/23).

2. **Open run attempt + reset**  
   - “Open attempt” = the open `runAttempts` entry created by `startCardSession` (manual or dispatcher).  
   - **Reset** `goalMoveCount`, `goalJudgeStatus`, `goalLastJudgedReplyHash` when: a new run attempt opens; the card leaves `running` without a successful goal-gated complete (including block, stale release to `ready`, request-review, manual move out of `running`); or `goal` is cleared.  
   - **Clear match only** (keep count/hash as already reset rules apply) when return-from-review or unblock brings the card back without a new attempt — match MUST NOT survive into a later `ready`/`todo` life; require a new judge after the next start.  
   - While `goalJudgeStatus === 'match'`, guest MUST NOT start another judge/catch-up for that card until status is cleared.

3. **Judge algorithm (order locked)**  
   For a new unread non-empty reply:  
   1. Guest `generateText` → parse verdict.  
   2. On parse/host failure → set `pending`, event, stop.  
   3. On success, apply wire `applyGoalJudge` with `{ boardSlug, cardId, verdict, reason, replyText }` (service hashes `replyText`).  
   4. Domain always does `goalMoveCount = (goalMoveCount ?? 0) + 1` first for successful verdicts.  
   5. `match` → set status `match`, clear pending, store hash, event `card.goal_judged`.  
   6. `unreachable` → store hash, clear pending, `blockCard` with reason (no send).  
   7. `continue` → if `goalMoveLimit` is set AND `goalMoveCount >= goalMoveLimit` → store hash, clear pending, `blockCard` with reason (no send); else clear pending, **then** `sessions.send` outside mutex; **store hash only after successful send**. Send failure → append `card.goal_continue_failed`, leave `running`, leave hash **unset** for this reply so the next open can retry continue **without** re-calling the judge (guest sees lastReply hash ≠ stored hash but a continue-failed marker / or re-apply continue-only path). Locked retry: on open, if lastReply hash has no stored hash and last domain event for card is `card.goal_continue_failed` for that reply text, retry `sessions.send` only (no generate).  

4. **Empty lastReply**  
   Idle + `reply === null` / empty string → **not** a turn: do not generate, do not set pending, do not change columns; wait for a later idle with non-empty reply (or pending retry if already pending from a prior failed generate).

5. **Pending when card left `running`**  
   Retry generate only if card is still `running` with `assigneeSessionId`. Otherwise clear `goalJudgeStatus` pending without generate.

6. **Enable goal on an already-`running` card**  
   On the `updateCard` that first sets `goal: true`, service/domain stamps `goalLastJudgedReplyHash` from current `sessions.lastReply` when non-empty **without** calling generate (skip historical turn). Only later distinct replies are judged.

7. **Guest vs service (explicit)**  
   - **Judge LLM**: guest only, both panel and page, for the **selected** `boardSlug` (“открытая доска” = selected board on a mounted panel/page, same as triage).  
   - **lastReply**: `POST /v1/session/last-reply` body `{ boardSlug, cardId }` → `{ reply: string | null }` (auth as other `/v1/*`). Service reloads card; requires `running` + `assigneeSessionId`; else error.  
   - **Continue send**: post-write side effect of `applyGoalJudge` continue path via `sessions.send` in `src/service/**` only.  
   - Service / plugin **never** call a model.  
   - Concurrent surfaces: first successful hash write wins; others refresh via `board-changed` and skip when hash already matches.

8. **Multi-board (explicit)**  
   - Routes, apply, events, in-flight judge maps: per `boardSlug`.  
   - Only selected board runs catch-up / turn-triggered judge. Switching selection abandons in-flight generate (no late apply) but keeps persisted `goalJudgeStatus: 'pending'`.

9. **Dispatcher interaction (explicit)**  
   - Continue MUST NOT claim / `startCardSession` / open a new attempt.  
   - Block-from-judge wakes claim+stale like any `blockCard`.  
   - No stale-TTL exemption; heartbeat still required.  
   - Cap ↓ does not stop running goal sessions.  
   - Preserve pin + tenant on all goal mutations.

10. **Apply wire**  
    - New type `applyGoalJudge` in `APPLY_TYPES` / domain command of the same name.  
    - Input: `cardId`, `verdict: 'match'|'continue'|'unreachable'`, `reason: string`, `replyText: string` (non-empty). Service injects `nowIso`, hashes reply, applies algorithm above.  
    - No human-facing composite beyond this; pending set via small helper command or the same wire with a `pending` path from guest when generate fails before verdict — guest may call `applyGoalJudgePending` `{ cardId }` **or** include `verdict: 'pending'` — **locked: separate apply type `recordGoalJudgePending`** `{ boardSlug, cardId }` sets status pending + event only.

11. **Manifest**  
    - `sessionControl: { "content": true }` for `sessions.lastReply`. `model` already present. Rebuild panel, service, plugin.

12. **UI / plugin**  
    - Detail (any status): goal checkbox + optional move-limit field; empty → clear limit. Show pending / match. Both surfaces. Create form title-only.  
    - `kanban_show` / show JSON include goal fields when present; `updateCard` / create-wire accept optional `goal` / `goalMoveLimit` (create: no inherit).

13. **Non-goals**  
    - Service-side LLM; guest send/lastReply; auto-done on session end; stale exemption; invented default move limit; product `maxOutputTokens`; push/PR/worktree; foreign dirty staging.

## Alternatives Considered

### Alternative A: Guest judge + service lastReply/send + idle turn signal (chosen)

- **Approach**: Open guest owns `host.generate`; service exposes lastReply fetch and performs `sessions.send` on continue; turn = idle + unread non-empty reply (hash idempotency); pending status for generate failure; domain gates done/review on match.
- **Pros**: Matches queue and goals model boundary; uses real SDK; multi-board and sole-writer safe.
- **Cons**: Needs `sessionControl.content`; dual open surfaces need hash idempotency.
- **Why it won**: Only approach that implements “another turn” and “compare the turn” with existing SDK without service LLM.

### Alternative B: Service calls the model when the board is closed

- **Approach**: Service runs judge itself so closed boards still progress.
- **Pros**: Unattended goal loops.
- **Cons**: Goals `design.md` forbids service model calls; service has no `host.generate`.
- **Why not chosen**: Conflicts with locked architecture.

### Alternative C: Gate only on agent complete/review tools (no idle watch)

- **Approach**: Judge runs only when agent/human requests done/review; “another turn” is refusing the command.
- **Pros**: Smaller surface.
- **Cons**: Queue requires post-turn continue into the session via send, not merely refusing complete.
- **Why not chosen**: Does not satisfy “сессия получает ещё один ход”.

## Agreed Approach

Alternative A. Optional goal flag and numeric move-limit budget on the card. Open guest judges via `generateText` after idle + unread non-empty lastReply (including mount catch-up). Service supplies lastReply and continue `sessions.send`. Match unlocks ordinary done/review while the card remains on that judged running attempt; continue/limit/unreachable follow the locked budget algorithm. `goalJudgeStatus: 'pending'` persists across generate failures until an open surface retries. Closed-board unread replies use catch-up on open (no service-side pending invent). Preserve tenant and runtime pin. Dispatcher does not re-claim running goal cards; continue is not a new start.

## Key Decisions

- Fields after pin: `goal`, `goalMoveLimit`, `goalMoveCount`, `goalJudgeStatus` (`match`|`pending` only), `goalLastJudgedReplyHash` (SHA-256 of reply text; SDK has no reply timestamp).
- Single pending SoT: `goalJudgeStatus: 'pending'` (no boolean twin).
- Apply types: `applyGoalJudge`, `recordGoalJudgePending`.
- Route: `POST /v1/session/last-reply` `{ boardSlug, cardId }` → `{ reply }`.
- Judge = guest `generateText` only; service model-free.
- Turn = idle + non-empty unread reply; empty reply = skip; heartbeat ≠ turn.
- Limit budget algorithm and examples locked in the interpretation table; increment-before-continue-check.
- Continue send stamps hash only after successful `sessions.send`; failed send → `card.goal_continue_failed` + retry send on open without re-judge.
- Match suppresses further judge until cleared; match does not survive leave-`running` / return-from-review / unblock without new attempt rules above.
- Enabling goal on running stamps current reply hash without generate.
- Pending retry only while `running` + session; else clear pending.
- Multi-board: selected `boardSlug` only.
- Dispatcher: no re-claim; block wakes claim+stale; no stale exemption; pin/tenant preserved.
- Manifest: `sessionControl: { content: true }`.
- No invented default limit; no foreign dirty staging.

## Open Questions

None. Limit budget reading, pending SoT, hash idempotency (no SDK timestamp), apply/route names, match lifetime, reset rules, empty reply, send-failure retry, enable-on-running, closed-board vs design reconciliation, guest/service/multi-board/dispatcher splits are locked above.
