## Why

Queue entry 23 needs a per-card skills list and model (optional provider) so the next manual or dispatcher start can override project runtime without retargeting a live session. Empty pin must stay explicit (host/project defaults) — no invented model. SDK 2.8.2 accepts `model` on service `sessions.start`; skills have no start field and go through a shared prompt header. Unknown-skill “at start” means create returned no `sessionId`; post-create chat errors do not revert. This unlocks Hermes-style pins on both surfaces under the sole-writer service.

## What Changes

**Optional runtime pin on card**
- From: `TaskCard` has no skills/model/provider; `updateCard` only title/description/priority/tenant; show/plugin omit pin fields.
- To: Optional `skills` (non-empty string array; each entry non-whitespace, no `\n`/`\r`, else `Skill name must be a single line`), `model`, `modelProvider` after `tenant` in canonical order `…, attachments, tenant, skills, model, modelProvider`. Empty/clear omits keys. Provider requires model (`Model provider requires model`). Model must not contain `/` when provider is set. Clearing model (null/empty) MUST also omit `modelProvider` even if that key is absent from the patch. `updateCard` optional keys (absent preserves). `CardUpdatedField` / `CARD_UPDATED_FIELDS` / `changedCardFields` gain `skills`/`model`/`modelProvider` after `tenant`; skills compare by length, order, and positional `===`. Detail edit on both surfaces (any status); create form stays title-only. Every command except `updateCard` and non-replay create MUST preserve pin keys (move, assignee, triage, block, bulk survivors, link/unlink). Show JSON + `kanban_show` lines `Skills: a, b` (comma-space, array order), `Model: …`, `Model provider: …` when present. Create-wire and `kanban_create` MUST accept the same optional keys (absent → omit, no parent inherit); keyed replay MUST ignore pin fields like tenant/parentIds.
- Reason: Queue §23 + slice-22 preserve/update pattern.
- Impact: Non-breaking additive; domain/store/UI/service/plugin/tests.

**Shared start prompt + model mapping + dual Phase-2 path**
- From: `buildSessionStartPrompt` only; dispatcher/manual pass no model; guest Start always `host.startSession`.
- To: Domain exports `buildSessionStartPromptWithPin` (skills header + living prompt; unpinned equals living). All starts and bounds MUST use it. Unpinned iff `skills` and `model` both absent at start (`modelProvider` only with `model`). Unpinned manual Start keeps guest `worktree: true` and living warnings. Pinned (skills and/or model) manual Start Phase 2 calls `POST /v1/session/start` with **only** `{ boardSlug, cardId }` (same auth as other `/v1/*`); service under mutex reloads card, re-runs `validateCardReadyToStart`, rebuilds prompt via WithPin, applies model mapping + SDK trim/max 256, re-checks guest text bounds, then `sessions.start` outside mutex; returns `{ sessionId, directory }` or error. Guest never sends prompt/model and never calls `sessions.start` from the iframe. Skills-only pin uses this service path (no guest worktree for that start). Service/dispatcher starter passes optional `model` only when set (`` `${provider}/${model}` `` when both; omit when unset — no invented default; blank/oversize after trim → stay `ready`). Dispatcher freezes pin into `PreparedClaim` once in `prepareNextClaim` (intentional snapshot; does not re-read pin after prepare — unlike pinned manual reload). Pinned success omits `sent`/`linked` warnings; Phase 3 orphan after create keeps living error shape with `sessionId`/`directory`. Pin edit never calls host session APIs.
- Reason: Queue next-start for both paths; guest StartSessionRequest has no model; `sessions.start` is service-only.
- Impact: Non-breaking additive; session-start + board-dispatcher + board-service deltas.

## Capabilities

### New Capabilities

None. Runtime pin extends living card, edit, persistence, session-start, dispatcher, service, and plugin contracts.

### Modified Capabilities

- `card-editing`: Optional pin on `updateCard` / detail UI / `CardUpdatedField` / `changedCardFields` / apply wire; clear model clears provider; validation messages; fields after tenant in edit mode.
- `card-creation`: Optional create-wire + `kanban_create` pin (no inherit); keyed replay ignores pin; human form title-only.
- `board-persistence`: Parse/serialize pin after `tenant`; full `CardUpdatedField` union including `tenant` + pin; malformed reject; oversize/bounds scenarios use WithPin.
- `session-start`: Export `buildSessionStartPromptWithPin`; dual Phase-2 (guest unpinned vs `POST /v1/session/start` pinned); bounds include skills header; no invented model; pinned warnings/orphan rules; replace living “must use buildSessionStartPrompt alone” for starts/bounds.
- `board-dispatcher`: `PreparedClaim` carries frozen prompt + optional model; `sessions.start` gets optional model; same mapping; freeze-after-prepare intentional.
- `board-service`: Apply pin fields; `POST /v1/session/start` contract (auth, mutex reload, revalidate, bounds, response/errors); show JSON pin; `sessions.start` only in service.
- `agent-board-tools`: `kanban_show` pin lines; `kanban_create` MUST accept optional pin keys.
- `card-dependencies`: Canonical keys after `tenant`; link/unlink preserve pin.
- `card-move`: Preserve pin on move (spread).
- `card-assignee`: Preserve pin on set/clear assignee.
- `block-unblock`: Preserve pin on block/unblock.
- `bulk-card-actions`: Survivors keep pin; delete removes card with pin.
- `triage-orchestration`: Explicit — decompose/specify preserve pin on surviving cards; child creates omit pin unless wire sets it.
- `run-history`: Prompt/handoff oversize scenarios use WithPin (skills header counted).
- `multi-board`: Pin and session/start stay `boardSlug`-scoped.
- `live-board`: Explicit non-change — pin edits emit `card.updated` only; no live session retarget.
- `board-columns`: Explicit non-change to column inventory.

## Impact

- `src/domain`, `src/store`, `src/ui`, `src/service`, `src/plugin`, tests; rebuild panel bundles, `service/main.js`, `plugin/index.js`.
- Slice lineage: 10 session start, 11 sole writer, 18 dispatcher, 21 replay ignore, 22 tenant preserve.
- Non-goals: new APPLY_TYPES; new manifest capability; host model/skill picker; domain length caps; inventing default runtime when unset; push/PR/git worktree; staging foreign dirty files.
- Agreed queue mapping: unknown skill at start = no `sessionId` from create; post-create skill chat errors do not revert column.
