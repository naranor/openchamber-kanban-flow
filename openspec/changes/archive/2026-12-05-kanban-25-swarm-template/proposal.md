## Why

Queue entry 25 needs one swarm template action that creates a completed root, parallel workers, a verifier gated on the workers, and an assembler gated on the verifier — with zero half-created cards when any named project is missing. Queue «без родителей между собой» forbids worker↔worker edges only; this change locks root→worker parents so the four-level DAG stays consistent with root-in-`done` keeping workers `ready`. Without an atomic composite apply, sequential creates leave broken DAGs under the sole-writer service.

## What Changes

**Swarm template composite apply**
- From: No board action that fans out a four-level swarm DAG; create+link only via triage decompose or manual UI; no swarm event; APPLY_TYPES length 34.
- To: Guest form «Шаблон swarm» (`data-testid="swarm-template"`, board chrome on panel and page; default N=1 with add/remove worker rows) resolves project names via `ProjectsState` + `resolveProjectName` (same Error strings as triage decompose), then one `applyAndSave` with wire `applySwarmTemplate`. Service validates titles non-blank, `workers.length >= 1`, and non-blank assignee ids **before** the chain (400 Invalid apply wire / named expand errors); injects `nowIso`/`newId`; expands through `applyBoardCommandChain` + one write/emit: root `createCard`(`done`) → `updateCard`(`title: rootTitle.trim()`, `description: rootDescription`, `priorityText: ''`) → N workers `createCard`(`ready`, `parentIds:[root]`) + `setCardAssignee` → verifier `todo` with worker parents + assignee → assembler `todo` with verifier parent + assignee → journal-only `recordSwarmTemplateApplied`. Create-time `parentIds` only. APPLY_TYPES 34→35; composite list gains `applySwarmTemplate` beside triage composites. Guest form MUST NOT send `tenant` (optional `tenant` only on forged/service wire for tests). Mid-chain / pre-chain failure → document unchanged. Duplicate submit: UI disables until resolve. No persistent swarm mode.
- Reason: Queue §25 atomicity + archived 08/17 chain obligation + ProjectsState gate.
- Impact: Non-breaking additive.

**Preserve lineage fields**
- From: Create/assignee/update already preserve tenant/pin/goal per slices 22–24.
- To: Swarm uses those primitives only; never sets goal or pin; when wire omits `tenant`, slice-22 inheritance along `parentIds` applies (root first, then children). Created cards MUST omit goal/pin keys. After apply, root `done` then workers with closed parent MUST persist `ready`.
- Reason: Downstream note from kanban-24; no invented pin/goal inherit.
- Impact: Non-breaking; requirements restated on touched capabilities.

## Capabilities

### New Capabilities

- `swarm-template`: Swarm form UX (both surfaces, testids, default N=1, add/remove workers, busy/disable, `div.swarm-template-error`), guest project gate, composite expand topology, journal event + timeline label, multi-board stale handling.

### Modified Capabilities

- `board-service`: APPLY_TYPES 34→35 with `applySwarmTemplate`; expand via `applyBoardCommandChain` like triage composites; inject `nowIso`/`newId`; pre-chain wire validation (titles, N≥1, blank assignees).
- `board-persistence`: +1 domain primitive `recordSwarmTemplateApplied`; event `card.swarm_template_applied` parse/serialize; `deleteCard` MUST prune deleted ids from that event’s `workerIds` / verifier / assembler fields (and drop/clear when root deleted) analogous to triage decomposed pruning; timeline label for the event.
- `board-dispatcher`: `wakeModeAfterApply('applySwarmTemplate', …)` MUST return `claim+stale` when the apply increases ready-eligible cards (workers in `ready`); enumerate in wake matrix.
- `card-creation`: Swarm expand creates via existing `createCard` + create-time `parentIds`; scenario root `done` then worker `ready`+`parentIds:[root]` → persisted `ready`; no description on create.
- `card-editing`: Root shared note via chained `updateCard` with title+description+empty priorityText.
- `card-assignee`: Swarm expand uses `setCardAssignee` for workers/verifier/assembler.
- `card-dependencies`: Topology uses create-time parents; after apply ordinary gates; no swarm mode.
- `multi-board`: Swarm apply scoped by `boardSlug`; stale in-flight response ignored after selection change; form abandoned on switch.
- `live-board`: Board-chrome placement + CSS for swarm form / `.swarm-template-error` (both surfaces); BOARD_COLUMNS unchanged.
- `triage-orchestration`: Reuse `resolveProjectName` / ProjectsState gate messages; no triage behavior change.
- `goal-loop`: Swarm MUST NOT set goal fields on created cards.

## Impact

- `src/domain` (record command + event + delete prune), `src/service` (expand + APPLY_TYPES + wake), `src/store` (event parse), `src/ui` / `panel/style.css` (form), tests; rebuild panel/page/service bundles (`bun run build` may also rebuild plugin with no tool surface change).
- Lineage: 11 sole writer, 15 multi-board, 6/17 ProjectsState, 17 `applyBoardCommandChain`, 18 dispatcher wake, 22–24 preserve tenant/pin/goal.
- Non-goals: agent `kanban_swarm*` tool; service project catalog lookup; N sequential applies; max-N cap; session-prompt changes; persistent swarm mode; push/PR/worktree.
