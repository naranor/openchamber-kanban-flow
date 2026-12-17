## ADDED Requirements

### Requirement: deleteCard abandons open run attempt

When `deleteCard` runs on a card with an open run attempt, the domain MUST close that attempt as `abandoned` without `summary` before removing the task. Removal of the task MUST remove embedded `runAttempts` from persisted board state. `deleteCard` MUST NOT call `sessions.stop`.

#### Scenario: Open attempt abandoned without summary on delete

- **WHEN** `deleteCard` runs on a card with an open attempt
- **THEN** the closed attempt has status `abandoned`, omits `summary`, and the task row is absent afterward

---

### Requirement: Bulk complete shared summary refuse

Bulk-done flows MUST refuse a per-card `completeCard` apply when the trimmed summary equals any summary already successfully applied earlier in the same bulk-done batch, using exact message `Cannot complete multiple cards with the same summary`. Earlier successful completions in that batch MUST NOT roll back. Distinct per-card summaries in sequential prompts remain allowed.

#### Scenario: Second identical summary refused

- **WHEN** bulk-done already completed card `a` with summary `Fix` and the user enters `Fix` for card `b`
- **THEN** `b` is refused with `Cannot complete multiple cards with the same summary` and `a` remains done

---

### Requirement: Bulk shared-summary defer note superseded by kanban-19

Any prior deferred note that bulk completion might share one summary across multiple cards MUST be updated to state that change `kanban-19` enforces per-card distinct summaries in bulk-done via `Cannot complete multiple cards with the same summary`.

#### Scenario: Spec defers to kanban-19 bulk rule

- **WHEN** run-history documentation describes multi-card complete in bulk UI
- **THEN** it cites the kanban-19 refuse string and sequential distinct prompts