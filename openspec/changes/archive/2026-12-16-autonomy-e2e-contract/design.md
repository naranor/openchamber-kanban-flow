## Context

Master `693aa5e` contains W1–W7. Service tests already drive `createServiceApp` with an in-memory document, `startServiceSession`, and `sessionControl`. `tests/triageDecomposeJoin.test.ts` covers decompose and join with the UI closed. `tests/originDelivery.test.ts` covers one restart-safe origin turn. `tests/dispatcherLiveness.test.ts` covers turn failure and a missing session. `tests/serviceDispatcher.test.ts` covers worker refusal and `resolveBlockedCard`. Those tests do not share one board run. README does not tell an operator which fields autonomous mode needs.

Constraints: no new defaults, no new limits, no reimplementation of W1–W7, no worktree, do not stage `dev/hermes-kanban-prompt-re/`.

## Goals / Non-Goals

**Goals:**

- One living spec, `autonomy-chain`, whose scenarios are the closed-UI chain and the four failure cases.
- One test file that wires those scenarios to the existing service harness.
- A README section that lists the five owner-set fields and the unset behavior already in the living specs.

**Non-Goals:**

- New dispatcher, review, origin, or tool behavior.
- A mounted panel or page walk.
- Choosing numeric values for the owner.
- A follow-on wave.

## Decisions

**One capability, no delta against W1–W7 specs.** The chain is an acceptance composition. Changing `board-dispatcher` or `board-service` would look like a behavior edit. Archive sync should add `openspec/specs/autonomy-chain/spec.md` only.

**Service harness, not the panel fake host.** "Fake host" in this goal means the in-memory service host used by the wave tests. The test MUST NOT import `mountBoard` or open `src/panel.ts` / `src/page.ts`.

**Happy path commands, in order.** `setBoardDispatcherSettings` with owner-chosen `maxConcurrentRunning`, `defaultProjectId`, `reviewPolicy: auto-approve`, `waitingInputPollSeconds`, and `dispatchFailureLimit`. `createCardGraph` of one triage root with `callerSessionId`. Flush so the triage session starts. `decomposeTriageCard` into children linked only to that root. Flush so the children start. `completeCard` each child. The last close joins the parent to `ready`. Flush so the assembler starts. `requestReview` the parent under `auto-approve`. Expect one `sessions.send` whose prompt says the root is done. Open a second `createServiceApp` on the same files and expect no second send. Repeat decompose and expect `triage_children_already_created`.

`requestReview` still uses `openParentsOf`, so a child cannot enter review while the decomposed parent sits in `todo`. The review step in this chain is the assembler after join. Changing that check would be a review-behavior edit and is out of this wave.

`withAutoApprove` must stamp `approveReview` after the full event log. Stamping from the new-event suffix alone makes serialize renumber those seqs, so `originDeliveredSeqs` misses the done move and a new process sends it again. The four call sites pass `priorEvents.length + newEvents.length`.

**Failures stay on the existing ports.** `turn-failed` through `SESSION_EVENTS_PATH` with the limit reached parks `needs_input`. A thrown start goes through `applyHostStartFailure` and the same park. While the worker session is assigned, `unblockCard` with that `callerSessionId` returns `Worker cannot unblock a card`. `resolveBlockedCard` with a different caller session returns the card to the dispatcher, which starts it. Fixture integers are arguments in the test, not constants in `src/`.

**README has no digits in that section.** The section states who sets the fields and what unset already means: no claim when `maxConcurrentRunning` is unset, no default project when `defaultProjectId` is unset, `human` when `reviewPolicy` is unset, no tick when `waitingInputPollSeconds` is unset, no park-by-count when `dispatchFailureLimit` is unset. A test reads that section and fails if it contains a digit.

## Risks / Trade-offs

- [Slice tests and this test can drift] → The chain test calls the public service routes, so a broken join or a second origin send fails here even if a slice test is updated in isolation.
- [auto-approve collapses review and done in one apply] → The scenario still requires `requestReview` under that policy. `agent-review` remains specified in `review-approval` and is not re-simulated.
- [README is the only operator doc] → There is no `docs/` tree. The section goes in `README.md`.

## Migration Plan

No data migration. Archive adds the new spec beside the existing ones. Rollback is deleting the test, the README section, and the spec.

## Open Questions

- None.
