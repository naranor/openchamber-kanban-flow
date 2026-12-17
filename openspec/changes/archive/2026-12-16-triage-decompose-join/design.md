## Context

Decompose is a guest `host.generate` path gated by `board.autoDecompose === true` and by `trackAutoDecompose` in `src/ui/boardReady.ts`. That function runs only after a surface apply, seeds existing triage ids, and does not retry. `listDispatchClaimCandidates` only returns `ready` cards with `openParentsOf` empty. `expandDecomposeTriageCard` links every child to the parent and moves the parent to `todo`. Children then fail `Cannot start card while direct parents are open`, and the parent cannot enter `ready` while those children are open. `buildSessionStartPrompt` already lists children and tells a worker to `kanban_show` them; nothing moves the decomposed parent back to `ready`.

## Goals / Non-Goals

**Goals:**

- Dispatcher starts a triage agent session with the UI closed, including cards already in `triage` at service start.
- The agent decomposes through `kanban_decompose`. Children start. The parent waits, then becomes `ready` and completes as the assembler.
- A failed attempt is stored on the card and a later claim pass can retry.
- Replay does not create a second child batch.
- Service and plugin still never call a model.

**Non-Goals:**

- Review policy and the goal judge (W5).
- Write-role enforcement and opening read of every child field beyond the assembler prompt (W6 / D7).
- Dispatcher liveness tick, orphan `running` recovery, and a new failure cap (W4).
- Graph inversion of `parentIds`.
- Deleting `setBoardAutoDecompose` or `board.auto_decompose_set`.

## Decisions

1. **Triage claim stays in `triage`.** `claimCardRunning` requires `ready` and would make `requireTriageCard` fail. Phase 1 only sets `triageAgentPending`. Attach writes `assigneeSessionId` on the triage card.
2. **Same caps.** Slot count is `columnId === 'running'` plus triage cards that are pending or have `assigneeSessionId`. Per-project cap uses the card project or `defaultProjectId`, stamped with `setCardAssignee` the same way as a ready claim.
3. **Prompt split.** `buildTriageAgentPrompt` does not use the worker terminal-tool protocol. `buildSessionStartPrompt` gains an Assembler block only when `triageDecomposedChildIds` is set.
4. **Blocking parent, not a new edge.** `blockingOpenParentsOf` drops a parent that lists this card in `triageDecomposedChildIds`. Swarm workers, verifier, and assembler do not use that marker, so their gates stay.
5. **Join inside the close transition.** `moveCardInternal` promotes the decomposed parent from `todo` to `ready` when the closing card was its last open child. Event code appends one cascade `card.moved` for that parent.
6. **`autoDecompose` is ignored.** The settings switch and `trackAutoDecompose` are removed. Manual Specify/Decompose buttons stay on guest `host.generate`.
7. **Failure field.** `triageAgentError` is optional card text. Turn-finished and turn-failed for a session attached to a `triage` card do not request review; they set the error, clear the session, and wake claim.

## Risks / Trade-offs

- A triage session occupies a dispatcher slot while the column is still `triage`. The running column count alone would under-count. The slot helper is the mitigation.
- A turn that ends after a successful decompose finds no session on the card, because the chain clears `assigneeSessionId`. The service best-effort stops that id and does not fail the apply.
- Unset `dispatchFailureLimit` retries on later passes with no numeric cap. That matches ready-card start failures. This change does not add one.
- Boards that stored `autoDecompose: true` keep the key and gain service triage whenever the cap is set, which is the G8 fix, not a new default value.
