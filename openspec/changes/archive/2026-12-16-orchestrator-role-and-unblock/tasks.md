## 1. Role

- [x] 1.1 Export `classifySessionRole` and `GET /v1/session-role`. Tests: one running card, none, two matches, archived board ignored.
- [x] 1.2 Plugin write gate from context `sessionID`. Worker allowlist, unblock refusal, foreign move refusal, child create allowed. Apply sends `callerSessionId`. Absent caller on a write returns `Caller session is required`. Service repeats the gate when the field is present and skips it when absent.
- [x] 1.3 Add `kanban_resolve_blocked`. Worker refused. Orchestrator posts `resolveBlockedCard`.

## 2. Resolver

- [x] 2.1 `resolveBlockedCard` for `needs_input` and `dependency`: unblock destination, drop `assigneeSessionId`, optional project, agent comment `orchestrator`. `capability` and blank decision throw. `unblockCard` stays unchanged.
- [x] 2.2 Wire the command, one write, claim wake. Test: specified blocked card, orchestrator unblock or resolve, next claim starts it. Worker apply does not.

## 3. Ask policy

- [x] 3.1 Board fields `agentAskPolicy`, `agentPermissionDecision`, `agentQuestionMessage`. Save rules. Settings dialog. Round-trip and reject incomplete `auto-answer`.
- [x] 3.2 Ask events: omitted and `stop` block as today. `auto-answer` calls `answerPermission` or `answerForm` with stored values only. Page, missing id, and host error block and comment. Goal cards stay ignored.
- [x] 3.3 Poller: `busy` resumes only when the policy is omitted. `stop` and `auto-answer` leave the blocked card. Manifest `sessionControl` is `{ content: true, answers: true }`.

## 4. Read and diagnostics

- [x] 4.1 Show JSON and `kanban_show` include `completionSummary` when set. Child index still omits child bodies.
- [x] 4.2 `explainDispatchIdle` adds the three blocked codes. `kanban_diagnostics` prints them. Protocol sentences for the worker and the orchestrator. Plugin protocol string matches the domain export.

## 5. Check

- [x] 5.1 `bun test` and `bun run check`. Do not weaken lint. Do not add a cap or a model call.
