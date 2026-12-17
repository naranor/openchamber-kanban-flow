## ADDED Requirements

### Requirement: Bulk apply uses selection intersect visible

At bulk-action start the surface MUST freeze `targets` as the intersection of the in-memory selection set with currently visible card ids (per active board filters and column visibility). Selected ids not in `targets` MUST NOT receive apply in that batch.

#### Scenario: Filtered-out selection excluded from targets

- **WHEN** card `b` is selected but hidden by active filters
- **THEN** `b` is not in frozen `targets` for that bulk action

---

### Requirement: Hidden selected failure message

Each selected card id absent from frozen `targets` because of filters MUST be recorded on the bulk failure list with exact message `Hidden by filters` before any apply on visible targets. Mid-batch filter changes MUST NOT add newly visible selected ids to the frozen `targets` set.

#### Scenario: Hidden id gets exact filter message

- **WHEN** selected id `b` is not visible due to filters at bulk start
- **THEN** the failure list contains `{ cardId: b, message: 'Hidden by filters' }` and no apply runs for `b`