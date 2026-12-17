## Why

Queue entry 24 needs a per-card goal loop: while the goal flag is on, an open board judges each worker turn with `host.generate` against title/description. Match unlocks ordinary done/review; non-match continues the same session (or blocks when the move budget is exhausted / unreachable). Generate failure must leave pending judge status for retry on the next open — never silent done/block. This unlocks Hermes-style goal cards under the sole-writer service without a service-side LLM.

## What Changes

**Optional goal fields on card**
- From: No goal flag, move limit, judge status, move count, or reply-hash stamp; done/review unrestricted by goal.
- To: Optional `goal`, `goalMoveLimit`, `goalMoveCount`, `goalJudgeStatus` (`match`|`pending`), `goalLastJudgedReplyHash`, `goalContinueFailedReplyHash` after pin (omit-when-unset). Among goal fields, human `updateCard` may set only `goal` / `goalMoveLimit`; runtime count/status/hash are domain/service-only. Clear goal clears all goal_* fields; MUST NOT wipe tenant/pin. Domain gates `completeCard` / `requestReview` / moves to `done`|`review` when `goal` is set unless status is `match`. Preserve goal+tenant+pin on other commands. Detail UI both surfaces; create form title-only. First enable of `goal` on an already-`running` card stamps current non-empty lastReply hash without generate.
- Reason: Queue §24 + preserve lineage 22/23.
- Impact: Non-breaking additive.

**Guest judge + service lastReply/send**
- From: No post-turn judge; `sessionControl: {}`; no lastReply route; no board-driven continue send.
- To: Selected open board detects idle + non-empty unread lastReply (lowercase SHA-256 idempotency). Guest records pending before await when possible; `generateText` → JSON `{"verdict":"match"|"continue"|"unreachable","reason":"..."}` per design templates; parse/`HostRequestError` → `recordGoalJudgePending` only. Success → `applyGoalJudge` (mutex idempotent on reply hash). While `match`, no further judge. Verdicts per design: match unlocks done/review; unreachable / budget-exhausted continue → `blockCard` `needs_input` + reason; under-budget continue → `sessions.send` then `stampGoalContinueHash` (or `recordGoalContinueFailed` + `goalContinueFailedReplyHash`). Open retry uses `retryGoalContinue` (no increment) when failed hash matches. Locked numeric budget (not first-non-match-always). `POST /v1/session/last-reply`. Manifest `sessionControl: { content: true }`. Closed unread = catch-up only; pending only after failed/unfinished guest judge. Wake: block branch claim+stale; other goal applies no wake. Cap↓ does not stop running goal sessions. Continue ≠ claim/`startCardSession`.
- Reason: Queue judge + another turn + pending retry; SDK lastReply/send are service-only.
- Impact: Non-breaking additive.

## Capabilities

### New Capabilities

- `goal-loop`: Goal fields, turn detection, guest judge JSON contract, pending/match, budget continue vs block, continue-failed retry, domain done/review gate, events, UI/plugin for the loop.

### Modified Capabilities

- `card-editing`: Optional `goal` / `goalMoveLimit` on `updateCard` / detail UI; clear goal clears runtime goal fields; enable-on-running stamp; preserve pin/tenant.
- `card-creation`: Optional create-wire goal keys (no inherit); keyed replay ignores like tenant/pin; human form title-only.
- `board-persistence`: Parse/serialize goal fields after pin; events `card.goal_judged`, `card.goal_judge_pending`, `card.goal_continue_failed`.
- `card-move`: Preserve goal; goal match gate on moves into `done`/`review`.
- `review-handoff`: `requestReview` match gate; leave-`running` via review clears goal runtime (count/status/hashes) while preserving `goal` / `goalMoveLimit`.
- `block-unblock`: Judge/limit/unreachable → `blockCard` `needs_input` + reason; preserve `goal` / `goalMoveLimit`; leave-`running` clears goal runtime.
- `run-history`: Reset goal runtime on new open attempt and on any leave-`running`.
- `session-start`: New attempt resets goal runtime count/status/hash; preserve `goal` / `goalMoveLimit`.
- `live-board`: Idle + mount catch-up trigger guest judge; session end still must not alone change columns; match suppresses further judge.
- `board-service`: Apply `applyGoalJudge` / `recordGoalJudgePending` / `retryGoalContinue` / `clearGoalJudgePending` (APPLY_TYPES 30→34); `POST /v1/session/last-reply`; `sessions.send` / `sessions.lastReply` service-only; show JSON goal fields.
- `board-dispatcher`: Continue ≠ claim/start; judge block wakes claim+stale; no stale exemption; Cap↓ does not stop running goal sessions; preserve pin.
- `agent-board-tools`: `kanban_show` goal lines; create/update optional goal keys; complete/review/block via domain gates.
- `multi-board`: `boardSlug`-scoped; selected board only; concurrent hash wins; selection abandons in-flight generate.
- `triage-orchestration`: Preserve goal fields; no service LLM change; reuse `generateText`.
- `card-dependencies`: Canonical keys after pin; link/unlink preserve goal.
- `card-assignee`: Preserve goal on set/clear.
- `card-attachments`: Preserve goal on attach/remove.
- `bulk-card-actions`: Survivors keep goal fields.
- `board-columns`: Explicit non-change to columns; generate only via `generate.ts`.

## Impact

- `src/domain`, `src/store`, `src/host`, `src/ui`, `src/service`, `src/plugin`, tests; rebuild panel/service/plugin bundles; `package.json` `sessionControl.content`.
- Lineage: 16 live signal, 17 `generateText`, 11 sole writer, 18 dispatcher wakes, 22/23 preserve.
- Non-goals: service LLM; guest send/lastReply; auto-done on session end; invented default move limit; product generate caps; push/PR/worktree; foreign dirty staging.
