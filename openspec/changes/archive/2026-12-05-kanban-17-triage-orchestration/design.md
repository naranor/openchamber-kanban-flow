## Context

Slices 11–16 delivered the sole-writer host service, agent tools (10), multi-board `boardSlug`, live session status, and contiguous `BoardEvent.seq`. Triage cards still have no LLM assist: humans rewrite by hand; there is no `host.generate`, no auto-decompose switch, and no clarify/decompose agent tools.

Working-tree queue §17 and locked `brainstorm.md` / `proposal.md` define the target. Living counts today: `APPLY_TYPES` length **22** (18 card + 4 catalog), plugin tools **10**, `BoardCommand` variants **18**, capabilities `['sessions','prompt']`.

Constraints: zero `saveBoard(` in `boardReady.ts`; single service write helper + mutex; wire omits guest `id`/`nowIso`; guest mutations via `host.serviceRequest` with required `boardSlug`; no hardcodes / implicit defaults / new limits; foreign dirty files never staged; service never calls a model.

## Goals / Non-Goals

**Goals:**
- Guest «Уточнить» / «Разложить» via `host.generate` + locked JSON contracts; capability `model`.
- Wire composites `specifyTriageCard` / `decomposeTriageCard` / `setBoardAutoDecompose` expanded in the service to primitive `BoardCommand[]`, then `applyBoardCommandChain` with one document write and contiguous `seq` (or no-op without write).
- Auto-decompose off by default (`autoDecompose?: true` omit-when-off); create-only trigger after per-slug first-load seed; closed surface does not generate.
- Idempotent re-decompose via `triageDecomposedChildIds` + `setTriageDecomposedMarker` (marker present → no-op regardless of column).
- Guest project-name resolution through `ProjectsState` (exact match); plugin uses `assigneeProjectId` only.
- Tools `kanban_clarify` / `kanban_decompose` (10→12).
- `APPLY_TYPES` 22→25 (three wire composites). Primitive `BoardCommand` +4: `setTriageDecomposedMarker`, `recordTriageSpecified`, `recordTriageDecomposed`, `setBoardAutoDecompose` (18→22). Wire composites are **not** `BoardCommand` variants.
- Both surfaces; show / `kanban_show` expose marker when set.

**Non-Goals:**
- Service-side or plugin-side LLM; `onLateGenerateResult` handling (await-only `host.generate` in this slice).
- Automatic retry of failed auto-decompose when projects later become ready (manual «Разложить» only).
- Dispatcher (18), bulk/delete marker cleanup (19), goal-loop judge (24), swarm template (25) beyond sharing the chain helper.
- Fuzzy project match; invented `maxOutputTokens` / generate timeouts; new HTTP routes; foreign dirty staging.
- Specify/decompose do not remove or rewrite pre-existing parent/child links unrelated to this action; marker only gates the decompose-created child set.

## Decisions

### 1. Manifest and host generate adapter

- `package.json` `openchamber.contributes.capabilities` → `['sessions', 'prompt', 'model']`.
- New `src/host/generate.ts`: `generateText(host, request: GenerateRequest): Promise<GenerateResult>` thin wrapper around `host.generate`. Omit `maxOutputTokens` (no product cap).
- Only triage guest orchestration calls this adapter. Service and plugin never import it. Source purity: no `host.generate` outside `src/host/generate.ts`.

### 2. Board and card fields

```ts
// BoardState
autoDecompose?: true; // omit when off; never store false

// TaskCard — append after parentIds in canonical key order
triageDecomposedChildIds?: readonly string[]; // non-empty only; omit when unset
```

- Serialize/deserialize: reject `autoDecompose: false`, empty marker arrays, non-string child ids → invalid-board error style.
- Other commands preserve `triageDecomposedChildIds` when present (verbatim), same style as `parentIds`.
- `GET /v1/cards/:id` JSON includes `triageDecomposedChildIds` when set; omit when absent.
- `kanban_show` text MUST include line `Triage decomposed children: <comma-separated ids>` when set; omit the line when absent (single format; no alternate structured-only path).

### 3. Domain primitives vs wire composites

**Primitive `BoardCommand` additions** (all use `id` for card id in command input, matching existing commands; event payloads use `cardId`):

| type | input | effect |
|------|-------|--------|
| `setTriageDecomposedMarker` | `{ id, childIds, nowIso }` | set non-empty marker; bump `updatedAtIso` |
| `recordTriageSpecified` | `{ id, nowIso }` | board unchanged; append `card.triage_specified` |
| `recordTriageDecomposed` | `{ id, childIds, nowIso }` | board unchanged; append `card.triage_decomposed` |
| `setBoardAutoDecompose` | `{ enabled: boolean, nowIso }` | set/omit `autoDecompose`; append `board.auto_decompose_set` |

**Pure helper:** `applyBoardCommandChain(board, commands, priorEventCount)` — empty list throws named error; each step stamps seq from prior + events so far.

**Wire-only apply types** (in `APPLY_TYPES`, expanded in service before chain — never added to `BoardCommand` union):

#### `specifyTriageCard` wire `{ cardId, title, description }`

1. Resolve card; missing → `Card not found: <id>`.
1b. Missing card → `Card not found: <id>` (specify path). Decompose missing card uses the same not-found message before marker/triage checks when the card id is absent from the board.
2. `columnId !== 'triage'` (and not marker no-op) → `Card is not in triage: <id>` (locked string per triage-orchestration spec).
3. `title.trim()` empty → `Card title is required`.
4. Expand chain:
   - `updateCard` with `{ id, title, description, priorityText }` where `priorityText` is `String(card.priority)` when priority is set, else `''` (same encoding as living update apply).
   - `moveCard` `{ id, columnId: 'todo', nowIso }`
   - `recordTriageSpecified` `{ id, nowIso }`

#### `decomposeTriageCard` wire

Always includes `cardId`. Body is either:

- `{ cardId, kind: 'specify', title, description }` → same expand as `specifyTriageCard`, or
- `{ cardId, kind: 'decompose', parent?: { title?, description? }, children: [{ title, description?, assigneeProjectId? }], links: [{ childIndex, parentCardId?, parentChildIndex? }] }`

Validation for `kind: 'decompose'` (before mutate):

1. Missing card → not found.
2. If `triageDecomposedChildIds` already set → **idempotent no-op** (any column): HTTP 200, **no** `writeDocument`, **no** `kanban-flow.board-changed`, response `{ ...document, notice: 'triage_children_already_created' }` (or top-level sibling field `notice` next to board/events — lock: JSON body includes string field `notice` with that exact value; board/events identical to pre-request). Tool/UI show that notice.
3. Else require `columnId === 'triage'` or named error.
4. `children.length === 0` → invalid.
5. Every child index `0..n-1` MUST appear in at least one link with `parentCardId === cardId`. Any `parentCardId` ≠ `cardId` → reject. Exactly one of `parentCardId` / `parentChildIndex` per link. Indexes in range; no dangling temp references.

Expand order when mutating:

1. Optional parent `updateCard` when parent title and/or description provided (always pass full `priorityText` from current card as above; omitted parent title keeps current title by reading card — if only description provided, title = current title).
2. For each child in order:
   - `createCard` `{ title, columnId: 'todo', ... }` (description always `''` at create).
   - If child `description` non-empty after trim: `updateCard` with that description, title = created title, `priorityText: ''`.
   - If `assigneeProjectId` present: `setCardAssignee`.
3. All `linkCardParent` in `links` order (resolve `childIndex` / `parentChildIndex` to real ids from step 2).
4. `setTriageDecomposedMarker` with created child ids in children order.
5. Parent `moveCard` → `todo`.
6. `recordTriageDecomposed`.

Then one `writeDocument` + emit.

#### `setBoardAutoDecompose` wire `{ enabled: boolean }`

→ domain `setBoardAutoDecompose` with injected `nowIso`. Event is board-scoped (not shown in per-card `eventsForCard` timeline).

### 4. Guest generate + parse + tempId map

**Parser (MUST):** `JSON.parse` on trimmed model text; reject markdown fences by failing parse (model instructed to emit raw JSON only). Specify object requires string `title`/`description`; blank trimmed title → named error. Decompose union requires `kind`. Unknown colliding shapes → named error. No apply on parse failure.

**Уточнить:** await `generateText` → parse specify object → `specifyTriageCard` apply.

**Разложить:** if `ProjectsState.status !== 'ready'` → error, **no** generate. Else generate → parse. For `kind: 'decompose'`:

1. Build ordered `children[]` from model `children` array order.
2. Map each model `tempId` → `childIndex` (duplicate tempId → error; link referencing unknown tempId → error).
3. Convert links: `childTempId`→`childIndex`; `parentTempId`→`parentChildIndex`; `parentCardId` must equal original card id when present.
4. Resolve `projectName` → `assigneeProjectId` (exact `project.name` match; 0 or >1 → error, no apply).
5. One `decomposeTriageCard` apply.

**Busy / close:** `DetailState.triageBusy` (or renderer `triageBusyCardId`) extends `holdsDrafts` so live reload does not drop detail mid-flight. Closing detail or switching cards clears busy and abandons any in-flight generate result (await rejection/ignore); no late-generate apply in this slice.

### 5. Auto-decompose trigger

Per surface: `Map<boardSlug, Set<string>> knownTriageIdsBySlug` and `seededSlugs: Set<string>`.

- On board slug change: do not carry sets across; first settled load for the new slug seeds that slug’s set from current triage ids with **no** orchestration.
- **Create-only MUST:** after seed, when a task id appears that was not in the previous task-id snapshot for that slug **and** the new task’s `columnId === 'triage'` **and** a `card.created` event for that id is present in the events appended since the previous snapshot (prefer: id ∈ newTasks \ oldTasks ∧ column triage ∧ `autoDecompose === true`). Move of an existing id into triage: add to set, no generate.
- Enqueue auto Разложить on `tail`. Add id to the slug’s set **when discovered** (before generate). Failed auto (projects, model, parse, apply) leaves card in `triage`; **no automatic retry** — user uses «Разложить».
- **Cross-surface generate race:** before calling `generateText` for auto or manual decompose, guest MAY still race. Mitigation locked: service marker/eligibility handles double apply (second hits no-op or not-in-triage). Accept duplicate `host.generate` cost; do not invent a distributed lock. Manual+auto both go through same apply path.

### 6. UI

- `section.card-triage`: «Уточнить», «Разложить»; error/notice; busy disables both.
- «Авторазложение» in `section.board-filters` after archived control; reflects `board.autoDecompose === true`.
- Minimal CSS `.card-triage*`, `.board-auto-decompose*`.

### 7. Plugin tools

- 12 tools. `kanban_clarify` → `specifyTriageCard`.
- `kanban_decompose` XOR: (a) title+description → `kind: 'specify'`; (b) non-empty children+links → `kind: 'decompose'`; else error.
- Discovery/Bearer/`boardSlug` unchanged.

### 8. Response notice for no-op

Successful mutating apply responses stay as today’s document shape. Idempotent decompose no-op adds `notice: 'triage_children_already_created'` on the JSON response object (alongside board/events fields as returned today). Guest `applyAndSave` / plugin surface the notice string when present.

### 9. Specs / tests

- New `triage-orchestration`; deltas per proposal.
- Cover: chain helper; specify/decompose expand + priorityText; child description via post-create updateCard; marker no-op (any column) without write/emit + notice; link validation; guest parse+tempId map; projects gate; auto seed/slug/create-only; plugin XOR; manifest `model`; generate only via `src/host/generate.ts`.

## Risks / Trade-offs

- [Model returns prose] → Strict JSON parse; named error; no apply.
- [Projects not ready on auto] → Pre-generate gate; id consumed; manual retry only (accepted).
- [Two surfaces both generate] → Duplicate generate possible; apply layer no-op / not-in-triage prevents duplicate children.
- [Await-only generate] → Closing the frame mid-await abandons the result; no late apply (accepted non-goal).
- [Child description] → Extra `updateCard` after create inside the chain (no CreateCardInput widening).

## Migration Plan

Additive optional fields only. Rebuild panel, service, plugin bundles. Rollback removes `model` + triage UI/tools; documents without new keys remain valid.

## Open Questions

None.
