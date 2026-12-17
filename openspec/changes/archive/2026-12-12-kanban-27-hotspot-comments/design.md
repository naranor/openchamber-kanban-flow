# Design — kanban-27-hotspot-comments

Living `APPLY_TYPES` length **35** → **36** with exactly `ensureHotspotFileCard`.

## 1. Hotspot parse (domain, exported)

```ts
const HOTSPOT_PREFIX = 'hotspot:'; // exact, case-sensitive

function hotspotPathFromCommentText(text: string): string | undefined {
  if (!text.startsWith(HOTSPOT_PREFIX)) return undefined;
  const path = text.slice(HOTSPOT_PREFIX.length);
  return path.trim() === '' ? undefined : path;
}
```

- Store comment `text` unchanged on `addComment` / `addAgentComment`.
- `hotspotPathsOnBoard(board)`: count occurrences per path across all tasks’ comments (human + agent).
- `hotspotPathsEligibleForAction(board)`: paths with count ≥ 2.
- `findHotspotFileCardId(board, path)`: first task where `title === path && description === path` (search order: `board.tasks` array order).

No DOM/sdk/Date in domain helpers beyond existing command patterns.

## 2. Threshold and UI

When painting card detail on a surface holding board state `B`:

1. Compute `eligible = hotspotPathsEligibleForAction(B)`.
2. For current card, collect hotspot paths from its comments ∩ `eligible`.
3. For each such path (stable order: first-seen in comment list order), render action button «завести карточку на файл» with `data-testid="hotspot-file-action"` and a `data-hotspot-path` attribute holding the verbatim path (for tests).
4. `paintCommentList`: if `hotspotPathFromCommentText(comment.text)` defined, add class `card-comment-hotspot` on item and `data-testid="hotspot-comment"`.

Confirm → `handlers.onEnsureHotspotFileCard(path)` → service apply → on 200 with `cardId`, `openDetail(cardId)`.

CSS in `panel/style.css`: `.card-comment-hotspot`, `.hotspot-file-action` (and nested hooks as needed).

## 3. Service composite `ensureHotspotFileCard`

Wire shape: `{ type: 'ensureHotspotFileCard', input: { path: string } }`.

Validation (before expand):

- `path` must be present, typeof string, `path !== ''` (empty string rejected — use living invalid wire / throw pattern consistent with other composites).

Under apply mutex on active board:

1. If `findHotspotFileCardId(board, path)` → `response(200, { ...boardDocumentResponse(...), cardId })` with **no** `writeDocument`, **no** emit (mirror `decomposeTriageCard` idempotent no-op semantics).
2. Else `commands = expandEnsureHotspotFileCard(board, path, nowIso, newId)`:

```ts
// src/service/hotspotWire.ts (or domain export used by service)
[
  { type: 'createCard', input: { columnId: 'triage', title: path, id, nowIso, idempotencyKey: `hotspot-file:${path}` } },
  { type: 'updateCard', input: { id, title: path, description: path, priorityText: '', nowIso } },
]
```

3. `applyBoardCommandChain` → one write helper → one emit → response includes `cardId` of created/updated card.

If idempotency map already maps `hotspot-file:${trimmedKey}` to an existing task id, living `createCard` short-circuit may apply inside chain; composite pre-check still prefers title+description match for “open existing” UX.

Composite handled in same `if` branch as `applySwarmTemplate` / triage composites; **not** in `wireCommand`.

## 4. BoardHandlers / boardReady

- Add `onEnsureHotspotFileCard(path: string): Promise<{ board: BoardState; cardId: string }>` (or resolve board after apply parsing response).
- `applyAndSave` posts `{ type: 'ensureHotspotFileCard', input: { path } }` without guest `nowIso`.
- Zero `saveBoard(` remains.

## 5. Preserve lineage

`addComment` / `addAgentComment` use `{ ...old, comments: [...] }` — must not drop optional card fields. Add/extend regression tests alongside hotspot tests.

File card create omits tenant/skills/model/goal/pr keys (minimal triage).

## 6. APPLY_TYPES and tests

Append `'ensureHotspotFileCard'` to `APPLY_TYPES`. Update `tests/service.test.ts`, `tests/swarmTemplateService.test.ts`, `tests/prCompletionContractService.test.ts`, `tests/goalLoopService.test.ts` length assertions **35 → 36**.

## 7. Plugin / agent

No new plugin tool. Agent may still append `hotspot:…` via existing comment apply paths. Optional `kanban_show` hotspot awareness **not** required.

## 8. Non-goals

Path normalize; trimming paths for equality; inventing default column other than `triage`; second apply type; guest capabilities; limits on hotspot count.