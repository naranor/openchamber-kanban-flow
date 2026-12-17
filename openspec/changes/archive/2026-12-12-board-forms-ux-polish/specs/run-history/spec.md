## ADDED Requirements

### Requirement: Complete prompt mounts in chrome dialog

Human Done path MUST open `div.card-complete-prompt` inside `dialog.board-chrome-dialog` per `surface-form-chrome`. Field set (Summary, Changed files, How verified, Remaining risk), Confirm/Cancel, handoff blank omission, and `onCompleteCard` apply MUST remain as in living run-history requirements. The prompt MUST NOT mount inside `section.card-detail`.

#### Scenario: Complete dialog hosts four fields

- **WHEN** the complete prompt opens
- **THEN** Summary, Changed files, How verified, and Remaining risk fields exist inside an open chrome dialog and Confirm is primary

## MODIFIED Requirements

### Requirement: Run history and complete prompt styles

`panel/style.css` MUST define minimal layout rules for run and complete UI (zero `px` tokens, zero `--*:` property definitions, and zero pre-selector comments in these rule blocks): `.card-runs` and `.card-complete-prompt` each with `display: flex`, `flex-direction: column`, `gap: var(--board-gap)`, `min-width: 0`, and `overflow-wrap: anywhere`; `.card-run-item` with `min-width: 0` and `overflow-wrap: anywhere`; `.card-complete-prompt-summary` and the three handoff field classes (`.card-complete-prompt-changed-files`, `.card-complete-prompt-how-verified`, `.card-complete-prompt-remaining-risk`) with `min-width: 0`; `.card-complete-prompt-error` with `color: var(--oc-error-text)`, `min-width: 0`, and `overflow-wrap: anywhere`. Dialog chrome wrapping the complete prompt MUST reuse `.board-chrome-dialog` rules. `@media (pointer: coarse)` MUST include `min-height: 2.75rem` for primary actions inside `.card-complete-prompt` using existing `.oc-sdk-btn` selectors in the same coarse block as other board controls.

#### Scenario: Run and complete prompt styles stay minimal

- **WHEN** `panel/style.css` is inspected
- **THEN** `.card-runs`, `.card-run-item`, `.card-complete-prompt`, handoff field classes, and `.card-complete-prompt-error` declare the required properties with no `px`, no `--*:`, and no pre-selector comments in those blocks
