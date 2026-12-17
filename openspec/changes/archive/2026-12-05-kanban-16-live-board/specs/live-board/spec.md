## ADDED Requirements

### Requirement: Surface discriminant for panel versus page

`createBoardReady` MUST require `BoardReadyDeps` with `surface: 'panel' | 'page'`. `src/panel.ts` MUST pass `{ surface: 'panel' }`. `src/page.ts` MUST pass `{ surface: 'page' }`. Unread cursor advances and `host.setBadge` MUST run only when `surface === 'panel'`. The page surface MUST NEVER call `host.setBadge` and MUST NEVER read or write `kanban-flow.unread-cursors`.

#### Scenario: Panel and page pass distinct surfaces

- **WHEN** `src/panel.ts` and `src/page.ts` are read
- **THEN** panel passes `surface: 'panel'`, page passes `surface: 'page'`, and both call `createBoardReady(renderer, deps)`

#### Scenario: Page never touches badge or cursors

- **WHEN** the page surface settles a ready load and later receives `kanban-flow.board-changed` after foreign terminal moves
- **THEN** it never calls `host.setBadge` and never reads or writes `kanban-flow.unread-cursors` (accepted limit: page-only open does not update the rail badge)

---

### Requirement: Live session status for running cards without board mutation

After every successful selected-board document load (initial ready and post-`board-changed`), the guest MUST subscribe to host session snapshots for each distinct `assigneeProjectId` that has at least one card with `columnId === 'running'` and non-blank `assigneeSessionId` and `assigneeProjectId`. Subscription MUST use `src/host/sessions.ts` helper that calls `host.listSessions(projectId)` once, then `host.onSessions(projectId, listener)`, with no timer. Match MUST require `session.id === card.assigneeSessionId && card.assigneeProjectId === projectId`. Until the one-shot list settles, the card session strip MUST show an explicit loading state. Missing matched session in a ready snapshot MUST show an explicit unavailable state. `outcome === null` MUST omit any outcome label. Live `activity`/`outcome` MUST paint on the running card’s column tile and, when detail is open for that running card, in `section.card-session`. Non-`running` cards MUST keep static session text per `session-start`. Session status handlers MUST NEVER call `applyAndSave`, `applyBoardCommand`, or any board-mutating path. Session end MUST NOT move the card to `done`, `blocked`, or any other column. Unused project subscriptions MUST be torn down; all subscriptions MUST tear down on host change, renderer clear, and controller dispose.

#### Scenario: Running card shows live activity without completing

- **WHEN** a selected-board card is `running` with session `ses-1` on project `p1` and `onSessions` delivers that session with `activity: 'idle'` and `outcome: 'completed'`
- **THEN** the column tile and open detail show that activity and outcome, and no board apply or status change occurs

#### Scenario: Session unavailable and loading states

- **WHEN** a running card’s project subscription is awaiting `listSessions`, and later a ready snapshot omits that session id
- **THEN** the session strip first shows loading, then shows unavailable, without inventing idle or completed

#### Scenario: Non-running prior session stays static

- **WHEN** a `ready` card has `assigneeSessionId` set and detail is open
- **THEN** `section.card-session` keeps the static prior-session presentation and does not paint live activity/outcome projections

#### Scenario: Initial ready subscribes before any board-changed

- **WHEN** a surface’s first settled load includes a `running` card with session on project `p1`
- **THEN** the sessions helper calls `listSessions('p1')` once and `onSessions('p1', …)` before any subsequent `board-changed`

---

### Requirement: Panel unread badge for done and blocked moves

Unread count MUST equal the sum, across active boards only (`GET /v1/boards` where `archived === false`), of events where `kind === 'card.moved' && (toColumnId === 'done' || toColumnId === 'blocked') && seq > (cursor[slug] ?? 0)`, including drag moves and `cascade: true`. Guest storage key `kanban-flow.unread-cursors` MUST hold `{ [slug: string]: number }` last-seen seq values. Every panel badge recompute (clear protocol, own-apply follow-up, foreign `board-changed` hook) MUST fetch boards, then each active board’s document without changing `kanban-flow.selected-board-slug`, then compute the count. When count `n > 0`, the panel MUST `await host.setBadge(n)`; when `n === 0`, it MUST `await host.setBadge(null)`.

Panel clear protocol MUST run once per panel mount: `unreadClearedThisMount` starts `false` and resets on controller dispose, new mount, or host identity change. When `surface === 'panel' && !unreadClearedThisMount` after the first successful settled selected-board load, the panel MUST: (1) `GET /v1/boards`; (2) for each active slug `GET /v1/document?boardSlug=` — skip that slug only on HTTP 404 whose error message is the living `Board not found: <slug>`; abort clear without setting the flag on any other failure; (3) set `cursor[slug] = max(seq)` or `0` if empty for each successful fetch; (4) persist cursors; (5) `await host.setBadge(null)`; (6) set `unreadClearedThisMount = true`. Later panel `ready()` from board switch, create, rename, archive, restore, or Retry MUST NOT re-run clear while the flag is true. A newly active slug without a cursor entry MUST use `cursor[slug] ?? 0`.

After a successful panel `applyAndSave` for `boardSlug`, the panel MUST set `cursor[boardSlug]` to the max `seq` in that response’s events (or `0` if empty), persist, then recompute the badge. After foreign `board-changed` reload succeeds on the panel, the panel MUST recompute the badge without advancing cursors.

#### Scenario: Foreign done move raises badge until panel clear

- **WHEN** the panel mount has already cleared once, cursors are at prior max, and a foreign apply appends `card.moved` to `done` on an active board
- **THEN** after `board-changed` reload the panel recomputes and `setBadge` receives a positive count without advancing cursors

#### Scenario: Panel clear advances all active cursors once

- **WHEN** a new panel mount completes its first successful settled load with unread terminal moves on two active boards
- **THEN** the clear protocol fetches both documents without changing selection, persists max seq cursors for both, calls `setBadge(null)`, and a subsequent board-switch `ready` does not clear again

#### Scenario: Own panel apply does not leave a badge

- **WHEN** the panel completes a card to `done` via `applyAndSave`
- **THEN** that board’s cursor advances to the response max seq and the recomputed badge excludes those events

#### Scenario: Archived boards are out of unread scope

- **WHEN** an archived board has terminal move events beyond its cursor
- **THEN** panel badge recompute ignores that board and never calls `GET /v1/document` for its archived slug

#### Scenario: Block to triage does not count; moved to blocked does

- **WHEN** a foreign typed block appends `card.blocked` then `card.moved` to `blocked`, and separately a same-reason block moves to `triage`
- **THEN** only the `card.moved` to `blocked` increases the unread count by one; the triage move and `card.blocked` alone do not

#### Scenario: Cascade done moves each count

- **WHEN** a foreign complete appends two `card.moved` to `done` including one with `cascade: true` beyond the cursor
- **THEN** after recompute `setBadge` receives `2`

#### Scenario: Clear skips Board-not-found 404 and aborts on other failures

- **WHEN** clear fetches two active boards and one returns 404 `Board not found: ops` while the other succeeds
- **THEN** the successful slug’s cursor advances, `setBadge(null)` runs, and the flag becomes true
- **WHEN** instead one active document returns HTTP 500
- **THEN** clear aborts, the flag stays false, and cursors are not persisted as a successful clear

#### Scenario: Host identity change re-enables clear

- **WHEN** the panel has cleared once and then `ready` runs with a different host identity
- **THEN** `unreadClearedThisMount` resets and the next successful settled load runs the clear protocol again

---

### Requirement: Live refresh preserves search draft and open overlays

Slice 16 MUST NOT own or re-implement the `kanban-flow.board-changed` document reload path (owned by prior slices). After that existing reload succeeds, the guest MUST only resync session subscriptions and (on panel) recompute the badge. Filter/`searchDraft` preservation on that reload MUST follow `board-filters` (foreign board-changed requirement). Open overlays `detail`, `move`, `review`, `complete`, and `block` MUST follow existing `paint()` eligibility (kept when the card exists and column guards hold; dropped otherwise).

#### Scenario: Service reload keeps eligible detail open

- **WHEN** detail is open on card `a` and a foreign apply updates another card on the same board
- **THEN** after reload `section.card-detail` for `a` remains open

#### Scenario: Service reload drops ineligible move prompt

- **WHEN** `section.card-move` is open for a `ready` card and a foreign apply moves that card out of `ready`
- **THEN** after reload the move prompt is dropped

#### Scenario: Post-reload hooks do not add a second fetch owner

- **WHEN** `board-changed` fires on an open surface
- **THEN** selected-board document load still uses the pre-existing reload path once, and session/badge work runs only after that load succeeds
