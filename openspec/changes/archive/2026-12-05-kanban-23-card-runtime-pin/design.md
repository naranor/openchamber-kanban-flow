## Context

Slices 1–22 deliver the board through tenant filter. Cards have no runtime pin. Manual Start uses guest `host.startSession` with `worktree: true` (living `session-start` Phase 2 is unconditional `startHostSession`). Dispatcher uses service `sessions.start({ prompt, projectId, title })` only. `updateCard` preserves optional keys via spread when those keys are absent from input (tenant pattern).

Queue §23 requires per-card skills names and model (optional provider) applied on the **next** start (manual or dispatcher), not on a live session. `@openchamber/sdk` 2.8.2: guest start has no model/skills; service `sessions.start` has optional `model`/`variant`/`agent` and is `.strict()` (no `skills`); no guest API lists models or skills.

Constraints: no hardcodes / invented defaults / unapproved caps; sole writer = service; `sessions.start` only under `src/service/**`; foreign dirty never staged; `updateCard` must keep `tenant` and every other old key.

This design **replaces** living unconditional Phase 2 `startHostSession` with a dual path (unpinned guest vs pinned service HTTP), and replaces living “starts use `buildSessionStartPrompt` alone” with `buildSessionStartPromptWithPin` for every start and bounds check.

## Goals / Non-Goals

**Goals:**

- Optional `skills` / `model` / `modelProvider` on `TaskCard` with store round-trip and detail edit on panel and page.
- Shared `buildSessionStartPromptWithPin` for all starts and bounds.
- Dispatcher and pinned manual Start pass model into `sessions.start`; omit when unset.
- Pinned manual Start: guest Phase 1 + `POST /v1/session/start` Phase 2 + apply Phase 3.
- Unpinned manual Start keeps guest worktree.
- Plugin show/create and `GET /v1/cards/:id` carry pin when present; both surfaces.

**Non-Goals:**

- New APPLY_TYPES, manifest capability, or host model/skill picker.
- Domain length/count caps on pin fields.
- Inventing a default model/runtime when pin absent.
- Retargeting a running session when pin changes.
- First-class `skills` on `sessions.start` (SDK gap; prompt header only).
- Push / PR / git worktree / staging foreign dirty files.

## Decisions

### 1. Card fields and canonical order

- `skills?: readonly string[]` — omit when empty; each entry non-whitespace, no `\n`/`\r` (`Skill name must be a single line`); duplicates allowed; order preserved.
- `model?: string`, `modelProvider?: string` — omit when empty; provider without model → `Model provider requires model`; model containing `/` when provider set → `Model must not contain '/' when provider is set`.
- Clear model (null/empty on `updateCard`) → omit both `model` and `modelProvider` even if `modelProvider` is absent from the patch.
- Canonical keys: `…, attachments, tenant, skills, model, modelProvider`.
- Parse rejects malformed with `Invalid task record: malformed fields`.
- Detail UI (any status): skills = one name per line (blank lines dropped, order preserved); model and provider text fields; empty on save → null for that key.

### 2. `updateCard`, wire, preserve, create

- Optional input keys `skills?: readonly string[] | null`, `model?: string | null`, `modelProvider?: string | null`; absent → preserve (strip helpers only when key present, like tenant); present null/empty → omit; invalid types on apply → `Invalid apply wire`.
- `CardUpdatedField` order: `title`, `description`, `priority`, `tenant`, `skills`, `model`, `modelProvider`.
- Skills change detection: length, order, or positional `===`.
- Existing cards: move, assignee, triage markers, block/unblock, bulk survivors, link/unlink MUST preserve pin via spread/serializers.
- New cards: pin only when create-wire / `kanban_create` explicitly sets it (no parent inherit). Triage decompose children omit pin. Keyed replay ignores pin like tenant/`parentIds`.

### 3. Prompt builder

- `buildSessionStartPromptWithPin(board, card)`: if skills present, prepend `Skills:\n` + `- name` lines + blank line, then `buildSessionStartPrompt`. Else identical to living builder.
- Replaces living “manual and dispatcher use `buildSessionStartPrompt` alone” for **all** starts and bounds (unpinned, pinned, dispatcher, service route). Skills header counts toward `GUEST_ATTACH_TEXT_MAX`.

### 4. Model mapping for `sessions.start`

- No model → omit `model` (and never set `variant`/`agent` in this slice).
- Model only → pass as-is (SDK trim/max 256 at call; blank/oversize after trim → start failure, card `ready`, no new open attempt).
- Provider + model → `` model: `${modelProvider}/${model}` ``.
- No invented default when unset.
- Service path (route + dispatcher) enforces the same title/prompt upper bounds as `validateStartSessionInput` on the WithPin prompt (not `SERVICE_PROMPT_MAX` alone).

### 5. Dual manual Start path (replaces living unconditional Phase 2)

- **Unpinned** (`skills` and `model` both absent): living Phase 1–3 with guest `startHostSession` + worktree + `sent`/`linked` warnings. Prompt/bounds use WithPin (equals living prompt).
- **Pinned** (skills and/or model):
  1. **Phase 1 (guest, on `tail`)**: load document, `validateCardReadyToStart`, project availability, build WithPin prompt, run living title/prompt size checks (same limits as `validateStartSessionInput`), acquire `inFlightStarts` lock.
  2. **Phase 2 (outside `tail`)**: `POST /v1/session/start` with **only** `{ boardSlug, cardId }`. Guest never sends prompt/model and never calls `sessions.start`. Lock released in `finally` after Phase 2+3 (living pattern).
  3. **Phase 3**: `startCardSession` apply as today. Success → no `sent`/`linked` warning. Failure after create → living orphan error naming `sessionId` and `directory` when present.
- Skills-only pin uses the pinned (service) path — no guest worktree for that start.

### 6. `POST /v1/session/start` (board-service)

- Auth: same Bearer as other `/v1/*` routes.
- Body: only `{ boardSlug, cardId }`; missing `boardSlug` → 400 `boardSlug is required`; unknown board → 404 `Board not found: …`; unknown card → domain `Card not found: …` as living apply errors.
- Under mutex: reload card; `validateCardReadyToStart`; WithPin prompt; model resolve; re-check title/prompt bounds + model trim/max 256; then `sessions.start` **outside** mutex.
- Success `{ sessionId, directory }` (`directory` may be null). Failure / no `sessionId` → error to guest; card stays `ready`; no open attempt; no apply.
- `sessions.start` remains only in `src/service/**`.

### 7. Dispatcher

- Extend `PreparedClaim` with optional `model` and WithPin `prompt`; freeze at `prepareNextClaim`; do not re-read pin after prepare (intentional snapshot).
- `createHostSessionStarter` / `executeDispatcherPass` forward optional `model`.

### 8. Show / plugin

- `GET /v1/cards/:id` and show JSON: include `skills` / `model` / `modelProvider` only when present (omit when unset).
- `kanban_show`: `Skills: a, b` (comma-space, array order), `Model: …`, `Model provider: …` when present.
- `kanban_create` MUST accept optional pin keys (same rules as create-wire).

### 9. Alternatives considered

- Always service Start → rejected (drops worktree for unpinned).
- Persist-only until SDK grows skills → rejected (queue requires pass-on-start).
- Provider → `variant` → rejected (host snapshot uses `providerID/id` in `model`).

## Risks / Trade-offs

- [Skills only in prompt; unknown skill may appear after create] → Agreed queue narrowing: stay `ready` only when no `sessionId`; post-create chat errors do not revert (delta specs cite brainstorm interpretation).
- [Pinned manual Start loses guest worktree] → Explicit; skills-only also uses service path.
- [Dispatcher frozen pin vs manual reload] → Intentional; document in board-dispatcher delta.
- [TOCTOU between guest Phase 1 and service Phase 2] → Service revalidates ready + bounds + model after reload.
- [Assembled prompt + skills header exceeds attach max] → Same oversize failure as living; card stays `ready`; no open attempt.
- [Unbounded pin strings on card] → Recommend cap later; do not install; start-time SDK bounds still apply.

## Migration Plan

No data migration. Boards without pin keys load unchanged. Rebuild `panel/main.js`, `panel/page.js`, `service/main.js`, `plugin/index.js`. Rollback to slice 22: living parse strips unknown task keys on round-trip, so pin fields are **dropped** (not rejected) and lost until upgraded again. New route absent on rollback → pinned Start fails closed.

## Open Questions

None.
