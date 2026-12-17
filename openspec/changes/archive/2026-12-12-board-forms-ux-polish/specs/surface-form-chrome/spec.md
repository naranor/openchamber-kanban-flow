## ADDED Requirements

### Requirement: Shared primary and secondary actions

Every guest chrome dialog, bulk panel, swarm dialog, inline create form, and card-detail primary action row MUST distinguish a primary action (Create, Save, Confirm, Apply swarm template, Save dispatcher settings) from a secondary action (Cancel, Close, Done that only exits select mode). Primary actions MUST use the same visual language as `@openchamber/sdk/ui` primary/`mountButton` accents (`oc-sdk-btn` compatible). Secondary actions MUST use a quieter ghost/secondary treatment. Native `<button>` controls in those surfaces MUST carry classes that share that language. Colors MUST come only from host `--oc-*` tokens.

#### Scenario: Create board Save is primary

- **WHEN** the Create board dialog is open
- **THEN** Save is visually primary and Cancel is secondary

#### Scenario: Complete Confirm is primary

- **WHEN** the complete prompt dialog is open
- **THEN** Confirm is visually primary and Cancel is secondary

---

### Requirement: Board settings chrome dialog

Both surfaces MUST expose a chrome control that opens `dialog.board-chrome-dialog.board-settings-dialog` (for example `button.board-settings-open` labeled `Board settings`). Auto-decompose and `section.board-dispatcher-settings` MUST mount inside that dialog, not inside an always-in-document-flow `details.board-settings` under `section.board-filters`. With the dialog closed, columns MUST sit immediately under the filter toolbar without a tall settings strip. Closing Cancel or the dialog backdrop MUST discard unsaved dispatcher drafts only when the living dispatcher draft rules already discard them; otherwise drafts follow living busy/error rules.

#### Scenario: Settings closed keeps columns high

- **WHEN** the board paints with the settings dialog closed
- **THEN** no `details.board-settings` expands above `.board-columns` and Auto-decompose is not visible until the settings dialog opens

#### Scenario: Settings dialog hosts dispatcher fields

- **WHEN** the user opens Board settings
- **THEN** Auto-decompose and the dispatcher fields including Save dispatcher settings appear inside `dialog.board-settings-dialog`

---

### Requirement: Compact filter toolbar

`div.board-filters-controls` MUST remain a single compact toolbar row (wrapping allowed) hosting Search, project filter, tenant filter, Show archived, and Select cards. It MUST NOT host Auto-decompose or dispatcher fields. CSS MUST keep the toolbar visually secondary to `.board-columns`.

#### Scenario: Toolbar omits dispatcher

- **WHEN** `section.board-filters` is inspected with settings closed
- **THEN** `.board-filters-controls` contains Search, project, tenant, archived, and select-mode controls and does not contain Save dispatcher settings

---

### Requirement: Card detail section groups

In view mode, `section.card-detail` MUST group children into containers with classes `card-detail-primary`, `card-detail-work`, `card-detail-relations`, and `card-detail-discussion` in that order. Primary MUST include title, priority, description, error, Edit/Unblock/Close actions, and Move to. Work MUST include assignee, session, schedule, and triage when applicable. Relations MUST include parents/children dependencies. Discussion MUST include attachments, comments (including name), and events. Agent settings, review summary strip, runs, and block memory sections MAY sit in Work or a disclosure but MUST NOT precede Primary actions. Existing child section class names (`card-assignee`, `card-dependencies`, …) MUST remain on their nodes for tests.

#### Scenario: Primary precedes discussion

- **WHEN** a view-mode detail panel is open
- **THEN** `.card-detail-primary` appears before `.card-detail-discussion` and Comments live under discussion

---

### Requirement: Gate prompts as chrome dialogs

When `completePrompt`, `blockPrompt`, or `reviewPrompt` is open, the corresponding `div.card-complete-prompt`, `div.card-block-prompt`, or `div.card-review-prompt` MUST mount inside a modal `dialog.board-chrome-dialog` (with a stable modifier class such as `card-gate-dialog`) appended under `#root`, and MUST NOT mount as a descendant of `section.card-detail`. Confirm and Cancel semantics, drafts, errors, busy flags, Escape ordering, and apply handlers MUST remain as in living run-history, block-unblock, and review-handoff requirements. Closing the dialog via Cancel MUST clear that prompt state without apply.

#### Scenario: Complete prompt is a dialog

- **WHEN** the user targets Done from Move to
- **THEN** `div.card-complete-prompt` exists inside an open `dialog.board-chrome-dialog` and not inside `section.card-detail`

#### Scenario: Block prompt is a dialog

- **WHEN** the user targets Blocked from Move to
- **THEN** `div.card-block-prompt` exists inside an open `dialog.board-chrome-dialog` and not inside `section.card-detail`

#### Scenario: Review prompt is a dialog

- **WHEN** the user presses Request review on a running card
- **THEN** `div.card-review-prompt` exists inside an open `dialog.board-chrome-dialog` and not inside `section.card-detail`

---

### Requirement: Human-readable agent view copy

View-mode agent/goal lines MUST use human-readable copy. When `goal` is true the UI MUST show a clear phrase such as `Goal card` (not `Goal: true`). Dispatcher claim-hold and attachment-size labels MUST keep units in the label or an adjacent hint without inventing default numeric values. Priority remains an integer text field per living `parsePriority` (no invented whitelist).

#### Scenario: Goal true is not boolean dump

- **WHEN** a card with `goal: true` is open in view mode and agent fields are shown
- **THEN** the UI does not display the exact string `Goal: true`
