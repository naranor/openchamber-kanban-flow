## Design Summary

W1–W7 already implement the autonomous path on master (`693aa5e`): intake graph, default project and idle reasons, service triage and join, liveness tick and the shared failure counter, unattended review, orchestrator resolve, and origin delivery. Nothing asserts that path as one chain while the panel and page stay closed. This wave adds that contract, one service-level acceptance test, the four failure cases named in the goal queue, and a README section. It does not add a ninth wave and does not change dispatcher, review, or delivery behavior.

## Alternatives Considered

### Alternative A: One new capability plus a service test and a README section

- **Approach**: Add `autonomy-chain` as a living acceptance spec. Drive `createServiceApp` with in-memory files, `startServiceSession`, and `sessionControl.send`, the same harness as `tests/triageDecomposeJoin.test.ts` and `tests/originDelivery.test.ts`. Do not mount the panel or page. Document the five owner-set fields in `README.md` with the unset behavior already specified, and no recommended number.
- **Pros**: The chain is one testable contract. Existing commands stay the implementation. Unset settings stay unset.
- **Cons**: The test repeats steps that slice tests already cover, on purpose, so a break in the join is visible in one place.
- **Why not chosen**: This is the agreed approach.

### Alternative B: Extend each living spec with an end-to-end scenario

- **Approach**: Add a closed-UI scenario to `agent-board-tools`, `triage-orchestration`, `board-dispatcher`, `review-approval`, and `board-service`.
- **Pros**: No new capability name.
- **Cons**: Archive would rewrite seven specs for a test that none of them owns. A later edit to one slice would look like a chain change.
- **Why not chosen**: The queue asks for one new spec of the whole chain.

### Alternative C: A scripted UI walk with the panel mounted

- **Approach**: Mount the board and click through triage, review, and join.
- **Pros**: Exercises the guest surface.
- **Cons**: The goal says the chain works with the UI closed. A mounted panel would not prove that. It would also retest rendering that W1–W7 already cover.
- **Why not chosen**: Acceptance is a fake host with the UI closed.

## Agreed Approach

Alternative A. The happy path is: owner settings, `createCardGraph` of a triage root with `callerSessionId`, triage start, `decomposeTriageCard`, child starts, `requestReview` under owner-chosen `auto-approve`, parent join to `ready`, assembler start, assembler `requestReview` to `done`, one origin done turn. A second service process on the same document does not send again, and a second decompose does not add children.

Failure cases use the same service app: a `turn-failed` event parks at `dispatchFailureLimit`; a thrown `startServiceSession` parks the same way; `unblockCard` from the worker session is refused; `resolveBlockedCard` from an orchestrator session lets the dispatcher start the card. Fixture numbers exist only in the test. Product code gains no default.

## Key Decisions

- New capability `autonomy-chain` only. Living W1–W7 requirements stay as they are.
- Harness is `createServiceApp` plus memory files. No `mountBoard`. No new service route.
- Owner-chosen policy in the happy path is `auto-approve`, already specified. `agent-review` stays valid and is not reimplemented here.
- README section names `maxConcurrentRunning`, `defaultProjectId`, `reviewPolicy`, `waitingInputPollSeconds`, and `dispatchFailureLimit`. Unset means the behavior already specified: no starts, no default project, `human` review, no tick, no failure park. No sample number.
- Apply runs on branch `autonomy-e2e-contract` in this checkout. No git worktree.

## Open Questions

- None. The queue fixes the chain, the four failure cases, and the documentation rule. W9 is out of scope.
