## Context

Slices 1–15 deliver a multi-board catalog written solely by the host service into `$OPENCHAMBER_SERVICE_DATA_DIR/board-document.json`. Guests already refresh the selected board on `kanban-flow.board-changed` via `boardReady` (document reload inside the iframe — not a full-frame navigation; this slice does not take ownership of that path). `running` cards store `assigneeProjectId` / `assigneeSessionId`. `BoardEvent` still has no `seq`. Panel and page both call `createBoardReady(renderer)` with optional unused second arg. No product code calls `setBadge`, `listSessions`, or `onSessions`. Living `board-service` still says slice 16 owns “session live-status polling.” Style tests ban `listSessions` everywhere under `src/**`.

Queue entry 16 requires: live session state for `running` cards; session end ≠ card `done`; `done`/`blocked` → rail badge; opening the panel clears the badge; open surfaces refresh columns from foreign service commands without inventing a second reload owner; no new capabilities.

Constraints: no hardcodes/implicit defaults/new limits; guest board writes stay service-only with `boardSlug` (zero new `saveBoard(` in `boardReady.ts`); preserve `searchDraft`/`searchSeq`/`filterErrors.search` and open overlays on live reload; `listSessions`/`onSessions` only inside `src/host/sessions.ts` (style tests updated to allow that single path).

## Goals / Non-Goals

**Goals:**
- Show live host session `activity`/`outcome` on `running` cards (tile + detail) without mutating the board from session status.
- Add contiguous per-board `BoardEvent.seq` with explicit upgrade inside `openCatalog()`.
- Panel-only unread badge from active-board `card.moved` to `done`/`blocked` where `seq > cursor`, with once-per-mount clear and own-apply cursor advance.
- Required `surface: 'panel' | 'page'` on `createBoardReady`.
- Post-existing-reload hooks for session resync + panel multi-board badge recompute; preserve filters/`searchDraft`/overlays.
- Correct living “polling” wording to `onSessions` push; update style-ban tests.

**Non-Goals:**
- Auto-complete / auto-block on session end; new manifest capabilities; archived-board unread; event UUID `id`; poll timers; second ownership of document reload; new HTTP routes; triage (17); dispatcher (18); foreign dirty staging.

## Decisions

### 1. Surface discriminant on shared `createBoardReady`

Second argument becomes required typed `BoardReadyDeps = { surface: 'panel' | 'page' }` (no phantom clock-deps object — current code passes nothing). `panel.ts` → `{ surface: 'panel' }`; `page.ts` → `{ surface: 'page' }`. Badge write/clear and unread cursor advances gate on `surface === 'panel'` only. Guest board traffic remains service + `boardSlug`; cursors live only in `host.storage`; zero new `saveBoard(` in `boardReady.ts`.

### 2. Session subscriptions (list once + push)

Export a subscribe helper from `src/host/sessions.ts` that:
1. Calls `host.listSessions(projectId)` once.
2. Calls `host.onSessions(projectId, listener)` and returns an unsubscribe that tears down the push.
3. Until the one-shot settles: per-card session strip shows **loading** (not invented idle/completed).
4. Ready snapshot: match `session.id === card.assigneeSessionId && card.assigneeProjectId === projectId`. Missing matched session → explicit **session unavailable**. `outcome === null` → no outcome label.

`boardReady` owns a `Map<projectId, stop>` registry. After every successful selected-board document load (initial ready and post-`board-changed`), compute projects from cards with `columnId === 'running'` and non-blank assignee fields; subscribe missing; unsubscribe unused. Tear down all on host change, renderer clear, and controller dispose. **Never** call apply/domain from the listener.

UI: project session map into `SurfaceRenderer` (e.g. `setSessionProjections`); compact status on running tiles; when detail is open for a **running** card, same fields in `section.card-session`. Non-running prior-session detail stays static per `session-start`.

Style tests that ban `listSessions` under `src/**` MUST allow exactly `src/host/sessions.ts` (same pattern as other host-adapter exceptions).

### 3. `seq` on every event + upgrade in `openCatalog`

Add `seq: number` to every `BoardEvent` variant. Valid log: for all indices `i`, `events[i].seq === i + 1`. Shared assign helper stamps new appends as `events.length + 1` in order (card apply + catalog lifecycle + migrate create). Serialize/deserialize require `seq`.

Service: immediately after deserialize inside `openCatalog()` (same place as slice-15 legacy wrap), if any board fails the predicate, rewrite failing boards’ events to contiguous `seq`, one write helper call, one `board-changed` emit. Handlers always see upgraded events. Guest rejects missing/invalid `seq`.

No event `id` UUID. Downstream slice 19 MUST renumber to `1..n` after prune.

### 4. Unread cursors and panel badge

- Key `kanban-flow.unread-cursors`: `{ [slug: string]: number }` last-seen seq; absent → `0`.
- Unread count = across **active** boards, sum of events where `kind === 'card.moved' && (toColumnId === 'done' || toColumnId === 'blocked') && seq > (cursor[slug] ?? 0)` (includes cascade/drag). Empty log → max seq `0`.
- **Badge event-log source:** every panel badge recompute (clear protocol, own-apply follow-up, foreign `board-changed` hook) MUST `GET /v1/boards`, take `archived === false`, and `GET /v1/document?boardSlug=` for **each** active slug without changing `kanban-flow.selected-board-slug` (selected-board reload remains the existing path; other boards are fetched only for badge math).
- Only panel calls `host.setBadge(n | null)` (`n > 0` → number; `n === 0` → `null`).
- `unreadClearedThisMount` starts false; set true after successful clear; reset on controller dispose, new mount, **or host identity change**.
- Clear protocol (panel only, when `!unreadClearedThisMount` after first successful settled selected-board load):
  1. `GET /v1/boards`
  2. For each `archived === false` slug, `GET /v1/document?boardSlug=` — on per-slug **404** (race archive), skip that slug (do not abort the whole clear); on other failures, abort clear (leave flag false, leave badge as last recompute)
  3. For each successfully fetched slug, `cursor[slug] = max(seq)` or `0` if empty
  4. Persist cursors; `await host.setBadge(null)`; set `unreadClearedThisMount = true`
- Later panel `ready()` from switch/rename/archive/restore/Retry MUST NOT re-clear while the flag is true.
- Own panel apply success: advance that slug’s cursor to response max seq → persist → full multi-board badge recompute.
- Foreign reload hook: full multi-board badge recompute **without** advancing cursors.
- Page: never `setBadge`, never cursors, never clear protocol.

### 5. Live refresh hooks without re-owning reload

Keep the existing `onServiceEvent` → `loadServiceDocument` → `setEvents` → `renderBoard` path as the sole document-reload owner. After a successful guarded load/reload settles and paints, call hooks in order: (1) session registry resync, (2) panel clear protocol if `!unreadClearedThisMount`, (3) panel multi-board badge recompute (after clear this yields null; otherwise reflects unread). Do not bump `filterGeneration` or dispose filters for the event; document `filters` replace saved filter fields; Search input keeps in-flight `searchDraft` while columns reflect saved `state.filters?.search`; preserve `searchSeq` and `filterErrors.search` until the current search settles (slice 7). Overlays `detail` / `move` / `review` / `complete` / `block`: kept when the card still exists and (for move/review/complete/block) column guards still hold; otherwise dropped — same as today’s `paint()`.

### 6. Spec deltas

New capability `live-board`. Modify `board-persistence`, `board-service`, `board-columns`, `session-start`, `board-filters`, `multi-board`, `card-creation` as in the proposal. Replace “polling” with push wording in `board-service`. Style-ban scenarios/tests allow `listSessions`/`onSessions` only in `src/host/sessions.ts`.

## Risks / Trade-offs

- [Panel iframe torn down] → Badge stale until next panel mount; accepted product limit; page does not write badge.
- [Many active boards on every badge recompute] → Explicit multi-GET; no new aggregate route this slice.
- [Cascade complete spikes badge] → Intentional: each matching `card.moved` counts once while unread.
- [Seq upgrade emit races open guests] → Same class as legacy catalog upgrade; guests already reload on `board-changed`.
- [Clear aborts on non-404 document failure] → Flag stays false so a later settled load can retry clear; 404 skip avoids archive races.

## Migration Plan

- Deploy rebuilt `panel/*.js` + `service/main.js`. First `openCatalog` stamps `seq` when missing; emit once.
- Update style-ban tests with the `sessions.ts` allowlist.
- Rollback: revert bundles as a coupled guest/service pair.
- No production data outside local service files; upgrade is additive.

## Open Questions

None for implementer wiring. Accepted limit: badge freshness requires panel guest mount.
