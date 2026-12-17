## Why

Triage cards stay raw until a human rewrites them by hand, so agents cannot start from a clear single task or a parent/child graph. Queue entry 17 requires guest `host.generate` for «Уточнить» / «Разложить», an off-by-default auto-decompose switch for newly created triage cards, capability `model`, and agent tools that apply the same structured outcomes. Slices 8/9 already obligated 17/25 to chain `createCard`+`linkCardParent` in one atomic apply; slice 11 made the service the sole writer, so this change delivers that composition as one composite `POST /v1/apply` with contiguous `seq`.

## What Changes

**Triage specify and decompose (guest LLM)**
- From: No triage actions; no `host.generate`; capabilities `['sessions','prompt']`.
- To: On `triage` cards, «Уточнить» and «Разложить» call guest `host.generate` using the locked JSON contract in brainstorm §Guest generate contract. «Разложить» may parse to `kind: 'specify'` (no split → same path as «Уточнить»). For Разложить (manual/auto), `ProjectsState.status !== 'ready'` blocks generate (projects-not-ready). After parse, exact project-name match via ready `ProjectsState`; then one composite service apply. Model host errors (`NO_MODEL`/`MODEL_FAILED`/other), parse/shape errors, projects errors, wire validation, and chain aborts all leave the card in `triage`, show the reason, and write nothing. Package `openchamber.contributes.capabilities` becomes `['sessions','prompt','model']`. Service remains model-free.
- Reason: Queue 17 + goals design (open board owns the model).
- Impact: Non-breaking additive UX + capability; both surfaces.

**Atomic composite apply**
- From: One wire command per `POST /v1/apply`; no chain helper.
- To: Pure `applyBoardCommandChain`. `specifyTriageCard` and decompose `kind: 'specify'` expand to `updateCard` → `moveCard`(`todo`) → `card.triage_specified`. Decompose-with-children expands to optional parent `updateCard` → all `createCard`(+ optional `setCardAssignee`) → all `linkCardParent` → `setTriageDecomposedMarker` → parent `moveCard`(`todo`) → `card.triage_decomposed`. One document write; contiguous `seq`; guest one `applyAndSave` with required `boardSlug`. Apply mutex serializes; a later composite for a card that left `triage` fails eligibility with a named error and no write.
- Reason: Archived kanban-08/09 17/25 atomic composition under sole-writer service.
- Impact: Domain + service `APPLY_TYPES` (+3: specify, decompose, setBoardAutoDecompose); plugin reuses wires.

**Idempotent re-decompose**
- From: No marker.
- To: `triageDecomposedChildIds` set only when decompose creates ≥1 child. Repeat `kind: 'decompose'` with children while marker present → no-op (no new children, no parent/column change, no new events); UI/tool notice “children already created”. `kind: 'specify'` never sets/requires the marker. Marker round-trips in board JSON; show JSON / `kanban_show` include `triageDecomposedChildIds` when set (omit when absent). Board `autoDecompose` is not a per-card show field.
- Reason: Queue 17 re-decompose rule.
- Impact: Domain/store/show contract.

**Auto-decompose switch**
- From: No board auto-decompose field or chrome control.
- To: Optional `autoDecompose?: true` (absent = off); «Авторазложение» switch inside `section.board-filters` (after archived control). Create-only trigger (`card.created` / new task id in triage); move-into-triage never auto-decomposes. First settled load per `ready(host)`+selected slug seeds `knownTriageCardIds` with no orchestration — cards already in triage when the surface opens (including created while closed) are never auto-decomposed on that mount. Auto uses the same generate+composite pipeline as manual Разложить, serialized on existing `tail`. Closed surface does not generate. Event `board.auto_decompose_set`.
- Reason: Queue 17 manual-default + open-surface + “new cards” rule.
- Impact: Board document + board-filters chrome.

**Agent clarify / decompose tools**
- From: Ten plugin tools.
- To: Twelve tools. `kanban_clarify` → `specifyTriageCard`. `kanban_decompose` requires exactly one of (a) `title`+`description` → `kind: 'specify'`, or (b) non-empty `children`+`links` → `kind: 'decompose'`; otherwise tool error, no apply. No model in plugin.
- Reason: Queue 17 agent tools line.
- Impact: Plugin + agent-board-tools / board-service specs.

## Capabilities

### New Capabilities
- `triage-orchestration`: Guest `host.generate` specify/decompose contracts; composite specify/decompose apply paths; auto-decompose board setting and create-only trigger with first-load seed; re-decompose marker + no-op; project-name resolution; triage UI («Уточнить»/«Разложить»/«Авторазложение»); triage and auto-decompose events.

### Modified Capabilities
- `agent-board-tools`: Register `kanban_clarify` and `kanban_decompose` (XOR input); tool count twelve; show content includes `triageDecomposedChildIds` when set.
- `board-service`: Allowlist composite wire types + `setBoardAutoDecompose`; chain+single write; marker/autoDecompose document fields; show JSON optional `triageDecomposedChildIds`; service stays model-free (manifest `model` is guest-only, stated in board-columns).
- `board-persistence`: ADDED — `applyBoardCommandChain`; new event kinds; `triageDecomposedChildIds` / `autoDecompose` round-trip.
- `board-columns`: ADDED — `section.card-triage`; package capabilities `['sessions','prompt','model']`.
- `board-filters`: ADDED — «Авторазложение» switch placement and reload sync inside `section.board-filters`.
- `card-creation`: ADDED — create into `triage` may trigger auto-decompose on open surfaces when enabled (post-seed).
- `card-dependencies`: ADDED — decompose links compose through existing `linkCardParent` inside the chain.
- `card-assignee`: ADDED — decompose may `setCardAssignee` from resolved project id inside the chain.
- `card-editing`: ADDED — `DetailState.triageBusy` in `holdsDrafts`; detail DOM order session→card-triage→description; specify/decompose `updateCard` inside the chain; Close/Escape clears triage busy per locked guards.
- `card-move`: ADDED — mutating specify/decompose moves parent `triage` → `todo` inside the chain.
- `multi-board`: ADDED — all triage apply traffic remains `boardSlug`-scoped.
- `live-board`: ADDED — in-flight triage detail held like review/block open prompts across live reload.

## Impact

- `src/domain`, `src/store`, `src/service`, `src/host` (`generate.ts`), `src/ui` (`boardReady`, `surfaceRenderer`, filters), `src/plugin`, `package.json` capabilities, tests/support; rebuild `panel/*.js`, `service/main.js`, `plugin/index.js`.
- Non-goals: service-side LLM, dispatcher (18), bulk/delete marker cleanup (19), swarm template (25) beyond sharing the chain helper, fuzzy project match, invented generate token/time caps, foreign dirty staging.
