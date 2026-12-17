## ADDED Requirements

### Requirement: Hotspot counts are board-scoped

Hotspot path counts, action eligibility, and `ensureHotspotFileCard` applies MUST use only the board document selected by `boardSlug` on the apply or guest session. Comments on other slugs MUST NOT affect threshold on the active board.

#### Scenario: Other board does not affect threshold

- **WHEN** board `a` has one hotspot for `src/x.ts` and board `b` has one hotspot for `src/x.ts`
- **THEN** neither board shows the action for `src/x.ts` until a second hotspot exists on that same board document