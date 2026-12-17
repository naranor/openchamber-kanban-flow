## Design Summary

Slice 12 (`kanban-12-review-handoff`) adds the review handoff loop on top of the sole-writer service and agent tools from slice 11. A worker (human or agent) on a `running` card requests review with a required summary; the card moves to `review` (not a block). A reviewer returns the card for changes with a required reason; the card goes back to the assignee in `ready` when all direct parents are closed, otherwise `todo`. Return does **not** increment the block-retry counter (that counter is introduced in slice 14; this slice neither creates nor touches it). Complete and request-review stay impossible while a direct parent is open.

It resolves every slice-12 obligation from working-tree `openspec/goals/hermes-kanban-board/queue.md` entry 12, goals `design.md` (review is a status; request-changes does not count as a block loop; complete and request-review fail with open parents), and archived slice-11 `design.md` / `apply.md` downstream notes. Stale goals `brainstorm.md` wording that board data lives in `host.storage` through slice 17 is **superseded** by working-tree `queue.md` + goals `design.md` + archived slice-11: from slice 11 the host service is sole writer of `board-document.json` under `OPENCHAMBER_SERVICE_DATA_DIR`.

1. **Own review fields — never overload `completionSummary`**: optional `TaskCard.reviewSummary?: string` (worker handoff) and `TaskCard.reviewReturnReason?: string` (reviewer feedback). Slice 13 adds its own run/handoff fields later. `completionSummary` remains complete-only.
2. **Request review**: domain `requestReview` from `running` → `review`. Validation order: (1) card exists (`Card not found: <id>`), (2) trim-empty summary → `Review summary is required`, (3) column must be `running` → `Card must be in Running to request review`, (4) open-parent gate with exact living wording `Cannot move card to Review while direct parents are open: …`. Success: set `reviewSummary` verbatim, omit `reviewReturnReason`, move to `review`, `updatedAtIso = nowIso`, emit `card.review_requested` then primary `card.moved` (no child cascades — `running`↔`review` is open↔open).
3. **Return for changes**: domain `returnFromReview` from `review` → `ready` iff `openParentsOf` empty else `todo` (closed = `done`|`archived`). Validation order: (1) card exists, (2) trim-empty reason → `Review return reason is required`, (3) column must be `review` → `Card must be in Review to return for changes`. Success: omit `reviewSummary`, set `reviewReturnReason` verbatim, move to computed column, keep assignee project/session, emit `card.review_returned` then primary `card.moved`. Callers never pass destination column. No `blockRetryCount` (or similar) is created or incremented.
4. **Field lifecycle**:
   - `reviewSummary`: set only by `requestReview`; omitted when leaving `review` by any path (`returnFromReview`, plain `moveCard`, `completeCard`).
   - `reviewReturnReason`: set only by `returnFromReview`; **cleared only** by successful `requestReview`. Survives plain moves among `todo`/`ready`/`running`/`blocked`/`done`/`archived` and survives `completeCard` until the next request-review.
   - Visibility: surfaces show `reviewSummary` when the key is set (typical while in `review`); show `reviewReturnReason` when the key is set (typical after return). If a human raw/`Move to` lands in `review` without `reviewSummary`, no summary block is shown (empty omit) — see decision 5.
5. **Human UI paths into review**: On both panel and page, the view-mode control «На ревью» / `Request review` (visible when `columnId === 'running'`) and drag / `Move to` targeting `review` from `running` open the **same** summary prompt; confirm calls `requestReview` via service apply; cancel leaves the card unchanged. Blank summary stays in the prompt. Open-parent / wrong-state errors print in the prompt. **Named parity**: raw `POST /v1/apply` `moveCard` to `review` without summary remains allowed under domain open-parent rules only (same as human raw move to `done` without `completionSummary`). Product UI never uses that raw path for review.
6. **Return UI**: On both surfaces, «Вернуть на доработку» / `Request changes` visible when `columnId === 'review'`; reason prompt; confirm → `returnFromReview`; cancel no-op; errors in prompt.
7. **Authorization**: the board has no reviewer ACL. Any human using the guest UI and any agent with the tools may request review or return for changes (same openness as comment/complete/move today).
8. **Agent tools**: `kanban_request_review` `{ cardId, summary }`, `kanban_return_from_review` `{ cardId, reason }`. Plugin rejects `kanban_move` target `review` with error content naming `kanban_request_review` (mirrors `done` → `kanban_complete`).
9. **Service / guest**: extend `APPLY_TYPES` + wire with `requestReview` / `returnFromReview` (wire omits `nowIso`; service injects). Guest `onRequestReview` / `onReturnFromReview` use existing `applyAndSave`; **zero** `saveBoard(`; single service write helper unchanged. Show JSON top-level optional `reviewSummary` / `reviewReturnReason` included only when set (omit key; never `null`).
10. **Store / events**: parse/serialize both fields like `completionSummary` (present → non-empty `trim()` string stored verbatim; absent → omit; malformed → `Invalid task record: malformed fields`). Canonical task key order: `…, completionSummary, reviewSummary, reviewReturnReason, parentIds`. Events `card.review_requested` `{ kind, cardId, summary, timestamp }` and `card.review_returned` `{ kind, cardId, reason, timestamp }`; full `BoardEvent` / parse / `eventsForCard` / `cardEvents.ts` labels; append order locked above.
11. **Testable acceptance matrix** (must appear in specs): open parent blocks request-review; return with open parent → `todo`; return with all parents closed → `ready`; parent opens while card already in `review` then return → `todo`; parent closes then return → `ready`; re-request replaces `reviewSummary` and clears `reviewReturnReason`; event order `review_*` then `card.moved`; return never invents/increments block-retry; complete still gated; agent move-to-review rejected.
12. **Out of scope**: block/unblock + retry counter (14); run history / structured completion handoff (13); dispatcher (18); inventing limits/debounce/hardcodes/implicit defaults; staging foreign dirty files.

### Capabilities, Spec Amendments & Build

- **New**: `review-handoff`.
- **Modified** (full restatements; keep scenario names): `card-move`, `card-dependencies`, `board-persistence`, `agent-board-tools`, `board-service`, plus UI-facing deltas in `card-editing` / `board-columns` only where detail controls/sections must be named; preserve `surfaceRenderer` purity / `focus(` / allowed-controls exclusion of specialized sections (add review section to exclusion list like session/deps).
- **Manifest**: no new capabilities; rebuild `panel/*.js`, `service/main.js`, `plugin/index.js`.

### Contract sketch

**Domain errors (exact)**

- `Review summary is required`
- `Review return reason is required`
- `Card must be in Running to request review`
- `Card must be in Review to return for changes`
- `Card not found: <id>`
- Open-parent: `Cannot move card to Review while direct parents are open: …` (same `formatCardRef` / `openParentsOf` order as living move)

**UI handlers**

- `onRequestReview(cardId: string, summary: string): Promise<BoardState>`
- `onReturnFromReview(cardId: string, reason: string): Promise<BoardState>`
- Prompt section classes locked in design (`card-review-request` / `card-review-return`); English button labels in code (`Request review`, `Request changes`) with visible summary/reason text on the card body when keys set.

**Show JSON** (`GET /v1/cards/:id`): existing fields plus optional top-level `reviewSummary` / `reviewReturnReason` when set on that card (not on parents).

## Alternatives Considered

### Alternative A: Overload `completionSummary` for review text
- **Approach**: Reuse `completionSummary` when moving to `review`.
- **Pros**: No new card field.
- **Cons**: Violates slice-11 apply/design; conflates done vs review; breaks show/parent completion.
- **Why not chosen**: Forbidden.

### Alternative B: Review only via plain `moveCard` + free-text comment
- **Approach**: No dedicated commands; comment then drag.
- **Pros**: Tiny diff.
- **Cons**: No required summary/reason; return destination not parent-aware; agent lacks «На ревью».
- **Why not chosen**: Queue unmet.

### Alternative C: Dedicated commands + own fields + UI prompts + agent tools (chosen)
- **Approach**: `requestReview` / `returnFromReview`, two fields, both-surface prompts (including intercepting drag/Move-to review from running), two plugin tools, service apply; raw human `moveCard` to review without summary remains; agent move to review rejected.
- **Pros**: Matches queue 12, goals, slice-11 field rule, completeCard patterns, sole-writer path.
- **Cons**: More surface than B.
- **Why it won**: Only approach that satisfies queue and prior-slice obligations without overloading `completionSummary` or inventing block-retry behavior.

## Agreed Approach

Alternative C. One domain module owns the transitions; panel, page, and plugin call the same commands through the host service apply path. Review remains a column status, not a block. Slice 14 owns typed blocks and the retry counter this return path must never increment.

## Key Decisions

- Fields: `reviewSummary`, `reviewReturnReason` (never `completionSummary`).
- Commands: `requestReview`, `returnFromReview`.
- Tools: `kanban_request_review`, `kanban_return_from_review`.
- Exact errors and validation order locked in Design Summary §2–3.
- Return destination: `ready` if no open direct parents, else `todo`.
- Return does not create or mutate any block-retry counter.
- No reviewer ACL.
- UI intercepts drag/Move-to `review` from `running` into the summary prompt; raw apply `moveCard` to `review` without summary remains (named parity with raw done).
- `reviewReturnReason` cleared only by successful `requestReview`.
- Guest writes only via service apply; zero `saveBoard(`; single write helper.
- Goals brainstorm storage-through-17 wording superseded by slice-11 service SoT.
- Foreign dirty files never staged.

## Open Questions

None.
