## ADDED Requirements

### Requirement: Open detail insets header bulk and columns

When `section.card-detail` is open in the layout that already insets `.board-columns` by `var(--board-detail-width)`, `header.board-header` and `.board-bulk-bar` MUST receive that same inset. The detail drawer MUST NOT cover the header, the bulk bar, or the columns in that layout. The inset MUST use the existing `--board-detail-width` token and MUST NOT introduce a new width.

#### Scenario: Header and bulk shift with the columns

- **WHEN** card detail is open on the page layout that insets columns
- **THEN** the header and the bulk bar use the same inline-end inset as `.board-columns`

---

### Requirement: Panel uses compressed operate chrome

When `surface` is `panel`, the always-visible chrome MUST emphasize Running, Blocked, and Review with counts and a jump to those columns. Create, Rename, Archive, and Restore MUST stay behind one labeled control together with Board settings. Those lifecycle actions MUST NOT sit on the always-visible panel row. When `surface` is `page`, the full column board and the full header lifecycle row MUST remain. Both surfaces MUST use the same selected board document.

#### Scenario: Panel emphasizes operate columns

- **WHEN** the panel paints a board that has cards in Running, Blocked, and Review
- **THEN** the panel chrome shows counts for those three columns and a way to jump to them

#### Scenario: Panel lifecycle sits behind one control

- **WHEN** the panel header is painted
- **THEN** Create, Rename, Archive, and Restore are not on the always-visible row and one labeled control reaches Board settings and those lifecycle actions

#### Scenario: Page keeps full lifecycle

- **WHEN** the page paints the same board
- **THEN** Create board, Rename board, and Archive board stay on the visible header row when the living header rules show them

---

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
