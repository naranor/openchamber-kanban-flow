## MODIFIED Requirements

### Requirement: All columns stay on one row

`panel/style.css` MUST set `.board-columns` to `display: flex`, `flex-wrap: nowrap`, and `overflow-x: auto`. `panel/index.html` and `panel/page.html` MUST keep their link to that stylesheet. On the panel and on the page, when `.board-columns` has `clientWidth` smaller than its `scrollWidth`, all visible columns (7 by default, 8 when `showArchived` is `true`) MUST stay in one row and the row MUST scroll on the x-axis.

The renderer MUST mount, besides headings, `section.board-filters`, and `nav.board-switcher` (one `<Title> <Count>` button per visible column), only `div.board-card` nodes (each with `role="button"`, `tabindex="0"`, and `draggable="true"`), one `+` button per visible column header, the create form (its field, `Create`, and `Cancel`), the card detail panel (its title, priority, and description views, in view mode `section.card-assignee` with the `@openchamber/sdk/ui` `mountSelect` trigger for `Assignee`, optional `Unassign` button when assigned, and optional missing-project/loading/error status rows, in view mode conditional `section.card-session` per `session-start` with `Start` or `Open session` + session info/notes/errors when `columnId === 'ready' || assigneeSessionId !== undefined || sessionError !== undefined || sessionWarning !== undefined` and omitted otherwise, in view mode `section.card-triage` per `triage-orchestration` with «Уточнить» and «Разложить» when `columnId === 'triage'` and omitted otherwise, in view mode `section.card-dependencies` with Parents list + `Remove` buttons, `Add parent` `mountSelect` trigger, Children list + `Remove` buttons, and optional dependency error, its three edit fields, the buttons `Edit`, `Close`, `Save`, and `Cancel`, in view mode `div.card-detail-move` with the `@openchamber/sdk/ui` `mountSelect` trigger `'Choose column'` listing every other column in `BOARD_COLUMNS`, in view mode `section.card-comments` with its comment feed and either the `Your name` field with `Save name` and optional `Cancel`, or `Change name`, the `Comment` field, and `Send`, and in view mode read-only `section.card-events` with zero interactive controls), and the move prompt `section.card-move` (its text, its error, and the buttons `Move` and `Cancel`). Inside `section.board-filters`, it MUST mount the `Search` field (input + `.oc-sdk-search-clear` button), `Filter by assignee` `mountSelect` trigger (plus conditional `Clear assignee` button when `filters.assigneeProjectId` is set), `Show archived` switch, and `«Авторазложение»` switch reflecting `board.autoDecompose === true` (plus conditional status/error notes). It MUST mount no drag handle (a card is draggable as a whole) and no status menu (no `[role="menu"]` and no native `<select>`; the `Move to` `mountSelect` inside `div.card-detail-move` is the only status control). `@media (pointer: coarse)` MUST keep `2.75rem` touch targets for header `+`, `.board-switcher .oc-sdk-btn`, `.card-detail-move .oc-sdk-trigger`, `.card-dependencies-add .oc-sdk-trigger`, `.card-dependency-item .oc-sdk-btn`, `.card-session-row .oc-sdk-btn`, and `.card-triage-row .oc-sdk-btn`. The manifest (`package.json`) MUST declare `openchamber.contributes.capabilities` as `['sessions', 'prompt', 'model']`, MUST declare `contributes.service` with `{ entry: 'service/main.js', runtime: 'host', keepRunning: true }`, and MUST declare `contributes.opencodePlugin: 'plugin'`. Only `src/host/sessions.ts` MAY reference `startSession`, `openSession`, `listSessions`, and `onSessions`; only `src/host/generate.ts` MAY call `host.generate`; all other files in `src/` MUST NOT call `startSession`, `openSession`, `listSessions`, `onSessions`, or `host.generate`, and NO file in `src/` MAY call `listProjects` or `listWorktrees`.

#### Scenario: Narrow width

- **WHEN** `.board-columns` has `clientWidth` smaller than `scrollWidth` on the panel and on the page
- **THEN** all visible columns (7 by default, 8 when `showArchived` is `true`) remain in one row, `flex-wrap` is `nowrap`, and the row scrolls on the x-axis

#### Scenario: No controls

- **WHEN** the empty unfiltered board is painted
- **THEN** no drag handle, status menu, card-level assignee control (`section.card-assignee`), session control (`section.card-session`), triage control (`section.card-triage`), dependency control (`section.card-dependencies`), event timeline (`section.card-events`), or comment control is mounted, `.board-column-header` holds the 7 `+` buttons, `nav.board-switcher` holds the 7 column jump buttons, and `section.board-filters` contains the 4 filter bar buttons (`.oc-sdk-search-clear`, `Filter by assignee` trigger, `Show archived` switch, and `«Авторазложение»` switch — 18 buttons total)

#### Scenario: Only the allowed controls

- **WHEN** an unfiltered board with cards (unassigned unlinked unstarted `a` in `todo`, `b` in `done`, unset `userLabel`), one open create form, one open detail panel in view mode with popups closed, and one shown move prompt is painted
- **THEN** `section.card-session` is omitted for unstarted `todo` card `a`, the buttons are the 4 `section.board-filters` buttons (`.oc-sdk-search-clear`, `Filter by assignee` trigger, `Show archived` switch, `«Авторазложение»` switch), the 7 `nav.board-switcher` buttons, the 7 `+` buttons, `Create` and `Cancel` inside `div.board-card-form`, the `Assignee` `mountSelect` trigger inside `section.card-assignee`, the `Add parent` `mountSelect` trigger (plus 1 `Remove` button per direct parent and per direct child link, 0 when unlinked) inside `section.card-dependencies`, `Edit` and `Close` inside `div.card-detail-actions`, the `Move to` `mountSelect` trigger (`'Choose column'`) inside `div.card-detail-move`, `Save name` inside `section.card-comments`, and `Move` and `Cancel` inside `section.card-move` (28 buttons total when unlinked, plus `1` per parent/child `Remove` button when linked; `section.card-events` mounts 0 interactive controls), every card node has `role="button"` and `draggable="true"`, and no drag handle, `[role="menu"]`, or native `<select>` is mounted
- **WHEN** the board has `userLabel` set in the same unlinked `todo` state
- **THEN** `section.card-comments` holds `Change name` and `Send` (29 buttons total)
- **WHEN** `todo` card `a` has `assigneeProjectId` set in view mode (unlinked, no session)
- **THEN** `section.card-assignee` additionally holds `Unassign` (29 buttons total with unset `userLabel`, 30 with `userLabel` set)
- **WHEN** `filters.showArchived` is `true`
- **THEN** `Archived` adds its switcher button and its header `+` button (+2 relative to the matching `showArchived`-off total: `30` buttons total with unassigned unlinked `todo` `a` and unset `userLabel`)
- **WHEN** `filters.assigneeProjectId` is set (on an otherwise unassigned unlinked `todo` `a` with unset `userLabel`, `detail`, and `move` open)
- **THEN** `section.board-filters` additionally holds `Clear assignee` (+1 relative to the matching unfiltered total: `29` buttons total), and card `a` is hidden from `.board-columns` while its open `section.card-detail` and `section.card-move` remain mounted
- **WHEN** a `ready` card without session or any card with `assigneeSessionId` opens in view mode
- **THEN** `section.card-session` mounts `Start` (when `ready` without session) or `Open session` (when `assigneeSessionId` is set) (+1 button relative to the matching `todo` card total)
- **WHEN** detail is open on a `triage` card in view mode
- **THEN** `section.card-triage` mounts «Уточнить» and «Разложить» (+2 buttons relative to the matching non-triage detail total)
- **WHEN** the panel is in edit mode
- **THEN** `section.board-filters` remains mounted, the buttons inside `section.card-detail` are `Save` and `Cancel`, and neither `section.card-assignee`, `section.card-session`, `section.card-triage`, `section.card-dependencies`, `div.card-detail-move`, `section.card-comments`, nor `section.card-events` exists

#### Scenario: Style rules stay

- **WHEN** `panel/style.css`, `package.json`, and `src/` are read
- **THEN** `panel/style.css` contains the three `.board-columns` declarations above, defines `--board-column-width` and `--board-gap`, sets `.board-column` to `flex: 0 0 var(--board-column-width)`, `package.json` `openchamber.contributes.capabilities` is `['sessions', 'prompt', 'model']` with `service` and `opencodePlugin` contributes present, no file in `src/` other than `src/host/sessions.ts` matches `startSession`, `openSession`, `listSessions`, or `onSessions`, only `src/host/generate.ts` matches `host.generate`, and no file in `src/` calls `listProjects` or `listWorktrees`

---

## ADDED Requirements

### Requirement: Triage detail section on panel and page

When `section.card-detail` is painted in view mode for a card with `columnId === 'triage'`, `SurfaceRenderer` MUST mount `section.card-triage` after `section.card-session` (when present) and before `div.card-detail-description`, containing buttons labeled «Уточнить» and «Разложить», optional error or notice text, and minimal `.card-triage*` styling. While triage busy is set for that `cardId`, both buttons MUST be disabled. Handlers MUST call `onSpecifyTriageCard(cardId)` and `onDecomposeTriageCard(cardId)` from `boardReady`. For non-triage columns `section.card-triage` MUST NOT exist.

#### Scenario: Triage section mounts only in triage column

- **WHEN** detail opens card `x` in `triage`
- **THEN** `section.card-triage` exists with both buttons

#### Scenario: Todo detail omits triage section

- **WHEN** detail opens card `y` in `todo`
- **THEN** `section.card-triage` is not in the DOM