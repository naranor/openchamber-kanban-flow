## Context

Plugin `setup()` registers one tool map. `execute` receives only args today. A running card stores `assigneeSessionId`. Typed `blockCard` clears it. `unblockCard` keeps assignee fields and lands a specified leaf in `ready`, which claim starts only when `assigneeSessionId` is omitted. `question-asked` and `permission-asked` call `blockAwaitingInput`. The poller resumes that card when status is `busy`. `explainDispatchIdle` reports cap, failure-limit, project, parent, and schedule. It does not mention `blocked`. Show JSON omits the card's own `completionSummary`. `sessionControl` is `{ content: true }` and the SDK already has `sessions.answerPermission` and `sessions.answerForm` behind `answers: true`.

## Goals / Non-Goals

**Goals:**

- Gate writes by running-card role. Keep every read tool open.
- Let an orchestrator or a caller-less apply resolve `needs_input` and `dependency`, record a decision, optionally set the project, and return the card to claim.
- Add `agentAskPolicy` with omitted = today, `stop` = no poller resume, `auto-answer` = host answer from explicit stored fields only.
- Extend idle diagnostics with blocked cards.

**Non-Goals:**

- W7 origin-session delivery. W3 running the assembler. A new timer. A model call in the service. Invented form values. Hiding read tools. Changing `unblockCard` destination rules.

## Decisions

**D1. Role at execute and on apply.** Tool context `sessionID` (also accepted as `sessionId`) is the caller. The plugin sends it as top-level `callerSessionId` on apply and on attachment POST. `GET /v1/session-role?sessionId=` returns `orchestrator`, `worker` plus `boardSlug` and `cardId`, or `ambiguous`, scanning non-archived boards for `columnId === 'running'`. Absent `callerSessionId` skips the gate. A present worker id is checked again in the service so the tool and the route agree.

**D2. Worker allowlist.** Own card: `addAgentComment`, `addComment`, `blockCard`, `completeCard`, `requestReview`, `heartbeatCard`, `editCardFields`, `moveCard`. Children: `createCard` whose `parentIds` include the worker card; `createCardGraph` where every node reaches that card through `parentTempIds` or existing ids. Link and unlink only with `parentId` equal to the worker card. Attachment POST only for that card. `unblockCard` and `resolveBlockedCard` always refuse. Other commands refuse with `Worker cannot use this command`.

**D3. Resolver.** `resolveBlockedCard` validates blocked + `needs_input` or `dependency`, non-blank `decision`, optional `assigneeProjectId` using the living project storage rule (`null` clears). It runs `unblockCard`, then omits `assigneeSessionId`, then sets the project, then `addAgentComment` with author `orchestrator` and the decision text. One write. Wake is the default claim wake. `capability` throws `Block type cannot be resolved here`.

**D4. Ask policy.** Settings live beside `reviewPolicy`. `auto-answer` without both `agentPermissionDecision` and a non-blank `agentQuestionMessage` throws `Auto-answer requires a permission decision and a question message`. Success paths do not write the board. Failure and uncoverable asks use `blockAwaitingInput` plus an agent comment. Poller `busy` resumes only when the policy key is omitted. `waiting` on a running card still parks as `unknown`.

**D5. Diagnostics.** New codes follow ready-card reasons, in blocked column order, one each: `Blocked needs input`, `Blocked needs input: <kind>` when `awaitingInput` is set, `Blocked on a dependency`, `Blocked on capability`.

**D6. Manifest.** `sessionControl` becomes `{ content: true, answers: true }`. `requestedGuestCapabilities` includes `sessionAnswers`. `capabilities` is unchanged.

## Risks / Trade-offs

- [A session becomes an orchestrator as soon as its card leaves running] → Accepted. D7 keys off a running card. The acceptance test uses a session that still has a running card.
- [Auto-answer with null form values fails closed] → The card blocks and the comment quotes the host error. No synthetic field values.
- [UI apply has no caller session] → The human path stays allowed. Agents only reach apply through the plugin, which always sends the session id on writes.

## Migration Plan

Deploy the service and the rebuilt plugin together. Existing boards omit the new settings and keep today's ask behavior. No document migration. Rollback is the previous build; new keys are ignored by the old parser only if they fail the strict parse, so the new parser must accept the keys and the old boards stay valid because the keys are optional.

## Open Questions

- None.
