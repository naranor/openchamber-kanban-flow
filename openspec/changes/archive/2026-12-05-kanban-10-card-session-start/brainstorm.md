## Design Summary

Slice 10 (`kanban-10-card-session-start`) enables launching an OpenChamber session in a new git worktree from a `ready` card that has an assigned project, persisting `assigneeSessionId` alongside `assigneeProjectId` on the card, moving the card from `ready` to `running`, and opening that recorded session on repeat card press or via the detail panel's `Open session` control.

It builds directly on the existing two-key `host.storage` architecture (`kanban-flow.board` + `kanban-flow.events`, ahead of slice 11's host service migration) and resolves every slice-10 cross-slice obligation from slices 6, 8, and 9 plus OpenChamber SDK contracts (`node_modules/@openchamber/sdk/dist/protocol.js`, `host.js`, `contract.js`, `API.md`):

1. **Manifest & build (`package.json`, `panel/`)**:
   - `openchamber.contributes.capabilities` advances from `['sessions']` to `['sessions', 'prompt']`. No other capability is added.
   - Tracked UI bundles (`panel/main.js`, `panel/page.js`) are rebuilt via `bun run build`.
2. **Domain model & assignee invariants (`src/domain/board.ts`, `src/domain/events.ts`, `src/domain/index.ts`)**:
   - `TaskCard` adds `readonly assigneeSessionId?: string` immediately after `assigneeProjectId` and before `parentIds` (omitted when unset so slices 1–9 serialized boards stay byte-identical).
   - **Coupled project+session storage invariant**: both `parseTaskCard` and `serializeBoardState` (`src/store/boardRepository.ts`) validate `assigneeSessionId` as a non-blank string (preserved verbatim without trimming) AND require `assigneeProjectId` to also be present whenever `assigneeSessionId` is present (rejecting orphaned `assigneeSessionId` without `assigneeProjectId` with `'Invalid task record: malformed fields'` / `'Invalid board payload in storage'`). This prevents an unreachable `Unassign` state (since UI renders `Unassign` when `card.assigneeProjectId !== undefined`).
   - `setCardAssignee` preserves existing `assigneeSessionId` when reassigning a card to another project (`queue.md` entry 6).
   - `clearCardAssignee` extends `withoutAssignee` to remove **both** `assigneeProjectId` and `assigneeSessionId` while keeping `columnId` unchanged (`queue.md` entry 6).
   - New pure exports in `src/domain/board.ts` (re-exported via `src/domain/index.ts`): `StartCardSessionInput = { id, projectId, sessionId, nowIso }`, `validateCardReadyToStart(board, cardId)`, `startCardSession(board, input)`, and `buildSessionStartPrompt(board, card)`.
   - **Deliberate open-parent gate (`kanban-08` resolution)**: `validateCardReadyToStart` and `startCardSession` reject starting a `ready` card while `openParentsOf(board, id).length > 0` (`Cannot start card while direct parents are open: ...`). This resolves `kanban-08`'s unapproved recommendation directly per `queue.md` entries 8, 13, and 18 (which reserve worktree launches for `ready` cards with closed parents), while keeping manual `moveCard(..., 'running')` ungated under `card-move` D3a.
   - **Exact prompt composition (`buildSessionStartPrompt`)**: deterministic pure text joining `Title: <title>`, `Card: <id>`, optional `Priority: <priority>`, optional `Parents: "<title>" (<id>), ...`, optional `Description:\n<description>` (when non-whitespace), and optional `Comments:\n- <author>: <text>` (when non-empty).
   - **Events (`src/domain/events.ts`, `src/store/boardRepository.ts`, `src/ui/cardEvents.ts`)**:
     - `BoardCommand` adds `{ type: 'startCardSession', input: StartCardSessionInput }`.
     - `startCardSession` checks project match (`old.assigneeProjectId === input.projectId`, throwing if unassigned or project changed during start!) and emits in order: `card.session_started` (`{ kind: 'card.session_started', cardId, sessionId, projectId, timestamp }`) followed by `card.moved` (`{ kind: 'card.moved', cardId, fromColumnId: 'ready', toColumnId: 'running', timestamp }`).
     - `clearCardAssignee` keeps `previousProjectId: string` **required** on `card.unassigned` (preserving strict validation in `boardPersistenceStore.test.ts`!) and adds purely optional `previousSessionId?: string` when `before.assigneeSessionId !== undefined`.
     - `cardEvents.ts` renders `Started session <sessionId> on <projectId>` for `card.session_started`, and keeps `Unassigned from <previousProjectId>` (appending ` (session <previousSessionId>)` when `previousSessionId` is present).
3. **Host session adapter & SDK bounds (`src/host/sessions.ts`)**:
   - Dedicated module `src/host/sessions.ts` wraps `host.startSession` and `host.openSession` (keeping `src/ui/surfaceRenderer.ts` free of host session calls, and `listProjects`/`listWorktrees`/`listSessions` banned across all `src/`).
   - **No silent truncation (`no-implicit-defaults-fallbacks.mdc`)**: `src/host/sessions.ts` imports `@openchamber/sdk`'s own protocol bounds (`GUEST_ATTACH_ID_MAX`, `GUEST_ATTACH_TITLE_MAX`, `GUEST_ATTACH_URL_MAX`, `GUEST_ATTACH_TEXT_MAX`, plus `host.js`'s 1024-char `projectId` identity bound) and rejects loudly with a clear error **before** calling `host.startSession` if `card.id.trim()`, `card.title.trim()`, `url`, `projectId`, or `buildSessionStartPrompt(...)` exceeds the SDK limit (rather than allowing `clampStartSessionRequest` to chop off task instructions silently).
   - `providerId` uses the manifest panel id `'kanban-flow'` via the named constant `SESSION_PROVIDER_ID` in `src/host/sessions.ts`, and `url` uses deterministic non-empty card URI ``kanban-flow://card/${encodeURIComponent(card.id.trim())}`` (required because `protocol.js` `attachPayloadSchema` enforces `.min(1)` on `url` even though `API.md` snippet showed `''`; `openUrl` behavior for non-http links is explicitly outside slice 10, as is `host.onItem` chip handling).
   - Request passes `worktree: true` and `navigation: 'preserve'` (`API.md`: stays on board after creation).
   - **All `StartSessionResult` outcomes handled explicitly**:
     - Non-blank `result.sessionId`: session exists; caller saves `assigneeSessionId` + `running`. When `result.sent !== 'sent' || result.linked === false`, `onStartCardSession` returns `{ board, warning }` so `section.card-session` surfaces a non-blocking warning (`Session <sessionId> created (initial prompt <sent>; card link failed)`) instead of silently hiding an idle session.
     - `{ sessionId: null, sent: 'skipped', directory, worktree, failure }` (`bootstrap-failed` | `session-create-failed`): throws explicit error naming failure reason + retained `worktree.directory` and `worktree.branch` so the user inspects it before manually retrying (never auto-retrying, card stays `ready`).
     - Rejected promise (`HostRequestError` including 180s `HOST_TIMEOUT`, `UNSUPPORTED` on phone, `DISCONNECTED`, etc., or generic rejection): leaves card in `ready`, surfaces `messageOf(reason)`, never auto-retries.
4. **Two-phase Start concurrency & host safety (`src/ui/boardReady.ts`)**:
   - **Phase 1 (Pre-flight behind `tail`)**: captures `const host = latestHost`, verifies `cardId` is not already in per-`HostClient` `inFlightStarts` (`WeakMap`), loads board, re-verifies `host === latestHost`, checks `validateCardReadyToStart(board, cardId)` AND verifies `card.assigneeProjectId` exists in `latestProjects.projects` (`ProjectsState`), builds `StartSessionInput` & validates via `validateStartSessionInput`.
   - **Phase 2 (`startHostSession(host, input)` outside `tail`)**: runs without blocking unrelated card edits, comments, creates, or moves for up to 180s.
   - **Phase 3 (Commit via single `applyAndSave` / `saveBoard(` call site)**:
     - Aborts with `'Host changed during session start'` if `host !== latestHost` (never writes `host1`'s session into `host2.storage`).
     - Passes captured `projectId` into `startCardSession` so concurrent reassignment (`proj-1 -> proj-2`) rejects rather than misattributing `card.session_started`.
     - If Phase 3 persistence fails (concurrent move/unassign/start, 64 KiB overflow, host switch, or `storage.set` failure) **after** `result.sessionId` was already created, `boardReady.ts` enriches the thrown error with the created `sessionId` (and `worktree.directory` / `branch` when present) so the open panel surfaces the orphaned session ID in `.card-session-error` while leaving the card `ready` on that storage failure (if `Close` was pressed or a load error occurred mid-flight, stale panel rejects are dropped per the shared `detailId` contract).
   - **Opening a session (`onOpenCardSession(cardId)`)**: chains a fresh `loadBoard(BOARD_STORAGE_KEY)` read on `tail` (so a pending `Start` or `Unassign` settles first), reads `card.assigneeSessionId`, throws `Card not found: <id>` / `Card has no session: <id>` if missing, and calls `openHostSession(host, sessionId)` **without** checking `card.assigneeProjectId` against `ProjectsState` (`kanban-06` obligation).
5. **Session UI, card re-press, and lifecycle (`src/ui/surfaceRenderer.ts`, `panel/style.css`)**:
   - In view mode of `section.card-detail`, `section.card-session` renders immediately after `section.card-assignee` and before `div.card-detail-description` **only when** `card.columnId === 'ready' || card.assigneeSessionId !== undefined || detail.sessionError !== undefined || detail.sessionWarning !== undefined` (keeping non-ready unstarted cards uncluttered and keeping slices 3–9 `todo`/`done` child lists and button counts `27/28/28/29/29/28` untouched).
   - `DetailState` tracks `sessionBusy: 'start' | 'open' | null` (included in `holdsDrafts`), `sessionError: string | undefined`, and `sessionWarning: string | undefined`. While `sessionBusy === 'start'`, `Assignee`, `Unassign`, `Move to`, `section.card-move` `Move`, same-card `dragstart`, `Add parent`, and `Remove` on that card stay locked/disabled to prevent same-surface races (while `Edit`, `Close`, comments, create form, and other cards remain responsive; `Edit` -> `Cancel` preserves `sessionBusy`, `sessionError`, and `sessionWarning`). `Escape` respects `!holdsDrafts` (cannot discard in-flight `Start`/`Open session`).
   - States inside `section.card-session`:
     - `ready` with `assigneeSessionId === undefined`: `Start` button + status/note (`'Project is required to start'`, `'Loading projects...'`, `projects.message`, or `'Assigned project is unavailable: <id>'` when project absent/disabled; enabled when assigned project exists in `ProjectsState`, and if `openParentsOf > 0` clicking `Start` surfaces `'Cannot start card while direct parents are open: ...'` in `.card-session-error` before any host call, consistent with `Move to Done`).
     - `assigneeSessionId !== undefined` (any column, including `ready` if moved back before slice 13 adds multi-attempt history): shows `Session: <assigneeSessionId>` + `Open session` button (plus a clear note when `columnId === 'ready'` that unassigning clears the recorded session before starting anew), plus any `sessionWarning` (`div.card-session-note`) and `sessionError` (`div.card-session-error`).
   - In-place `setProjects` sync updates `SessionView` (`buttonHandle.update(...)` + notes) without tearing down `section.card-comments` or leaking handles.
   - **Card press vs repeat press**: First press on `div.board-card` opens `section.card-detail`. Re-pressing (click/`Enter`/`Space`) an **already open** view-mode `div.board-card` (`open.cardId === cardId && open.mode === 'view' && !holdsDrafts`) calls `submitOpenSession()` when `card.assigneeSessionId !== undefined` (and remains a no-op when `assigneeSessionId === undefined`, preserving `cardDetail.test.ts`).

---

## Alternatives Considered

### Alternative A: Immediate single-click `openSession` on `div.board-card` (skipping `section.card-detail`)
- **Approach**: Pressing `div.board-card` when `card.assigneeSessionId !== undefined` bypasses `section.card-detail` and immediately calls `host.openSession(card.assigneeSessionId)`.
- **Pros**: Single-click from the board launches chat immediately.
- **Cons**: On OpenChamber's full-screen `page`, `host.openSession` closes the page (`API.md`:226), making `section.card-detail` **completely unreachable** for every started card (`running`, `review`, `blocked`, `done`, `archived`) — breaking `Edit`, `Move to`, `Comments`, `Unassign` (`queue.md` 6), `Dependencies`, and `Events` (`queue.md` 9).
- **Why not chosen**: Destroys detail-panel workflows on full-screen `page`; detail-first + repeat-card-press / `Open session` preserves both.

### Alternative B: Hold `tail` across `host.startSession` (single-phase queue) vs Two-phase Start
- **Approach**: Execute `loadBoard` -> `host.startSession` -> `saveBoard` inside one continuous `tail` turn in `boardReady.ts`.
- **Pros**: Prevents same-surface commands (`Move to`, `Unassign`, `SetAssignee`) from executing between `loadBoard` and `saveBoard` on that single iframe.
- **Cons**: `host.startSession` waits up to 180 seconds for worktree creation and bootstrap (`host.js`:811), freezing every unrelated card creation, edit, comment, and move on that surface for minutes (and still cannot stop a second open surface `panel` vs `page` from mutating `kanban-flow.board`).
- **Why not chosen**: Two-phase Start keeps unrelated board operations instant, enforces `inFlightStarts` + `DetailState.sessionBusy` + `startCardSession` project/column checks to catch races, and surfaces any created `sessionId` if Phase 3 commit fails.

### Alternative C: Automatically pass `{ kind: 'existing', directory }` on retry after `{ sessionId: null }` vs fail-loud inspection
- **Approach**: Cache failed `worktree.directory` in memory and automatically reuse `{ kind: 'existing', directory }` on the next `Start` click.
- **Pros**: Avoids creating a second worktree on transient `session-create-failed`.
- **Cons**: Reusing a directory whose `bootstrap-failed` left broken setup or partial state introduces an unapproved implicit fallback (`no-implicit-defaults-fallbacks.mdc`) and hides the failure mode from the user; in-memory state would also vanish on frame reload.
- **Why not chosen**: Surfacing the exact failure + retained `worktree.directory` / `worktree.branch` explicitly in `div.card-session-error` with zero automatic fallback keeps behavior transparent and deterministic.

### Alternative D: Gate `Start` on `openParentsOf === 0` (Agreed) vs allow starting `ready` cards with open parents
- **Approach (Agreed)**: Reject `startCardSession` / `validateCardReadyToStart` when `openParentsOf(board, id).length > 0`, while keeping manual `moveCard(..., 'running')` ungated (`card-move` D3a).
- **Pros**: Prevents manually dragged blocked child cards from launching expensive git worktrees/agent sessions before parent work finishes, aligning with `queue.md` entries 8, 13, and 18 and `kanban-08`'s explicit recommendation.
- **Cons**: Differs from `queue.md` entry 10's minimal wording (which mentioned only `ready` + project); documented explicitly as a deliberate extension in specs and `apply.md`.
- **Why chosen**: Directly fulfills the slice-8 downstream decision requirement without breaking manual drag/move flexibility.

---

## Agreed Approach

Adopt **Detail-first + repeat-card-press / `Open session`** (`navigation: 'preserve'`, `worktree: true`), **coupled `assigneeProjectId`+`assigneeSessionId` invariants**, **non-blocking two-phase Start** with explicit Phase-3 orphan-session reporting, **SDK limit pre-validation** (`GUEST_ATTACH_*`, zero silent clamping), **`sent !== 'sent'` / `linked: false` warning notes**, **loud retained-worktree reporting on `{ sessionId: null, failure }`**, and **explicit `openParentsOf` gate on Start** (leaving `moveCard` D3a ungated).

---

## Key Decisions

1. **Card press vs repeat press**: Click 1 opens `section.card-detail`; re-pressing an open view-mode `div.board-card` (click/`Enter`/`Space` when `!holdsDrafts`) or clicking `Open session` invokes `onOpenCardSession` (note on `page`, `openSession` closes the page without extra confirmation and drops unsaved open create-form drafts per SDK frame reload).
2. **Project validation asymmetry**: `Start` requires `assigneeProjectId` to match `ProjectsState`; `Open session` reads stored `assigneeSessionId` behind `tail` and opens regardless of `ProjectsState` or later `setCardAssignee` changes.
3. **Coupled storage invariant & `card.unassigned`**: Stored tasks with `assigneeSessionId` MUST also carry `assigneeProjectId`. `card.unassigned` keeps `previousProjectId: string` required and adds optional `previousSessionId?: string`.
4. **Open-parent gate**: `validateCardReadyToStart` / `startCardSession` requires `openParentsOf(board, id).length === 0`; `Start` stays enabled when `ready` + project match and displays the exact open parents error in `.card-session-error` on click.
5. **SDK limits & result handling**: Reject oversized `id`/`title`/`url`/`text` against exported SDK `GUEST_ATTACH_*` bounds and `projectId` against a local 1024-char mirror of `host.js` `requireIdentity` before `host.startSession`; pass `providerId: 'kanban-flow'` (`SESSION_PROVIDER_ID`) and `url: kanban-flow://card/<encodedTrimmedId>`; handle non-empty `sessionId` (`sent !== 'sent' || linked === false` -> non-fatal warning), `sessionId: null` (error showing retained `worktree.directory` + `branch`), and rejections/Phase-3 errors (error naming created `sessionId` if already created, card left in `ready`, zero auto-retry).
6. **Affected living specs to amend in `specs/`**: `session-start` (NEW), `board-columns`, `card-editing`, `card-move`, `card-comments`, `card-assignee`, `card-dependencies`, and `board-persistence` (MODIFIED).

---

## Open Questions

None remaining.
