## 1. Wave 0 — redispatch and quick resilience

- [x] 1.1 Add failing regression: reject/unblock/drag out of `running` clears `assigneeSessionId` and a later claim can start (B1)
- [x] 1.2 Clear `assigneeSessionId` on all leave-running paths except `blockAwaitingInput` / resume; best-effort `sessions.stop` outside awaiting-input
- [x] 1.3 Reset/omit `dispatchFailureCount` on unblock (B14); surface start-failure text when parking (B13)
- [x] 1.4 Wrap apply `emit` so throw after durable write is logged and wake still schedules (B16)
- [x] 1.5 Wrap HTTP `JSON.parse` / `handle` with 400/500 responses (B17)
- [x] 1.6 Persist search filters on blur/clear only, not every keystroke (C-P0); update filter tests

## 2. Block / lease / heartbeat product deltas

- [x] 2.1 Remove same-reason→triage from `planBlockCard`/`blockCard`; increment informational `blockRetryCount`; update block tests
- [x] 2.2 Show `blockRetryCount` on tile; keep `kanban_show` line
- [x] 2.3 Remove `claimTtlMs`, `releaseStaleDispatchClaim`, stale-release passes, lease clock; drop legacy key on parse; remove settings UI
- [x] 2.4 Add optional heartbeat `note` through domain, events, plugin, timeline label; no tile/show surface
- [x] 2.5 Hide PR contract editor; reject non-clear `prCompletionContract` set under unavailable adapter

## 3. Wave 1 — prompts and tool copy

- [x] 3.1 Extend `buildSessionStartPrompt` with protocol block, always `boardSlug`/`cardId`, review/block/attempts sections (no truncation)
- [x] 3.2 Update specifier/decomposer prompts (four sections, no card duplicate; child isolation + dependency example)
- [x] 3.3 Update goal-judge prompts (drop move limit/count; distinguish unreachable vs needs_input; single continue path)
- [x] 3.4 Refresh plugin tool descriptions for terminal tools and heartbeat note

## 4. Wave 2 — persistence, claim, liveness, nudges, host I/O

- [x] 4.1 Atomic catalog write (temp + rename); tests for durable replace
- [x] 4.2 Two-phase claim (running without session → start → attach; rollback on failure); rewrite dispatcher tests
- [x] 4.3 Add settings `idleTicksBeforeReview`, `hostCallTimeoutMs`, `nudgeMaxAttempts` (default 5 on new boards); settings UI + round-trip
- [x] 4.4 Extend waiting-input poller: idle streak, optional force review, idle badge when unset; busy resets streak
- [x] 4.5 Stop/recovery nudges on turn-finished/failed up to `nudgeMaxAttempts`; then living review/block; clear session on leave
- [x] 4.6 Move host waits (start/stop/status/last-reply/nudge send) off global enqueue duration; honor `hostCallTimeoutMs` when set
- [x] 4.7 Service start enqueues claim passes; heartbeat no longer wakes dispatcher; rename wake modes away from stale

## 5. Verify and ship artifacts

- [x] 5.1 `bun run check` green; rebuild panel/service/plugin bundles
- [x] 5.2 Update any remaining specs-linked tests for triage/lease/nudge semantics
