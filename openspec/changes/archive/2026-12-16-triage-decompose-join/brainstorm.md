## Design Summary

The dispatcher claims a `triage` card as an agent session and starts it with a specify/decompose prompt. The agent calls `kanban_clarify` / `kanban_decompose`. The service does not call a model. After decompose, children whose only open parent is that decomposed parent become `ready` and can start. The parent stays in `todo` until every direct child is closed, then moves to `ready` and is claimed with an assembler prompt that tells it to read each child and close with `kanban_complete`. A second decompose is the existing no-op. `autoDecompose` is not a gate.

## Alternatives Considered

### Alternative A: Keep guest generate, only fix the seed

- **Approach**: Leave `host.generate` in the panel. On service start, replay the same guest decompose path for triage cards that appeared while the surface was closed.
- **Pros**: Reuses the existing JSON prompts and `expandDecomposeTriageCard`.
- **Cons**: The service would have to call a model, which `board-service` forbids. D1=A says the dispatcher starts an agent session and the service stores no model. A closed UI still has no guest to call `host.generate`.
- **Why not chosen**: Contradicts D1=A and the service model ban.

### Alternative B: Invert the parent graph (Hermes)

- **Approach**: After decompose, make the parent a child of every child so the existing open-parent gate holds the parent and releases it when the children close.
- **Pros**: Reuses `openParentsOf` with no exception. Join falls out of the ready cascade.
- **Cons**: D8=A keeps the parent as the assembler, not as a new child. Inverting `parentIds` would also change prompts, delete, and swarm cards that share the gate. G12 names inversion as the Hermes implementation, not the locked decision.
- **Why not chosen**: D8=A is a column transition back to `ready`, not a graph inversion.

### Alternative C: Dispatcher triage session, non-blocking decompose parent, explicit join

- **Approach**: Claim triage cards in place (column stays `triage`) through `sessions.start`. Treat a parent that lists the child in `triageDecomposedChildIds` as non-blocking. When the last child closes, move that parent from `todo` to `ready` and start it with an assembler section in the session prompt.
- **Pros**: Matches D1=A and D8=A. `kanban_decompose` still requires `triage`. Swarm edges do not carry `triageDecomposedChildIds`, so the verifier and assembler stay gated. The service still does not import `generateText`.
- **Cons**: Start, done/review, claim, and the parent-close cascade must use the blocking-parent helper. A new card field stores the visible failure.
- **Why not chosen**: This is the chosen approach.

## Agreed Approach

Alternative C. D1=A applies to triage only in this change: the dispatcher starts an ordinary agent session (`sessions.start`) on the triage card. D8=A: after every direct child is in a closed column, the parent in `todo` becomes `ready` and runs as the assembler. Review (W5) and write roles (W6) stay out.

`autoDecompose` decision: delete it as a condition and as a UI switch. Keep the stored key, `setBoardAutoDecompose`, and `board.auto_decompose_set` so existing journals still load. The dispatcher MUST NOT read the key. No new boolean is written on boards that omit it, and omitted does not mean a hidden "on" default for a feature flag — triage claim follows the same rule as every other claim: it runs only when `maxConcurrentRunning` is set. That already-specified unset cap is the off switch. An inverted `autoDecompose: true` = pause would mis-read boards that turned the old switch on.

## Key Decisions

- Triage candidates are cards in `triage` with no `triageDecomposedChildIds`, no `assigneeSessionId`, and no `triageAgentPending`. The claim pass takes ready candidates first, then triage candidates, under the same caps.
- Phase 1 sets `triageAgentPending: true` and leaves the column `triage`. Phase 2 calls `sessions.start` with `buildTriageAgentPrompt`. Attach sets `assigneeSessionId` and omits pending. The card is not moved to `running`, so `kanban_decompose` still sees `triage`.
- In-flight triage work (pending or a triage card with `assigneeSessionId`) counts toward `maxConcurrentRunning` and the per-project cap. Unset global cap starts nothing, including triage.
- Create into `triage` wakes claim. Service start already enqueues claim per active board; that pass is the catch-up. Guest `trackAutoDecompose` and the Auto-decompose switch go away. Manual Specify and Decompose still use guest `host.generate`.
- Start failure and a triage turn that ends without a decompose marker set `triageAgentError`, clear the session and pending, leave the card in `triage`, and the next claim pass may retry. When `dispatchFailureLimit` is set, the living park rules apply. When it is unset, the count stays omitted. No new limit.
- `blockingOpenParentsOf` is `openParentsOf` minus parents whose `triageDecomposedChildIds` includes this card. Start, claim, done/review gates, unlink promotion, parent-close cascade, and idle `open_parent` use it. `openParentsOf` itself still returns every open parent.
- Decompose still creates children in `todo` and links them. After the marker is set, each child with no blocking open parent and placement that allows `ready` moves to `ready`. Sibling links still wait.
- Join: when a direct child becomes closed and every direct child of a parent with `triageDecomposedChildIds` is closed and that parent is in `todo`, move the parent to `ready` and append a cascade `card.moved`. The next claim uses the assembler section.
- Assembler prompt, only when `triageDecomposedChildIds` is set, tells the agent to `kanban_show` each child (workReport, completionSummary, comments, runAttempts) and then `kanban_complete` with a summary. Swarm cards do not get that section.
- Replay of `decomposeTriageCard` when the marker is set stays HTTP 200 `notice: triage_children_already_created` with no second batch.

## Open Questions

- None for this change. Goal-judge sessions (D1 for W5), write-role enforcement (D7/W6), and the liveness tick (W4) stay in their waves.
