## Why

After slice 11, agents can complete cards but cannot hand work to a human (or peer) reviewer: `review` is only a plain column. Queue entry 12 needs a real review loop — request review with a visible summary from `running`, and return for changes with a reason to `ready`/`todo` without treating review as a block or touching the future block-retry counter — so workers and reviewers share one durable handoff on the sole-writer board.

## What Changes

**Review handoff domain and fields**
- From: Cards enter `review` only via plain `moveCard`; no review summary/return reason; no request/return commands; `completionSummary` is complete-only.
- To: `requestReview` (`running`→`review`, required `reviewSummary`, open-parent gate) and `returnFromReview` (`review`→`ready` if no open direct parents else `todo`, required `reviewReturnReason`). Own fields never overload `completionSummary`. Lifecycle: `reviewSummary` omitted when leaving `review` by any path (`returnFromReview`, plain `moveCard`, `completeCard`); plain `moveCard` into `review` never creates either field; `reviewReturnReason` set only by return, preserved across plain moves/`completeCard`, cleared **only** by successful `requestReview`. Events: `card.review_requested` `{ kind, cardId, summary, timestamp }` or `card.review_returned` `{ kind, cardId, reason, timestamp }`, then primary `card.moved` (no cascade for these open↔open / return paths). Parse: null/non-string/trim-empty → `Invalid task record: malformed fields`; valid strings verbatim; absent omitted; unknown task keys stripped on serialize. Canonical order: `…, completionSummary, reviewSummary, reviewReturnReason, parentIds`.
- Reason: Queue 12 + goals + slice-11 field ownership.
- Impact: Domain, store, events, cardEvents labels.

**Human UI on panel and page**
- From: No Request review / Request changes; drag/Move-to `review` is immediate plain move.
- To: Running cards show Request review. **Only** `running`→`review` via drag or Move-to is intercepted into the same summary prompt → `requestReview` (cancel no-op; blank/apply errors stay in prompt; duplicate submit blocked while in flight; draft kept after apply failure). Moves into `review` from any other column stay plain `moveCard` under existing domain rules. Review cards show Request changes → `returnFromReview`. Both surfaces via service `applyAndSave` (zero `saveBoard(`). Raw `POST /v1/apply` `moveCard` to `review` without summary remains (parity with raw done).
- Reason: Queue human «На ревью» / «Вернуть на доработку».
- Impact: surfaceRenderer, boardReady, CSS/sections, allowed-controls exclusions.

**Agent tools, service wire, show**
- From: Six tools; `kanban_move` may target `review`; show has no review fields.
- To: Tools `kanban_request_review` / `kanban_return_from_review`; reject `kanban_move`→`review` naming `kanban_request_review`. Wire `{ type:'requestReview', input:{ id, summary } }` and `{ type:'returnFromReview', input:{ id, reason } }` — no `nowIso` (service injects); return wire has no destination column. No reviewer ACL. `GET /v1/cards/:id` and `kanban_show` expose the same optional top-level `reviewSummary`/`reviewReturnReason` on the requested card only when set (omit unset; never null; parents unchanged).
- Reason: Queue agent «На ревью» + reviewer return; slice-11 wire clocks.
- Impact: Plugin, service allowlist/wire/show, specs.

## Capabilities

### New Capabilities
- `review-handoff`: Request/return commands, field lifecycle, events, both-surface prompts/controls, parent-aware return destination, no block-retry interaction.

### Modified Capabilities
- `board-persistence`: Parse/serialize review fields + new event kinds/labels/key order.
- `card-move`: UI intercept only for `running`→`review`; agent rejects `review`; raw move parity.
- `card-dependencies`: Request-review open-parent gate; return uses `openParentsOf`.
- `agent-board-tools`: Two tools; move gate; show review fields.
- `board-service`: Allowlist/wire; show optional keys; sole-writer unchanged.
- `card-editing`: Detail shows review texts when set; new sections/controls.
- `board-columns`: Column set unchanged; card body may show review texts.

## Impact

- Domain / store / service / plugin / UI / tests as in brainstorm; rebuild panel + service + plugin bundles.
- Non-goals: block/unblock + retry (14); run history (13); overload `completionSummary`; new manifest capabilities; foreign dirty staging.
