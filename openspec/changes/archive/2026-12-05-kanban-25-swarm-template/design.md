## Context

Slices 1–24 delivered the sole-writer host service, multi-board, dependencies, triage composites via `applyBoardCommandChain`, dispatcher wakes, tenant/pin/goal fields, and guest `ProjectsState` name resolution. There is still no board action that scaffolds a Hermes-style swarm DAG (completed root, parallel workers, verifier, assembler) in one apply.

Working-tree queue §25 and locked `brainstorm.md` / `proposal.md` define the target. Living counts today: `APPLY_TYPES` length **34**; wire composites already include triage types; create-time `parentIds` and `applyBoardCommandChain` exist.

Queue «воркеры … без родителей между собой» forbids worker↔worker edges only. This design locks **root as each worker’s sole parent** so «четыре уровня» is a real DAG and root-in-`done` keeps workers `ready`.

Constraints: zero guest `saveBoard` for board mutations; single service write helper + mutex; wire omits guest `id`/`nowIso`; required `boardSlug`; no hardcodes / implicit defaults / new limits; foreign dirty files never staged; service never calls a model; no invented max-N.

## Goals / Non-Goals

**Goals:**
- Board-chrome form «Шаблон swarm» on panel and page (`data-testid="swarm-template"`).
- Guest project-name resolution via `ProjectsState` + `resolveProjectName` before apply; projects-not-ready or ambiguous name → no apply.
- Wire composite `applySwarmTemplate` (APPLY_TYPES 34→35) expanded in the service to primitive `BoardCommand[]`, then `applyBoardCommandChain` with one document write and one emit (or reject before chain with document untouched).
- Locked four-level DAG: root `done` → workers `ready` (root parent only; no inter-worker parents) → verifier `todo` (worker parents) → assembler `todo` (verifier parent). Term **assembler** (queue «сборщик»; goals brainstorm «synthesizer»).
- Root shared note via chained `updateCard` after root create (no `description` on `CreateCardInput`).
- Journal-only `recordSwarmTemplateApplied` → `card.swarm_template_applied` on root; timeline label; deleteCard prune.
- Dispatcher wake `claim+stale` when ready workers were added.
- Preserve tenant inheritance / explicit wire tenant (including `""`); never set goal or pin on created cards.

**Non-Goals:**
- Agent `kanban_swarm*` tool registration.
- Service-side project catalog lookup.
- N sequential `POST /v1/apply` from the guest.
- Persistent swarm mode / dispatcher exemption / session-prompt changes.
- Invented default N beyond form UX default of one empty worker row, or any max-N cap.
- Push/PR/worktree; slices 26–27.

## Decisions

### 1. Composite wire, not BoardCommand mega-case

`applySwarmTemplate` is **wire-only** (in `APPLY_TYPES`, not a `BoardCommand` variant). Service module `src/service/swarmWire.ts` exports `expandApplySwarmTemplate(input, nowIso, newId) → BoardCommand[]` (or throws before any mutate).

In `src/service/app.ts`, add `applySwarmTemplate` to the **same composite `if` branch** as `specifyTriageCard` / `decomposeTriageCard` / `setBoardAutoDecompose` that calls `applyBoardCommandChain`. Do **not** add a `wireCommand` case for it (triage composites are not in `wireCommand`; falling through would throw).

### 2. Wire input shape and validation

```ts
{
  rootTitle: string;
  rootDescription: string; // may be ''
  workers: ReadonlyArray<{ title: string; assigneeProjectId: string }>; // length >= 1
  verifier: { title: string; assigneeProjectId: string };
  assembler: { title: string; assigneeProjectId: string };
  tenant?: string | null; // service wire / tests only; guest form omits
}
```

**Structural** invalid input (wrong types / missing objects) → HTTP `400` + `Invalid apply wire` before expand; board+events bytes unchanged.

**Semantic** pre-chain validation inside expand (document untouched; HTTP `400` + `messageOf(reason)`):
- Trim titles; blank `rootTitle` or any role title → `Card title is required`.
- `workers.length < 1` → named error (e.g. `Swarm workers are required`).
- Blank/whitespace any `assigneeProjectId` → `Project id is required` (same as `setCardAssignee`).
- No host project existence check on service.

**Tenant on each createCard in the chain:**
- Wire omits `tenant` → slice-22 inheritance from `parentIds` (root has none → no tenant unless later inherited).
- Wire `tenant: ""` → explicit no-tenant on **every** created card.
- Wire non-empty `tenant` → that string on every created card.

### 3. Expand order (locked)

Using `nowIso` / `newId` from service options; every `createCard` title is `.trim()`:

1. `createCard` root: `{ id: rootId, title: rootTitle.trim(), columnId: 'done', nowIso, tenant? }` — no `parentIds`.
2. `updateCard` root: `{ id: rootId, title: rootTitle.trim(), description: rootDescription, priorityText: '' }`.
3. For each worker i: `createCard` `{ title: worker.title.trim(), columnId: 'ready', parentIds: [rootId], … }` then `setCardAssignee`.
4. Verifier: `createCard` `{ title: verifier.title.trim(), columnId: 'todo', parentIds: workerIds, … }` then `setCardAssignee`.
5. Assembler: `createCard` `{ title: assembler.title.trim(), columnId: 'todo', parentIds: [verifierId], … }` then `setCardAssignee`.
6. `recordSwarmTemplateApplied` `{ rootId, workerIds, verifierId, assemblerId, nowIso }` with `workerIds.length >= 1`.

Root must be `done` before workers so create-time `parentIds: [rootId]` leaves workers in `ready`.

### 4. Domain journal primitive and store

```ts
| { type: 'recordSwarmTemplateApplied'; input: {
    rootId: string;
    workerIds: readonly string[]; // length >= 1 or throw (like recordTriageDecomposed)
    verifierId: string;
    assemblerId: string;
    nowIso: string;
  } }
```

Effect: board tasks unchanged; append:

```ts
{
  kind: 'card.swarm_template_applied';
  cardId: rootId;
  workerIds;
  verifierId;
  assemblerId;
  timestamp: nowIso;
}
```

Store parse/serialize MUST require those fields with correct types and non-empty `workerIds`; malformed → existing invalid-board error style. UI timeline (`src/ui/cardEvents.ts`): `Swarm template: <n> workers` (`n = workerIds.length`). `eventsForCard(rootId)` includes it.

**deleteCard prune** (`src/domain/deleteCard.ts`) — locked algorithm:
1. Root delete (`cardId === deletedId`): existing rule drops the event (null).
2. Else if `deletedId === verifierId` OR `deletedId === assemblerId`: drop entire `card.swarm_template_applied` (return null).
3. Else filter `workerIds` removing `deletedId`; if resulting `workerIds.length === 0`, drop event; else keep with filtered `workerIds`.
4. Extend `eventReferencesDeletedId` so worker / verifier / assembler references count (avoids invariant violation).

### 5. Guest UI and projects gate

- Handler in `boardReady` → projects gate (identical Error strings to triage decompose) → resolve each form `projectName` → one `applyAndSave({ type: 'applySwarmTemplate', input })` without `tenant`.
- Form: root title/description; worker rows (default 1; add/remove with floor 1); verifier; assembler; project name fields.
- Visible label **«Шаблон swarm»**; `data-testid="swarm-template"`.
- Disable submit while in flight; on failure keep fields; error in `div.swarm-template-error` verbatim; MUST NOT clear the board renderer.
- Multi-board: `boardSlug` on apply; abandon form on selection change; ignore stale responses when load token advanced.
- CSS `.swarm-template*` in `panel/style.css`; both surfaces via shared renderer.

### 6. Dispatcher wake

Extend `wakeModeAfterApply` with an explicit `applySwarmTemplate` branch matching `createCard`: if any newly created task (id not in `before`) has `columnId === 'ready'`, return `claim+stale`; else `undefined`. (Valid expand always creates ready workers.)

### 7. Touch points

- `src/domain/events.ts` — command + event + apply case
- `src/domain/deleteCard.ts` — prune + references
- `src/store/boardRepository.ts` — parse/serialize event
- `src/service/swarmWire.ts` — expand (new)
- `src/service/app.ts` — APPLY_TYPES + composite if
- `src/service/dispatcher.ts` — wake branch
- `src/ui/**`, `src/ui/cardEvents.ts`, `panel/style.css` — form + timeline
- Tests: domain/service/UI; service APPLY_TYPES length 35; deleteCard prune; wake

### 8. Alternatives rejected

- Sequential guest applies → half DAG.
- Mega `BoardCommand` without chain → duplicates create rules; breaks 17 obligation.
- `linkCardParent` pass instead of create-time `parentIds` → extra events; create-time parents already supported.

## Risks / Trade-offs

- [Duplicate submit creates two swarms] → UI disables submit until resolve; no idempotency key (explicit non-goal).
- [Forged wire with unknown project id] → assignee still stored; host fails later at session start — same as other assignee paths; guest UI validates names.
- [Root note not in worker session prompt] → accepted; note on root only; no prompt redesign this slice.
- [Large N grows one apply payload] → no max-N without user-approved limit; recommend a cap later if needed, do not install one now.
- [deleteCard prune complexity] → mirror triage decomposed prune tests with the locked algorithm above.

## Migration Plan

No data migration. New installs and existing boards gain the form; applying the template only adds cards/events. Rollback: remove wire type, expand, UI; existing swarm cards remain ordinary tasks.

## Verification

MUST match brainstorm §11 / proposal acceptance:
- Success topology + assignees + root description + no goal/pin/pin-keys on created cards + `card.swarm_template_applied` + timeline label.
- Pre-chain reject (blank verifier assignee) → 400; board+events byte-identical to snapshot.
- Guest project gate blocks apply.
- Board-slug switch during in-flight apply does not mutate another renderer; return reloads.
- Both surfaces expose `data-testid="swarm-template"` / «Шаблон swarm»; default N=1; `BOARD_COLUMNS` unchanged (8).
- deleteCard prune of `card.swarm_template_applied` per §4.
- Wake `claim+stale` after successful swarm with ready workers.
- `bun test` and `bun run check` green.

## Open Questions

None.
