## MODIFIED Requirements

### Requirement: Board filter async lifecycle and error isolation

Filter commands in `SurfaceRenderer` MUST track `filterGeneration` (incremented on `clear()` and `renderError()`, which also reset `searchDraft = undefined`, `searchSeq = 0`, `assigneeBusy = null`, `toggleBusy = false`, and `filterErrors = {}`). Typing in `Search` MUST guard `this.handlers !== undefined`, capture `generation`, set `searchDraft = value`, clear `filterErrors.search`, and sync `filterView` in place immediately so the input stays responsive. Typing MUST NOT call `handlers.onSetBoardFilters` on every keystroke. Persist of search MUST occur on blur of the search field and when the clear control sets search to `''` (Escape clear / clear button), using the living `onSetBoardFilters({ search: value })` path with `searchSeq` sequencing as today. No debounce timer duration is introduced in this change.

On `Search` resolve: if `generation === this.filterGeneration && seq === this.searchSeq`, `SurfaceRenderer` MUST clear `searchDraft` and `filterErrors.search`; in every resolve case (including after `clear()`/`renderError()`), it MUST call `this.renderBoard(next, handlers)`. Every `renderBoard` call MUST keep `searchDraft !== undefined` in the `Search` input until its search request resolves for the current `searchSeq`, or `clear()`/`renderError()` runs. While `searchDraft !== undefined`, the `Search` input displays `searchDraft` while columns display the last saved `state.filters?.search`. On `Search` reject: if `generation === this.filterGeneration && seq === this.searchSeq`, set `filterErrors.search` and keep `searchDraft`; older rejections MUST be ignored.

Selecting/clearing assignee and toggling `Show archived` keep the living immediate persist behavior. Resolving one filter owner MUST NOT clear errors owned by another filter owner.

#### Scenario: Search typing preserves input identity and handles out-of-order settle

- **WHEN** a user focuses `Search`, types `'a'` and `'ab'` before either settles (renderer-level test with controllable `onSetBoardFilters` promises; the production queue settles in call order), and `'ab'` (`seq = 2`) rejects with `'err'` before `'a'` (`seq = 1`) resolves (and in another run `'a'` resolves before `'ab'` resolves)
- **THEN** the `<input>` element reference, focus, and caret remain identical across every sync and repaint, `'a'` resolving after `'ab'` rejects preserves `searchDraft` `'ab'` and error `'err'` while columns show `'a'`, and `'ab'` resolving clears `searchDraft` and renders matching cards across title and raw Markdown description

#### Scenario: Unrelated repaints preserve searchDraft while clear drops it

- **WHEN** `Search` has `searchDraft: 'pending'` (in flight or errored) and an unrelated `renderBoard` load or `onCreateCard` resolves, and later `clear()` or `renderError()` runs
- **THEN** the unrelated repaint keeps `'pending'` in the `Search` input while columns reflect the saved board, and `clear()`/`renderError()` resets `searchDraft` and drops any late rejection

#### Scenario: Per-owner error isolation, blank project id rejection, and stale generation guard

- **WHEN** `Search` fails with `'search boom'`, selecting a blank-id host project `'  '` in `Filter by project` rejects with `'Project id is required'`, toggling `Show archived` succeeds, and `clear()` / `renderError()` runs before an in-flight filter settles
- **THEN** each owner (`search`, `assignee`, `toggle`) clears only its own error on new attempt or success while `div.board-filters-error` joins active errors with `'\n'`, `'Project id is required'` leaves the assignee filter untouched, a stale rejection after `clear()`/`renderError()` is ignored, and a stale resolve after `renderError()` paints the saved board over the error screen

#### Scenario: Keystrokes update draft without persisting

- **WHEN** the user types `ab` into Search without blurring
- **THEN** `searchDraft` is `ab`, columns still reflect the last saved search, and `onSetBoardFilters` has not been called for those keystrokes

#### Scenario: Blur persists search

- **WHEN** the user types `alpha` and the search input blurs
- **THEN** `onSetBoardFilters({ search: 'alpha' })` runs once for that commit

#### Scenario: Clear still persists empty search

- **WHEN** Search is cleared via Escape or the clear control
- **THEN** `onSetBoardFilters({ search: '' })` runs and visible cards restore per living reset rules