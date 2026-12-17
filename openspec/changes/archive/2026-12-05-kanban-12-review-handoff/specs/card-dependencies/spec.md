# card-dependencies Specification

## MODIFIED Requirements

### Requirement: Dependency storage persistence and graph integrity

In `src/store/boardRepository.ts` (`BOARD_STORAGE_KEY = 'kanban-flow.board'`):
- `parseTaskCard`: when `'parentIds' in raw`, it MUST be a non-empty array of strings where every entry has `trim() !== ''` (stored verbatim without trimming), contains no duplicates, and contains no entry equal to `task.id`; otherwise `deserializeBoardState` MUST throw `Invalid task record: malformed fields`. Absent `parentIds` MUST omit the key on `TaskCard`. When `'completionSummary' in raw`, it MUST be a string with non-empty `trim()` returned verbatim; absent `completionSummary` MUST omit the key. When `'reviewSummary' in raw` or `'reviewReturnReason' in raw`, each MUST be a string with non-empty `trim()` returned verbatim; absent fields MUST be omitted. Canonical task key order MUST be `id`, `title`, `description`, `columnId`, `createdAtIso`, `updatedAtIso`, `priority`, `comments`, `assigneeProjectId`, `assigneeSessionId`, `completionSummary`, `reviewSummary`, `reviewReturnReason`, `parentIds`.
- `validateDependencyGraph(tasks)` (invoked by both `deserializeBoardState` after every task passes `parseTaskCard`, and by `serializeBoardState`): MUST check in this exact order—(1) duplicate `task.id`, (2) any `pid` in `task.parentIds` absent from `tasks` (dangling parent), and (3) `findDependencyCycle(tasks) !== null`—throwing `Invalid board payload in storage` for every failure. `validateDependencyGraph` MUST NOT let `Duplicate card id` or `Card not found` from `findDependencyCycle` escape.
- `deserializeBoardState` MUST run all per-task `parseTaskCard` checks before `validateDependencyGraph`, `userLabel`, and `filters`.
- `serializeBoardState` MUST omit `parentIds` when `undefined` or an empty array (`[]`), MUST omit unset completion/review fields, MUST reject malformed review or parent fields and run `validateDependencyGraph(state.tasks)` before guest `saveBoard`'s `GUEST_STORAGE_VALUE_BYTES` check (service live writes do not enforce that cap per `board-service`), throwing `Invalid board payload in storage`, and MUST serialize all optional fields in canonical order. Slice 1–10 documents without review fields and without duplicate task ids MUST remain byte-identical across deserialize -> serialize.

`id`, `title`, `description`, `columnId`, `createdAtIso`, `updatedAtIso`, `priority`, `comments`, `assigneeProjectId`, `assigneeSessionId`, `completionSummary`, `reviewSummary`, `reviewReturnReason`, `parentIds`.

Both review fields MUST be optional, non-empty trimmed strings when present, preserved verbatim, omitted when absent, and rejected as `Invalid task record: malformed fields` when malformed. Graph validation MUST continue to run after per-task validation and MUST not change the direct-parent ordering used by review gates.

`serializeBoardState` MUST omit `parentIds` when `undefined` or an empty array and MUST preserve the existing dependency validation order. It MUST not introduce a count or byte limit beyond the existing guest storage guard; service live writes do not enforce `GUEST_STORAGE_VALUE_BYTES`.

#### Scenario: Dependency cards serialize review fields in canonical order

- **WHEN** a dependency board contains completion, review, and parent fields
- **THEN** task JSON preserves all values verbatim and places review fields before `parentIds`

#### Scenario: Dependency validation remains authoritative

- **WHEN** a task has malformed review text, duplicate parent ids, a dangling parent, or a cycle
- **THEN** the existing task error or `Invalid board payload in storage` is raised in the existing validation order

#### Scenario: Dependency persistence round trip and canonical key order

- **WHEN** a dependency board with and without parentIds and completionSummary is serialized and deserialized
- **THEN** all living optional-field and canonical-order rules remain unchanged, with the review fields before `parentIds`

#### Scenario: Malformed parentIds on deserialize fail loudly before board checks

- **WHEN** malformed parentIds, completionSummary, or review fields are present
- **THEN** per-task malformed-field errors precede board-level graph validation

#### Scenario: Serialize and saveBoard omit empty parentIds and reject malformed or corrupted graphs

- **WHEN** serialization receives empty parentIds or an invalid graph
- **THEN** empty parentIds are omitted and invalid graphs reject before storage writes

