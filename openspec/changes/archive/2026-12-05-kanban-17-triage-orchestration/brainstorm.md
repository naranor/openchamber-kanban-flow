## Design Summary

Slice 17 (`kanban-17-triage-orchestration`) adds **triage specify** («Уточнить») and **triage decompose** («Разложить») on cards in `triage`, driven by the guest via `host.generate` (capability `model`), plus an **auto-decompose** board switch (off until explicitly enabled), and **two agent tools** that apply the same structured outcomes without calling a model from the service or plugin.

Authoritative goal text is working-tree `openspec/goals/hermes-kanban-board/queue.md` entry 17 (including the agent clarify/decompose tools line). Architecture constraints from goals `design.md`: only the open board calls `host.generate`; the service does not call a model. Downstream notes from archived kanban-08 / kanban-09 require slices 17/25 to compose `createCard` + `linkCardParent` by chaining `applyBoardCommand` and persisting with **one** atomic write (post–slice-11: one service document write, not guest `saveBoard`).

Queue obligations:

1. On a `triage` card: **Уточнить** asks the Small Model to rewrite title + description into one task, then moves the card to `todo`.
2. **Разложить** asks the model for a child graph (title, assignee project, links). The original card remains the parent. If the model decides not to split, behave exactly as Уточнить.
3. Both LLM calls use `host.generate` from the open guest surface. Model / host errors leave the card in `triage` and surface the reason. Manifest gains `model`.
4. Auto-decompose is off until a board switch enables it for **new** cards created in `triage`. While no surface is open, auto-decompose does not run; the card stays `triage`.
5. Re-decompose of a card that already received children from this action creates no new children.
6. Agent tools for clarify and decompose are added (structured apply; no model in plugin/service).

## Alternatives Considered

### Alternative A: N sequential `applyAndSave` round-trips after `host.generate`

- **Approach**: Guest calls `host.generate`, then separately applies `updateCard`, `moveCard`, `createCard`, `setCardAssignee`, `linkCardParent` each as its own `POST /v1/apply`.
- **Pros**: No new wire types; reuses today’s one-command apply path.
- **Cons**: Partial failure leaves half-created children; contradicts kanban-08/09 obligation to compose create+link inside one atomic save/apply; races with foreign `board-changed` between hops.
- **Why not chosen**: Breaks the locked 17/25 atomic composition note and fails the “no half graph” product need.

### Alternative B: Service calls the model

- **Approach**: Guest/plugin posts “specify/decompose this card”; service invokes an LLM and writes the board.
- **Pros**: Works with the panel closed; agent tools could share one path.
- **Cons**: Goals `design.md` forbids the service calling a model; plugin/service have no `HostClient.generate`; invents a second model channel.
- **Why not chosen**: Conflicts with locked architecture.

### Alternative C: Guest `host.generate` + composite wire apply (chosen)

- **Approach**:
  - Guest (panel and page) owns LLM: `host.generate({ prompt, system })` → parse structured text → resolve project **names** through current `ProjectsState` → one `applyAndSave` with a composite wire command.
  - Pure domain adds `applyBoardCommandChain(board, commands, priorEventCount)` that runs each `BoardCommand` in order, concatenates stamped events with contiguous `seq`, and returns one `{ board, events }`.
  - Service accepts new apply types `specifyTriageCard` and `decomposeTriageCard` (plus `setBoardAutoDecompose`), expands them into an ordered command list, runs the chain once, and uses the **single** write helper + `kanban-flow.board-changed` emit.
  - Agent tools `kanban_clarify` / `kanban_decompose` POST the same composite commands with structured fields the agent already decided (session model, not `host.generate`).
- **Pros**: Matches queue 17, goals model boundary, 08/09 atomic composition adapted to sole-writer service, multi-board `boardSlug`, contiguous `seq` from slice 16, and `ProjectsState` name resolution on the guest.
- **Cons**: New wire/command types and a JSON response contract for the Small Model must be locked and tested.
- **Why it won**: Only approach that keeps generate on the open board, keeps the service model-free, and satisfies one-write fan-out.

## Agreed Approach

Alternative C. Slice 17 owns triage LLM UX («Уточнить» / «Разложить»), board auto-decompose switch, guest-only `host.generate`, composite service apply for specify/decompose (chained `applyBoardCommand` + one write), idempotent re-decompose marker via `setTriageDecomposedMarker`, project-name resolution via `ProjectsState` on the guest, capability `model`, and two agent tools that apply structured clarify/decompose without calling a model.

## Key Decisions

### Manifest

- Append capability `model` so `capabilities` become `['sessions', 'prompt', 'model']` (order locked as sessions, prompt, model).
- No new service/plugin contributes keys. Rebuild panel bundles, service, and plugin artifacts.

### LLM ownership

- **Only** the guest calls `host.generate`. Adapter lives in `src/host/generate.ts` (thin wrapper; no invented timeouts/token caps beyond SDK-enforced limits).
- Service and plugin **never** call a model.
- `NO_MODEL` / `MODEL_FAILED` / other `HostRequestError` → card stays `triage`; UI shows the error string; no board write.
- Parse failures of model text → same: stay `triage`, show explicit parse error; no partial apply.

### Guest generate contract (locked)

- **Уточнить** calls `host.generate({ prompt, system })` where `system` instructs: reply with **only** a JSON object `{"title":"...","description":"..."}` (no markdown fences, no prose). `prompt` includes the card’s current title and description verbatim.
- **Разложить** (manual and auto) calls `host.generate` with `system` instructing: reply with **only** one JSON object, either `{"kind":"specify","title":"...","description":"..."}` or `{"kind":"decompose","parent":{"title?":"...","description?":"..."},"children":[{"tempId":"c1","title":"...","description?":"...","projectName?":"..."}],"links":[{"childTempId":"c1","parentCardId":"<ORIGINAL_CARD_ID>"}]}`. `prompt` includes original card id, title, description.
- Parser: `JSON.parse` on trimmed text; reject non-objects, wrong shapes, and unknown keys that collide with required fields. Named errors; no apply.
- Do **not** invent `maxOutputTokens` unless the user later approves a limit; omit the field so the SDK host default applies without a product-side cap.

### Structured apply payloads (after parse / from agent)

**Specify (`specifyTriageCard` wire):**

- `{ cardId, title, description }` — title/description required after trim; blank title rejected. Service injects `nowIso`.

**Decompose (`decomposeTriageCard` wire) — no `tempId` on the wire:**

- Guest (after parse) or agent builds:
  - `kind: 'specify'` + `title` + `description`, **or**
  - `kind: 'decompose'` + optional `parent: { title?, description? }` + `children: [{ title, description?, assigneeProjectId? }]` (non-empty) + `links: [{ childIndex: number, parentCardId?: string, parentChildIndex?: number }]`.
- `childIndex` / `parentChildIndex` are 0-based indexes into `children`. Service expand assigns each child a fresh `id` via `deps.newId()` in children order, then resolves links to real ids.
- Every child MUST have at least one link whose parent is the original `cardId` (`parentCardId === cardId`). Any `parentCardId` present MUST equal that target `cardId` (foreign card ids rejected). Missing required parent edge → validation error, no write.
- `kind: 'decompose'` with `children.length === 0` → invalid (same as parse error; no apply).
- Child–child links: `parentChildIndex` references another child. Cycles rejected by existing `linkCardParent`; failure aborts the whole chain before write.
- Agent path: children use `assigneeProjectId` (optional); no `projectName` on wire.

### Project name resolution (guest only)

- For guest **Разложить** (manual and auto): if `ProjectsState.status !== 'ready'`, MUST NOT call `host.generate`; show projects-not-ready; leave card in `triage`.
- After a successful parse that includes any `projectName`: resolve before apply. Exact match on `project.name` among ready `projects` (no case-fold, no fuzzy match, no default project). Zero or >1 matches → explicit error, no apply; card stays `triage`.
- Absent/blank `projectName` → child without assignee.
- Уточнить / `kanban_clarify` do not assign projects.
- Auto-decompose uses the same projects gate and resolution rules as manual Разложить.

### Atomic chain (08/09 → service era)

- Pure helper `applyBoardCommandChain(board, commands, priorEventCount)`:
  - For each command: `applyBoardCommand(current, command, prior + eventsSoFar.length)`; append events; advance board.
  - Empty command list rejected with a named error.
- `specifyTriageCard` expands to: `updateCard` (title, description) → `moveCard` to `todo` → emit `card.triage_specified` (via a small domain append in the expand, or a dedicated command that only appends that event after move — design prefers appending the triage event as the last step of the chain through `recordTriageSpecified` BoardCommand).
- `decomposeTriageCard` with `kind: 'specify'` expands exactly as `specifyTriageCard`.
- `decomposeTriageCard` with children expands **only** in this order:
  1. Optional parent `updateCard` when parent title/description provided.
  2. For each child in array order: `createCard` (column `todo`, title, description default `''`) then optional `setCardAssignee` when `assigneeProjectId` present.
  3. All `linkCardParent` in `links` array order (ids resolved from indexes / `cardId`).
  4. `setTriageDecomposedMarker` with `{ id: cardId, childIds: [...created ids in order], nowIso }`.
  5. `moveCard` parent → `todo`.
  6. `recordTriageDecomposed` event command with `{ cardId, childIds, nowIso }`.
- One service `writeDocument` after the full chain; events receive contiguous `seq` via existing `stampEventSeqs` / prior length. Guest uses **one** `applyAndSave` for the composite (not N). Slice 25 reuses the same chain helper.

### Concurrent composite applies

- Service rejects a second `specifyTriageCard` / `decomposeTriageCard` for the same `(boardSlug, cardId)` while a composite for that pair is already running inside the apply mutex enqueue (natural serialization: the mutex already serializes all applies; after the first succeeds, the second sees non-`triage` or the marker). No extra lock field. Document: after successful specify/decompose the card leaves `triage`, so a racing second composite fails the triage eligibility check with a named error and no write. Idempotent re-decompose no-op covers marker-present case when parent somehow still triage (should not happen after move) — marker check runs first when `kind: 'decompose'` with children.

### Idempotent re-decompose

- New `BoardCommand` `setTriageDecomposedMarker` sets optional `triageDecomposedChildIds?: readonly string[]` on the card (non-empty only; never store `[]`). Other commands preserve the key verbatim when present (same preservation style as `parentIds`).
- Marker MUST round-trip on board document serialize/deserialize; malformed values → `Invalid board payload` (or existing board validation error style). `GET /v1/cards/:id` / `kanban_show` MUST include `triageDecomposedChildIds` when set and omit the key when absent. Board-level `autoDecompose` is not a per-card show field.
- When `decomposeTriageCard` runs with `kind: 'decompose'` and children, and the card already has `triageDecomposedChildIds`: **no-op** — no new children, no parent field/column changes, no write of new events beyond returning success with an explicit “children already created” notice to UI/tool. Parent may remain in `triage` on this path.
- `kind: 'specify'` / `specifyTriageCard` do not set or require the marker.
- Marker clearing is out of scope (slice 19 may strip on delete).

### Card / board eligibility

- Уточнить / Разложить controls appear only when `card.columnId === 'triage'`.
- Composite apply rejects when target card is not in `triage` (explicit error; no write), except the idempotent re-decompose no-op path above which returns without mutating.
- After a **mutating** success (specify or decompose that wrote), parent is in `todo`. Idempotent child no-op does not move the parent.

### Auto-decompose

- Board document field `autoDecompose?: true` only when enabled; **omit** the key when off (absent = off; never store `false`).
- Wire `{ type: 'setBoardAutoDecompose', input: { enabled: boolean } }` → `enabled === true` sets key `true`; `false` omits key. Event `board.auto_decompose_set` with `{ enabled: boolean, timestamp }`.
- UI switch inside `section.board-filters` (after the archived control), both surfaces. User-visible label: **«Авторазложение»** (matches queue language; English internal ids stay `autoDecompose`). Sync from document on reload like other filter chrome (does not bump `filterGeneration` solely for this switch).
- **New-card trigger only**: Auto-decompose runs only when a **new task id** appears with `columnId === 'triage'` as a consequence of a `card.created` / `createCard` on that board (local apply or foreign `board-changed` reload). Moving an existing card into `triage` MUST NOT auto-decompose.
- **Seed on first load**: On the first settled document load after `ready(host)` for the selected `boardSlug`, seed an in-memory `knownTriageCardIds` from current triage tasks and run **no** orchestration. Auto-decompose runs only for ids that become triage-via-create **after** that seed. Flipping the switch ON does not retroactively decompose existing triage cards.
- Same projects-not-ready and generate/apply failure rules as manual Разложить.
- No timers, debounce caps, or concurrency caps. Serialize auto-decompose work on the existing `tail` queue.

### UI

- Detail `section.card-triage` when `columnId === 'triage'`: buttons **«Уточнить»** and **«Разложить»**; busy/disabled while that card’s generate+apply is in flight; error text in the section.
- While triage specify/decompose is in flight for the open card, detail MUST keep the panel via the existing draft-hold / open-overlay preservation path used by review/block (extend the slice-16 eligibility so an in-flight triage action is treated like an open prompt: do not drop the detail solely because of live reload).
- Handlers `onSpecifyTriageCard(cardId)` / `onDecomposeTriageCard(cardId)` / `onSetBoardAutoDecompose(enabled)`.
- Minimal CSS for `.card-triage*` and the auto-decompose control.

### Agent tools

- Register twelve tools: existing ten plus `kanban_clarify` and `kanban_decompose`.
- `kanban_clarify`: required `{ boardSlug, cardId, title, description }` → `specifyTriageCard`.
- `kanban_decompose`: required `{ boardSlug, cardId }` and **exactly one** of:
  - (a) `title` + `description` → wire `kind: 'specify'`, or
  - (b) non-empty `children` + `links` (+ optional `parent`) → wire `kind: 'decompose'`.
  - Neither or both → tool error content, no apply.
- Discovery/Bearer/`boardSlug` unchanged. Tools never call `host.generate`.

### Events / seq

- Reuse underlying `updateCard` / `moveCard` / `createCard` / `setCardAssignee` / `linkCardParent` event kinds inside the chain.
- **MUST** append after those underlying events on mutating success:
  - `card.triage_specified` `{ cardId, timestamp }` for specify / specify-shaped decompose.
  - `card.triage_decomposed` `{ cardId, childIds, timestamp }` for decompose with children (omit on specify-shaped and on idempotent child no-op).
- `board.auto_decompose_set` `{ enabled, timestamp }`.
- Contiguous `seq` via the chain helper / existing stamp rules.

### Out of scope

- Dispatcher (18), bulk (19), attachments (20), goal-loop judge (24), swarm template (25) beyond sharing the chain helper, inventing generate timeouts/token caps, service-side LLM, fuzzy project match, hardcodes, lint silencing.

## Open Questions

None. Wire shapes, marker command, tempId→index mapping, generate JSON contract, auto-decompose seed/create-only trigger, UI labels, concurrent eligibility, and mandatory triage events are decided above for proposal/design/specs.
