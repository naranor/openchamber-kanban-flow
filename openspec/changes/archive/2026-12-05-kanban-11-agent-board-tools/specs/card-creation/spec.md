## MODIFIED Requirements

### Requirement: Create command

`createBoardReady(renderer, deps)` MUST accept `deps` sufficient for session-start clocks when still required by `onStartCardSession` Phase 3 wiring; `panel.ts` and `page.ts` MUST NOT inject board-mutation `id` or `nowIso` into `POST /v1/apply` create payloads (the service injects create `id` and `nowIso` via deps before `applyBoardCommand`). The function it returns MUST store its `host` argument on each call, MUST load board and events through the service document contract (`GET /v1/document` after migrate per `board-service`), and on success MUST call `renderer.setEvents(events)` and `renderer.renderBoard(state, handlers)` where `handlers.onCreateCard(columnId, title)` returns a promise of `BoardState`. `onCreateCard` MUST use the host stored by the latest call. It MUST run, in order behind the shared `applyAndSave` queue: build wire `{ type: 'createCard', input: { title, columnId } }` (no `id`, no `nowIso`); `POST /v1/apply`; update renderer from the service response. All board commands MUST share one `applyAndSave` function for service apply, bumping the load token, and updating renderer events, and `src/ui/boardReady.ts` MUST contain exactly **zero** `saveBoard(` call sites. A command MUST issue at most one apply per invocation and MUST NOT call apply when an earlier step threw. Every throw MUST reject with that same error and MUST NOT change the load token or update `renderer.setEvents`. After apply succeeds, when `host === latestHost` it MUST increase the load token by one and call `renderer.setEvents` with the returned events when present; in every case it MUST resolve `outcome.board`. A load that started before that increase and settles after it MUST NOT paint. A load that starts after it MUST paint normally. A load that settled before it is not affected.

#### Scenario: Surfaces inject the id and the clock

- **WHEN** the sources of `src/panel.ts`, `src/page.ts`, and `src/ui/boardReady.ts` are read
- **THEN** create apply wire payloads omit `id` and `nowIso`, the service apply path injects them, and `src/ui/boardReady.ts` contains neither guest-side `randomUUID` nor `toISOString` for board mutations

#### Scenario: Save is one write of the stored board plus the card

- **WHEN** the service document holds board `B` and `onCreateCard('todo', 'Write spec')` runs while the service injects `id-1` and `2026-12-04T00:00:00.000Z`
- **THEN** `POST /v1/apply` runs once, the service document gains appended `{ kind: 'card.created', cardId: 'id-1', columnId: 'todo', timestamp: '2026-12-04T00:00:00.000Z' }` and board state with one card `{ id: 'id-1', title: 'Write spec', description: '', columnId: 'todo', createdAtIso: '2026-12-04T00:00:00.000Z', updatedAtIso: '2026-12-04T00:00:00.000Z' }` first in `tasks`, updates `renderer.setEvents`, and resolves that board

#### Scenario: Latest host is used

- **WHEN** the ready function is called with host `h1` and then with host `h2`, and the handlers painted by the first call are invoked
- **THEN** service requests use `h2` as the active guest host

#### Scenario: Read failure

- **WHEN** service document load rejects with an error `e`
- **THEN** `onCreateCard` rejects with `e`, no apply mutation occurs, and the load token is unchanged

#### Scenario: Domain failure

- **WHEN** the title is blank
- **THEN** `onCreateCard` rejects with `Card title is required`, no apply mutation occurs, and the load token is unchanged

#### Scenario: Write failure

- **WHEN** `POST /v1/apply` rejects with an error `e`
- **THEN** `onCreateCard` rejects with `e` and the load token is unchanged

#### Scenario: Oversize failure

- **WHEN** the service rejects apply because the document cannot be written
- **THEN** `onCreateCard` rejects with the service error message and no document mutation occurs

#### Scenario: Event log oversize

- **WHEN** `POST /v1/apply` rejects with a write failure while appending `card.created`
- **THEN** `onCreateCard` rejects with that service error, the document is unchanged, and the load token is unchanged

#### Scenario: Earlier load does not overwrite a created card

- **WHEN** a load starts, then `onCreateCard` succeeds, then the earlier load settles with the board without the card
- **THEN** the painted board still contains the created card

#### Scenario: Later load paints

- **WHEN** `onCreateCard` succeeds and then a new load starts and settles with a board that has another card
- **THEN** that board is painted

#### Scenario: Only the command writes

- **WHEN** the sources of `src/panel.ts`, `src/page.ts`, `src/ui/surfaceRenderer.ts`, `src/ui/cardEvents.ts`, and `src/ui/formatTime.ts` are read
- **THEN** none contains `saveBoard`, `.get(`, `.set(`, or `.delete(`, and `src/ui/boardReady.ts` contains exactly zero `saveBoard(` call sites that all commands reach through service apply

---

### Requirement: Two surfaces may write

Until explicit multi-board support, the panel and the page MUST both be able to run the create command and the edit command through the **same keep-running service writer** (`POST /v1/apply` serialized in the service mutex per `board-service`). Each guest command MUST still queue on the per-surface `tail`, but persistence ordering is defined by the service single-writer mutex, not guest `storage.set` last-writer-wins. The slice MUST NOT merge boards in the guest and MUST refresh an open surface when `kanban-flow.board-changed` fires or after its own apply resolves.

#### Scenario: Sequential creates on two surfaces

- **WHEN** the panel creates a card and finishes, and then the page creates a card
- **THEN** the service document contains both cards

#### Scenario: Other surface is not refreshed

- **WHEN** the panel creates a card while the page has a painted board and the page has not yet received `kanban-flow.board-changed` or its own command result
- **THEN** the page keeps its prior painted board until reload or apply on that surface

#### Scenario: Overlapping creates

- **WHEN** both surfaces issue creates while the service mutex serializes applies
- **THEN** the service document contains both cards in apply order without guest storage writes

#### Scenario: Edit after a create on the other surface

- **WHEN** the panel creates card `x` and finishes, and then the page edits card `a` after reload or service event
- **THEN** the service document contains both `x` and the edited `a`

---

### Requirement: Create form

Each visible column header MUST contain one `+` button after the heading text. The renderer MUST keep at most one form. The form MUST be one `div.board-card-form` placed between the header and the `div.board-cards` of its column, containing one `mountTextField` with label `Title` and the buttons `Create` and `Cancel`. The form state MUST hold a `formId` from a renderer counter, the column id, the draft, an error, and a busy flag. Every newly opened form, including one that replaces another, MUST take a new `formId`. `+` while busy MUST do nothing (including when a busy form's column is hidden by turning `Show archived` off, showing no extra UI note). `+` on the column of the open form MUST do nothing. `+` on any other column, when not busy, MUST replace the form with an empty form on that column. The draft MUST be stored on the field `onChange` and that handler MUST NOT repaint. `Create` while busy MUST do nothing. Otherwise `Create` MUST set busy and clear the error, repaint with the `Create` button `loading` and `Cancel` and the field disabled, and call `handlers.onCreateCard(columnId, draft)`. When it resolves and the open form still has the same `formId`, the renderer MUST set the form state to none and call `renderBoard(next, handlers)`. When it rejects and the open form still has the same `formId`, the renderer MUST clear busy, set the error to `error.message` (`String(reason)` for a non-`Error`), and repaint with the same draft, the form still open on the same column, and the field `error` set to that text. If the rejection arrives while `this.form.columnId` is not in `visibleColumns(state)`, the form MUST be dropped without showing the error (accepted loss when the user hides the form's column before rejection). When the form has no longer the same `formId`, the result MUST be ignored: the renderer MUST NOT paint and MUST NOT delete or rewrite the saved card, and the painted state stays as the other paint left it. `Cancel` MUST close the form, drop the draft, and call no handler and no guest board/events storage method.

Every `renderBoard` call, from a load or from the result of a command, other than the one that the form's own success path makes, MUST keep an open form with its draft, error, and busy flag—EXCEPT that when `!this.form.busy` and `this.form.columnId` is no longer in `visibleColumns(state)` (such as `archived` after turning `Show archived` off), `paint()` MUST cleanly drop `this.form = null`. Creating a card MUST NOT clear active board filters; if the newly created card passes `matchesBoardFilters`, it MUST appear in the column in `visibleCardsInColumn` order (`cardsInColumn` order), so a card without a priority comes after every card with a priority and after older cards without one; if it does not match active filters, it MUST be persisted in the service document via `onCreateCard`, omitted from the visible column cards and counts, and close the create form cleanly.

#### Scenario: Empty board has eight plus buttons

- **WHEN** an empty unfiltered board is painted
- **THEN** exactly seven `+` buttons exist inside `.board-column-header` (one per visible column `triage`..`done`), `nav.board-switcher` holds seven buttons, `section.board-filters` holds the three filter buttons, no form, and no `div.board-card` exists
- **WHEN** `filters: { showArchived: true }` is set on the empty board
- **THEN** eight `+` buttons exist inside `.board-column-header` and eight buttons exist in `nav.board-switcher` (one per column including `archived`)

#### Scenario: Create a card

- **WHEN** the user presses `+` in `todo`, types `Write spec`, and presses `Create`
- **THEN** the form is gone, `To Do 1` is the heading, and the first `div.board-card` in `todo` has the text `Write spec`
- **WHEN** `filters` is `{ assigneeProjectId: 'p1' }` and `Create` succeeds in `todo` with title `'Write spec'`
- **THEN** the form closes, `To Do 0` remains the heading, `POST /v1/apply` persists `'Write spec'` in the service document and preserves `{ assigneeProjectId: 'p1' }` on the board, and the card is omitted from visible columns

#### Scenario: Blank title keeps the form

- **WHEN** the title is `"   "` and `Create` is pressed
- **THEN** the form stays open on the same column, the draft is `   `, the shown error is `Card title is required`, no successful `POST /v1/apply` occurred, and `Create` is not `loading`

#### Scenario: Host error keeps the draft

- **WHEN** `POST /v1/apply` rejects with `Error("quota")`
- **THEN** the form stays open with the draft and the shown error `quota`

#### Scenario: Non-Error rejection text

- **WHEN** `onCreateCard` rejects with the string `boom`
- **THEN** the form stays open and the shown error is `boom`

#### Scenario: Reopened form takes a new id

- **WHEN** a form is open and busy, the user cannot press `+`, a load error clears it, a new load paints, the user opens a form again, and the old `onCreateCard` then rejects
- **THEN** the new form shows no error from the old result

#### Scenario: Form position

- **WHEN** a form is open on `todo` with cards present
- **THEN** in the `todo` section the order of children is `div.board-column-header`, `div.board-card-form`, `div.board-cards`

#### Scenario: Cancel writes nothing

- **WHEN** the user types in the field and presses `Cancel`
- **THEN** the form is gone, the board is unchanged, and guest `storage.get` / `storage.set` are not called for `kanban-flow.board` or `kanban-flow.events` by the press

#### Scenario: One form at a time

- **WHEN** a form is open on `todo` with draft `x` and the user presses `+` on `ready`
- **THEN** only one `div.board-card-form` exists, it is in `ready`, and its draft is empty
- **WHEN** the user then presses `+` on `ready`
- **THEN** the form and its draft are unchanged

#### Scenario: Busy ignores presses

- **WHEN** `Create` was pressed and `onCreateCard` has not settled
- **THEN** `Create` is `loading`, `Cancel` and the field are disabled, a second `Create` press does not call the handler again, and a `+` press changes nothing

#### Scenario: Repaint by a load keeps the form

- **WHEN** a form is open with draft `abc` on a visible column and a load paints the board
- **THEN** the form is still open on the same column with draft `abc`
- **WHEN** a non-busy form is open on `archived` (`showArchived: true`) and a repaint sets `showArchived` off
- **THEN** the form is cleanly dropped without error
- **WHEN** a busy form is open on `archived`, `Show archived` toggles off before `onCreateCard` settles, and `onCreateCard` then rejects with `'boom'`
- **THEN** the busy form stays silent while pending (`+` on other columns stays ignored) and is cleanly dropped on rejection without showing the error

#### Scenario: Repaint keeps error and busy

- **WHEN** a form shows error `Card title is required`, or is busy, and a load paints the board
- **THEN** the form keeps that error, or keeps `Create` `loading` and `Cancel` disabled

#### Scenario: Result after the form is gone

- **WHEN** `Create` was pressed, a load error cleared the form, and `onCreateCard` then resolves
- **THEN** the result is not painted, the screen shows what the load error left, and the card stays in the service document

#### Scenario: New card is first

- **WHEN** a column holds cards `a` and `b` in that order, none has a priority, all three cards have the same `createdAtIso`, and a card `c` is created there
- **THEN** its `div.board-card` nodes are `c`, `a`, `b` in that order and each has `data-card-id` equal to its id

#### Scenario: New card follows the order rule

- **WHEN** a column holds a card `p` with priority `1` and an older card `o` without a priority, and a card `c` is created there with a later `createdAtIso`
- **THEN** its `div.board-card` nodes are `p`, `o`, `c` in that order