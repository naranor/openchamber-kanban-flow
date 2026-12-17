# card-dependencies Specification

## MODIFIED Requirements

### Requirement: Dependency storage persistence and graph integrity

In `src/store/boardRepository.ts` (`BOARD_STORAGE_KEY = 'kanban-flow.board'`):
- `parseTaskCard`: when `'parentIds' in raw`, it MUST be a non-empty array of strings where every entry has `trim() !== ''` (stored verbatim without trimming), contains no duplicates, and contains no entry equal to `task.id`; otherwise `deserializeBoardState` MUST throw `Invalid task record: malformed fields`. Absent `parentIds` MUST omit the key on `TaskCard`. When `'completionSummary' in raw`, it MUST be a string with non-empty `trim()` returned verbatim; absent `completionSummary` MUST omit the key. When review fields or block fields are present, each MUST parse per living and `block-unblock` rules (block fields with pairing invariant and `blockType` only when `columnId === 'blocked'`). Canonical task key order MUST be `id`, `title`, `description`, `columnId`, `createdAtIso`, `updatedAtIso`, `priority`, `comments`, `assigneeProjectId`, `assigneeSessionId`, `completionSummary`, `reviewSummary`, `reviewReturnReason`, `runAttempts`, `blockType`, `blockReason`, `blockRetryCount`, `blockedFromReview`, `parentIds`. `runAttempts` MUST parse per `run-history` when present; absent MUST omit the key.
- `validateDependencyGraph(tasks)` (invoked by both `deserializeBoardState` after every task passes `parseTaskCard`, and by `serializeBoardState`): MUST check in this exact order—(1) duplicate `task.id`, (2) any `pid` in `task.parentIds` absent from `tasks` (dangling parent), and (3) `findDependencyCycle(tasks) !== null`—throwing `Invalid board payload in storage` for every failure.
- `deserializeBoardState` MUST run all per-task `parseTaskCard` checks before `validateDependencyGraph`, `userLabel`, and `filters`.
- `serializeBoardState` MUST omit empty optional arrays and unset fields, MUST reject malformed review, block, or parent fields and run `validateDependencyGraph(state.tasks)` before guest `saveBoard`'s size check, and MUST serialize all optional fields in canonical order.

Domain `openParentsOf` from this capability MUST be used by `blockCard` for the dependency→`todo` branch and by `unblockCard` for destination routing without duplicating parent-walk logic.

#### Scenario: Dependency cards serialize review fields in canonical order

- **WHEN** a dependency board contains completion, review, and parent fields
- **THEN** task JSON preserves all values verbatim and places review fields before block keys and `parentIds`

#### Scenario: Dependency validation remains authoritative

- **WHEN** a task has malformed review text, duplicate parent ids, a dangling parent, or a cycle
- **THEN** the existing task error or `Invalid board payload in storage` is raised in the existing validation order

#### Scenario: Dependency persistence round trip and canonical key order

- **WHEN** a dependency board with and without parentIds and completionSummary is serialized and deserialized
- **THEN** all living optional-field and canonical-order rules remain unchanged, with block keys when present before `parentIds`

#### Scenario: Malformed parentIds on deserialize fail loudly before board checks

- **WHEN** malformed parentIds, completionSummary, or review fields are present
- **THEN** per-task malformed-field errors precede board-level graph validation

#### Scenario: Serialize and saveBoard omit empty parentIds and reject malformed or corrupted graphs

- **WHEN** serialization receives empty parentIds or an invalid graph
- **THEN** empty parentIds are omitted and invalid graphs reject before storage writes

#### Scenario: Dependency cards serialize runAttempts before parentIds

- **WHEN** a dependency board task has `runAttempts`, review fields, and `parentIds`
- **THEN** task JSON places `runAttempts` immediately before block keys (when present) and `parentIds` in canonical order

#### Scenario: Dependency cards serialize block fields before parentIds

- **WHEN** a dependency board task has `runAttempts`, review fields, block memory fields, and `parentIds`
- **THEN** task JSON places block keys after `runAttempts` and immediately before `parentIds` in canonical order

#### Scenario: openParentsOf drives unblock to todo

- **WHEN** a blocked card has `blockedFromReview: true` and an open direct parent at unblock time
- **THEN** `unblockCard` moves the card to `todo` because `openParentsOf` is non-empty

#### Scenario: Malformed block fields fail before graph validation

- **WHEN** a task has `blockReason` without valid paired `blockRetryCount`
- **THEN** per-task parse throws `Invalid task record: malformed fields` before `validateDependencyGraph` runs