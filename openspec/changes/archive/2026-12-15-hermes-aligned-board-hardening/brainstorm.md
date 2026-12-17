## Design Summary

Owner-locked hardening of OpenChamber Kanban against gaps found in Hermes Agent / hermes-nerve RE (`dev/hermes-kanban-prompt-re/`). Scope: wave 0 bugs that block redispatch, wave 1 worker prompts, wave 2 service reliability, and owner decisions 1–14 (lease removal, no auto Blocked→Triage, informational `blockRetryCount`, heartbeat `note`, PR contract hidden, nudges/liveness/host I/O settings). Explicitly out: Locked DoD, completion gate, Attention filter, real PR adapter, role-gated tools, Nerve-only extras.

## Alternatives Considered

### Alternative A: Monolithic one-shot change (chosen shape, sequenced inside)
- **Approach**: One OpenSpec change covering waves 0–2 + decisions 1–14; implement in dependency order (B1 → prompts → atomic write → claim/liveness/nudges → product deltas).
- **Pros**: Single review surface; decisions already closed; avoids half-migrated lease/block semantics across branches.
- **Cons**: Large artifact and apply surface; longer verify.
- **Why not chosen**: N/A — this is the agreed packaging for `/opsx:ff`.

### Alternative B: Split into three changes (wave 0 / wave 1 / wave 2)
- **Approach**: Separate OpenSpec changes per wave; ship B1 first, then prompts, then reliability.
- **Pros**: Smaller PRs; earlier redispatch fix.
- **Cons**: Lease/block/heartbeat deltas must land together or leave dead settings; owner already answered as one package.
- **Why not chosen**: Cross-cutting removals (lease, same-block→triage) span waves; splitting forces interim inconsistent specs.

### Alternative C: Prompt-only / Hermes copy
- **Approach**: Port KANBAN_GUIDANCE text and leave service claim/lease as-is.
- **Pros**: Smallest diff.
- **Cons**: Leaves B1 redispatch death, orphan sessions, non-atomic catalog writes, silent idle running.
- **Why not chosen**: Does not fix the lifecycle bugs that make prompt improvements useless after reject/unblock.

## Agreed Approach

Alternative A: one change, implement in strict order. Remove lease entirely (decision 12) instead of extending it with host liveness. Replace “end of turn = review/block” with nudges bounded by `nudgeMaxAttempts` (default 5). Reuse `waitingInputPollSeconds` for liveness ticks; `idleTicksBeforeReview` empty = badge only. Hide PR contract until a real adapter exists. Keep all tools visible. No journal/attempts size limits.

## Key Decisions

1. Reuse `waitingInputPollSeconds` for liveness polling; empty = polling off (no new interval setting).
2. Board setting `idleTicksBeforeReview`; empty = do not force review/block, only show idle badge.
3. Board setting `nudgeMaxAttempts`, one counter for stop + recovery nudges; **default 5**; no retryable classification; after limit keep prior Review/Blocked behavior.
4. External host I/O out of global `enqueue`; board setting `hostCallTimeoutMs`; empty = no timeout.
5. No limits on attempt history in prompts or event journal retention.
6–8. Superseded by 10 (no stale-as-failure; no same-block-type→triage).
7. All tools remain available to all sessions.
9. Hide PR contract in UI; reject set with explicit error until a working adapter (separate change).
10. Remove automatic Blocked→Triage (“same block twice”); block always stays Blocked; human/agent moves to Triage.
11. `blockRetryCount` is informational only (increments on typed block; not reset by unblock/reject/approve; cleared by `completeCard`); show on tile and `kanban_show`.
12. Remove lease: `claimTtlMs`, `releaseStaleClaims`, `releaseStaleDispatchClaim`; running cards are not reclaimed by timer.
13. Keep `kanban_heartbeat` / `card.heartbeat` as informational signal only (no status effect); drop lease consumers.
14. Optional heartbeat `note`; not shown on tile or `kanban_show`; event/history may show `Heartbeat: <note>` when present.

Wave 0 includes B1 (clear `assigneeSessionId` when leaving running), quick resilience B13/B14/B16/B17/B20 as applicable after lease removal, and C-P0 search filter write debounce. Wave 1: static terminal-tool protocol, always include `boardSlug`/`cardId`, prior attempt/review/block context, tool description polish, specifier/decomposer/goal-judge prompt cleanups. Wave 2: atomic catalog write (B6), two-phase claim (B2), liveness+nudges+host I/O (decisions 1–4).

## Open Questions

None — owner decisions 1–14 closed 2026-12-15. Implementation may surface SDK gaps (system vs user channel for protocol text); resolve against `@openchamber/sdk` at apply time without inventing defaults.
