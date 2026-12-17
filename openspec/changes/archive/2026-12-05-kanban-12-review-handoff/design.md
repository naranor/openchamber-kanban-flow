## Context

Slice 11 made the keep-running host service the sole writer of `board-document.json`, routed all guest mutations through `POST /v1/apply`, and shipped six agent tools. `review` is already a column with an open-parent gate on `moveCard`, but there is no required handoff summary, no return-for-changes command, no review fields, and no agent «На ревью» tool. `completionSummary` is reserved for `completeCard`. Block/unblock and any block-retry counter belong to slice 14.

Working-tree `queue.md` entry 12: agent and human on a `running` card have «На ревью»; card goes to `review` (not a block) with a summary visible on the card; reviewer has «Вернуть на доработку» with a reason; return lands in `ready` if parents closed else `todo`; return does not increment block-retry; complete and request-review stay impossible with an open parent.

Constraints carried forward: zero `saveBoard(` in `boardReady.ts`; single service write helper; wire omits `nowIso`; no new manifest capabilities; no hardcodes / implicit defaults / new limits; foreign dirty files never staged. Goals brainstorm storage-through-17 wording is superseded by slice-11 service SoT.

Living exact-count contracts today: `APPLY_TYPES` length **14**, plugin tools **6**. This change updates them to **16** apply types and **8** tools; specs/tests/bundles must restate those counts.

## Goals / Non-Goals

**Goals:**
- Domain `requestReview` / `returnFromReview` with own fields `reviewSummary` / `reviewReturnReason`.
- Both-surface UI prompts and card-visible texts; intercept only `running`→`review` drag/Move-to into the request prompt.
- Agent tools `kanban_request_review` / `kanban_return_from_review`; reject `kanban_move`→`review`.
- Service allowlist/wire/show extensions; sole-writer and guest apply path unchanged in shape.
- Specs + tests covering open-parent, return destination (including parent state changes between request and return), field lifecycle, event order, agent gates, exact counts 16/8.

**Non-Goals:**
- Block/unblock tools or `blockRetryCount` (14).
- Run history / structured completion handoff (13).
- Overloading `completionSummary` for review.
- Reviewer ACL / roles.
- Changing migrate, heartbeat, or session-start Phase 2 host calls.
- Editing `queue.md` / `.agents/` / `.cursor/` / archive yaml / `dev/`.

## Decisions

### 1. Own fields and lifecycle matrix

| Command / path | `reviewSummary` | `reviewReturnReason` |
| --- | --- | --- |
| `requestReview` success | set verbatim | omit (clear) |
| `returnFromReview` success | omit | set verbatim |
| `moveCard` leaving `review` | omit | preserve |
| `moveCard` entering `review` (raw) | leave unset / do not create | preserve |
| `moveCard` other columns | preserve if still in review else omit when leaving review; never create | preserve |
| `completeCard` | omit (leaves review/open for done) | preserve |
| Re-`requestReview` | replace | omit |

Parse/serialize both fields like `completionSummary`: present → non-empty `trim()` string stored verbatim; absent → omit; null/non-string/trim-empty → `Invalid task record: malformed fields`; unknown task keys stripped on serialize. Canonical order: `…, completionSummary, reviewSummary, reviewReturnReason, parentIds`.

### 2. Domain commands

**`requestReview({ id, summary, nowIso })`**
1. Card missing → `Card not found: <id>`
2. `summary.trim() === ''` → `Review summary is required`
3. `columnId !== 'running'` → `Card must be in Running to request review`
4. Open parents → `Cannot move card to Review while direct parents are open: …`
5. Else: apply field row above; `columnId='review'`; `updatedAtIso=nowIso`; events `[card.review_requested, card.moved]` (no cascade). Assignee unchanged.

**`returnFromReview({ id, reason, nowIso })`**
1. Card missing → `Card not found: <id>`
2. `reason.trim() === ''` → `Review return reason is required`
3. `columnId !== 'review'` → `Card must be in Review to return for changes`
4. Destination = `openParentsOf` empty ? `ready` : `todo` (evaluated at return time — if a parent opened/closed after request, destination follows current parents)
5. Apply field row; move; keep assignee project/session; events `[card.review_returned, card.moved]` (no cascade). Never invent/increment block-retry.

Mandatory acceptance cases: open parent blocks request; return with open parent → `todo` + assignee preserved; return with all closed → `ready`; parent opens while card already in `review` then return → `todo`; parent closes then return → `ready`; re-request replaces summary and clears return reason; event order as above.

### 3. Events

- `card.review_requested`: `{ kind:'card.review_requested', cardId, summary, timestamp }` — all required; `summary`/`cardId` non-empty trim; verbatim; unknown keys stripped; parse failures → invalid event record (same style as `card.completed`).
- `card.review_returned`: `{ kind:'card.review_returned', cardId, reason, timestamp }` — same rules for `reason`.
- Included in `eventsForCard` by `cardId`.
- `cardEvents.ts` labels: `Review requested: ${summary}` and `Returned for changes: ${reason}` (English, matching `Completed: ${summary}` style).

### 4. Service wire and show

- `APPLY_TYPES` length **16** including `requestReview`, `returnFromReview`.
- Wire shapes: `{ type:'requestReview', input:{ id:string, summary:string } }` and `{ type:'returnFromReview', input:{ id:string, reason:string } }`.
- Reject with `Invalid apply wire` (400, no write) when: `nowIso` present; destination/extra keys that break the locked shape; `id`/`summary`/`reason` missing or non-string. Domain blank-trim errors still return 400 with domain message after a well-typed wire.
- Inject `nowIso` via deps only. Single write helper + mutex unchanged.
- Show: existing fields + optional top-level `reviewSummary`/`reviewReturnReason` when set on **that** card; omit unset; never null; parents unchanged.

### 5. Guest UI (DOM contract)

- Handlers: `onRequestReview(cardId, summary)`, `onReturnFromReview(cardId, reason)` → `applyAndSave` without clocks.
- Placement: in view-mode `section.card-session` sibling area — new `section.card-review` after session section, before dependencies when present; buttons inside `.card-review-row`.
- Buttons: label `Request review` when `columnId==='running'`; label `Request changes` when `columnId==='review'`; absent otherwise.
- Prompt: `div.card-review-prompt` with title `Request review` or `Request changes`, textarea `.card-review-prompt-text`, Confirm / Cancel, error `.card-review-prompt-error`.
- Intercept: drag or Move-to targeting `review` **only when** current card is `running` → open request prompt. Other source columns → plain `moveCard`.
- Prompt UX: cancel no-op; blank stays with domain/local message; apply failure keeps draft + error; in-flight disables Confirm; closing detail cancels prompt.
- Card body when keys set: `.card-review-summary` / `.card-review-return-reason` text nodes (verbatim field values).
- Allowed-controls: exclude `.card-review` like session/deps/comments; base Edit/Close/Move counts unchanged.

### 6. Plugin

- Tool count **8**: add `kanban_request_review`, `kanban_return_from_review`.
- Local pre-service validation: blank `summary`/`reason` (after trim) → tool error content `Review summary is required` / `Review return reason is required` with **no** HTTP apply.
- `kanban_move` target `review` → reject naming `kanban_request_review` (no apply).
- `kanban_show` content lines (when set, after status/comments/parents block): `Review summary: <verbatim>` then `Review return reason: <verbatim>`; omit lines when keys absent.
- No ACL.

### 7. Alternatives rejected

- Overload `completionSummary` — forbidden.
- Comment-only handoff — queue unmet.
- Domain-forbid all `moveCard` to `review` — breaks raw human parity with done.
- Introduce block-retry early — slice 14.

## Risks / Trade-offs

- [Raw human move to `review` without summary] → Accepted parity with raw done; product UI uses `requestReview`.
- [Stale `reviewReturnReason` after complete] → Cleared only by next request-review.
- [Drag from non-running into review] → Plain move; only running intercepted.
- [No reviewer ACL] → Matches open board.

## Migration Plan

1. Specs commit on branch `kanban-12-review-handoff` (no worktree).
2. Implement domain → store → service → plugin → UI test-first; rebuild bundles; apply counts 16/8.
3. No data migrate: absent keys omit; old documents load.
4. Rollback: remove commands/tools/UI; boards without keys stay valid.

## Open Questions

None.
