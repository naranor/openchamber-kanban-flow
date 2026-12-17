# Verify: kanban-24-goal-loop

**Verified at**: 2026-12-05  
**Branch**: `kanban-24-goal-loop`  
**Check**: `bun run check` green

## Purpose (for archive sync)

### goal-loop

A person marks a card as a goal with an optional move-limit budget; an open board judges each worker turn via guest `host.generate`, unlocks done/review on match, continues the same session on non-match under budget, and blocks with `needs_input` when unreachable or the budget is exhausted; generate failure leaves pending for retry on the next open.

### card-editing

A person edits optional `goal` / `goalMoveLimit` in detail on both surfaces; clearing goal clears all goal_* fields; enabling goal on a running card stamps the current last-reply hash without generate.

### board-service

Service exposes `POST /v1/session/last-reply`, apply types `applyGoalJudge` / `recordGoalJudgePending` / `retryGoalContinue` / `clearGoalJudgePending`, and continue via `sessions.send` with optimistic hash idempotency; `sessionControl.content` enables lastReply.

### live-board

Idle session activity and mount catch-up trigger the guest judge path without auto-changing columns on session end.

### Remaining modified capabilities

`card-creation`, `board-persistence`, `card-move`, `review-handoff`, `block-unblock`, `run-history`, `session-start`, `board-dispatcher`, `agent-board-tools`, `multi-board`, `triage-orchestration`, `card-dependencies`, `card-assignee`, `card-attachments`, `bulk-card-actions`, and `board-columns` carry ADDED deltas (preserve goal fields, match gate, wake carve-outs, plugin show/create, columns unchanged).

## Evidence

- `openspec validate kanban-24-goal-loop` — valid (warnings only on requirement length)
- `bun run check` — exit 0 (777 tests)
- Domain/store/service/plugin/guest: `tests/goalLoop*.test.ts`
- Work ran on branch `kanban-24-goal-loop`; no git worktree

## Manual-only note

Closed-board unread replies are judged only on next open catch-up (no service-written pending). Concurrent open surfaces rely on optimistic reply-hash idempotency before continue send.

## Requirement coverage

| Area | Spec | Evidence |
|------|------|----------|
| Goal fields + gate | goal-loop | goalLoopDomain |
| Judge / pending / continue | goal-loop | goalLoopGuest + goalLoopService |
| Store events | board-persistence | goalLoopStore |
| Plugin | agent-board-tools | goalLoopPlugin |
| Last-reply / send | board-service | goalLoopService |
| UI detail | card-editing | goalLoopGuest + layout tests |
