## Context

Hermes RE showed redispatch and reliability gaps: sticky `assigneeSessionId` after leaving `running` (B1), spawn-before-claim (B2), heartbeat-only lease that agents never call (B4), non-atomic catalog writes (B6), host I/O under the global queue (B7), and turn end → review/block without nudges (B8/B9). Owner decisions remove lease and auto Blocked→Triage rather than patching them.

## Goals / Non-Goals

**Goals:**
- Restore redispatch after reject/unblock/drag out of running (B1).
- Make catalog writes crash-safe (tmp + rename).
- Claim before session start; attach session id after start; roll back on start failure.
- Detect stuck/idle running via host status on the existing waiting-input poll interval; force review only when `idleTicksBeforeReview` is set.
- Stop/recovery nudges before review/block, capped by `nudgeMaxAttempts` (default 5).
- Move host calls off the global enqueue path; optional `hostCallTimeoutMs`.
- Worker prompts carry protocol, ids, and prior attempt/review/block context; tool docs match behavior.
- Remove lease and same-block→triage; informational `blockRetryCount`; optional heartbeat `note`; hide PR contract.

**Non-Goals:**
- Locked DoD, completion gate, Attention filter / derived diagnostics product.
- Real PR-check adapter.
- Role-based tool visibility, bounce-on-block, Nerve ROI/token budget.
- Event journal pruning or prompt section size caps.
- Goal-judge service migration (only prompt cleanups in wave 1).

## Decisions

1. **Clear session on leave-running (B1)** — Any path that leaves `running` (move, review handoff, block, complete, awaiting-input already keeps session by design) clears `assigneeSessionId` except `blockAwaitingInput` / resume paths that intentionally keep the session. Regression test first.

2. **Two-phase claim (B2)** — Under enqueue: mark card `running` with open attempt and no session; start session outside or after claim commit as designed; attach `assigneeSessionId`; on start failure return to `ready` and count dispatch failure. No claim TTL / stale reclaim (decision 12).

3. **Atomic catalog write (B6)** — Write temp file in the same directory, then rename over the catalog path. Keep single-document model.

4. **Liveness without lease (1, 2, 12, 13)** — Delete `claimTtlMs`, `releaseStaleClaims`, lease clock from heartbeat. Poller tick (when `waitingInputPollSeconds` set) also reads host status for running non-goal cards: `waiting` → existing awaiting-input path; consecutive `idle` counts toward `idleTicksBeforeReview` when that setting is set; empty setting → idle badge only. Heartbeat remains event-only.

5. **Nudges (3, B8, B9)** — On turn-finished without terminal tool: send stop nudge up to `nudgeMaxAttempts` then review. On turn-failed: recovery nudge then block. Default setting value 5 when unset at board creation/read path only if the locked decision requires a default — owner approved default 5 explicitly; persist as board setting with that default for new boards / when applying the setting schema (document in delta; no silent fallback in call sites).

6. **Host I/O (4, B7)** — `lastReply`, `stop`, session start/status used by nudges/liveness, and similar host waits run outside the global board enqueue (or on a side lane). `hostCallTimeoutMs` empty = wait without timeout.

7. **Block semantics (10, 11)** — Remove `toTriage` branch from `planBlockCard`. Increment `blockRetryCount` on each typed block; never auto-act on it; show on tile and `kanban_show`.

8. **Heartbeat note (14)** — Optional `note` on tool/domain/event; omit when blank/whitespace; history label may include note; tile/`kanban_show` omit heartbeat.

9. **PR contract (9)** — UI hides PR fields; setting/API that enables contract rejects with explicit error; production inaccessible-port path becomes unreachable via hidden contract.

10. **Prompts (wave 1)** — Static protocol block naming `kanban_complete`, `kanban_request_review`, `kanban_block` (and optional heartbeat); always include `boardSlug` and `cardId`; include review summary, block reason, previous attempts without truncation; improve tool parameter descriptions; specifier four-section check + drop card duplicate; decomposer: child lacks parent context + dependency direction example; goal judge: drop move limit/count from user prompt, distinguish unreachable vs needs_input, drop continue-prompt duplicate.

11. **Persistence migration** — Parser accepts legacy `claimTtlMs` on load and drops it; no rewrite required for old boards beyond omit-on-save.

12. **Search debounce (C-P0)** — Filter text updates the UI immediately; persist `setBoardFilters` only after settle (implementation uses an explicit debounce interval approved here: **300ms** — owner must confirm if this number was not previously approved).

Wait — resource/limits rules: cannot invent debounce ms without approval. Flag in Open Questions / Risks and require owner yes on 300ms, or implement “persist on blur/Enter only” with no timer.

**Revised C-P0:** Prefer persist-on-blur (and explicit Apply if present) with no timer, unless owner later approves a debounce duration. Avoid inventing 300ms in this design.

## Risks / Trade-offs

- [Stuck running without lease] → Mitigation: liveness poll + idle badge / optional force review; human or agent can move card.
- [Nudge default 5 changes turn-finished semantics] → Documented owner decision; tests update session-turn-review.
- [Host I/O outside enqueue races with board mutations] → Serialize board document writes still via enqueue; only the network wait leaves the queue.
- [Full attempt history in prompts] → May hit guest start text bounds; surface as start failure, do not truncate silently.
- [C-P0 without timer] → Persist filters on blur/commit only to avoid per-keystroke writes without an unapproved debounce limit.
