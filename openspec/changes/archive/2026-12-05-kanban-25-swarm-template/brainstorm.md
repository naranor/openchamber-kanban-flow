## Design Summary

Slice 25 (`kanban-25-swarm-template`) adds one **swarm template** action that creates a four-level card DAG on the selected board in a single atomic apply: nothing is left half-created.

Authoritative product text: working-tree `openspec/goals/hermes-kanban-board/queue.md` entry 25. Locked architecture from goals `design.md` / `proposal.md`: sole writer is the host service (slice 11); multi-board via `boardSlug` (slice 15); guest mutates only through `host.serviceRequest` (`POST /v1/apply`). Downstream obligations from archived kanban-08 / kanban-09 / kanban-17: slices 17 and 25 expand composites to a primitive `BoardCommand[]`, run **`applyBoardCommandChain`**, and persist with **one** service document write (not N sequential `POST /v1/apply`). Slice 17 may use `linkCardParent` in its expand; **slice 25 MUST use create-time `parentIds` only** (no `linkCardParent` steps in the swarm chain). Project names resolve through guest **`ProjectsState`** + `resolveProjectName` (slice 6 / 17). Tenant / runtime-pin / goal fields from slices 22–24 are preserved by every primitive; swarm create does **not** set pin or goal.

**Queue §25 interpretation (locked without editing queue.md):**

| Queue phrase | Locked meaning |
|--------------|----------------|
| One action, four levels, nothing half-done | One guest `applyAndSave` with composite wire `applySwarmTemplate`; service expands to ordered `BoardCommand[]`, runs `applyBoardCommandChain`, then one `writeDocument` + one `kanban-flow.board-changed`. Mid-chain failure → document unchanged. |
| Root created immediately in `done`; description = shared note | `createCard` root with `columnId: 'done'` and required non-blank `rootTitle`; then chained `updateCard` sets `description: rootDescription` (living `CreateCardInput` has **no** `description` field — same pattern as triage child notes). Empty `rootDescription` string is allowed. |
| N worker cards in `ready` without parents among themselves | N ≥ 1 workers; each `createCard` with `columnId: 'ready'`; **no** worker→worker edges. **Intentional clarification of «четыре уровня»:** each worker’s sole parent is the root. Root is already `done`, so workers remain `ready`. (Queue forbids only inter-worker parents; root→worker is the locked four-level DAG reading.) |
| Verifier in `todo` with worker parents | One verifier `createCard` with `columnId: 'todo'` and `parentIds` = all worker ids in wire order. |
| Assembler in `todo` with verifier parent | One assembler `createCard` with `columnId: 'todo'` and `parentIds` = `[verifierId]`. |
| Project names for workers, verifier, assembler in the action | Form supplies one project **name** per worker (same length as workers), plus verifier and assembler names. Guest resolves each with `resolveProjectName` before apply. |
| Missing project → create zero template cards | If `ProjectsState.status !== 'ready'`, or any required name fails resolve (0 or >1 matches), MUST NOT call apply; board unchanged. |
| After that, ordinary link + dispatcher rules; no swarm mode | No persistent `swarm*` card/board flag, no swarm runtime, no dispatcher exemption. Cards are normal tasks. |

**Intentional product clarifications:**

1. **Topology (locked DAG)**  
   ```
   Root (done) ──parent-of──▶ Worker_1..N (ready)
   Worker_1..N ──parent-of──▶ Verifier (todo)
   Verifier ──parent-of──▶ Assembler (todo)
   ```
   Workers never parent each other. Root is not a parent of verifier/assembler. Shared note lives **only** on the root description (UI + `kanban_show`); workers keep empty description. This slice does **not** change `buildSessionStartPrompt` to inject parent descriptions.

2. **Form / wire fields**  
   Guest form fields → after project resolve, wire to service:  
   - `rootTitle` (required, non-blank after trim)  
   - `rootDescription` (string; empty allowed)  
   - `workers: [{ title, assigneeProjectId }]` — length N ≥ 1; each title non-blank; each `assigneeProjectId` non-blank after guest resolve  
   - `verifier: { title, assigneeProjectId }` — both non-blank  
   - `assembler: { title, assigneeProjectId }` — both non-blank  
   - Optional `tenant?: string | null` on the **service wire only** (tests / future callers): when present, applied as explicit tenant on **every** created card (including empty string = explicit no-tenant per slice 22). When absent, each `createCard` uses slice-22 inheritance from its `parentIds`. Guest swarm form MUST NOT send `tenant`.  
   - No form fields for skills / model / goal (omitted on create; no inherit).  
   - No idempotency key on this composite. Duplicate submits MAY create duplicate swarms; UI MUST disable submit until the in-flight apply resolves (success or error).  
   - Form UX: default N=1 worker row; add/remove worker rows (N never below 1); same `data-testid`s on panel and page.

3. **Expand order (service)**  
   Service expand uses `options.nowIso()` and `options.newId` for every created id (guest does **not** send `nowIso` / ids). Reject the composite **before** the chain (400 / named expand error, document untouched) when: `rootTitle` or any worker/verifier/assembler title is blank after trim; `workers.length < 1`; any required `assigneeProjectId` is blank/whitespace. Service does **not** look up host projects — existence is guest-only for the human UI.  
   Order:  
   1. `createCard` root (`done`, title, optional tenant, no `parentIds`).  
   2. `updateCard` root with `title: rootTitle.trim()`, `description: rootDescription`, `priorityText: ''`.  
   3. For each worker in order: `createCard` (`ready`, title, `parentIds: [rootId]`, optional tenant) then `setCardAssignee`.  
   4. `createCard` verifier (`todo`, `parentIds: workerIds`, optional tenant) then `setCardAssignee`.  
   5. `createCard` assembler (`todo`, `parentIds: [verifierId]`, optional tenant) then `setCardAssignee`.  
   6. `recordSwarmTemplateApplied` (journal-only; see below).  
   Do **not** emit `card.linked` for create-time parents (existing create semantics). Root MUST be `done` before workers are created so workers with `parentIds: [rootId]` persist `ready`.

4. **`recordSwarmTemplateApplied` (locked)**  
   - Primitive `BoardCommand` added beside triage record helpers.  
   - Input: `{ rootId, workerIds: readonly string[], verifierId, assemblerId, nowIso }`.  
   - Appends exactly one event: `kind: 'card.swarm_template_applied'` with payload `{ cardId: rootId, workerIds, verifierId, assemblerId, timestamp }` (`timestamp` = `nowIso`).  
   - Journal-only: MUST NOT mutate any `TaskCard` fields (no marker key, no goal/pin/tenant touch).  
   - `eventsForCard(rootId)` MUST include this event. Serialize/deserialize MUST accept this shape and reject malformed payloads with the existing board validation style.

5. **Projects gate (guest, before apply)**  
   - Same as triage decompose: if `ProjectsState.status !== 'ready'`, throw the same Error strings (`Projects are still loading` / `latestProjects.message`); no apply.  
   - Resolve every form `projectName` with `resolveProjectName` (exact `project.name`; 0 or >1 → existing `Ambiguous project name: …`); no apply.  
   - Do not invent a separate “project not found” message.

6. **UI**  
   - Board-level control on panel and page (board chrome / header area): `data-testid="swarm-template"`, visible label **«Шаблон swarm»**.  
   - Opens a form; submit → one composite apply for the selected `boardSlug`. Default one worker row; add/remove workers (floor N=1).  
   - Busy/disabled while that board’s swarm apply is in flight.  
   - On project-gate or apply failure: form fields stay filled; error renders in `div.swarm-template-error` with the message verbatim; MUST NOT clear the board renderer.  
   - Timeline label for `card.swarm_template_applied` (e.g. `Swarm template: <n> workers`).  
   - Internal ids English (`applySwarmTemplate`, `swarm-template`). CSS for `.swarm-template*` in `panel/style.css`.

7. **Multi-board**  
   - Apply body includes `boardSlug`. Cards never cross boards.  
   - Switching selection while a form is open abandons the form without writing.  
   - While a swarm apply for slug S is in flight, switching away from S MUST NOT apply that response into another board’s renderer; on return to S the guest reloads from the service (ignore stale responses when the load token advanced) — same stale-response discipline as other applies.

8. **Agent tools**  
   - Queue §25 does not require plugin tools. Out of scope. Wire remains available via `POST /v1/apply` for later slices/tools.

9. **Manifest / board-service / dispatcher**  
   - No new capabilities.  
   - Delta `board-service`: APPLY_TYPES 34→35 with `applySwarmTemplate`; composite expand shares the triage composite branch that calls `applyBoardCommandChain`.  
   - `wakeModeAfterApply('applySwarmTemplate', …)` → `claim+stale` when ready workers were added.  
   - Rebuild panel / page / service bundles.

10. **Non-goals**  
    - Persistent swarm mode / dispatcher special-case; service-side project catalog lookup; N sequential applies; invented default N or max N; hard-coded project ids; agent tool registration; changing session-start prompts; PR contract (26); hotspot (27); writing the board via guest `saveBoard` / local storage without a successful service apply.

11. **Acceptance tests (locked expectations)**  
    - After success: root `done` with `description === rootDescription`; each worker `ready` with `parentIds: [rootId]` only and no `goal` / `goalMoveLimit` / pin keys; verifier `todo` with `parentIds` = worker ids in wire order; assembler `todo` with `parentIds: [verifierId]`; assignees match wire ids; event `card.swarm_template_applied` on root with timeline label.  
    - Pre-chain reject (blank verifier `assigneeProjectId`) → 400, board+events bytes identical to snapshot.  
    - Guest project gate blocks apply.  
    - Switching `boardSlug` during in-flight swarm MUST NOT mutate another board’s renderer; return to S reloads from service.  
    - Panel and page both expose `data-testid="swarm-template"` / label «Шаблон swarm»; default N=1.  
    - `wakeModeAfterApply` for successful swarm that added ready workers → `claim+stale`.  
    - `bun test` and `bun run check` green.

12. **deleteCard prune**  
    - When a card id is deleted, prune it from stored `card.swarm_template_applied` payloads (`workerIds` filter; clear verifier/assembler fields when those ids match) analogous to triage `childIds` prune; deleting the root clears or drops that event per living delete-event rules.

## Alternatives Considered

### Alternative A: N sequential guest `applyAndSave` calls

- **Approach**: Guest creates root, workers, verifier, assembler as separate `POST /v1/apply` hops.
- **Pros**: No new wire type.
- **Cons**: Partial failure leaves a half swarm; races with `board-changed`; contradicts kanban-08/09/17 atomicity for slice 25.
- **Why not chosen**: Queue requires nothing half-done; archives forbid this for 17/25.

### Alternative B: Domain mega-command that mutates the graph without chain reuse

- **Approach**: Single `applySwarmTemplate` `BoardCommand` that creates all cards inside one `applyBoardCommand` case.
- **Pros**: One switch case.
- **Cons**: Duplicates create/assignee/tenant rules; drifts from slice 17; harder to test against primitives.
- **Why not chosen**: Archived 17 reserved `applyBoardCommandChain` for 25.

### Alternative C: Guest validates projects + composite wire + `applyBoardCommandChain` (chosen)

- **Approach**: Guest form → `ProjectsState` + `resolveProjectName` → one `applyAndSave({ type: 'applySwarmTemplate', input })` with assignee ids. Service expands to ordered primitives (create-time `parentIds`, root `updateCard` for note), `applyBoardCommandChain`, one write + emit. No swarm mode afterward.
- **Pros**: Matches queue atomicity, 08/17 notes, multi-board sole-writer, project gate, preserve 22–24 via existing primitives.
- **Cons**: New wire type + expand module + UI form.
- **Why it won**: Only approach that keeps “zero cards on missing project”, one-write fan-out, and ordinary dependency life after apply.

## Agreed Approach

Alternative C. Slice 25 owns the swarm template form (both surfaces), guest project-name resolution, composite `applySwarmTemplate` expand through `applyBoardCommandChain` with create-time `parentIds` and root `updateCard` for the shared note, and the four-level DAG above (root→workers locked as the reading of «четыре уровня»). No new manifest capability. No agent tool in this slice. No persistent swarm runtime. Shared note stays on the root only (no session-prompt changes).

## Key Decisions

- Composite apply type: `applySwarmTemplate`.
- Root parent of every worker; no inter-worker edges; verifier parents = all workers; assembler parent = verifier.
- N ≥ 1; no product max N.
- All worker / verifier / assembler project names required; guest resolve before apply; failure → zero writes.
- Root note via `createCard` + `updateCard` (no `description` on `CreateCardInput`).
- Create-time `parentIds` only (no `linkCardParent` in swarm expand).
- Optional explicit `tenant` on wire applies to every card; else slice-22 inheritance.
- `recordSwarmTemplateApplied` → `card.swarm_template_applied` on `rootId` with `{ cardId, workerIds, verifierId, assemblerId, timestamp }`; journal-only.
- Service validates blank assignee ids only; no host project existence check.
- UI: `data-testid="swarm-template"`, «Шаблон swarm», `div.swarm-template-error`, disable submit while in flight.
- Preserve goal / pin / tenant via existing command spreads; swarm never sets goal or pin.
- board-service / APPLY_TYPES / BoardWireCommand gain `applySwarmTemplate`.

## Open Questions

None. Topology (root→worker), event payload, root-note via `updateCard`, service project-id policy, multi-board stale handling, and duplicate-submit UI disable are locked above.
