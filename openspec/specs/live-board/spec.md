# live-board Specification

## Purpose

Deliver live session status on `running` cards (host `listSessions` once + `onSessions` push; the guest registry never mutates the board on session end, the service moves running cards on terminal turn events per `session-turn-review`) and panel-only unread rail badges for `card.moved` into `done`/`blocked`, backed by contiguous per-board `BoardEvent.seq`, without re-owning the existing `kanban-flow.board-changed` document reload path.

## Requirements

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

After every successful selected-board document load (initial ready and post-`board-changed`), the guest MUST subscribe to host session snapshots for each distinct `assigneeProjectId` that has at least one card with `columnId === 'running'` and non-blank `assigneeSessionId` and `assigneeProjectId`. Subscription MUST use `src/host/sessions.ts` helper that calls `host.listSessions(projectId)` once, then `host.onSessions(projectId, listener)`, with no timer. Match MUST require `session.id === card.assigneeSessionId && card.assigneeProjectId === projectId`. Until the one-shot list settles, the card session strip MUST show an explicit loading state. Missing matched session in a ready snapshot MUST show an explicit unavailable state. `outcome === null` MUST omit any outcome label. Live `activity`/`outcome` MUST paint on the running card’s column tile and, when detail is open for that running card, in `section.card-session`. Non-`running` cards MUST keep static session text per `session-start`. Session status handlers MUST NEVER call `applyAndSave`, `applyBoardCommand`, or any board-mutating path; the guest never moves a card on session end. The service, not the guest, moves a `running` card on terminal turn events per `session-turn-review`, and the guest only shows that move after the usual `kanban-flow.board-changed` reload. Unused project subscriptions MUST be torn down; all subscriptions MUST tear down on host change, renderer clear, and controller dispose.

#### Scenario: Running card shows live activity without completing

- **WHEN** a selected-board card is `running` with session `ses-1` on project `p1` and `onSessions` delivers that session with `activity: 'idle'` and `outcome: 'completed'`
- **THEN** the column tile and open detail show that activity and outcome, and the guest applies no board command and makes no status change

#### Scenario: Session unavailable and loading states

- **WHEN** a running card’s project subscription is awaiting `listSessions`, and later a ready snapshot omits that session id
- **THEN** the session strip first shows loading, then shows unavailable, without inventing idle or completed

#### Scenario: Non-running prior session stays static

- **WHEN** a `ready` card has `assigneeSessionId` set and detail is open
- **THEN** `section.card-session` keeps the static prior-session presentation and does not paint live activity/outcome projections

#### Scenario: Initial ready subscribes before any board-changed

- **WHEN** a surface’s first settled load includes a `running` card with session on project `p1`
- **THEN** the sessions helper calls `listSessions('p1')` once and `onSessions('p1', …)` before any subsequent `board-changed`

#### Scenario: Service move appears through the usual reload

- **WHEN** the service moves a running card to `review` and emits `kanban-flow.board-changed`
- **THEN** the guest reloads the document, shows the card in Review, and tears down the project subscription when no running card remains on that project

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

Slice 16 MUST NOT own or re-implement the `kanban-flow.board-changed` document reload path (owned by prior slices). After that existing reload succeeds, the guest MUST only resync session subscriptions and (on panel) recompute the badge. Filter/`searchDraft` preservation on that reload MUST follow `board-filters` (foreign board-changed requirement). Open overlays `detail`, `move`, `review`, `complete`, and `block` MUST follow existing `paint()` eligibility (kept when the card exists and column guards hold; dropped otherwise). A foreign `board-changed` reload MUST keep `section.card-detail` mounted for the open `cardId` when the card still exists. Reload MUST NOT restore a triage busy lock and MUST NOT require Specify/Decompose to stay disabled for a guest generate. If the reloaded card is still in `triage` with `triageAgentPending` or `assigneeSessionId`, that card’s triage buttons MAY stay disabled; the rest of the surface MUST stay interactive.

#### Scenario: Service reload keeps eligible detail open

- **WHEN** detail is open on card `a` and a foreign apply updates another card on the same board
- **THEN** after reload `section.card-detail` for `a` remains open

#### Scenario: Service reload drops ineligible move prompt

- **WHEN** `section.card-move` is open for a `ready` card and a foreign apply moves that card out of `ready`
- **THEN** after reload the move prompt is dropped

#### Scenario: Post-reload hooks do not add a second fetch owner

- **WHEN** `board-changed` fires on an open surface
- **THEN** selected-board document load still uses the pre-existing reload path once, and session/badge work runs only after that load succeeds

#### Scenario: Triage busy holds detail across reload

- **WHEN** detail is open on triage card `t` after «Specify» was accepted and a foreign apply updates another card
- **THEN** after reload `section.card-detail` for `t` remains open if `t` still exists, triage buttons are not locked by guest generate busy, and Escape still closes detail

### Requirement: Dispatcher does not re-own live reload

Dispatcher mutations MUST emit `kanban-flow.board-changed` through the existing single write helper path (one emit per write-helper call; a guest apply plus a later mutating pass MAY emit twice). This change MUST NOT introduce a second document-reload owner; panel/page continue to reload per living live-board rules. While `scheduleBusy` or `dispatcherSettingsBusy` is set, live reload MUST preserve those in-flight UI states. Running cards started by the dispatcher MUST use the existing live session status projection. Triage sessions started by `/v1/triage/run` MUST appear through the same document reload and MUST NOT introduce a generate-busy overlay.

#### Scenario: Claim emit reloads open surfaces

- **WHEN** a dispatcher claim mutates a board while a surface is open
- **THEN** a `board-changed` emit occurs for that write and the open surface reloads through the living listener

### Requirement: Own-apply cursor after deleteCard uses returned events

After each successful own apply including `deleteCard`, the guest surface MUST set `cursor[boardSlug]` to `max(seq)` over the apply response `events` array, or `0` when the array is empty, then MUST recompute the panel unread badge using living live-board rules. For `deleteCard` the cursor MUST be derived from the full replaced journal in the response, not from the pre-delete event array or a stale local max.

#### Scenario: Cursor follows pruned journal max seq

- **WHEN** own `deleteCard` returns events with max `seq` of `12` after renumber
- **THEN** unread cursor for that slug is `12` and the panel badge is recomputed

#### Scenario: Empty journal after delete yields zero cursor

- **WHEN** own `deleteCard` returns an empty `events` array
- **THEN** unread cursor for that slug is `0` and the panel badge is recomputed

---

### Requirement: deleteCard response seq contiguous after renumber

Guest live merge after `deleteCard` MUST treat response `events` as authoritative. Each event `seq` MUST satisfy contiguous `1..n` after domain `renumberEventSeqs` on the replaced journal.

#### Scenario: Returned events have no seq gaps

- **WHEN** `deleteCard` succeeds with `m` events in the response
- **THEN** every `seq` from `1` through `m` appears exactly once

### Requirement: Attachment events use existing board-changed reload

Attachment mutations (`POST /v1/attachments`, `removeCardAttachment`, `setMaxAttachmentBytes`) MUST rely on the living `kanban-flow.board-changed` guest reload path. They MUST NOT introduce a separate live poll. Attachment events MUST NOT increment the panel unread badge and MUST NOT alter session snapshots or live-status labeling for `running` cards.

#### Scenario: Attachment add reloads open board

- **WHEN** a foreign client attaches a file and the service emits `board-changed`
- **THEN** an open guest surface reloads the document through the living path and shows the new attachment metadata

#### Scenario: Attachment events do not set unread badge

- **WHEN** only `card.attachment_added` or `card.attachment_removed` events arrive while the panel is closed
- **THEN** the panel unread badge is unchanged by those events alone

#### Scenario: Mixed journal still counts terminal moves

- **WHEN** the closed panel’s unread journal includes both `card.attachment_added` and a living terminal `card.moved` into `done` or `blocked`
- **THEN** the unread badge still counts the terminal move and ignores the attachment event for badge purposes

### Requirement: Replay create does not emit board-changed

A keyed create **replay** MUST NOT emit `kanban-flow.board-changed`, MUST NOT call `setBadge`, and MUST NOT write `kanban-flow.unread-cursors`. A first (mutating) create MUST continue to emit once after successful persist so open surfaces reload via the living live-board path.

#### Scenario: First create still reloads open surfaces

- **WHEN** an unkeyed or first keyed create succeeds
- **THEN** `kanban-flow.board-changed` is emitted once and an open guest surface reloads through the living subscription

#### Scenario: Replay create leaves open surfaces idle

- **WHEN** a keyed create replays without writing
- **THEN** no `kanban-flow.board-changed` is emitted, `setBadge` is not called for that apply, and `kanban-flow.unread-cursors` is not written for that apply

### Requirement: Tenant filter and update emit rules unchanged

`setBoardFilters` that only patches `tenant` MUST still append no journal events and MUST still persist through the service document. `createCard` and `updateCard` that change tenant MUST emit living `card.created` / `card.updated` (with `tenant` in `changedFields` when it changes). Foreign `board-changed` reload MUST keep in-flight search draft rules and MUST sync the tenant select from the reloaded document without bumping `filterGeneration` solely for that reload.

#### Scenario: Tenant-only filter apply appends no events

- **WHEN** `onSetBoardFilters({ tenant: '' })` succeeds
- **THEN** the service document stores the filter and the event journal length is unchanged

#### Scenario: board-changed reload syncs tenant select without bumping filterGeneration

- **WHEN** Search has an in-flight `searchDraft` and a foreign apply sets `filters.tenant` to `''` then emits `board-changed`
- **THEN** after reload `filterGeneration` is unchanged by the reload alone, the tenant select value is `NO_TENANT_FILTER_OPTION_ID`, and the search draft remains until its request settles

### Requirement: Pin edits do not retarget live sessions

Saving runtime pin fields MUST append at most `card.updated` (when fields change) and MUST NOT call host session APIs or change `assigneeSessionId` / column because of the pin edit alone. Live session projection for `running` cards MUST remain governed by living live-board rules.

#### Scenario: Pin update on running card

- **WHEN** a `running` card with `assigneeSessionId: 'ses-1'` receives a pin-only `updateCard`
- **THEN** `assigneeSessionId` stays `ses-1`, column stays `running`, and no session start/open/stop is invoked

### Requirement: Idle activity triggers goal judge path without auto columns

Live session projections MUST continue to paint `activity`/`outcome` without the guest moving columns on session end. For goal cards, an idle transition (and mount catch-up) MUST trigger the guest goal judge path defined in `goal-loop` when reply is non-empty and unread. Match status MUST suppress further judge. Heartbeat MUST NOT trigger judge. Goal cards MUST NOT be moved by the service terminal-turn handler (`session-turn-review`).

#### Scenario: Session completed outcome does not auto-done a goal card

- **WHEN** a goal card’s session reports `outcome: 'completed'`
- **THEN** the guest applies no command, the service terminal-turn handler ignores the goal card, and the card column is unchanged until an explicit board command runs

### Requirement: Swarm chrome and CSS on live surfaces

Both live panel and page surfaces MUST render the swarm template control in board chrome without changing `BOARD_COLUMNS`. The form MUST open in `dialog.board-chrome-dialog` (not an always-visible inline block). Styles for `.swarm-template*`, `.swarm-template-error`, and `.board-chrome-dialog*` MUST live in `panel/style.css` and apply on both surfaces.

#### Scenario: Columns unchanged after swarm UI

- **WHEN** the swarm control is present on a loaded board
- **THEN** the eight status columns remain the living `BOARD_COLUMNS` set

### Requirement: PR contract detail chrome on both surfaces

Both panel and page MUST render the PR completion contract detail control and bound-URL display for the open card. CSS for `.pr-completion-contract*` MUST live in `panel/style.css`. Live reload from `board-changed` MUST refresh contract and bind fields after a rejection journal write.

#### Scenario: Rejection event appears after live reload

- **WHEN** a PR rejection apply emits `board-changed` while the card detail is open
- **THEN** the card events section includes the new rejection without a full page remount requirement beyond existing live-board reload behavior

### Requirement: Hotspot file action opens detail after apply

When `onEnsureHotspotFileCard` succeeds through the service apply path, the acting surface MUST navigate detail to the returned `cardId` via the same `openDetail` helper used for card press navigation, without an extra `saveBoard(` write.

#### Scenario: Emit plus open detail

- **WHEN** apply mutates the board and returns `cardId: 'new1'`
- **THEN** the renderer opens detail for `new1` and refreshes from the apply outcome per living `applyAndSave` rules

### Requirement: Settings and gate-dialog chrome on live surfaces

Both panel and page MUST include CSS for `.board-settings-dialog`, gate prompt dialogs, detail section groups, and primary/secondary action classes in `panel/style.css` alongside existing `.board-chrome-dialog*` and `.swarm-template*` rules. Open overlays `detail`, `move`, `review`, `complete`, and `block` MUST continue to follow living paint eligibility; only mount parent for review/complete/block prompts changes to chrome dialogs per `surface-form-chrome`.

#### Scenario: Styles ship on both surfaces

- **WHEN** panel and page load
- **THEN** both surfaces share `panel/style.css` rules for board-settings dialog and gate dialogs

### Requirement: Open detail insets header bulk and columns

When `section.card-detail` is open in the layout that already insets `.board-columns` by `var(--board-detail-width)`, `header.board-header` and `.board-bulk-bar` MUST receive that same inset. The detail drawer MUST NOT cover the header, the bulk bar, or the columns in that layout. The inset MUST use the existing `--board-detail-width` token and MUST NOT introduce a new width.

#### Scenario: Header and bulk shift with the columns

- **WHEN** card detail is open on the page layout that insets columns
- **THEN** the header and the bulk bar use the same inline-end inset as `.board-columns`

---

### Requirement: Panel uses compressed operate chrome

When `surface` is `panel`, the always-visible chrome MUST emphasize Running, Blocked, and Review with counts and a jump to those columns. Create, Rename, Archive, Restore, and Board settings MUST stay behind one labeled Board actions control and MUST NOT sit on the always-visible panel row. When `surface` is `page`, the full column board MUST remain and Create, Rename, Archive, and Restore MUST sit behind one labeled Board actions control while the board picker stays visible. Both surfaces MUST use the same selected board document.

#### Scenario: Panel emphasizes operate columns

- **WHEN** the panel paints a board that has cards in Running, Blocked, and Review
- **THEN** the panel chrome shows counts for those three columns and a way to jump to them

#### Scenario: Panel lifecycle sits behind one control

- **WHEN** the panel header is painted
- **THEN** Create, Rename, Archive, and Restore are not on the always-visible row and one labeled control reaches Board settings and those lifecycle actions

#### Scenario: Page keeps full lifecycle

- **WHEN** the page paints the same board
- **THEN** Create board, Rename board, and Archive board are reached from one Board actions control and are not each an always-visible sibling of the board picker

### Requirement: Switcher text stays at least eleven pixels

Visible text on `nav.board-switcher` buttons MUST compute to a font size of at least 11px. An SDK size token MUST NOT be the only sizing when it computes below 11px.

#### Scenario: Column jump labels meet the floor

- **WHEN** the column switcher is painted
- **THEN** each switcher button's functional text is at least 11px

---

### Requirement: Accent color has no hex fallback

`panel/style.css` MUST NOT contain `#3b82f6`. A use of accent color MUST reference `var(--oc-primary)` or `var(--oc-accent)` with no hex fallback. The stylesheet MUST NOT invent a replacement color.

#### Scenario: Hotspot rule drops the blue fallback

- **WHEN** `panel/style.css` is read
- **THEN** it contains no `#3b82f6` and the hotspot border uses `var(--oc-primary)` or `var(--oc-accent)` without a hex fallback

---

### Requirement: Primary actions keep the coarse touch minimum

Primary board actions MUST use at least the living coarse-pointer `min-height: 2.75rem` already required for bulk and complete primaries. The rule MUST cover Change status, Save, Confirm, and Apply swarm template. The stylesheet MUST NOT introduce a smaller primary target.

#### Scenario: Coarse primary height matches the living minimum

- **WHEN** `panel/style.css` is read under `@media (pointer: coarse)`
- **THEN** primary actions for Change status, Save, Confirm, and Apply swarm template declare `min-height: 2.75rem`

### Requirement: Session projections do not remount open detail

When live session projections update for running cards, the guest MUST update column-tile session facts and, when detail is open for that card, the contents of `section.card-session` without tearing down or remounting `section.card-detail` or sibling draft controls (comment, schedule, name). Session projection handlers MUST NOT call a full board `paint()` solely to refresh session status.

#### Scenario: Comment draft survives a session tick

- **WHEN** detail is open on a running card with a non-empty comment draft and a live session projection updates
- **THEN** the comment draft text and caret remain and `section.card-detail` is not remounted

#### Scenario: Session strip text updates in place

- **WHEN** detail is open on a running card and activity changes via `onSessions`
- **THEN** `section.card-session` shows the new activity without closing detail

---

### Requirement: Board surface shows loading before first paint

Before the first successful board document paint into `#root`, the guest MUST show an explicit loading state in the root (text or status with accessible name). `#root` MUST NOT remain empty with no status while the first load is in flight.

#### Scenario: First load shows loading

- **WHEN** the surface is waiting for the first settled board load
- **THEN** `#root` contains a loading status the user can perceive

---

### Requirement: Drop-target empty uses primary accent color

When a column is a drop target, `.board-column-empty` MUST use `color: var(--oc-primary)` (or another readable `--oc-*` accent meant for text on the column surface). It MUST NOT use `var(--oc-primary-text)` on a non-solid primary fill.

#### Scenario: Drop target empty color

- **WHEN** `panel/style.css` styles `.board-column.is-drop-target .board-column-empty`
- **THEN** the color is `var(--oc-primary)` and not `var(--oc-primary-text)`

---
