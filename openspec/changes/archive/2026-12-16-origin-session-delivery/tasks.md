## 1. Persist origin

- [x] 1.1 Add `originSessionId`, `originSubscriptions`, and `originDeliveredSeqs` to the domain types and the board serializer, with tests for round-trip, omission, and rejection.
- [x] 1.2 Stamp origin and subscription roots inside `createCard`, `createCardGraph`, and parent link, including inherit, refuse mixed origins, and worker-does-not-replace.

## 2. Deliver turns

- [x] 2.1 Add `planOriginDeliveries` with the locked prompts, sibling done-claim, blocked and awaiting-input, and over-long or escaping-path refusal.
- [x] 2.2 Call the planner from catalog open and from catalog write, persist claims, then `sessions.send`. Cover root done, blocked, exhausted park, and a reload that does not send again.

## 3. Wire the caller

- [x] 3.1 Copy apply `callerSessionId` into create and create-graph commands only. Do not add a tool argument.
- [x] 3.2 Run `bun test` and `bun run check`. Record the branch and the no-worktree note in `apply.md`.
