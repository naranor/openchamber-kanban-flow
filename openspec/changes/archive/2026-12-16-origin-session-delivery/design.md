## Context

`kanban_create` and `kanban_create_graph` already POST `/v1/apply` with top-level `callerSessionId` taken from `context.sessionID`. The board document stores cards, the event log (`seq` starting at 1), and attachment metadata whose bytes live under the service data dir. `ServiceSessionControl.send` already calls `host.sessions.send`. Nothing records which session asked for the work, and nothing sends a later turn back to it. G26 is that gap.

## Goals / Non-Goals

**Goals:**

- Record the caller session on agent-created cards and subscribe it to each new root plus the subtree under that root.
- Send one origin turn when that root enters `done`, carrying `completionSummary` when the completion event has it, and the root's attachment absolute paths.
- Send one origin turn when a card in the tree is blocked, including an exhausted dispatch-failure park, with the reason.
- Make that send idempotent across process restarts.

**Non-Goals:**

- W8 end-to-end autonomy. Hermes wake kinds other than done, blocked, and exhausted-as-blocked. Child `done` turns. A new session-start API. A numeric retry or prompt-truncation policy. UI chrome for subscriptions.

## Decisions

**D1. Caller is the only origin id.** The service copies a non-blank `callerSessionId` onto `createCard` and `createCardGraph` as `originSessionId`. The command body cannot name a different session. Human apply omits the caller, so those cards gain an origin only by hanging under an existing tree.

**D2. Subscription is a root pointer.** `BoardState.originSubscriptions` is `{ originSessionId, rootCardId }[]`, omitted when empty. Each created card in the tree stores `originSessionId`. A card is in the tree when it is that root or a transitive child via `parentIds`. A create or link that would place one card under two different origin session ids throws `Origin sessions differ` and writes nothing. When the parents already share one origin, that origin is kept and the caller's own session does not replace it. A card with no parent origin and a caller becomes a new root and a new subscription row.

**D3. Delivery reads the event log.** `planOriginDeliveries(board, events)` walks seq order. It queues a done turn for a subscription root on `card.completed`, and also claims the same card's not-yet-claimed `card.moved` events whose `toColumnId` is `done`, so complete-card does not send twice. A root `card.moved` to `done` with no paired `card.completed` (review approval) sends one turn and omits the summary line when `completionSummary` is unset. `card.blocked` and `card.awaiting_input` on any in-tree card each send one turn. Other kinds are ignored.

**D4. Prompt text is fixed.** Done:

```
Kanban root <cardId> is done.
Completion summary: <summary>
Attachments:
<absolute path>
```

The summary line is present only for a `card.completed` trigger, using that event's `summary`. The attachments block is present only when the root has attachments. Each path is `attachmentAbsolutePath(dataDir, relativePath)`. Blocked:

```
Kanban card <cardId> is blocked.
Reason: <reason>
```

`reason` is the `card.blocked` reason, or `awaiting input (<kind>)` for `card.awaiting_input`. The turn is sent to the subscription's `originSessionId`.

**D5. Claim before send.** The planner adds every claimed seq to `originDeliveredSeqs` (omit the key when empty) and returns the prompts. The service writes the catalog, then sends. A seq already listed is skipped on startup and on later scans. Send errors do not remove the claim. A prompt whose length is greater than `GUEST_ATTACH_TEXT_MAX`, or an attachment path that throws `Attachment path escapes data directory`, produces no claim and no send for that event.

**D6. One hook.** After a successful `writeDocument` of a catalog that changed events or subscriptions, and once when `openCatalog` finishes loading, the service runs the planner per board and sends. Dispatcher parks stay on this path because they already persist `card.blocked`.

## Risks / Trade-offs

- [Claim then crash before send drops the turn] → Accepted. The wave forbids a duplicate after restart. The claim is the duplicate guard.
- [Worker create under a customer root keeps the customer session] → Required so a child block still reaches the person who asked.
- [Review approval can reach `done` without `completionSummary`] → The summary line is omitted. Attachment paths are still listed when present. No substitute field is invented.
- [Awaiting-input is not `card.blocked`] → It still lands in `blocked`, so it gets the same one-turn rule with an explicit reason string.

## Migration Plan

Optional keys only. Existing documents parse with the keys absent. Deploy the service and the plugin together; the plugin already sends `callerSessionId`. Rollback is the previous build. A document written with the new keys will fail the old parser, so roll back only before those keys are stored, or keep the new build.

## Open Questions

- None.
