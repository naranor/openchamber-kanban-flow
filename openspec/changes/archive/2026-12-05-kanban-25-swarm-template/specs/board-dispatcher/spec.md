## ADDED Requirements

### Requirement: Swarm template wakes claim and stale

`wakeModeAfterApply('applySwarmTemplate', before, after)` MUST return `claim+stale` when any newly created task (id absent from `before`) has `columnId === 'ready'`. Otherwise it MUST return `undefined` for that type when no such ready card was created.

#### Scenario: Successful swarm wakes dispatcher

- **WHEN** `applySwarmTemplate` creates workers in `ready`
- **THEN** `wakeModeAfterApply` returns `claim+stale`

#### Scenario: Wake enumeration lists applySwarmTemplate

- **WHEN** dispatcher wake enumeration docs / matrix are inspected
- **THEN** they list `applySwarmTemplate` with the newly-created-ready predicate above

#### Scenario: No new ready cards yields no swarm wake

- **WHEN** `wakeModeAfterApply('applySwarmTemplate', before, after)` is evaluated and `after` has no newly created `ready` tasks relative to `before`
- **THEN** the result is `undefined`
