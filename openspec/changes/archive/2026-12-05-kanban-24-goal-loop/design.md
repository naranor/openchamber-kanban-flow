## Context

Slices 1–23 deliver the board through runtime pin. Cards have no goal loop. Guest triage already owns `host.generate` via `src/host/generate.ts`. Live board paints session `activity`/`outcome` without mutating columns on session end. Service is the sole writer; `sessions.start` lives under `src/service/**`. Manifest already has `sessionControl: {}` and capability `model`.

Queue §24 requires: goal flag + move limit; after a worker turn an **open** board judges via `host.generate`; match allows ordinary done/review; non-match continues the session or blocks; generate failure leaves a waiting state for retry on the next open; closed board does not judge. Goals `design.md` forbids service-side LLM.

SDK 2.8.2: `sessions.lastReply` → `{ reply: string | null }` (needs `sessionControl.content`); `sessions.send(sessionId, prompt)` under `sessionControl`. Guest cannot call either.

Constraints: no hardcodes / invented defaults / unapproved caps; preserve tenant + pin; sole writer; foreign dirty never staged.

## Goals / Non-Goals

**Goals:**

- Optional goal fields on `TaskCard` with store round-trip and detail edit on panel and page.
- Guest-only judge via `generateText` on selected open `boardSlug`.
- Service lastReply fetch + continue `sessions.send`.
- Domain match gate on complete/requestReview/done|review moves.
- Pending status + continue-failed retry without double-counting.
- Both surfaces; plugin show/create awareness (no `kanban_update` tool).

**Non-Goals:**

- Service-side LLM; guest `sessions.send` / `lastReply`.
- Auto-done / auto-block from raw session end (slice 16 stands).
- Invented default `goalMoveLimit`; product `maxOutputTokens` / timeouts.
- Stale-TTL exemption for goal cards; new claim on continue.
- Push / PR / git worktree / foreign dirty staging.

## Decisions

### 1. Card fields and canonical order

- `goal?: true`, `goalMoveLimit?: number` (≥1), `goalMoveCount?: number`, `goalJudgeStatus?: 'match'|'pending'`, `goalLastJudgedReplyHash?: string` (lowercase hex SHA-256 of reply text), `goalContinueFailedReplyHash?: string` (lowercase hex; set when continue send failed for that reply).
- Omit-when-unset. Single pending SoT = `goalJudgeStatus: 'pending'` (no boolean twin).
- Order after pin: `…, tenant, skills, model, modelProvider, goal, goalMoveLimit, goalMoveCount, goalJudgeStatus, goalLastJudgedReplyHash, goalContinueFailedReplyHash`.
- Human `updateCard`: only `goal` / `goalMoveLimit` among goal keys. Clear goal clears all goal_*.
- Enable goal on already-`running` with `assigneeSessionId`: service side-effect fetches `sessions.lastReply`; if non-empty, stamp `goalLastJudgedReplyHash` without generate; if lastReply call fails or reply empty, still set `goal` and omit hash (next distinct non-empty reply will be judged). Do not roll back the goal flag on lastReply failure.

### 2. Closed board vs goals design (locked reconciliation)

- **Unread reply while no surface is open:** do **not** write pending from the service; mount/open catch-up runs guest generate.
- **Pending** (`goalJudgeStatus: 'pending'` + `card.goal_judge_pending`) is written by the open guest via `recordGoalJudgePending` **before** awaiting generate when a turn is detected (so close-during-judge / generate failure leave pending). Unread replies while closed are not service-written pending.
- This is the locked reading of goals “judge request stays pending” + queue “closed board does not run judge”.

### 3. Queue move-limit reading (locked)

- Numeric **budget**, not “any set limit ⇒ first non-match blocks”.
- Absent `goalMoveLimit` = unlimited continues.
- Examples: `limit=1` → first `continue` verdict blocks (after increment, count≥1); `limit=3` → two successful continues allowed, third `continue` blocks.
- Rejected alternate reading of queue “Предел выбран → blocked” as boolean first-non-match.

### 4. Turn signal and catch-up

- Turn = linked session idle + non-empty `lastReply` whose lowercase SHA-256 ≠ `goalLastJudgedReplyHash`.
- Empty/null reply → skip (no pending, no generate).
- Mount/reload catch-up on selected board; while `goalJudgeStatus === 'match'`, suppress judge/catch-up.
- Heartbeat ≠ turn. Session outcome alone ≠ column change.

### 5. Judge contract (locked templates)

**System:**

```
Reply with only a JSON object {"verdict":"match"|"continue"|"unreachable","reason":"..."}. No markdown fences. No other keys. No prose.
```

**Prompt:**

```
Card id: ${cardId}
Title: ${title}
Description:
${description}
Goal move count: ${goalMoveCount}
Goal move limit: ${goalMoveLimitOrUnlimited}
Last worker reply:
${replyText}

Decide whether the worker reply meets the goal in the title and description.
```

- Guest `generateText({ prompt, system })` only; no `maxOutputTokens` product field.
- On turn detection the guest MUST apply `recordGoalJudgePending` **before** awaiting `generateText`, then on success apply `applyGoalJudge` (which clears pending). Parse/host failure leaves pending already recorded (no complete/block/send).

### 6. Apply types, idempotency, and algorithm

Wire/apply types:

| Type | Role |
|------|------|
| `recordGoalJudgePending` | `{ cardId }` → `goalJudgeStatus: 'pending'` + `card.goal_judge_pending` |
| `applyGoalJudge` | `{ cardId, verdict, reason, replyText }` — first successful judge for a reply |
| `retryGoalContinue` | `{ cardId, replyText }` — send-only retry after continue-failed; **no** count increment |
| `clearGoalJudgePending` | `{ cardId }` — omit `goalJudgeStatus` when pending but card is no longer `running`+session |
| Service-internal (NOT in `APPLY_TYPES`) | after continue send failure: clear optimistic `goalLastJudgedReplyHash`, set `goalContinueFailedReplyHash`, append `card.goal_continue_failed` |

**Preconditions for `applyGoalJudge`:** card exists, `goal === true`, `column === 'running'`, `assigneeSessionId` present, `replyText` non-empty, `verdict` in enum, `reason` non-blank after trim. Else named reject (no write). Invalid verdict from guest should not be posted — guest uses pending path.

**Idempotency (under service mutex before side effects):**

- Let `h = sha256HexLower(replyText)`.
- If `goalLastJudgedReplyHash === h` → no-op success (already handled).
- If `goalContinueFailedReplyHash === h` → reject with guidance to use `retryGoalContinue` (or service maps retry automatically from guest open path calling `retryGoalContinue` only).
- Else proceed once.

**`applyGoalJudge` steps:**

1. `goalMoveCount = (count ?? 0) + 1`; clear `goalJudgeStatus` pending if set.
2. `match` → set status `match`, set `goalLastJudgedReplyHash = h`, event `card.goal_judged`, no send. Wake: none.
3. `unreachable` → event `card.goal_judged`, then `blockCard` `needs_input` + reason (leave-`running` full runtime reset applies after block — hash need not survive). Wake: claim+stale.
4. `continue` + limit set + `goalMoveCount >= goalMoveLimit` → same as unreachable block path (limit exhaustion). Wake: claim+stale.
5. `continue` under budget → under mutex: clear pending, set `goalLastJudgedReplyHash = h` (optimistic reserve against dual-surface double apply), then release mutex and call `sessions.send`; on success clear `goalContinueFailedReplyHash` if set; on failure clear `goalLastJudgedReplyHash`, set `goalContinueFailedReplyHash = h`, append `card.goal_continue_failed`. Wake: none.

**`retryGoalContinue`:** requires `goalContinueFailedReplyHash === h`, still `running` + session; send again; success → set `goalLastJudgedReplyHash = h`, clear failed hash; failure → keep/refresh continue-failed event. No increment. Wake: none.

**Open catch-up:** if `goalContinueFailedReplyHash` matches current lastReply hash → `retryGoalContinue` only (no generate). Else if pending and still running+session and last-reply route returns non-empty unread reply → generate retry (same turn preconditions). Else if pending but not running+session → `clearGoalJudgePending`. Empty reply → skip generate (leave pending if still running).

### 7. Continue prompt template (locked)

```
Goal continue.

Title: ${title}
Description:
${description}

Judge reason: ${reason}

Continue working toward the goal. Do not claim the goal is done unless it is fully met.
```

### 8. Domain gates and resets

- When `goal === true` and `goalJudgeStatus !== 'match'`: refuse `completeCard`, `requestReview`, and moves into `done`/`review` with exact error message: `Goal judge match required`.
- **Full runtime reset** (omit count, status, lastJudged hash, continue-failed hash) while **preserving** `goal` and `goalMoveLimit`: new `startCardSession` attempt; any leave-`running` including goal-gated complete/review, judge/limit block, stale release, manual move out of `running`.
- **Clearing `goal`** (human `updateCard`) separately omits all goal_* fields including limit.
- Match while `running` suppresses further judge until cleared by the resets above. No separate “clear-match-only on return/unblock” path — leave-`running` already wiped runtime.

### 9. Routes, wake matrix, manifest

- `POST /v1/session/last-reply` `{ boardSlug, cardId }` → `{ reply: string | null }` (auth as `/v1/*`).
- `sessionControl: { content: true }`.
- `sessions.send` / `lastReply` only in `src/service/**`.
- Wake after apply: block branch of `applyGoalJudge` → `claim+stale`; `recordGoalJudgePending`, `clearGoalJudgePending`, match, under-budget continue, `retryGoalContinue` → **no** dispatcher wake (carve out of default claim+stale).
- `APPLY_TYPES` length 30 → 34 with the four guest/service apply names above; continue-failure persistence stays internal.

### 10. Multi-board and concurrency

- Selected `boardSlug` only (“open board”).
- Per-slug in-flight guest maps; selection switch abandons generate without late apply; persisted pending kept.
- Mutex + hash idempotency prevent double increment/double send.

### 11. Dispatcher

- Continue ≠ claim / new start.
- Judge/limit block wakes claim+stale.
- No stale exemption; Cap↓ does not stop running goal sessions.
- Preserve pin + tenant on all goal mutations.

### 12. Alternatives considered

- Service LLM when closed → rejected (goals forbid).
- Gate-only on complete without `sessions.send` → rejected (queue another turn).
- Reply ISO timestamp stamp → rejected (SDK has no timestamp; lowercase SHA-256 of reply text).
- Boolean “any limit set ⇒ first non-match blocks” → rejected (numeric budget locked).

## Risks / Trade-offs

- [Identical consecutive replies] → Same hash skips re-judge (accepted).
- [Hash-only persistence] → Board JSON stays small.
- [Send failure] → continue-failed + send-only retry; no double increment.
- [Dual surfaces] → mutex + hash idempotency before send.
- [Stale TTL during long goal] → heartbeat still required.
- [Queue wording vs budget] → Decision §3 locks budget; queue.md not edited in this change.

## Migration Plan

No data migration. Boards without goal keys load unchanged. Rebuild panel, service, plugin. Rollback: living parse drops unknown task keys; new routes absent → fail closed for lastReply/continue.

## Open Questions

None.
