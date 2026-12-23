## Context

`triageSpecified` still gates unblock, Triage leave, and Ready after a resource wait. Specify and decompose currently leave Triage into To Do. Decompose then moves only leaves to Ready. The dispatcher claims Ready cards and skips a card with `resourceWait`, a future schedule, or unfinished direct children. It does not move a Ready card that fails those checks into To Do.

## Goals / Non-Goals

**Goals:**
- No column transition requires `triageSpecified`.
- Unblock and resolve always land in Triage.
- Ready holds only cards that meet Ready criteria. Every other such card is in To Do.
- A To Do card moves to Ready as soon as it meets those criteria.

**Non-Goals:**
- Deleting the stored marker.
- Treating missing project, full slots, or a future schedule as a reason to leave Ready.
- Letting public `moveCard` leave Triage.
- Changing child start independence.
- Editing `triage-decompose-children-ready`.

## Decisions

- `unblockCard` destination is always `triage`. `resolveBlockedCard` follows that destination.
- The Triage exit keeps the name `leaveTriageToTodo`. After the card leaves Triage, placement sets `ready` when Ready criteria hold and `todo` otherwise. Missing `triageSpecified` does not block the exit. Specify itself still stays in Triage until the guest or the chain finishes.
- Decompose places the parent and every new child by the same criteria. A parent or a child that still has an unfinished direct child lands in `todo`. A leaf with no `resourceWait` lands in `ready`.
- Repair uses the same placement after it leaves Triage. It does not stamp `triageSpecified` only to make leave succeed.
- After a command that can change Ready criteria, every `ready` card that now fails a criterion moves to `todo`, and every `todo` card that now meets both criteria moves to `ready`. This includes child close, child reopen, link, unlink, delete, and resource-wait clear. `triageSpecified` is ignored.
- Cards in Triage, Running, Blocked, Review, Done, and Archived are not moved by this Ready/To Do rule.
- Dispatcher start checks stay: project, slots, schedule, open attempt.

## Risks / Trade-offs

- [A To Do leaf is promoted without a human move] → The confirmed rule is that To Do returns to Ready when the criteria hold.
- [A Ready parent returns to To Do when a child reopens] → That is the Ready criterion for unfinished direct children.
- [Direct leave without the marker succeeds] → Product callers still leave only after specify, decompose, or repair. Public move out of Triage stays refused.
