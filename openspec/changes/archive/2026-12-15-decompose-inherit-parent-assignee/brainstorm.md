## Design Summary

Decompose creates children via `expandDecomposeTriageCard` with `createCard` then optional `setCardAssignee` only when the child wire carries a non-blank `assigneeProjectId`. Parent `assigneeProjectId` is never copied, so auto-decompose / model output without `projectName` leaves children unassigned and dispatcher-ready work stays stuck. Fix at the service expand: if the child has no non-blank assignee and the triage parent has one, append `setCardAssignee` with the parent's project id. Explicit child assignee remains an override. Do not put assignee on `createCard`. Out of scope: swarm (already assigns), manual `linkCardParent`, `createCard` with `parentIds`.

## Alternatives Considered

### Alternative A: Expand inherits parent assignee when child omits it
- **Approach**: In `expandDecomposeTriageCard`, after optional description `updateCard`, if child `assigneeProjectId` is absent/blank and parent has non-blank `assigneeProjectId`, push `setCardAssignee` with the parent's project id; else keep today's explicit-only path.
- **Pros**: One place; matches living “assignee is a separate command”; explicit `projectName` still wins; no domain createCard contract change; works for guest and `kanban_decompose`.
- **Cons**: Inheritance is service-only (not domain create); parent without assignee still yields unassigned children.
- **Why not chosen**: N/A — chosen.

### Alternative B: Domain `createCard` inherits assignee from `parentIds`
- **Approach**: Extend `createCard` like tenant inheritance when `parentIds` are set.
- **Pros**: Any create-with-parents path inherits.
- **Cons**: Decompose creates children **without** `parentIds` then links later, so this would not fix Decompose unless expand also changes; living `createCard` forbids assignee on create; broader contract churn.
- **Why not chosen**: Misses Decompose's actual create order; violates createCard assignee boundary.

### Alternative C: Force parent project into decompose prompt / guest parse
- **Approach**: Inject parent's project name into the model prompt or always fill child assignee in the guest after parse.
- **Pros**: No expand change if model cooperates.
- **Cons**: Model can omit/rename; agent `kanban_decompose` bypasses guest parse; non-deterministic; duplicates service logic.
- **Why not chosen**: Fragile and incomplete for plugin path.

## Agreed Approach

**Alternative A.** Service expand inherits parent `assigneeProjectId` when the child does not supply a non-blank one. Specs: MODIFIED `card-assignee` decompose assignee requirement; MODIFIED `triage-orchestration` composite chain wording for the inherit rule.

## Key Decisions

- Inheritance source: triage parent card only (the card being decomposed), not link parents among siblings.
- Override: non-blank child `assigneeProjectId` wins; blank/absent → inherit if parent has one; parent absent → omit `setCardAssignee`.
- Copy project id only; do not copy or invent `assigneeSessionId`.
- Command order unchanged: create → optional updateCard → setCardAssignee (explicit or inherited) → links → marker → …
- No prompt rewrite required for correctness; listing ready projects can stay as-is.

## Open Questions

- None for this slice.
