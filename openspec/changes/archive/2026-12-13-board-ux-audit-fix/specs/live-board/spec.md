## ADDED Requirements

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

## MODIFIED Requirements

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
