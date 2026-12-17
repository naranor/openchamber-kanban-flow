## Design Summary

Slice 23 (`kanban-23-card-runtime-pin`) adds an optional **runtime pin** on each card: a list of skill **names** and, separately, a **model** with an optional **provider**. The next session start — manual Start (slice 10) or dispatcher claim (slice 18) — passes those values into session creation. Editing the pin on a card that is already `running` (or any other status) MUST NOT retarget, restart, or call host session APIs for the live session; only a later start sees the new values. Pin fields remain editable in card detail edit mode for every status.

Authoritative product text: working-tree `openspec/goals/hermes-kanban-board/queue.md` entry 23. Locked obligations from earlier slices:

- **10 / session-start**: domain gates (`validateCardReadyToStart`, `buildSessionStartPrompt`, `startCardSession`) stay; host failure leaves the card `ready` with no open attempt when the session was not created. Guest `worktree: true` remains for **unpinned** manual Start.
- **11**: sole writer = host service; guests mutate via service HTTP; `sessions.start` stays inside `src/service/**` only.
- **18 / board-dispatcher**: claim path MUST honor the same pin mapping when calling `ServiceHost.sessions.start`.
- **22 / tenant**: `updateCard` MUST keep every old key (including `tenant` and the new pin keys when absent from input); canonical task key order inserts pin fields **after** `tenant`.

**SDK facts (`@openchamber/sdk` 2.8.2 — inspected, not invented):**

- Guest `HostClient.startSession` / `StartSessionRequest` accepts attach fields + `projectId` / `worktree` / `navigation` only — **no** `model`, `provider`, `skills`, or `agent`.
- Service `sessions.start` (`ServiceSessionStart`) accepts optional `model`, `variant`, `agent` — schema is `.strict()`, so unknown keys (including `skills`) are refused. Wire `model` is trimmed and max 256 (`shortText`).
- There is **no** guest/service API that lists models, providers, runtimes, or skill names for a picker. Manifest `contributes.skills` is a **package folder** of SKILL.md files, not a per-card name list.
- Host session snapshots format model as `providerID/id` when both exist.

**Queue §23 interpretation (locked without editing queue.md):**

- “Empty skills / empty model = project settings as-is” → omit overrides on start (no invented defaults).
- “Unknown skill error at start; card stays `ready` if session not created” → **only** when session creation returns no `sessionId` (host/`sessions.start` failure). SDK 2.8.2 has no start-time skills argument; skills names are forwarded in the prompt header. A post-create chat-side skill error does **not** roll the card back to `ready` (same as any other agent error after a successful create). This is the honest mapping of queue to the real SDK.
- When `skills` and/or `model` is set, **manual** Start uses the service `sessions.start` path (no guest `worktree: true` for that start). When both are absent, manual Start keeps the living guest `host.startSession` + `worktree: true` path.

**Intentional product clarifications:**

1. **Card storage**
   - `TaskCard.skills?: readonly string[]` — omit when empty / cleared. Each entry MUST be a string with at least one non-whitespace character, MUST NOT contain `\n` or `\r` (reject with `Skill name must be a single line`). Store **verbatim** (no trim of significant characters beyond the whitespace-only / newline reject). Empty array MUST NOT be stored. Duplicate names allowed; order preserved.
   - `TaskCard.model?: string` — omit when empty / cleared; whitespace-only rejected as clear; otherwise stored verbatim.
   - `TaskCard.modelProvider?: string` — omit when empty / cleared; same empty rules. Provider **without** model → `Model provider requires model`. Model without provider is allowed. When `modelProvider` is set and `model` contains `/` → `Model must not contain '/' when provider is set`.
   - Canonical task key order: `…, attachments, tenant, skills, model, modelProvider` (each only when present).
   - Store `parseTaskCard` / serialize: when key present, enforce types and the rules above; malformed → `Invalid task record: malformed fields`. Domain never writes empty pin keys.
   - All domain commands other than `updateCard` and optional create-wire MUST preserve `skills` / `model` / `modelProvider` verbatim when present (same pattern as `assigneeSessionId` / `tenant`), including `moveCard`, assignee clear/set, triage, block, bulk survivors, etc.

2. **Empty means project defaults (explicit unset)**
   - Absent `skills` and absent `model` (and therefore absent `modelProvider`) mean “use the project / host default path”. Start adapters MUST **omit** `model` / `variant` / `agent` from `sessions.start` and MUST NOT invent a default model, provider, agent, or skill list.
   - Empty skills after edit → omit `skills`. Clearing model → omit `model` and `modelProvider`.

3. **Edit via `updateCard`**
   - Extend `UpdateCardInput` / guest edit with optional `skills?: readonly string[] | null`, `model?: string | null`, `modelProvider?: string | null`.
   - Key absent → leave that field unchanged (pattern: `withoutSkills` / `withoutModel` / `withoutModelProvider` only when the key is present, mirroring `withoutTenant`). Title-only edits MUST NOT wipe pin or `tenant` / `assigneeSessionId`.
   - Key present: `null` / empty / whitespace-only (or empty skills array) → omit on card; otherwise set under storage rules. Provider-without-model and model+`/`+provider rejects as above.
   - `CardUpdatedField` / `CARD_UPDATED_FIELDS` / `changedCardFields` gain `'skills' | 'model' | 'modelProvider'` immediately after `'tenant'`. `skills` is changed when length, order, or any element (`===`) differs (positional; duplicates matter). Pin-only edits append `card.updated` with those `changedFields`.
   - Detail UI (any card status): skills = multiline text (one name per line; blank lines dropped; order preserved; newline-in-name impossible via this UI), model text field, optional provider text field; empty on save → null for that key. Create form stays title-only. No host-backed model/skill picker.
   - Guest `onUpdateCard` / apply wire: same optional keys; invalid types → `Invalid apply wire` (mirror tenant).

4. **Shared prompt + model mapping**
   - Domain exports `buildSessionStartPromptWithPin(board, card)` = when `card.skills` is defined and non-empty, prepend `Skills:\n` + one `- ${name}` line per entry + `\n\n`, then `buildSessionStartPrompt(board, card)`; when skills absent, equal to `buildSessionStartPrompt` alone. Manual Start (both paths), dispatcher, and bounds checks MUST use this function so the skills header is included **before** `GUEST_ATTACH_TEXT_MAX` / `assertGuestStartBounds` / `validateStartSessionInput` length checks. Oversize → card stays `ready`, same messages as living oversize prompt.
   - Model for `sessions.start`: if `model` absent → omit `model` on the call. If `model` present and `modelProvider` absent → pass `model` as-is (subject to SDK trim/max 256 at the call boundary; oversize/blank after trim → start fails, card `ready`). If both present → pass `model: `${modelProvider}/${model}`` (after the write-time `/` reject). Do **not** set `variant` or `agent` in this slice.

5. **Start paths**
   - Extend `ServiceSessionStartInput` with optional `model?: string`. `createHostSessionStarter` passes it into `host.sessions.start` only when present.
   - **Dispatcher**: In `prepareNextClaim`, from one card snapshot: build `prompt` via `buildSessionStartPromptWithPin`; put resolved start `model` (or omit) on `PreparedClaim` together with `cardId`, `projectId`, `title`, `prompt`. `executeDispatcherPass` forwards those fields into `startServiceSession`. Do not re-read the card for pin after prepare.
   - **Manual Start — unpinned** (`skills` absent and `model` absent): living Phase 1–3 with guest `startHostSession` / `worktree: true` / warnings from `sent`/`linked`. Prompt for bounds uses `buildSessionStartPromptWithPin` (equals living prompt when no skills).
   - **Manual Start — pinned** (`skills` and/or `model` present): Phase 1 still validates ready/project on the guest, builds prompt via `buildSessionStartPromptWithPin`, runs living guest text bounds via the same checks as `validateStartSessionInput` for title/prompt size (no second named bounds API), acquires the in-flight lock. Phase 2 calls a **new** authenticated service route `POST /v1/session/start` with `{ boardSlug, cardId }` only (same auth as other `/v1/*`). Under mutex the service reloads the card, re-runs `validateCardReadyToStart`, rebuilds prompt via WithPin, resolves model mapping, re-applies guest text bounds and SDK model trim/max 256, then calls `sessions.start` outside the mutex; returns `{ sessionId, directory }` or error. Guest MUST NOT send prompt/model and MUST NOT call `ServiceHost` / `sessions.start` from the iframe. Phase 3 `startCardSession` apply unchanged. Any Phase 2 failure / no `sessionId` → card stays `ready`, no open attempt. Success → `warning` omitted (no `sent`/`linked`). Orphan if Phase 3 fails after create: living error shape with `sessionId` and `directory` when present.
   - **Dispatcher snapshot**: pin/prompt/model are frozen in `prepareNextClaim` and MUST NOT be re-read after prepare (intentional; may differ from pinned manual reload if the card is edited mid-pass). Mapping rules for the frozen values still match the manual service path.
   - “Like Start” for dispatcher includes **identical** prompt assembly and **identical** model mapping formulas for every service-path start; worktree parity is not required (already living for dispatcher).

6. **Skills and the SDK gap (explicit)**
   - Board does not install skills and does not validate names against a catalog.
   - Non-empty `card.skills` → prompt header only (see §4). Unknown names pass through as written.
   - If `sessions.start` / guest create fails (no `sessionId`), card stays `ready` — this is the queue “session not created” clause. Chat-side unknown-skill after a returned `sessionId` does not revert status.

7. **Plugin / show / wire**
   - `updateCard` apply accepts the new fields; show JSON includes them only when present.
   - `kanban_show` text lines: `Skills: …` (comma-separated in array order), `Model: …`, `Model provider: …` when present (mirror `Tenant:`).
   - `kanban_create` MUST accept the same optional pin keys as create-wire (absent → omit, no parent inherit; keyed replay ignores pin like tenant/`parentIds`); human create form stays title-only.
   - No new APPLY_TYPES; no new plugin tool solely for the pin.

8. **No new manifest capability.** No domain length/count caps on skills list or model strings (recommend only; do not install). Start-time SDK / living attach bounds still apply to the assembled prompt and to the `model` string passed to `sessions.start`.

## Alternatives Considered

### Alternative A: Card pin + dual Start path + service route for pinned manual Start (chosen)

- **Approach**: Store pin on card; edit via `updateCard`; shared `buildSessionStartPromptWithPin`; dispatcher + pinned manual Start use service `sessions.start` with model mapping; unpinned manual Start keeps guest worktree; skills via prompt header; new `POST /v1/session/start`.
- **Pros**: Honors next-start for both paths with real SDK; unset = omit; preserves guest worktree when pin absent; sole-writer `sessions.start` stays in service.
- **Cons**: Skills not a first-class start field; pinned manual Start loses guest worktree for that start.
- **Why it won**: Matches queue under SDK constraints without inventing APIs or default runtimes.

### Alternative B: Always route Start through service `sessions.start`

- **Approach**: Drop guest `host.startSession` for every manual Start.
- **Pros**: One launch path.
- **Cons**: Changes slice-10 worktree for unpinned cards; larger blast radius.
- **Why not chosen**: Dual path keeps living worktree when pin is absent.

### Alternative C: Persist pin only; do not pass on start until SDK grows fields

- **Approach**: UI/storage only.
- **Pros**: Smallest change.
- **Cons**: Contradicts queue “передаёт их в сессию”.
- **Why not chosen**: Breaks entry 23.

## Agreed Approach

Alternative A. Optional verbatim pin on the card. Empty / absent means omit overrides on start. Shared prompt builder includes skills header. Dispatcher and pinned manual Start share model mapping into `sessions.start` via service code only. Unpinned manual Start keeps guest worktree. `updateCard` preserves all other keys including `tenant`. No invented default model/runtime when unset.

## Key Decisions

- Fields: `skills`, `model`, `modelProvider` after `tenant`.
- Empty / clear → omit keys; never store `skills: []` or blank model strings; reject newline in skill names; reject provider without model; reject `/` in model when provider set.
- Start omit: no `model` / `variant` / `agent` / invented skills when pin absent.
- Model mapping: provider+model → `` `${provider}/${model}` ``; model only → as-is; never `variant` for provider.
- Skills: `buildSessionStartPromptWithPin` header; board does not install or validate.
- Wire: `POST /v1/session/start` `{ boardSlug, cardId }` for pinned manual Phase 2; guest never calls `sessions.start` directly.
- Dispatcher: pin resolved once in `prepareNextClaim` onto `PreparedClaim`.
- Running (and any status) pin edits do not touch host sessions; effect is next start only.
- Preserve pin on all non-update commands; `changedCardFields` positional for skills.
- No new APPLY_TYPES / capability / picker / domain length caps.
- Queue “unknown skill at start” = no `sessionId` from create; post-create chat errors do not revert.

## Open Questions

None. Wire, worktree exception for pinned manual Start, skills/SDK mapping, model composition, dispatcher freeze vs manual reload, TOCTOU revalidation on the service route, and the agreed queue §23 unknown-skill narrowing (no `sessionId` only) are locked above as product decisions for this slice.
