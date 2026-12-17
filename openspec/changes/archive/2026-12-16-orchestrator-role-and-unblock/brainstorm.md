## Design Summary

A session that is `assigneeSessionId` on exactly one `running` card is a worker. Every other session is an orchestrator. The worker may comment, block, complete, and create children of its own card, and may `kanban_move` only that card. It cannot call `kanban_unblock` or `kanban_resolve_blocked`, and it cannot move or otherwise write a foreign card. Read stays open for every caller: `kanban_list`, `kanban_show`, `kanban_projects`, `kanban_diagnostics`, and `kanban_attachment_read`, including a child's `workReport`, `completionSummary`, attachments, and comments when that child is shown. An orchestrator, or an apply call with no caller session (the UI and automation), can unblock and can resolve a `needs_input` or `dependency` block by recording a decision, optionally reassigning the project, and leaving the card for the existing claim pass. Board setting `agentAskPolicy` is omitted for today's park-and-resume behavior, `stop` to stay blocked until an orchestrator resolves it, or `auto-answer` only when a permission decision and a question message are both stored. Diagnostics gain one line per blocked card.

## Alternatives Considered

### Alternative A: Hide tools at registration

- **Approach**: Register `kanban_unblock` only for a profile named orchestrator. Workers never see the tool.
- **Pros**: The model cannot attempt the call. Matches Hermes profiles.
- **Cons**: This plugin registers one tool map in `setup()` for every session. OpenCode does not give this package a per-session tool filter. Hiding `kanban_list` would also break D7, which keeps read open. A worker could still `POST /v1/apply` if the gate lived only in the tool list.
- **Why not chosen**: The host gives one plugin. The gate has to run at execute time from `sessionID`, and again on apply when `callerSessionId` is present.

### Alternative B: Treat every session as an orchestrator after block

- **Approach**: Keep owner decision 7. Document that a human unblocks.
- **Pros**: No new gate. Today's tests stay valid without a caller session.
- **Cons**: G20 and G25 stay open. A running worker can unblock or move any card. D7=A cancels decision 7 for writes.
- **Why not chosen**: The queue locks D7=A plus read.

### Alternative C: Execute-time role, resolver command, ask policy

- **Approach**: Classify the caller from running `assigneeSessionId`. Refuse worker writes that are not on that card, plus every unblock. `resolveBlockedCard` records the decision and optional project, then uses `unblockCard` and clears a leftover session id so claim can start the card. `agentAskPolicy` omitted means today's events and poller. `stop` does not resume on `busy`. `auto-answer` calls `sessions.answerPermission` or `sessions.answerForm` only with the stored decision and message, and declares `sessionControl.answers`. Diagnostics append blocked cards. Show JSON includes `completionSummary` when set.
- **Pros**: Matches D7, G20, G21, and G25. UI apply without a caller session stays the human path. Empty settings do not invent an answer.
- **Cons**: A session whose card has left `running` is an orchestrator, because it no longer has a running card. Auto-answer cannot fill form fields or answer a page ask.
- **Why not chosen**: This is the chosen approach.

## Agreed Approach

Alternative C.

D7=A plus read. Role is a fact about the catalog, not a profile name. Zero running cards for that session id: orchestrator, all write tools. Exactly one: worker of that card. More than one: `Ambiguous worker session`, no write. Missing `sessionID` on a write tool: `Caller session is required`, no write. Read tools do not ask for a session and do not filter cards. Apply with no `callerSessionId` is the UI and automation path and is not a worker.

G20. `kanban_resolve_blocked` is orchestrator-only. It requires `blockType` `needs_input` or `dependency`, a non-blank decision, and an optional project. It unblocks with the living destination rules, stores the decision as an agent comment by `orchestrator`, applies the project when the key is present, and omits `assigneeSessionId` so a `ready` card can be claimed. `capability` is refused. `kanban_unblock` stays for the orchestrator and for the UI. A worker call does not apply.

G21. `agentAskPolicy` omitted: `question-asked` and `permission-asked` still `blockAwaitingInput`, and the poller still resumes on `busy`. `stop`: the same block, and `busy` does not resume. `auto-answer` is rejected at save unless `agentPermissionDecision` is `allow` or `deny` and `agentQuestionMessage` is non-blank. A permission event with `event.permission.requestId` is answered with that decision and the card stays `running`. A form question is answered with `values: null` and that message. A page ask, a missing id, or a host error blocks the card and appends an agent comment. No field value is invented. The manifest sets `sessionControl.answers: true`. `capabilities` stays `['sessions', 'prompt', 'model']`.

G27. After the living ready-card reasons, each blocked card adds `blocked_needs_input`, `blocked_dependency`, or `blocked_capability`. `kanban_diagnostics` prints those lines. The orchestrator protocol names resolve and the blocked reasons.

## Key Decisions

- Worker allowlist: comment, block, complete, request review, heartbeat, edit, and move on the worker card; create and graph only as children of that card; link and unlink only when `parentId` is that card. Every other write, including unblock, resolve, review verdicts, goal verdict, triage, and board settings, is refused.
- Child index on `kanban_show` stays an index. The assembler reads each child with `kanban_show`. That show includes `completionSummary` when the card has one.
- `resolveBlockedCard` does not change `unblockCard`. Only the resolver clears a leftover session id.
- Ask policy and its two auto-answer fields are omit-when-unset board settings, edited in the dispatcher settings dialog. Null clears the key. Blank policy means omitted.
- A session that used to run a card and no longer does is an orchestrator. D7 keys off a running card, not history.

## Open Questions

- None. D7 is locked. W7 delivery and W3 assembler execution stay out. Auto-answer does not cover page asks or required form fields; those stop in `blocked` with a comment.
