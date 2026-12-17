## ADDED Requirements

### Requirement: Escape blurs comment field before trapping close

When focus is inside the comment textarea (or comment name field) with a non-empty draft, Escape MUST first blur that field (or clear the trap) so a subsequent Escape can follow living detail-close rules. A non-empty comment draft MUST NOT permanently block Escape from ever leaving the field.

#### Scenario: First Escape leaves the comment field

- **WHEN** focus is in a non-empty comment draft and the user presses Escape
- **THEN** focus leaves the comment field without sending the comment

---

### Requirement: Child progress copy on cards

When a card shows child progress, the visible text MUST include a children qualifier (for example `3/5 children`) or an equivalent accessible name. A bare `3/5` with meaning only in a hover `title` is not sufficient as the only affordance.

#### Scenario: Card shows children qualifier

- **WHEN** a card has two of five children closed
- **THEN** the visible progress text includes `children` or an accessible name that states children progress
