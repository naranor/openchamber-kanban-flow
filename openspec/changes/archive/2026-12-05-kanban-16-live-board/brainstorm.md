## Design Summary

Slice 16 (`kanban-16-live-board`) adds **live session status** for `running` cards and **unread terminal badges** on the rail panel. Board column refresh from foreign service commands is **already** owned by slices 11–15 via `host.onServiceEvent` topic `kanban-flow.board-changed` → `loadServiceDocument` → `setEvents` + `renderBoard`. This change **MUST NOT** re-specify or re-implement that reload path; it only adds (a) a post-reload hook that refreshes session projections and recomputes the badge, (b) session-status subscriptions, (c) event `seq` + unread cursor logic, and (d) the live-refresh UI preservation obligations (`searchDraft`, filter merge, open overlays).

Queue entry 16 (working-tree `openspec/goals/hermes-kanban-board/queue.md`):

1. While a card is `running` and has a linked session, the open surface **reads** that session’s live state from the host (`sessions` capability from slice 10). Session terminal outcome **does not** move the card to `done` (or any other column). Only an explicit complete/block/move command changes card status.
2. Terminal board events that land a card in `done` or `blocked` contribute to a **numeric badge** on the panel icon. Opening the **panel** surface clears the badge (one clear per panel mount — see Key Decisions).
3. While a surface is open, a foreign service command already refreshes columns without a full page reload (existing `onServiceEvent` path). Live refresh MUST preserve in-flight `searchDraft` and keep open overlays under the existing `paint()` eligibility rules.
4. No new `openchamber.contributes.capabilities`: reuse `sessions` (10) and `service` / plugin (11). Guest mutations stay on the host service with required `boardSlug` (15).

Downstream obligations this change also closes:

- Slice 9: introduce monotonic **`seq` only** on `BoardEvent` (no event UUID `id` in this slice). Slice 19 prune MUST rewrite that board’s remaining events to `seq = 1..n` in array order so cursors stay meaningful.
- Slice 7: live refresh MUST preserve `searchDraft`; persisted document `filters` replace local saved filters on reload, with `searchDraft` still winning in the Search input until its in-flight seq settles.
- Slice 11/15: do **not** re-own board/events reload on `kanban-flow.board-changed`. Living `board-service` text that says “session live-status **polling**” MUST be corrected in this change’s delta to **`onSessions` push** (plus one-shot `listSessions` when opening each subscription).
- Slice 15: all service document/apply traffic remains board-scoped with `boardSlug`; badges/cursors are guest UI state in `host.storage`, never board SoT.

## Alternatives Considered

### Alternative A: Poll `listSessions` on a timer

- **Approach**: For each project that owns a `running` card with `assigneeSessionId`, call `host.listSessions(projectId)` on an interval and paint activity/outcome.
- **Pros**: Simple mental model; works even if subscription APIs are flaky.
- **Cons**: Invents a polling interval (forbidden without explicit user-approved limit); wastes host calls; races with workspace push; harder to test deterministically.
- **Why not chosen**: Conflicts with `no-unapproved-limits` / `no-implicit-defaults-fallbacks`. The SDK already exposes push `onSessions`.

### Alternative B: Auto-complete card when session outcome is `completed`

- **Approach**: When the host reports session `outcome: 'completed'`, apply `completeCard` (or move to `done`) automatically.
- **Pros**: Closes the loop without a human/agent complete command.
- **Cons**: Directly contradicts queue 16 (“session end alone does not put the card in `done`”). Would invent summary/handoff content or skip required fields.
- **Why not chosen**: Violates the locked queue text.

### Alternative C: Guest push subscriptions + seq cursors + panel-only badge (chosen)

- **Approach**:
  - Pass `surface: 'panel' | 'page'` into `createBoardReady` (today `panel.ts` / `page.ts` are identical callers — this slice adds the discriminant).
  - Subscribe with one-shot `listSessions(projectId)` then `onSessions(projectId)` for every distinct `assigneeProjectId` that currently has at least one `running` card with a non-blank `assigneeSessionId` on the **selected** board. Paint live `activity` / `outcome` on the **column tile** and in the open **detail** session section. Never apply a board command from session status alone.
  - Add required monotonic `seq: number` on every `BoardEvent` in every per-board log (card commands and catalog lifecycle events). Stamp legacy events missing/invalid `seq` through an **explicit** one-time catalog upgrade on successful service catalog open (same class as slice-15 legacy→catalog upgrade).
  - Unread badge counts every matching `card.moved` event (including drag and `cascade: true`) with `toColumnId` in `{ done, blocked }` and `seq > cursor[boardSlug]`. **Active boards only** (archived boards are out of badge scope because `GET /v1/document` rejects archived — no new routes).
  - **Only the panel guest** calls `host.setBadge`. Page never calls `setBadge` and never advances unread cursors.
  - Keep existing `onServiceEvent` reload ownership; after that reload succeeds, run only the session-subscription resync + badge recompute hook.
- **Pros**: Matches queue 16, SDK push APIs, slice 9 seq note, slice 7 draft preservation, slice 11/15 reload boundary, multi-board `boardSlug` world, and the real shared `boardReady` entrypoints.
- **Cons**: Panel-only badge writer means a torn-down panel iframe cannot update the rail badge until the panel mounts again (or until a later host integration keeps the guest alive when collapsed). That host lifetime is out of scope for `bun:test`.
- **Why it won**: Only option that satisfies the queue without inventing timers, auto-done, new HTTP routes, or a second reload owner.

## Agreed Approach

Alternative C. Slice 16 owns session live-status display, event `seq`, unread terminal badges (panel-only), surface discriminant, and the live-refresh UI preservation contract. It does not own board reload, does not add capabilities, and never treats session terminal state as a board transition.

## Key Decisions

### What is live vs not live

| Live | Not live / not this slice |
|------|---------------------------|
| Host session `activity` / `outcome` shown on `running` cards with a linked session | Session end → card `done` / `blocked` / `ready` |
| Existing service `board-changed` → columns/events refresh without page reload | Re-implementing or re-specifying that reload pipeline |
| Unread `done`/`blocked` move events → panel badge count | New manifest capabilities; dispatcher; triage LLM; archived-board unread |
| Badge clear once per panel mount | Page open clearing the rail badge; board-switch `ready` clearing the badge |

### Surface discriminant

- `createBoardReady(renderer, { surface: 'panel' | 'page' })`.
- `src/panel.ts` passes `'panel'`; `src/page.ts` passes `'page'`.
- Badge write + unread clear are gated on `surface === 'panel'` only.

### Session status

- Adapter MUST call `listSessions(projectId)` **once** when opening a project subscription, then `onSessions(projectId)` for pushes. No timer. Until the one-shot list settles, UI shows an explicit loading state for that card’s session strip (not invented idle/completed).
- Match by `card.assigneeSessionId === session.id` and `card.assigneeProjectId === projectId`.
- Paint on: (1) the **running** card’s column tile (compact activity/outcome), and (2) open detail `section.card-session` **only when `columnId === 'running'`** (same live fields); non-`running` cards with a prior session keep static session text per `session-start`. `outcome === null` shows no outcome label.
- Missing session in a ready snapshot → explicit “session unavailable” (or equivalent); do **not** invent status.
- Registry owned beside `boardReady` / `host/sessions.ts`: resync after each successful selected-board load (including post-`board-changed`); tear down on host change, `renderer.clear()`, and when rebuilding subscriptions. `renderError` → Retry → `ready(host)` rebuilds from scratch.
- **Hard rule**: no `applyAndSave` / domain command from session status handlers.

### Event `seq` (no `id`)

- Slice 16 introduces **`seq` only**. No event UUID `id`.
- Every `BoardEvent` gains required `seq: number`. Valid `seq` = integer `≥ 1`, unique within one board’s `events` array, and equal to `index + 1` for every index (strict contiguous `1..n` in array order).
- Any append into a per-board log ( `applyBoardCommand`, catalog lifecycle via `applyBoardCatalogCommand`, migrate create) assigns `seq = events.length + 1` for each new event in append order through **one** shared assign helper.
- On successful service catalog open (same root-read triggers as the slice-15 legacy catalog upgrade: boards / document / apply / cards paths), if **any** board’s events fail the valid-`seq` predicate, the service upgrades **once** through the sole write helper: for every board that fails, rewrite that board’s events to contiguous `seq = index + 1`, keep all other fields; then emit `kanban-flow.board-changed` **once** for that catalog write. Idempotent when already valid. Response JSON always returns upgraded events (guest `deserializeEventLog` requires `seq` — no guest path that accepts missing `seq` after this slice).
- Slice 19 note (downstream): prune MUST rewrite remaining events to `1..n`; it does not restore UUID `id`.
- Card event text formatting ignores `seq`.

### Unread badge

- Countable events: `kind === 'card.moved' && (toColumnId === 'done' || toColumnId === 'blocked')`, **including** drag/`moveCard`, complete/block lifecycle moves, and `cascade: true` child moves. Each matching event counts as **1** toward the badge (sum of events, not unique `cardId`). Moves to `triage` / `todo` from block routing do **not** count.
- Scope: **active boards only** from `GET /v1/boards` where `archived === false`. Archived boards are out of unread scope (no `GET /v1/document` for archived; no new routes this slice).
- Guest storage key: `kanban-flow.unread-cursors` → JSON `{ [boardSlug: string]: number }` = last **seen** `seq` per slug. Absent slug → treat cursor as `0`. No other bookkeeping keys.
- **Only panel** calls `setBadge`. After computing unread count `n` across active boards: `n > 0` → `await host.setBadge(n)`; `n === 0` → `await host.setBadge(null)`. Do not invent a local max (host clamps).
- **Panel clear protocol** (runs **once per panel mount**): gate with `unreadClearedThisMount` starting `false` on `createBoardReady` for panel; reset only when that ready controller is disposed / host identity changes (new mount). When `surface === 'panel' && !unreadClearedThisMount` and the first successful settled load completes:
  1. `GET /v1/boards`
  2. For each **active** slug, `GET /v1/document?boardSlug=` (without changing selected board preference)
  3. For each such slug, set `cursor[slug] = max(seq)` over that board’s events (`0` if empty)
  4. Persist `kanban-flow.unread-cursors`
  5. `await host.setBadge(null)`
  6. Set `unreadClearedThisMount = true`
- Subsequent panel `ready()` from board switch / create / rename / archive / restore / Retry **MUST NOT** re-run the clear protocol while `unreadClearedThisMount` is true.
- **Page**: never `setBadge`, never advance cursors, never run the clear protocol.
- **Own panel apply**: after a successful `applyAndSave` response for `boardSlug`, advance `cursor[boardSlug]` to that response’s max event `seq`, persist, then recompute badge (own terminal events do not leave a badge).
- **Foreign `board-changed`** (after existing reload): recompute badge from cursors **without** advancing them (new foreign terminal events raise the badge again even while the panel stays open). This is intentional and distinct from the one-time mount clear.

### Live refresh UI preservation

- After existing `board-changed` reload paints the new document: persisted `filters` from the document replace prior saved filter fields; in-flight `searchDraft` / `searchSeq` / `filterErrors.search` stay until the current search request settles (slice 7 rules). Do not bump `filterGeneration` or dispose filters solely because of a service event reload.
- Open overlays kept/dropped exactly as today’s `paint()`: `detail`, `move`, `review`, `complete`, `block` — kept when the card still exists and (for move/review/complete/block) the column assumption still holds; dropped when the card is missing or those column guards fail. Create-card form and assignee menus follow existing dispose-on-clear/`paint` behavior (not specially forced closed by live reload beyond current rules).
- Specs MUST state these as acceptance scenarios so they cannot regress.

### Manifest / writers / out of scope

- No new capabilities in `package.json`.
- Zero new `saveBoard(` in `boardReady.ts`; guest writes remain service-only with `boardSlug`.
- Torn-down panel iframe badge freshness is a host lifetime concern, out of scope for unit tests; with only panel writing badges, a dead panel guest simply leaves the last badge until the next panel mount clear/recompute.
- Out of scope: triage LLM (17), dispatcher (18), bulk actions (19), attachments (20), auto-done on session end, inventing poll intervals, re-owning `board-changed` reload, archived unread, event UUID `id`, board delete, new agent tools, new HTTP routes.

## Open Questions

None for implementer wiring. **Accepted product limit:** badge freshness requires the panel guest to be mounted (panel-only `setBadge` writer; page-only open does not update the rail badge).
