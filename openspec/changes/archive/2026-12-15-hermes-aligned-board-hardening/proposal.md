## Why

Redispatch dies after reject/unblock because `assigneeSessionId` sticks on non-running cards; lease and same-block→triage add fragile automation; worker prompts omit protocol, ids, and prior attempt context. Hermes RE and owner decisions 1–14 define a coherent hardening pass so the board can recover and agents can finish cards without silent stuck `running` or dead redispatch.

## What Changes

**Redispatch and claim**
- From: Leaving `running` can keep `assigneeSessionId`; session starts before the card is claimed.
- To: Clear session id on leave-running (except awaiting-input keep/resume); two-phase claim then attach session; start failure returns to ready.
- Reason: B1/B2 block the worker loop after human review reject or unblock.
- Impact: Non-breaking for healthy happy-path; fixes broken redispatch.

**Lease removal**
- From: Optional `claimTtlMs` + `releaseStaleClaims` + heartbeat-as-lease-clock.
- To: No lease settings or reclaim; heartbeat is informational only, optional `note`.
- Reason: Decisions 12–14; lease punished long turns and was unused by agents.
- Impact: Breaking removal of settings/commands; migration drops legacy `claimTtlMs` on load.

**Block / triage**
- From: Same block reason twice routes to Triage; `blockRetryCount` drives that rule.
- To: Typed block always stays Blocked; count is informational on tile and `kanban_show`.
- Reason: Decisions 10–11.
- Impact: Spec/behavior change for repeated blocks.

**Liveness and nudges**
- From: Lost turn events leave eternal running; turn end → review/block immediately.
- To: Reuse `waitingInputPollSeconds` for host status; `idleTicksBeforeReview` (empty = badge only); `nudgeMaxAttempts` default 5 for stop/recovery nudges.
- Reason: Decisions 1–3; B5/B8/B9.
- Impact: New board settings; turn-finished/failed semantics change when nudges apply.

**Service I/O and persistence**
- From: Host waits inside global enqueue; catalog `writeFile` truncate-in-place; search filters persist every keystroke.
- To: Host calls off enqueue with optional `hostCallTimeoutMs`; atomic tmp+rename; filters persist on blur/commit (no timer).
- Reason: B6/B7/C-P0; decision 4; no unapproved debounce limit.
- Impact: Internal reliability; filter UX slightly deferred persist.

**Prompts and PR contract**
- From: Sparse start prompt; PR contract always inaccessible in production.
- To: Protocol + ids + prior context; tool description polish; specifier/decomposer/goal-judge prompt fixes; PR contract hidden and set rejected until a real adapter.
- Reason: Wave 1; decision 9.
- Impact: Agent-facing text and UI; no real PR adapter in this change.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `board-dispatcher`: clear session on leave-running; two-phase claim; remove lease/reclaim; dispatch failure visibility/reset (B13/B14); startup pass as needed without stale reclaim.
- `board-persistence`: atomic catalog write; drop `claimTtlMs` on load; heartbeat event optional `note`; new settings fields.
- `board-service`: host I/O outside enqueue; `hostCallTimeoutMs`; HTTP/apply resilience (B16/B17); poller liveness integration.
- `waiting-input-session-resume`: poller also drives running-card liveness/idle ticks using the same interval setting.
- `session-turn-review`: stop/recovery nudges and `nudgeMaxAttempts`.
- `block-unblock`: remove same-block→triage; informational `blockRetryCount`.
- `agent-board-tools`: heartbeat `note`; tool descriptions; show count; no lease-related commands.
- `session-start` / `run-history`: richer start prompt (protocol, ids, prior attempts/review/block); goal-judge/specifier/decomposer prompt cleanups where those specs own the text.
- `pr-completion-contract`: hide and reject enablement until adapter exists.
- `board-filters`: persist filter text on blur/commit, not every keystroke.
- `triage-orchestration`: specify/decompose prompt cleanups.
- `goal-loop`: judge prompt cleanups (no move-limit lines; unreachable vs needs_input).

## Impact

- Domain: `board.ts`, `events.ts`, settings modules, dispatcher, waiting-input poller, session turn handlers, prompt builders, plugin tool schemas.
- Service: catalog write path, enqueue boundaries, HTTP error handling, settings UI drafts.
- UI: filters, badges, PR fields, block retry display.
- Specs listed above; tests across dispatcher, block, persistence, poller, prompts, plugin.
- Rebuild `panel/*.js`, `service/main.js`, `plugin/index.js`.
