Order: in every group write tests first and observe expected red failures (`bun test <file>`), then implement until green; record every red run in `apply.md`. Tick test-authoring tasks once red is observed. Tick implementation only against explicit gates. Do not commit during intermediate tasks; final Phase C commit is `7.4` after `apply.md`/`verify.md`.

Phases: Phase C = sections `0`–`7` on branch `kanban-14-block-unblock` (no git worktree). Phase D = section `8` on `master`.

One Shell call = one command (PowerShell, no `&&` / `;` / pipelines). Every Shell needs `required_permissions: ["all"]` and `block_until_ms >= 90000`.

Dirty-file rule: ignore and never stage modified `openspec/goals/hermes-kanban-board/queue.md`, anything under `dev/**`, `.agents/**`, `.cursor/**`, untracked `openspec/changes/archive/**/.openspec.yaml`, untracked `test-out.xml`. Stop ONLY if unexpected dirty file appears inside `src/`, `tests/`, or `panel/` that this change did not touch. Stage ONLY explicit pathspecs for this change.

Purity (comments included):
- Domain: zero `document`/`window`/`Date`/`crypto`/`randomUUID`/`toISOString`/`@openchamber/sdk`.
- `boardReady.ts`: **zero** `saveBoard(`; no guest clocks/ids on apply wire; service injects `nowIso`.
- `surfaceRenderer.ts` / `cardEvents.ts`: keep banned-regex and `focus(` contracts; exclude `.card-block` / `.card-block-prompt` from base allowed-controls like session/review/runs/deps; update `tests/support/panel.ts` filters accordingly.
- Service: exactly one document write helper; mutex; Bearer on all routes; `APPLY_TYPES` length **18**.
- Plugin: self-contained; tool count **10**; discovery unchanged; local blank reason / invalid type reject before HTTP.
- Never overload `completionSummary` / review / handoff fields for block reason; no unapproved limits/defaults/lint silence/`--no-verify`/push/PR/worktree.

## 0. Pre-flight

- [x] 0.1 On branch `kanban-14-block-unblock` (no worktree): unexpected dirty paths under `src/`/`tests/`/`panel/` absent; change dir present; baseline `bun test` exit 0; record baseline in `apply.md`.

## 1. Domain blockCard / unblockCard / complete clear / events

- [x] 1.1 Write/extend domain tests (red) in `tests/blockUnblockDomain.test.ts` plus extend `tests/boardPersistenceDomain.test.ts`, `tests/cardMove.test.ts`, `tests/runHistoryDomain.test.ts`, `tests/reviewHandoffDomain.test.ts` as needed:
  - Validation order + exact errors (`Block reason is required`, `Invalid block type`, `Card is already blocked`, `Card cannot be blocked from Done or Archived`, `Card must be in Blocked to unblock`, `Card not found: …`).
  - Omit type ≡ `needs_input`; first reason R → blocked count=1; same R after unblock → triage; `"wait"` vs `" wait "` different; different S after unblock → blocked count=1.
  - dependency + open parents → todo, memory preserved, no `card.blocked`, abandoned if leave running; dependency + closed parents → needs_input blocked (or triage if same-reason).
  - Unblock destinations: review (from-review + closed parents, no reviewSummary restore); ready; todo including from-review + open parents; keep reason+count; omit type/from-review.
  - Typed block from running → attempt blocked + summary=reason; already-in-triage same reason; block from review omits reviewSummary.
  - `completeCard` clears all block keys (including from blocked); `returnFromReview` / `heartbeatCard` / `setBoardFilters` / `linkCardParent` / comments / plain `moveCard` / `unblockCard` do not reset `blockRetryCount`.
  - Raw move to blocked no summary/no retry fields; raw out of blocked no `card.unblocked`, memory kept; later same-reason typed block still → triage.
  - `CONFIRMED_MOVE_COLUMNS` deep-equals `['done','archived']`; `moveNeedsConfirmation('blocked') === false` (update living `tests/cardMove.test.ts`).
  - `BoardCommand` discriminant count **18**; `applyBoardCommand` orders for typed block, dependency→todo, unblock; barrel exports; domain purity.
- [x] 1.2 Implement domain + `applyBoardCommand` + event kinds + `CONFIRMED_MOVE_COLUMNS` until domain/`cardMove` tests + `bun run lint` green.

## 2. Store parse/serialize + cardEvents

- [x] 2.1 Store/event tests (red) in `tests/boardPersistenceStore.test.ts` (and source suite as needed): canonical key order after `runAttempts` before `parentIds`; pairing invariant; reject `blockType`/`blockedFromReview` when column ≠ `blocked`; round-trip + malformed `card.blocked`/`card.unblocked` → `Invalid event record: malformed fields`; labels `Blocked (…): …` / `Blocked → triage: …` / `Unblocked → …` / `Run ended (blocked): <summary>`; `eventsForCard` includes new kinds; adjust `tests/boardPersistenceSource.test.ts` if `cardEvents.ts` needs `'blocked'` literals for labels.
- [x] 2.2 Implement store + `cardEvents.ts` until green + lint.

## 3. Service allowlist / wire / show

- [x] 3.1 Service tests (red): `APPLY_TYPES` length 18; `blockCard`/`unblockCard` wire exact keys; blank reason → domain `Block reason is required`; extra keys → `Invalid apply wire`; successful `blockCard`/`unblockCard` → 200 + persist + emit; show JSON optional block fields; mutex/Bearer/404 unchanged.
- [x] 3.2 Implement `src/service` → rebuild `service/main.js`; service tests + lint green.

## 4. Plugin tools (before UI)

- [x] 4.1 Plugin tests (red) in `tests/plugin.test.ts`: exactly 10 tool ids; `kanban_block` / `kanban_unblock` success apply; blank reason local `Block reason is required`; invalid type local; `kanban_unblock` on non-blocked → `Card must be in Blocked to unblock`; `kanban_move`→blocked names `kanban_block`; source blocked names `kanban_unblock`; archived permanent not-available (no slice-14 deferral); show order review → block → run attempts; `kanban_complete` from blocked clears block memory; discovery failures unchanged.
- [x] 4.2 Implement `src/plugin/index.ts` → `plugin/index.js`; plugin tests green.

## 5. Guest UI + boardReady handlers

- [x] 5.1 Panel/page tests (red) primarily in `tests/movePrompt.test.ts`, `tests/moveButtons.test.ts`, `tests/cardDrag.test.ts`, `tests/cardDetail.test.ts` / `tests/cardEditing.test.ts`, `tests/support/panel.ts`, plus style suites:
  - `CONFIRMED_MOVE_COLUMNS` / UI confirm path only `done`+`archived` for former blocked/archived confirms; drag **and** Move-to → blocked opens `div.card-block-prompt` not move confirm; default type select `needs_input`; UI always sends selected `blockType`; blank reason stays in prompt.
  - Unblock always when column blocked (including raw-blocked without memory); leave blocked via Unblock only; drop from blocked refused for generic move; complete-to-done still allowed.
  - `section.card-block` after runs when memory set; edit mode omits block UI; Escape complete→review→block→move; `holdsDrafts`/`canMove` include blockPrompt/blockBusy/unblock in-flight; Close clears prompt.
  - Column header `Blocked <n>` has no reason / no prompt (`board-columns`).
  - Timeline shows block/unblock labels; CSS contract for `.card-block-prompt` / `.card-block-prompt-type` / `.card-block-prompt-reason` / `.card-block-prompt-error` + coarse min-height; allowed-controls exclude `.card-block`/`.card-block-prompt`; both surfaces; zero `saveBoard(`.
- [x] 5.2 Implement `boardReady.ts` + `surfaceRenderer.ts` (+ CSS) until guest suites + lint green; rebuild `panel/*.js` after plugin green.

## 6. Purity, format, full suite

- [x] 6.1 Re-run purity/source/style suites covering domain purity, zero `saveBoard(`, allowed-controls exclusions for block UI, CSS contracts, and `boardPersistenceSource` adjustments; exit 0.
- [x] 6.2 `bun test` + `bun run format` + `bun run typecheck` + `bun run lint` green.

## 7. Apply / verify / Phase C commit

- [x] 7.1 `bun run check` exit 0 on the feature branch (includes build of panel/service/plugin).
- [x] 7.2 Write `apply.md` (branch, no worktree, red→green log). Downstream notes: 15 multi-board; 18 dispatcher park uses same block semantics later.
- [x] 7.3 Write `verify.md` with Purpose text for new/changed specs; tick checkboxes; `openspec validate kanban-14-block-unblock`.
- [x] 7.4 Confirm `panel/*.js`, `service/main.js`, `plugin/index.js` rebuilt; stage explicit non-dotfile pathspecs under `src` `tests` `panel` `openspec/changes/kanban-14-block-unblock` (never `.openspec.yaml`) plus `package.json` / `service` / `plugin` / `scripts` only if changed; commit `feat(kanban-14): typed block unblock and agent tools`.

## 8. Phase D (master)

- [x] 8.1 `git checkout master`; `git merge --no-ff kanban-14-block-unblock -m "Merge branch 'kanban-14-block-unblock'"`.
- [x] 8.2 `openspec archive kanban-14-block-unblock --yes`; replace TBD Purpose in new main specs from verify.md.
- [x] 8.3 `git add openspec/specs openspec/changes` (never queue.md / `.agents/**` / `.cursor/**` / archive yaml / `test-out.xml` / `dev/**`); commit `chore(kanban-14): sync specs and archive change`; `bun run check` green on master.
