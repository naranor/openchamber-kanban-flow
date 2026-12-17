## Why

Slices 11–13 deferred typed block/unblock: agents still cannot park a card with a required reason and kind, humans still reach `blocked` only via raw move (no retry loop), and blocked run attempts never receive a typed summary. Queue entry 14 needs kinds (`needs_input` | `dependency` | `capability`), dependency→todo without counting as a retry, unblock routing (including restore-to-review), same-reason→triage after unblocks, complete clearing the counter, and `kanban_block` / `kanban_unblock` — all on the sole-writer service path. Goals `design.md` shorthand “same reason twice → triage” means queue §14: after a typed block with retry memory (`blockRetryCount >= 1`), then unblock (counter kept), a later typed block with the same verbatim `blockReason` goes to `triage` — not a second landing in `blocked` without unblock, and not the first block of a reason.

## What Changes

**Typed block / unblock commands**
- From: Only raw `moveCard` into/out of `blocked`; no block fields; no block/unblock tools; leave-to-blocked closes a run without summary.
- To: Domain `blockCard` / `unblockCard` with own fields (`blockType`, `blockReason`, `blockRetryCount`, `blockedFromReview`), exact validation errors (`Block reason is required`; `Invalid block type`; `Card is already blocked`; `Card cannot be blocked from Done or Archived`; `Card must be in Blocked to unblock`; plus existing `Card not found`). Dependency→todo branch (preserve prior retry memory, no `card.blocked`). Same verbatim `blockReason` routes to triage only when `blockRetryCount >= 1` from a prior typed block episode (typically after unblock kept reason+count), not on the first block of that reason. Typed block from triage follows the same destination rules; already-in-triage + same reason re-applies in triage without incrementing count. Unblock destinations (review/ready/todo). `completeCard` clears all block memory fields. Typed block into `blocked` or same-reason triage from `running` closes open attempt as `blocked` with `summary` = verbatim reason; `blockCard` dependency→todo from `running` closes as `abandoned` with summary omitted. APPLY_TYPES / BoardCommand **16→18**; `card.blocked` on typed landings in `blocked` or same-reason triage (not dependency→todo) with `destination` and effective `blockType`; `card.unblocked` on typed unblock.
- Reason: Queue 14 + deferred 11–13 obligations.
- Impact: Domain, store, service wire, persistence, run-history, review lifecycle.

**Product UI and agent tools**
- From: Generic move confirm for `blocked`; eight plugin tools; `kanban_move` rejects blocked/archived with slice-14 deferral wording.
- To: Panel/page block prompt + unblock control; `blocked` removed from move-confirm columns (only `archived` stays on move confirm for those former confirmed targets alongside Done’s complete path); product/agent leave `blocked` only via unblock; ten tools (`kanban_block`, `kanban_unblock`); `kanban_move`→blocked names `kanban_block`; any move while source is `blocked` names `kanban_unblock`; archived reject uses permanent “not available via this tool” / human-UI wording (remove slice-14 deferral for archived only). `section.card-block` shows persisted reason/count outside `blocked` for retry visibility; Unblock + mutating prompt only when `columnId === 'blocked'`. Guest still zero `saveBoard(` in `boardReady`.
- Reason: Queue 14 agent tools + human parity with Done/review prompts.
- Impact: UI, plugin, card-move / card-editing specs; rebuild panel/service/plugin bundles.

**Raw move parity**
- From: Raw move is the only block path.
- To: Raw `moveCard` into `blocked` still allowed without retry fields / without summary; raw move out of `blocked` does not emit `card.unblocked` and keeps reason/count. Product and agents must use typed commands.
- Reason: Keep apply parity without poisoning the retry loop.
- Impact: card-move / run-history scenarios.

## Capabilities

### New Capabilities
- `block-unblock`: Typed block/unblock commands, fields, retry/triage rules (including already-in-triage), dependency→todo branch, unblock routing, `completeCard` clearing all block memory on success, events/labels (`card.blocked` with destination blocked|triage; `card.unblocked`), UI prompt/section/handlers, acceptance matrix.

### Modified Capabilities
- `agent-board-tools`: Ten tools; `kanban_block` / `kanban_unblock`; `kanban_show` block fields after review fields; `kanban_move` target `blocked` → name `kanban_block`; any move while source is `blocked` → name `kanban_unblock`; `archived` reject with human-UI-only wording (not slice-14 deferral).
- `board-service`: APPLY_TYPES 18; wire shapes for `blockCard`/`unblockCard`; show JSON block fields.
- `board-persistence`: Parse/serialize block fields with pairing invariant (`blockReason` present ⇒ non-empty verbatim string and `blockRetryCount >= 1`; reject orphan reason/count); canonical key order after `runAttempts`; BoardCommand 18; BoardEvent +2; applyBoardCommand orders; timeline labels.
- `run-history`: Typed block into blocked/triage closes with summary; dependency→todo abandoned without summary; unblock does not touch attempts; `completeCard` omits all block fields on success; human UI targeting `blocked` uses `div.card-block-prompt` + `onBlockCard` (not `section.card-move` confirm); only `archived` stays on move confirm among former blocked/archived confirm targets.
- `card-move`: Block prompt intercept; `blocked` out of confirm columns; exit blocked via unblock for product/agent.
- `review-handoff`: Block from review omits reviewSummary; unblock may restore review without summary; returnFromReview never mutates counter.
- `card-editing`: `section.card-block` (including retry memory outside blocked); block prompt state; Escape order complete → review → block → move; `holdsDrafts` / `canMove` include `blockPrompt` / `blockBusy`; minimal `panel/style.css` for `.card-block-prompt`.
- `board-columns`: Detail/control naming where block UI appears.
- `card-dependencies`: Canonical key order includes block fields; openParentsOf reuse for unblock/dependency branch.

## Impact

- `src/domain`, `src/store`, `src/service`, `src/plugin`, `src/ui`, tests; rebuild `panel/*.js`, `service/main.js`, `plugin/index.js`.
- Non-goals: dispatcher/lease (18); bulk actions (19); secret scanning; new manifest capabilities; foreign dirty staging; inventing limits or defaults beyond omit≡`needs_input`.
