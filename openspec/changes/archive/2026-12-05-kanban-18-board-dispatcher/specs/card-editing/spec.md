## ADDED Requirements

### Requirement: Card schedule field and settings busy holdsDrafts

Card detail on panel and page MUST expose a clearable schedule control that applies `setCardSchedule` (MUST NOT extend `updateCard`). `DetailState` MUST include `scheduleBusy` in `holdsDrafts` while schedule apply is in flight (settings busy lives on the filters strip, not detail). `updateCard` that changes priority on a `ready` card MUST enqueue a claim+stale wake.

#### Scenario: Schedule save uses setCardSchedule

- **WHEN** the user sets a future ISO schedule on a card and saves
- **THEN** the guest applies `setCardSchedule` with that ISO and required `boardSlug`
