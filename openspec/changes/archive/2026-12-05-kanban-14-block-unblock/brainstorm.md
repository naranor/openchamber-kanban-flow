## Design Summary

Slice 14 (`kanban-14-block-unblock`) adds typed block / unblock on top of the sole-writer service (11), review handoff (12), and run history (13). Humans and agents block a card with a required reason and a block kind (`needs_input` | `dependency` | `capability`; omitted kind → `needs_input`). Unblock returns the card to `review` when it was blocked from review and parents are closed, otherwise to `ready` when parents are closed, otherwise `todo`. The same block reason twice after unblocks routes the card to `triage` instead of `blocked` again. Successful `completeCard` resets the retry counter; unblock does not. Agent tools `kanban_block` and `kanban_unblock` are added. Guest writes stay on service apply only (zero `saveBoard(` in `boardReady`).

It resolves every slice-14 obligation from working-tree `openspec/goals/hermes-kanban-board/queue.md` entry 14, goals `design.md` (same block reason twice → triage; review is not a block), and deferred notes from archived slices 11–13 (`blockCard` / unblock tools; blocked-attempt `summary` on typed block; `returnFromReview` never mutates `blockRetryCount`).

Goals design shorthand “the same block reason twice routes to triage” means the queue §14 rule: after a typed block that set `blockRetryCount >= 1`, then unblock (counter kept), a later typed block with the **same verbatim** `blockReason` lands in `triage` — not a second consecutive block without unblock, and not the first block of a reason (that lands in `blocked` with count `1`).

1. **Own block fields — never overload completion / review / run fields**: optional on `TaskCard`:
   - `blockType?: BlockType` where `BlockType = 'needs_input' | 'dependency' | 'capability'` — present **only** while the card’s column is `blocked`. Same-reason → `triage` omits `blockType` on the card (retry memory uses `blockReason` + `blockRetryCount` only). Omit when not in `blocked`.
   - `blockReason?: string` — last typed block reason (verbatim); used for same-reason detection after unblock. Always paired with `blockRetryCount >= 1` when set after a typed block (see store invariant §12).
   - `blockRetryCount?: number` — non-negative integer; omit when `0` or never set. Tracks how many typed blocks landed with the **current** reason streak. After a successful typed block into `blocked`, value is `>= 1`.
   - `blockedFromReview?: true` — present only as `true` when the card entered its current block episode from column `review`; omit otherwise (never store `false`). Cleared when leaving `blocked` via typed unblock (and when omitting on triage / raw leave — see below).
   These keys MUST NOT reuse `completionSummary`, `reviewSummary`, `reviewReturnReason`, or attempt `handoff`.

2. **Commands**: domain `blockCard(board, BlockCardInput)` and `unblockCard(board, UnblockCardInput)`.
   - `BlockCardInput = { readonly id: string; readonly reason: string; readonly nowIso: string; readonly blockType?: BlockType }`
   - `UnblockCardInput = { readonly id: string; readonly nowIso: string }`
   Callers never pass destination column. Service wire omits `nowIso`; service injects it.
   - `BoardCommand` / apply catalog grows **16 → 18** (`blockCard`, `unblockCard`). `BoardEvent` gains `card.blocked` and `card.unblocked`. `applyBoardCommand` must dispatch both with locked append orders (§10).

3. **`blockCard` validation order** (exact errors):
   1. Missing card → `Card not found: <id>`
   2. `reason.trim()` empty → `Block reason is required`
   3. If `blockType` key present and not one of the three literals → `Invalid block type`
   4. Card already in `blocked` → `Card is already blocked`
   5. Card in `done` or `archived` → `Card cannot be blocked from Done or Archived`
   (No open-parent gate for block into `blocked` / triage — queue does not gate block on parents except the dependency→todo branch.)

4. **Effective type and dependency branch**:
   - `effectiveType = input.blockType ?? 'needs_input'` (omit key ≡ `needs_input`; no other implicit defaults).
   - If `effectiveType === 'dependency'` **and** `openParentsOf` is non-empty: move card to `todo` via the same cascade path as `moveCard` into `todo` (primary `card.moved` then cascaded `card.moved` with `cascade: true` in child order). Do **not** set `blocked`, do **not** create/increment `blockRetryCount`, do **not** set `blockReason` / `blockType` / `blockedFromReview` for this transition, and **preserve** any existing `blockReason` / `blockRetryCount` / other block memory fields unchanged (this transition “does not go into the retry counter” — it does not clear prior streak memory either). Do **not** treat as a block-retry event. If leaving `running`, close open attempt (if any) as `abandoned` with `summary` omitted (this is not a typed block landing). Emit `card.moved` (and `card.run_ended` when an open attempt closed) — **no** `card.blocked` event for this branch.
   - If `effectiveType === 'dependency'` **and** no open parents: rewrite `effectiveType` to `'needs_input'` and continue as a typed block (reason still required; recorded type on card is `needs_input`).

5. **Typed block destination (needs_input / capability / remapped dependency)**:
   - Let `priorReason = card.blockReason` (when set), `priorCount = card.blockRetryCount ?? 0`.
   - **Same-reason → triage**: if `priorCount >= 1` and `priorReason` is set and `priorReason === input.reason` (**exact** string equality on the **verbatim** `input.reason` after the emptiness trim check; leading/trailing spaces in a non-empty reason are significant — `"wait"` ≠ `" wait "`). Destination column = `triage`. Do **not** land in `blocked`. Keep `blockReason` as that reason; keep `blockRetryCount` unchanged (still ≥ 1). Omit `blockType` and omit `blockedFromReview` on the triage landing (card is not in blocked). If the card is **already** in `triage`, still apply via same-column move (`allowSameColumn: true`), emit events, keep count unchanged, update `updatedAtIso`. Successful complete later resets the counter (§7). Event `card.blocked` for this path includes `blockType` = `effectiveType` at decision time (including remapped dependency → `needs_input`) even though the card omits `blockType`.
   - **Else land in `blocked`**: destination = `blocked`. Set `blockReason` to verbatim `input.reason`. Set `blockType` to `effectiveType`. Set `blockedFromReview: true` iff source column was `review`, else omit that key. Set `blockRetryCount = 1` (same-reason with `priorCount >= 1` already took triage; new/different reason or cleared memory always starts at 1).
   - Leaving `review` via typed block: omit `reviewSummary` (same leave-review clearing as `moveCard` / `withoutReviewSummary`); `reviewReturnReason` survives per living review lifecycle.
   - Leaving `running`: close open attempt (if any) with `outcome: 'blocked'`, `endedAtIso: nowIso`, `summary` = verbatim block reason. If no open attempt, do not append a synthetic row (slice-13 rule).
   - Preserve `assigneeProjectId`, `assigneeSessionId`, and `runAttempts` except the explicit close when leaving `running`.

6. **`unblockCard` validation and destination**:
   1. Missing card → `Card not found: <id>`
   2. Column must be `blocked` → `Card must be in Blocked to unblock`
   - Destination:
     - If `blockedFromReview === true` **and** `openParentsOf` empty → `review`
     - Else if `openParentsOf` empty → `ready`
     - Else → `todo`
     (So `blockedFromReview` + **open** parents → `todo`, not `review`.)
   - Success: move to destination with the same cascade rules as `moveCard` into that column; **omit** `blockType` and **omit** `blockedFromReview`; **keep** `blockReason` and `blockRetryCount` unchanged (unblock does **not** reset the counter; reason retained for same-reason detection). `updatedAtIso = nowIso`. Does **not** open/close run attempts. Preserve assignee fields.
   - Unblock into `review` does **not** restore `reviewSummary` (already omitted when blocking from review). Card may sit in `review` without `reviewSummary`, matching plain `moveCard` into `review` from a non-running column per living review-handoff rules.

7. **`completeCard` resets counter**: on every successful `completeCard`, omit `blockRetryCount`, `blockReason`, `blockType`, and `blockedFromReview` from the resulting card (in addition to existing complete behavior). Unblock, return-from-review, heartbeat, filters, comments, link parents, plain `moveCard` MUST NOT reset `blockRetryCount`. `returnFromReview` MUST continue to never create or increment it (regression).

8. **Raw `moveCard` vs product block / exit from blocked**:
   - Raw `POST /v1/apply` `moveCard` into `blocked` remains allowed (human/raw parity). It closes an open run as `blocked` **without** `summary`, and MUST NOT set/increment `blockReason` / `blockType` / `blockRetryCount` / `blockedFromReview`.
   - Raw `moveCard` **out of** `blocked` remains allowed for parity. It does **not** emit `card.unblocked`, does **not** apply unblock destination routing, does **not** reset `blockReason` / `blockRetryCount`, and omits `blockType` / `blockedFromReview` when the destination is not `blocked` (card left the blocked column without typed unblock).
   - **Product UI** (panel + page): exit from `blocked` is **only** via Unblock → `unblockCard`. Drag / Move-to from a blocked card to another column MUST NOT call generic `moveCard`; surface the Unblock control / reject the generic path. Agent `kanban_move` when the card is already in `blocked` MUST reject naming `kanban_unblock` (no apply).
   - Product UI on panel and page: drag / Move-to targeting `blocked` MUST NOT use the generic move confirmation; it opens a block prompt (kind + reason) and confirms via `blockCard` apply. Cancel leaves the card unchanged. Blank reason stays in the prompt. Unblock control visible when `columnId === 'blocked'`.
   - Implementation parity with Done/review: `requestMove` / drag-drop when target `columnId === 'blocked'` → `requestBlockCard()` **before** `moveNeedsConfirmation`; remove `blocked` from `CONFIRMED_MOVE_COLUMNS` / `moveNeedsConfirmation('blocked') === false` (like `done` after slice 13). `archived` stays on move confirm. In-flight block prompt participates in `holdsDrafts` / `canMove` like complete.
   - Agent `kanban_move` targeting `blocked` MUST reject naming `kanban_block` (no apply). Targeting `archived` MUST still reject (archived moves not available via this tool — **not** a block/unblock feature; text must not claim “wait for slice 14”; keep a clear “not available via this tool” / human-UI gate separate from block tools). Targeting `done` / `review` stay as today.

9. **Agent tools**: register exactly **ten** tools (was eight): add `kanban_block` and `kanban_unblock`.
   - `kanban_block` input `{ cardId: string, reason: string, blockType?: BlockType }` — reject blank reason locally; if `blockType` present and invalid, reject locally; `POST /v1/apply` `{ type: 'blockCard', input: { id: cardId, reason, blockType? } }`.
   - `kanban_unblock` input `{ cardId: string }` — `POST /v1/apply` `{ type: 'unblockCard', input: { id: cardId } }`.
   - `kanban_show`: when set on the card, include top-level `blockType`, `blockReason`, `blockRetryCount`, `blockedFromReview` (omit keys when absent; never null). In tool **content** text, format block fields **immediately after** review fields (`reviewSummary`, `reviewReturnReason`, …) and before run-attempt formatting.

10. **Events**:
    - `card.blocked` `{ kind, cardId, reason, blockType, timestamp, destination: 'blocked' | 'triage' }` — emitted for typed block landings in `blocked` or same-reason `triage` only (not for dependency→todo). `blockType` in the payload is always `effectiveType` at decision time.
    - `card.unblocked` `{ kind, cardId, columnId, timestamp }` — `columnId` is the destination after unblock.
    - Append order for `blockCard` typed path: `card.run_ended` (if open closed), then `card.blocked`, then primary `card.moved`, then cascades when applicable.
    - Append order for dependency→todo: `card.run_ended` (if open closed), then primary `card.moved`, then cascaded `card.moved` (`cascade: true`) as for `moveCard` into `todo` (no `card.blocked`).
    - Append order for `unblockCard`: `card.unblocked`, then primary `card.moved`, then cascaded `card.moved` (`cascade: true`) in the same child order as `moveCard`.
    - `cardEvents.ts` labels: `Blocked (<blockType>): <reason>` / `Blocked → triage: <reason>` / `Unblocked → <Column label>`; run-ended blocked with summary shows `: ${summary}` per living rule.
    - `board-persistence` / `applyBoardCommand` must restate these kinds and orders (command count 18; event union +2).

11. **Service**: extend `APPLY_TYPES` from **16 → 18** with `blockCard` / `unblockCard`. Strict wire key checks:
    - `blockCard`: body exactly `{ type: 'blockCard', input: { id: string, reason: string, blockType?: 'needs_input'|'dependency'|'capability' } }` — only those input keys; reject extras / wrong types with existing `Invalid apply wire` pattern.
    - `unblockCard`: body exactly `{ type: 'unblockCard', input: { id: string } }`.
    Single write helper / mutex / Bearer unchanged. Show JSON includes optional block fields when set.

12. **Store**: parse/serialize new fields. `blockType` must be one of three literals when present. `blockReason` present → non-empty trim string stored verbatim; when `blockReason` is present, `blockRetryCount` MUST be a finite integer `>= 1` (reject orphan reason / orphan count mismatches on parse). `blockRetryCount` present alone → finite integer `>= 0` (omit when 0 on serialize); prefer pairing invariant after typed block. `blockedFromReview` present → must be `true`. Canonical task key order: `…, completionSummary, reviewSummary, reviewReturnReason, runAttempts, blockType, blockReason, blockRetryCount, blockedFromReview, parentIds`.

13. **UI sections** (panel + page):
    - `section.card-block` in detail view when any of `blockReason` / `blockType` / `blockRetryCount` / `blockedFromReview` is set (show present keys). Mount **after** `section.card-runs` (and after review section in the existing order: review → runs → block).
    - Block prompt: `div.card-block-prompt` with kind select `.card-block-prompt-type` (options needs_input / dependency / capability; default selected `needs_input` as the explicit UI choice — the wire may omit the key when needs_input is selected **or** send it; locked: UI **sends** `blockType` always as the selected literal so agent/human parity is explicit), textarea `.card-block-prompt-reason`, Confirm / Cancel, error `.card-block-prompt-error`.
    - Detail state: `blockPrompt` / `blockBusy`; `holdsDrafts` includes open block prompt or in-flight block/unblock; Escape closes block prompt before move confirm; Close clears block prompt; edit mode does not mount block prompt / block section controls that mutate.
    - Unblock: button in blocked detail; immediate `onUnblockCard(cardId)` apply (no second reason), disable while in-flight, show apply error on the card.
    - Handlers: `onBlockCard(cardId, reason, blockType)`, `onUnblockCard(cardId)` → `applyAndSave` only.
    - Exclude `section.card-block` / block prompt from allowed-controls like session/review/runs/deps.

14. **Run-history amendments** (living table):
    - `blockCard` from `running` → close open (if any) as `blocked`, `summary` = verbatim reason.
    - `blockCard` dependency→`todo` from `running` → close open (if any) as `abandoned`, `summary` omitted.
    - `unblockCard` → MUST NOT open or close attempts.
    - Raw `moveCard` `running`→`blocked` unchanged: `blocked`, summary omitted.
    - return-from-review / heartbeat / filters / comments / link parents still MUST NOT open/close attempts; return-from-review still MUST NOT touch `blockRetryCount`.

15. **Testable acceptance matrix** (must appear in specs):
    - Block requires reason; omitted type → needs_input; invalid type rejected.
    - dependency + open parent → todo, no retry mutation (prior memory preserved), no `card.blocked`; cascades as move-to-todo.
    - dependency + no open parent → recorded as needs_input and blocked (or triage if same-reason).
    - First block reason R → blocked, count=1; unblock keeps count and reason; second block same R → triage not blocked.
    - Exact-match same-reason: `"wait"` vs `" wait "` are different (spaces significant after emptiness trim).
    - After unblock, different reason S → blocked with count=1.
    - Unblock: blocked-from-review + closed parents → review (no reviewSummary restore); blocked-from-review + open parents → todo; else ready if parents closed else todo.
    - completeCard clears block fields including counter; unblock does not.
    - returnFromReview does not touch counter.
    - Typed block from running sets attempt `summary` to reason with outcome blocked.
    - Raw moveCard to blocked still omits summary and does not touch retry fields.
    - Product/agent leave `blocked` only via unblock / `kanban_unblock`; raw move out of blocked does not emit `card.unblocked` and keeps reason/count.
    - Already in triage + same-reason typed block → stay triage, count unchanged, events still emitted.
    - Plugin: ten tools; move→blocked names kanban_block; move from blocked names kanban_unblock; block/unblock apply.
    - Guest zero `saveBoard(`.

16. **Out of scope**: dispatcher / lease (18); bulk actions (19); inventing limits/debounce/hardcodes/implicit defaults beyond the locked omit≡needs_input product rule from queue; staging foreign dirty files; secret scanning; changing archived-move policy beyond clarifying the reject text is not a slice-14 block feature.

### Capabilities, Spec Amendments & Build

- **New**: `block-unblock`.
- **Modified** (full restatements): `agent-board-tools`, `board-service`, `board-persistence` (commands 18, events +2, key order, applyBoardCommand orders, timeline labels), `run-history` (typed block sets blocked summary; leave-to-blocked via moveCard unchanged; unblock does not touch attempts), `card-move` (product UI intercept for blocked; `blocked` out of confirm columns; exit blocked via unblock), `review-handoff` (unblock may restore review without summary; return still never mutates counter; block from review omits reviewSummary), `card-editing` / `board-columns` only where detail controls must be named (block section, prompt, holdsDrafts, Escape), `card-dependencies` (canonical key order + openParentsOf reuse).
- **Manifest**: no new OpenChamber capabilities; rebuild `panel/*.js`, `service/main.js`, `plugin/index.js`.

### Contract sketch

**Domain errors (exact, additive)**

- `Block reason is required`
- `Invalid block type`
- `Card is already blocked`
- `Card cannot be blocked from Done or Archived`
- `Card must be in Blocked to unblock`
- Existing: `Card not found: <id>`, run/complete/review errors unchanged.

**UI handlers**

- `onBlockCard(cardId: string, reason: string, blockType: BlockType): Promise<BoardState>`
- `onUnblockCard(cardId: string): Promise<BoardState>`

**Show JSON**: existing fields plus optional `blockType`, `blockReason`, `blockRetryCount`, `blockedFromReview` when set.

**Wire**

- `blockCard`: `{ type: 'blockCard', input: { id, reason, blockType? } }`
- `unblockCard`: `{ type: 'unblockCard', input: { id } }`

**Counts**: `APPLY_TYPES` **18**; plugin tools **10**; `BoardCommand` **18**; `BoardEvent` kinds include `card.blocked` / `card.unblocked`.

## Alternatives Considered

### Alternative A: Keep blocking as plain `moveCard` + free-text comment
- **Approach**: No typed command; reason in a comment; retry via ad-hoc.
- **Pros**: Tiny diff.
- **Cons**: No required reason/kind; no same-reason→triage; no agent tools; violates queue 14 and slice-11/13 deferrals.
- **Why not chosen**: Queue unmet.

### Alternative B: Overload `completionSummary` / review fields for block reason
- **Approach**: Store block reason in an existing string field.
- **Pros**: No new keys.
- **Cons**: Forbidden by slices 11–13 field ownership.
- **Why not chosen**: Explicitly disallowed.

### Alternative C: Dedicated `blockCard` / `unblockCard` + own fields + tools (chosen)
- **Approach**: Typed commands, block fields, retry/triage rules, dependency→todo branch, unblock routing including restore-to-review, human prompts, `kanban_block` / `kanban_unblock`, raw move parity without retry mutation, service apply-only. Product/agent exit from `blocked` only via unblock; raw move out of blocked stays for parity without `card.unblocked`.
- **Pros**: Matches queue 14 and all deferred obligations from 11–13.
- **Cons**: Touches domain, store, service, plugin, UI, run-history close path.
- **Why it won**: Only approach that satisfies the queue without overloading reserved fields or inventing a second writer.

## Agreed Approach

Alternative C. One domain module owns typed block/unblock and the retry counter. Panel, page, and plugin go through the host service apply path. Raw `moveCard` to/from `blocked` remains for parity but does not participate in the typed retry / unblock event loop. Slice 18 dispatcher park-after-failure will call the same block semantics later; this slice does not add dispatcher behavior.

## Key Decisions

- Fields: `blockType` (only while in `blocked`), `blockReason`, `blockRetryCount`, `blockedFromReview` (true-only).
- Commands: `blockCard`, `unblockCard`; APPLY_TYPES / BoardCommand 16→18; tools 8→10 (`kanban_block`, `kanban_unblock`); events `card.blocked` / `card.unblocked`.
- Omitted `blockType` ≡ `needs_input` (queue rule).
- dependency + open parents → `todo` with cascades, no retry mutation, prior memory preserved, no `card.blocked`; dependency + closed parents → record as `needs_input`.
- Same verbatim reason with `blockRetryCount >= 1` → `triage` instead of `blocked` (exact string match; spaces significant).
- Unblock destination: review if `blockedFromReview` and parents closed; else ready if parents closed; else todo (including blocked-from-review + open parents → todo). Unblock keeps reason+count; omits type and from-review flag; does not restore reviewSummary.
- Product/agent leave blocked only via unblock; raw move out of blocked does not emit `card.unblocked`.
- `completeCard` clears all block fields including counter; unblock and `returnFromReview` do not reset/increment.
- Typed block from `running` sets attempt `summary` to reason; raw move to blocked still omits summary and ignores retry fields.
- Product UI intercepts blocked moves into block prompt; `blocked` removed from confirm columns; agent move→blocked names `kanban_block`; move from blocked names `kanban_unblock`.
- Guest apply-only; zero `saveBoard(`; no new manifest capabilities; no invented limits.

## Open Questions

None. Queue §14, goals design, and deferred notes from slices 11–13 decide the behavior. Cross-review findings on exit-from-blocked, store pairing invariant, cascades, UI hooks, wire shapes, and acceptance matrix are locked above.
