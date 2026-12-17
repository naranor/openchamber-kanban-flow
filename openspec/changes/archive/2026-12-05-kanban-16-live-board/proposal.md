## Why

Foreign agent/human commands already mutate the service document, and `running` cards already hold session ids, but the open board neither shows live host session activity nor signals unread `done`/`blocked` work on the rail badge. Queue entry 16 requires session status without auto-complete, panel badge clear-on-open, and live column refresh without inventing a second reload owner. Slices 7/11/15 already lock `searchDraft` preservation, `onServiceEvent` reload, and `boardSlug` scoping; this slice introduces `BoardEvent.seq` per the kanban-09 downstream note (post–slice-11 storage). No change to `openchamber.contributes.capabilities`: reuse existing `sessions` and service/plugin paths; guest board traffic remains service-only with required `boardSlug`.

## What Changes

**Live session status (no auto-done)**
- From: `running` cards show static session id links; no product `onSessions` / `listSessions`; living `board-service` text still says slice 16 owns “session live-status polling”; `listSessions` is banned from all `src/**/*.ts` by `session-start` / `board-columns` style rules.
- To: `createBoardReady(renderer, deps & { surface: 'panel' | 'page' })` (`panel.ts` / `page.ts` pass `surface`; other deps unchanged). For each distinct `assigneeProjectId` on the selected board that has at least one card with `columnId === 'running'` and non-blank `assigneeSessionId` and `assigneeProjectId`: one-shot `listSessions(projectId)` then `onSessions(projectId)` — **only** inside `src/host/sessions.ts` (exported subscribe helper); other `src/**` still MUST NOT call `listProjects`/`listWorktrees`/`listSessions` directly. Match `card.assigneeSessionId === session.id && card.assigneeProjectId === projectId`. Paint `activity`/`outcome` on the **running** column tile and, when detail is open for a **`running`** card, in `section.card-session` (non-`running` cards keep static session text per `session-start`). Until the one-shot list settles, show an explicit loading strip (not invented idle/completed). Session terminal state never applies a board command. Living text MUST say push subscriptions, not timer poll.
- Reason: Queue 16 + SDK push APIs + no-unapproved-limits.
- Impact: Non-breaking host adapter + UI; no new capabilities.

**Event `seq` + unread panel badge**
- From: `BoardEvent` has no `seq`/`id`; no `setBadge`; panel/page share identical ready entry.
- To: Required contiguous per-board `seq` (`1..n`, integer ≥ 1, `seq === index + 1`). On successful service catalog open (same root-read triggers as slice-15 legacy upgrade: boards/document/apply/cards paths), if any board’s events fail the predicate, upgrade once through the sole write helper (rewrite failing boards to `seq = index + 1`), emit `kanban-flow.board-changed` once; idempotent when already valid. Guest `deserializeEventLog` requires `seq` — no guest path accepts missing/invalid `seq`. Guest key `kanban-flow.unread-cursors`. Badge counts **sum** of active-board events with `kind === 'card.moved' && (toColumnId === 'done' || toColumnId === 'blocked') && seq > (cursor[slug] ?? 0)` (includes drag and `cascade: true`; not `card.blocked` alone; not moves to `triage`/`todo`). Only panel calls `setBadge`. Panel clear protocol once per mount (`unreadClearedThisMount`): on first successful settled load, `GET /v1/boards`, fetch each **active** document without changing selection, set `cursor[slug] = max(seq)`, persist, `setBadge(null)`, flag true. Later `ready()` from switch/rename/archive/restore/Retry MUST NOT re-clear while the flag is true. After successful **panel** `applyAndSave` for `boardSlug`, set `cursor[boardSlug]` to max `seq` in that response’s events, persist, recompute badge. Page never `setBadge` / never advances cursors. No event UUID `id` this slice. Rail badge updates only while the panel guest is mounted (accepted host-lifetime limit).
- Reason: Queue 16 terminal column lands via persisted move events + slice 9 seq obligation.
- Impact: Domain/store/service event schema; panel guest badge; guest storage preference only.

**Live refresh preservation (reload ownership unchanged)**
- From: `board-changed` already reloads document; session/badge hooks absent.
- To: After the **existing** reload succeeds on either surface, resync session subscriptions; recompute badge and call `setBadge` **only** when `surface === 'panel'`. Specs MUST NOT restate the reload pipeline as slice-16 ownership. Persisted document `filters` replace saved filter fields on reload without bumping `filterGeneration` or disposing filters solely for the service event; in-flight `searchDraft`, `searchSeq`, and `filterErrors.search` stay until the current search request settles (slice 7). Open `detail`/`move`/`review`/`complete`/`block` follow existing `paint()` guards.
- Reason: Slice 11/15 non-reownership + slice 7 draft/open-panel obligations.
- Impact: Spec/UI acceptance around hooks + preservation; no second fetch path.

## Capabilities

### New Capabilities
- `live-board`: Session status subscriptions and UI for `running` cards; panel-only unread badge + once-per-mount clear; surface discriminant; post-reload session/badge hook; live-refresh `searchDraft`/filters/overlay preservation; hard rule that session status never mutates the board; badge predicate = `card.moved` to `done`/`blocked`.

### Modified Capabilities
- `board-persistence`: Required `seq` on every `BoardEvent`; serialize/deserialize validation; shared append assign helper; timeline formatting ignores `seq`.
- `board-service`: Contiguous-`seq` upgrade-on-catalog-open (one write/emit); correct “polling” → `onSessions` push wording; guest badge/cursor are not SoT; reload ownership remains prior slices (ADDED note only).
- `board-columns`: ADDED — running tiles show live session activity/outcome when projected; only `src/host/sessions.ts` MAY call `listSessions`/`onSessions`.
- `session-start`: ADDED — when `columnId === 'running'`, detail `section.card-session` shows live `activity`/`outcome`; session end does not complete the card; only `src/host/sessions.ts` MAY call `listSessions`/`onSessions`.
- `board-filters`: ADDED — foreign `board-changed` reload replaces saved `state.filters` from the document without bumping `filterGeneration`; preserves in-flight `searchDraft`/`searchSeq`/`filterErrors.search`.
- `multi-board`: ADDED — unread scope is active boards only; clear protocol fetches active documents without changing selection preference.
- `card-creation`: ADDED — panel/page MUST pass `surface` into `createBoardReady`; other deps contract unchanged.

## Impact

- `src/domain`, `src/store`, `src/service`, `src/host`, `src/ui` (`boardReady`, `surfaceRenderer`, card tile/session), `src/panel.ts` / `src/page.ts`, tests/support; rebuild `panel/*.js` and `service/main.js` (plugin unchanged unless shared serialize types flow through).
- Non-goals: auto-done on session end, new capabilities, archived-board unread, event UUID `id`, poll intervals, re-owning `board-changed` reload, new HTTP routes, triage (17), dispatcher (18), foreign dirty staging. Accepted limit: page-only open does not update the rail badge.
