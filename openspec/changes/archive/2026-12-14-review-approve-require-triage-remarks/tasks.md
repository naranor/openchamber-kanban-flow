## 1. Domain: work report, approve, reject, remove return

- [x] 1.1 Add `workReport?: string` to `TaskCard`; `requestReview` writes `workReport` and no longer writes `reviewSummary`; `moveCardInternal` clears `reviewSummary` for any non-review target and `workReport` for any target other than `review`, `done`, `archived`; `blockCard` (from review) clears both
- [x] 1.2 Add `approveReview` with validation order, Done gate, `reviewSummary` set after the move, `workReport` kept, no `completionSummary`; export from `src/domain/index.ts`
- [x] 1.3 Add `rejectReview` with target `triage|todo|ready`, remarks required, Ready unfinished-children rule, `reviewSummary` set, block memory untouched; `requestTriage` on a `review` card throws `Use rejectReview to send a card in Review to triage`
- [x] 1.4a `completeCard` throws `Use approveReview to leave Review` for a card in `review` (other columns unchanged)
- [x] 1.4 `placementColumnIds` for `review` lists `triage`, `todo`, `done`, and `ready` (only without unfinished children); `moveCard` from `review` to those targets throws `Use approveReview or rejectReview to leave Review`
- [x] 1.5 Remove `returnFromReview`, `reviewReturnReason`, and their helpers from the domain, `BoardCommand`, and exports

## 2. Events and persistence

- [x] 2.1 Replace `card.review_returned` with `card.review_approved` and `card.review_rejected` in the event union, `applyBoardCommand`, `eventsForCard`, and the timeline labels in `src/ui/cardEvents.ts`
- [x] 2.2 Store: validate and round-trip `workReport`; stop reading and writing `reviewReturnReason`; parse and serialize the two new events; remove `card.review_returned`
- [x] 2.3 Tolerant loader: export `BOARD_EVENT_KINDS` with a compile-time exhaustiveness check; `deserializeEventLog` never throws (non-record or non-array input loads empty; non-object, unknown-kind and malformed entries are skipped; `seq` always renumbered `1..n`); the catalog loader behaves the same; serialization stays strict; update the existing loader tests that expect throws (including the `card.unknown` item in `tests/boardPersistenceStore.test.ts`)

## 3. Service and plugin

- [x] 3.1 Service: replace `returnFromReview` with `approveReview` and `rejectReview` in `APPLY_TYPES`, `toCommand`, and wire validation; card show JSON includes `workReport` and drops `reviewReturnReason`; each `parents` entry includes `workReport` for a done/archived parent
- [x] 3.2 Plugin: `kanban_approve_review` (summary required), `kanban_reject_review` (`columnId`, `reason` required), remove `kanban_return_from_review`, `kanban_move` redirects from `review`, `kanban_show` prints `Work report` for the card and under each parent that has one
- [x] 3.3 Auto-review: assert `workReport` (not `reviewSummary`) in session-events tests; no code change in `sessionEvents.ts`

## 4. UI

- [x] 4.1 `ReviewState.action` `'request' | 'approve' | 'reject'` with `targetColumnId`; buttons `Approve`, `Send to Triage`, `Send to To Do`, `Send to Ready`; prompt titles, labels, validation; handlers `onApproveReview` / `onRejectReview` wired in `boardReady.ts`; remove `onReturnFromReview` and `Request changes`
- [x] 4.2 Intercept `review → done|triage|todo|ready` in `requestMove`; show `.card-review-work-report`; remove `.card-review-return-reason`; relabel request-review textarea `Work report (required)`

## 5. Specs sweep, build, verify

- [x] 5.1 Update existing tests that referenced `returnFromReview`, `reviewReturnReason`, `review_returned`, `Request changes`, or `reviewSummary` as the worker report; run `bun run check`
- [x] 5.2 Rebuild bundles with `bun run build` (`panel/*.js`, `service/main.js`, `plugin/index.js`)
- [x] 5.3 Sweep stale names (`returnFromReview`, `reviewReturnReason`, `review_returned`, `kanban_return_from_review`, tool counts) by direct edit in `openspec/specs/{board-service,board-dispatcher,board-columns,card-dependencies,board-persistence,block-unblock,agent-board-tools,run-history,card-editing}/spec.md`; run `openspec validate --specs`
