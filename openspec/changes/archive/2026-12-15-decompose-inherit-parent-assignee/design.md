## Context

`expandDecomposeTriageCard` builds a primitive command chain: create each child in `todo`, optional description update, optional `setCardAssignee` from wire, then `linkCardParent`, then marker / leave triage. Assignee is never on `createCard`. Parent assignee is ignored today. Living specs require explicit child assignee only.

## Goals / Non-Goals

**Goals:**

- After a successful decompose, each new child has `assigneeProjectId` equal to the triage parent's when the child did not supply a non-blank assignee and the parent has one.
- Explicit non-blank child `assigneeProjectId` overrides inheritance.
- Keep a single expand implementation for guest and plugin.

**Non-Goals:**

- Changing `createCard` to accept or inherit assignee
- Inheriting on manual `linkCardParent` or create-with-`parentIds`
- Swarm expand (already sets assignees)
- Copying `assigneeSessionId` or rewriting decompose prompts
- Auto-clearing or validating that the parent project still exists in host projects list (existing start-session checks remain)

## Decisions

1. **Inherit in expand, not domain create** — Decompose creates without `parentIds`; only expand knows both parent and child wire. Matches Alternative A from brainstorm.
2. **Parent card only** — Source is the decomposed card's `assigneeProjectId`, not sibling link parents.
3. **Blank child does not block inherit** — Treat undefined and trim-empty the same as “no explicit assignee”.
4. **Same command slot** — Inherited `setCardAssignee` uses the same position as today's explicit assign (after optional description update, before links).

## Risks / Trade-offs

- [Parent project deleted from host] → Child still gets the id; start/dispatch already fails with unavailable project — unchanged.
- [Parent unassigned] → Children stay unassigned — operators must assign parent first or name `projectName` per child.
- [Spec drift on “optional setCardAssignee” wording] → MODIFIED full requirement text in both capabilities so archive sync replaces cleanly.
