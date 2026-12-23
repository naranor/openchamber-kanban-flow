# resource-locks Specification

## Purpose
TBD - created by archiving change fix-autonomous-execution-loop. Update Purpose after archive.

## Requirements

### Requirement: Explicit acquisition by a descendant

`kanban_acquire_lock` MUST accept `boardSlug`, a non-blank opaque `resource` key and `parentCardId`. The service MUST derive the requesting card from the active worker session and verify the owner is an ancestor on the same active board. No registry, preconfigured card metadata, task name, environment type or unrelated process MUST be used to infer a lock. The agent MUST acquire before performing work that explicitly requires exclusivity.

#### Scenario: The owner has not started

- **WHEN** a running child requests a free key on behalf of its ancestor in To Do
- **THEN** the service records the ancestor as owner before acknowledging acquisition, without starting or moving that ancestor

#### Scenario: Invalid requester

- **WHEN** the caller is a Triage session, is ambiguous, has no active attempt, supplies a blank key or names an unrelated parent
- **THEN** acquisition fails without changing ownership, the graph or the attempt

### Requirement: Shared ownership within a tree and durable contention

Serialize acquisition per key. The owning tree MUST reuse the grant. Other contenders MUST receive a wait result, close their attempt with a resource-wait reason, free their slot and wait in To Do with key and requested owner recorded. UI and diagnostics MUST show key and holder. Independent keys remain available. The service MUST NOT dispatch waiters or poll an LLM for ownership.

#### Scenario: A group spans multiple attempts

- **WHEN** A1 acquires for A, A1 finishes, A2 needs the resource and B1 requests it for B
- **THEN** A2 can use A's lock, B1 waits in To Do and the lock remains A's through session termination and service restart

#### Scenario: Concurrent contenders

- **WHEN** unrelated workers request the same free key concurrently
- **THEN** only one tree receives ownership, the other cannot proceed, and replay of a request cannot close an attempt twice

### Requirement: Release when the owning group is inactive

The owning group is the owner and its descendants on the same board. A card is active while present and outside Done and Archived. If a group close leaves no active member, the service MUST release that group's locks in the same update and reevaluate waiters. Protected work MUST require a confirmed grant. A partial close, elapsed time, or restart MUST NOT release. Conflicts and circular waits MUST be reported without forced release.

#### Scenario: A resource and a producer are both required

- **WHEN** the last active card of group A closes while B1 is still waiting for a producer
- **THEN** A's lock is released, B1 remains in To Do, and completion of the producer triggers another eligibility check

#### Scenario: Owner Done while a descendant is still active

- **WHEN** owner A enters Done and a descendant of A is still outside Done and Archived
- **THEN** A's lock remains held and no waiter is granted that key

#### Scenario: Last active card is archived or deleted

- **WHEN** the last remaining active card of the owning group is archived or deleted
- **THEN** the group's locks are released and affected waiters are reevaluated

#### Scenario: Owner completion is refused

- **WHEN** a completion gate refuses a group card's transition to Done
- **THEN** ownership remains unchanged and no waiter is granted the key on that basis

### Requirement: Wait release uses Ready criteria without triageSpecified

When a resource wait clears and the card is in `todo`, the service MUST move it to `ready` when it has no unfinished direct child and no remaining `resourceWait`. The move MUST NOT require `triageSpecified`. An unfinished direct child MUST keep the card in `todo` after the wait clears. Grandchildren MUST NOT count. Parent status MUST NOT change this placement. A card that remains in `todo` MUST have `resourceWait` omitted.

#### Scenario: Unmarked waiter enters Ready when the lock is released

- **WHEN** a `todo` card without `triageSpecified` and with no unfinished direct children has its resource wait cleared
- **THEN** the card moves to `ready` and omits `resourceWait`

#### Scenario: Waiter with an open child stays in To Do

- **WHEN** a `todo` card with a direct child outside Done and Archived has its resource wait cleared
- **THEN** the card stays in `todo` and omits `resourceWait`
