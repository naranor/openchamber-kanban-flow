# agent-project-catalog Specification

## Purpose

The guest publishes the host project list into a process-local catalog the agent can read. The catalog is not part of the board document.

## Requirements

### Requirement: In-memory project catalog

The service MUST keep one process-local project catalog that is not a field of `BoardState` and MUST NOT be written by board serialize. It starts unpublished. `POST /v1/project-catalog` with bearer auth MUST accept either `{ projects: [{ id: string, name: string, directory: string }] }` or `{ unavailable: true, message: string }`. Any other body MUST return `400` `Invalid apply wire` and MUST leave the catalog as it was. A `projects` body MUST replace the catalog with exactly those entries, including an empty array, and MUST NOT invent extra projects. An `unavailable` body MUST store that message and no projects. `GET /v1/projects` MUST return `200` `{ projects }` when a `projects` body was the last successful publish, including when `projects` is empty. It MUST return `503` `{ error: <message> }` when the last publish was `unavailable`, and `503` `{ error: 'Project catalog is unavailable' }` when nothing has been published. The route MUST NOT read `boardSlug` and MUST NOT choose a project for the caller.

`src/ui/boardReady.ts` MUST POST that body when the host project state becomes `ready` (the cloned id, name, and directory list) or `error` (`unavailable: true` and the state message). A `loading` state MUST NOT POST and MUST NOT clear a catalog already published. Panel and page both use `createBoardReady`, so both publish. A failed POST MUST NOT change the board document and MUST NOT start a retry loop.

No file under `src/` MUST contain the identifier `listProjects` or `listWorktrees`. The service MUST NOT call a service-host project method. The catalog MUST NOT store a board default project. Optional `BoardState.defaultProjectId` is specified by `board-dispatcher` and MUST NOT be derived from this catalog.

#### Scenario: Ready snapshot is what the agent reads

- **WHEN** the guest publishes `{ projects: [{ id: 'p1', name: 'App', directory: 'C:/app' }] }` and a caller GET `/v1/projects`
- **THEN** the response is `200` and `projects` is that one entry

#### Scenario: Unpublished catalog is an error

- **WHEN** GET `/v1/projects` runs before any publish
- **THEN** the response is `503` and `error` is `Project catalog is unavailable`

#### Scenario: Error snapshot replaces a ready list

- **WHEN** a ready list was published and a later POST sends `{ unavailable: true, message: 'Failed to load projects' }`
- **THEN** GET `/v1/projects` returns `503` with that message

#### Scenario: Loading does not wipe a ready catalog

- **WHEN** a ready list was published and the guest project state becomes `loading`
- **THEN** no POST is sent and GET `/v1/projects` still returns the ready list

#### Scenario: Catalog is not in the board document

- **WHEN** a catalog has been published and the board document is serialized
- **THEN** the document JSON has no project catalog field

#### Scenario: Catalog publish does not set a board default

- **WHEN** a catalog with project `p1` is published and the board is serialized
- **THEN** the board JSON omits `defaultProjectId`
