## ADDED Requirements

### Requirement: Guest chrome paints header then filters

On every successful board paint the guest chrome order under `#root` MUST be `header.board-header`, then `section.board-filters`, then `nav.board-switcher`, then `.board-columns`. Later paints MUST keep that order. This requirement MUST replace the living clause that mounts `section.board-filters` as `#root`'s first child. Filter behavior, search draft rules, and column counts MUST stay unchanged.

#### Scenario: Header precedes filters

- **WHEN** the board paints ready on panel and on page
- **THEN** `header.board-header` precedes `section.board-filters`, which precedes `nav.board-switcher` and `.board-columns`

#### Scenario: Repaint does not swap header and filters

- **WHEN** a second paint runs after the board is already shown
- **THEN** the header still precedes the filters section

---

### Requirement: Filter errors are alerts

When `div.board-filters-error` is mounted it MUST have `role="alert"`. The joined error text MUST stay the living owner-error join. A search failure MUST still keep `searchDraft`.

#### Scenario: Search failure is announced

- **WHEN** search apply rejects with `search boom`
- **THEN** `div.board-filters-error` has `role="alert"` and its text includes `search boom`

---

### Requirement: Search keystrokes do not remount dispatcher settings

A search keystroke that only syncs the search field MUST NOT dispose or remount `section.board-dispatcher-settings` or its field handles. Dispatcher drafts and focus inside the open settings dialog MUST remain. Dispatcher fields MUST update in place when their own drafts or saved values change.

#### Scenario: Typing search keeps dispatcher fields

- **WHEN** Board settings is open with a dispatcher draft and the user types in Search
- **THEN** the dispatcher field elements are the same nodes and the draft text is unchanged
