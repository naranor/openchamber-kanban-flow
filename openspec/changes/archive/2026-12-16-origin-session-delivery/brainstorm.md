## Design Summary

D6 is satisfied. Plugin `execute(args, context)` already receives `context.sessionID` (and `sessionId` when `sessionID` is absent). `callerFromContext` trims it and write tools send that string as top-level `callerSessionId`. No new host API is required to learn the origin session.

The service records that caller as the origin when an agent creates a card or a graph, subscribes that session to the new root and to cards that hang under it, and later calls the existing `host.sessions.send` once per qualifying event. A root that enters `done` gets one turn with the completion summary and the root attachment paths. A card in that tree that is `blocked`, including a dispatch-failure park at `dispatchFailureLimit`, gets one turn with the reason. Claimed event seqs are stored on the board before the send, so a restart does not send the same event again.

## Alternatives Considered

### Alternative A: Stamp and subscribe, then send on the event log

- **Approach**: Persist `originSessionId` on created cards and `originSubscriptions` of `{ originSessionId, rootCardId }` on the board. After each catalog save, and again when the catalog is opened, scan `card.completed`, root `card.moved` into `done`, `card.blocked`, and `card.awaiting_input`. Claim the seq, save, then `sessions.send`.
- **Pros**: Uses the session id the plugin already forwards. Uses the send port the service already has. Seq claims survive `board-document.json` restarts. Child `done` does not spam the customer; root `done` does.
- **Cons**: A crash after the claim and before a successful send drops that one turn. A prompt longer than `GUEST_ATTACH_TEXT_MAX` is not sent and is not claimed, so the next scan tries again.
- **Why not chosen**: This is the agreed approach.

### Alternative B: Deliver only from the plugin process

- **Approach**: The tool handler watches nothing. The creating session is told to poll `kanban_show` until the root is done.
- **Pros**: No new board fields. No send from the service.
- **Cons**: The customer session is not woken. G26 stays open. A restart of the agent never hears a result that landed while it was idle.
- **Why not chosen**: D6=A requires a turn in the origin session, not a poll.

### Alternative C: One subscription row per card, including every child done

- **Approach**: Store a watcher per card and send on every `card.completed` in the tree, plus Hermes-like review and crash kinds.
- **Pros**: Closer to Hermes `_WAKE_KINDS`.
- **Cons**: Child completions are not the customer's result. Review-requested and crash kinds are outside this wave. Per-card rows duplicate the parent-link tree.
- **Why not chosen**: W7 names root `done`, `blocked`, and exhausted failure only.

## Agreed Approach

Alternative A. The origin id is the apply caller, never a field the tool body can set to a different session. A new root is a created card whose parents are not already in an origin tree. Descendants inherit that origin. Two different origins on one create or link throw `Origin sessions differ`. Exhausted failure is the existing `blockCard` from `noteDispatchFailure` when the count reaches `dispatchFailureLimit`, so it is one blocked turn, not a second message.

## Key Decisions

- D6 gate: `context.sessionID` is present. The wave does not stop for a missing SDK id.
- Origin source: service copies `callerSessionId` into the create command. The plugin does not grow a new argument.
- Parent origin wins over the creating worker's session id when the new card hangs under an existing tree.
- Done payload: `card.completed.summary` when that event is the trigger. A root that reaches `done` only through `card.moved` omits the summary line when `completionSummary` is unset. Attachment lines are absolute paths from `attachmentAbsolutePath` for the root card only.
- Blocked payload: `card.blocked.reason`, or `awaiting input (<kind>)` for `card.awaiting_input`.
- Idempotency: `originDeliveredSeqs` is written before `sessions.send`. Claimed seqs are never sent again. A sibling `card.moved` to `done` in the same transition is claimed with `card.completed` so it does not become a second turn.
- No new limit, timeout, or retry count. Send failure after a claim does not clear the claim.

## Open Questions

- None. D6 is closed by the live plugin context. W8 stays out.
