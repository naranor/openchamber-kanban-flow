## ADDED Requirements

### Requirement: Selection checkbox stops propagation

Card selection checkbox activation on `click` and `keydown` MUST `stopPropagation` so card detail does not open. Card `role="button"` keyboard activation MUST ignore events whose target is the selection checkbox.

#### Scenario: Checkbox toggle without detail

- **WHEN** the user activates the selection checkbox on a painted card
- **THEN** selection toggles and the detail panel does not open

---

### Requirement: Detail closes when deleted card removed

After each successful bulk or single apply that removes a card from `board.tasks`, the surface MUST re-render the board so open detail for a missing card closes.

#### Scenario: Detail closes after deleteCard

- **WHEN** card detail is open for id `x` and `deleteCard` for `x` succeeds
- **THEN** detail is not shown for the removed card after render

---

### Requirement: Interactive control inventory includes selection checkbox

View-mode interactive control inventory for card tiles MUST count each painted card's selection checkbox as a distinct control alongside living detail/drag controls. Checkbox activation MUST NOT count as opening detail.

#### Scenario: Painted card exposes selection checkbox control

- **WHEN** a board with one visible card is painted in view mode
- **THEN** that card node includes a selection checkbox control that does not open detail when activated