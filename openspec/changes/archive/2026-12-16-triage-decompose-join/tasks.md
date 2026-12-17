## 1. Blocking parents and join

- [x] 1.1 Add `blockingOpenParentsOf` in `src/domain/board.ts` and export it from `src/domain/index.ts`. Use it in `validateCardReadyToStart`, `listDispatchClaimCandidates`, the done/review move gate, unlink promotion, parent-close cascade, and link demotion when the parent lists the child.
- [x] 1.2 In `moveCardInternal`, when a card becomes closed, move each `todo` parent that has `triageDecomposedChildIds` and no remaining open direct child to `ready`.
- [x] 1.3 In `src/domain/events.ts`, append a cascade `card.moved` for that parent next to the existing child-cascade events on close commands.
- [x] 1.4 Point `explainDispatchIdle` and dispatcher `readyEligible` at `blockingOpenParentsOf`.
- [x] 1.5 Domain tests in `tests/triageDecomposeJoin.test.ts` for the marked-child start, the real-parent block, last-child join, and an earlier close that leaves the parent in `todo`.

## 2. Decompose chain and persistence

- [x] 2.1 In `expandDecomposeTriageCard`, after `setTriageDecomposedMarker`, move each child with no blocking open parent and ready placement to `ready`. Leave a child that still has a blocking parent in `todo`.
- [x] 2.2 On `leaveTriageToTodo`, omit `assigneeSessionId`, `triageAgentPending`, and `triageAgentError`.
- [x] 2.3 Add the two optional fields to `TaskCard`, `parseTaskCard`, and serialize. Reject a blank error and `triageAgentPending: false`.
- [x] 2.4 Tests: three children land in `ready` and the parent in `todo`; a sibling link stays in `todo`; store round-trip and reject; second decompose still returns `triage_children_already_created` with the same child ids.

## 3. Dispatcher triage claim

- [x] 3.1 Add `buildTriageAgentPrompt` and the Assembler section in `buildSessionStartPrompt` when `triageDecomposedChildIds` is set.
- [x] 3.2 Extend `prepareNextClaim` to take triage candidates after ready candidates. Phase 1 sets `triageAgentPending` and clears `triageAgentError` without leaving `triage`. Count pending and triage sessions in the slot total. Stamp `defaultProjectId` the same way as a ready claim.
- [x] 3.3 On start failure, store `triageAgentError`, omit pending and session, and apply the living `dispatchFailureLimit` park. Do not retry that id in the same pass.
- [x] 3.4 `wakeModeAfterApply` returns `claim` when `createCard` or `createCardGraph` adds a `triage` card.
- [x] 3.5 Attach path for a triage claim writes `assigneeSessionId` on the triage card and omits pending. Do not require `columnId === 'running'`.
- [x] 3.6 Tests in `tests/triageDecomposeJoin.test.ts` or `tests/serviceDispatcher.test.ts`: unset cap starts nothing; ready card wins the only slot; success stays in `triage` with a prompt that contains `kanban_decompose`; failure stores the error; the next pass retries; assembler prompt names child ids; a card without the marker has no `Assembler:` line.

## 4. Service session events and stop

- [x] 4.1 `findSessionCards` matches `triage` plus `assigneeSessionId` for terminal events. Plan `turn-finished` as error `Triage agent ended without decompose` and `turn-failed` as the living reason. Do not request review. Clear session and pending, stay in `triage`, enqueue claim.
- [x] 4.2 Ignore `question-asked` and `permission-asked` for a triage-column card.
- [x] 4.3 After a mutating specify/decompose that had `assigneeSessionId`, best-effort `sessions.stop`. The idempotent no-op must not stop or write.
- [x] 4.4 Service test: create a triage card with the UI functions uninvolved, run the claim pass, apply decompose of three children, complete the children, observe the parent in `ready`, claim it, complete it to `done`, replay decompose and assert the child count is unchanged. Assert `src/service` does not import `src/host/generate.ts`.

## 5. Guest auto path

- [x] 5.1 Remove `trackAutoDecompose`, the triage seed, and the Auto-decompose switch from `boardReady.ts`, `boardFilters.ts`, and `surfaceRenderer.ts`. Keep manual Specify and Decompose on `host.generate`.
- [x] 5.2 Show `card.triageAgentError` in `section.card-triage` as `role="alert"` when the detail card is in `triage`.
- [x] 5.3 Update tests that expect the Auto-decompose label so they expect it to be absent. Add a test that a stored `triageAgentError` is visible in the triage section.

## 6. Check

- [x] 6.1 Run `bun test` and `bun run check`. Fix failures by changing code, not linter config. Do not add a cap, a timeout, or a default for `maxConcurrentRunning` or `autoDecompose`.
