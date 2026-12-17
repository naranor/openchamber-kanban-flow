Order: in every group write tests first and observe expected red failures (`bun test <file>`), then implement until green; record every red run in `apply.md` (create the file in `0.1` before the first red run). Tick test-authoring tasks once red is observed — **except** non-change tests in `5.1` and confirmation-only `3.3`, which tick when green. Tick implementation only against explicit gates. Do not commit during intermediate tasks; final Phase C commit is `6.4` after `apply.md`/`verify.md` are complete.

Phases: Phase B (section `B` below) creates branch `kanban-21-idempotent-create` and commits planning artifacts. Phase C = sections `0`–`6` on that branch (no git worktree). Phase D = section `7` on `master`. Commits: Phase B planning, `6.4` feat, `7.3` chore.

One Shell call = one command (PowerShell, no `&&` / `;` / pipelines). Every Shell needs `required_permissions: ["all"]` and `block_until_ms >= 90000`.

Dirty-file rule (user-approved for this SFF run): ignore and never stage modified `openspec/goals/hermes-kanban-board/queue.md`, anything under `dev/**`, untracked `.agents/skills/*`, `.cursor/rules/simple-cli-commands.mdc`, untracked `openspec/changes/archive/**/.openspec.yaml`, untracked `test-out.xml`. Stop ONLY if unexpected dirty file appears inside `src/`, `tests/`, or `panel/` that this change did not touch. Stage ONLY explicit pathspecs for this change. Never stage `.openspec.yaml` under the change dir. Never `git add` a whole change directory without excluding that file.

Purity / contracts:
- Domain: zero `document`/`window`/`Date`/`crypto`/`randomUUID`/`toISOString`/`@openchamber/sdk`; no FS imports.
- Guests via `host.serviceRequest` + `boardSlug`; service injects create `id`/`nowIso` only on actual creates.
- No length/alphabet cap on idempotency keys; no lint silence/`--no-verify`/push/PR/worktree/dotfile staging.
- Guest UI MUST omit the key; plugin MUST accept optional `idempotencyKey`.
- Replay: no write, no emit, no wake, no `notice`; HTTP full journal + top-level `cardId`.

Exact strings (tests MUST match verbatim):
- `Card title is required`
- `Unknown column: <columnId>`
- `Invalid apply wire`
- `Invalid board payload in storage`
- `boardSlug is required`
- `Board not found: <slug>` (living archived/unknown pattern)
- `Board document is missing; open the board once to migrate`

## B. Phase B (planning commit)

- [x] B.1 On integration branch (`master`), confirm dirty set is only the foreign allowlist above plus this change’s planning files under `openspec/changes/kanban-21-idempotent-create/` (no unexpected `src/`/`tests/`/`panel/`). Baseline product tests are the living suite on `master` @ planning HEAD; foreign dirty does not block this SFF (explicit user override).
- [x] B.2 `git checkout -b kanban-21-idempotent-create`.
- [x] B.3 Stage **explicit file pathspecs** under `openspec/changes/kanban-21-idempotent-create/` (brainstorm/proposal/design/specs/**/tasks/plan — never `.openspec.yaml`); commit why these specs exist (planning commit).

## 0. Pre-flight

- [ ] 0.1 Confirm HEAD is branch `kanban-21-idempotent-create` (no worktree). Stop if unexpected dirty paths under `src/`/`tests/`/`panel/`. Create `apply.md` stub (branch, no worktree, empty red→green log). Baseline `bun test` exit 0; record baseline in `apply.md`.

## 1. Domain create + applyBoardCommand replay + deleteCard map clear

- [ ] 1.1 Write tests (red): `CreateCardInput` optional `idempotencyKey`; keyed miss records null-prototype own entry `trimmedKey → id`, replaces a prior value for that key, preserves other entries plus `userLabel`/`filters`/`autoDecompose`/dispatcher caps/`maxAttachmentBytes`, and the new card has **no** idempotency field; unkeyed create preserves existing map; blank or absent key = no map write (domain does **not** accept `null`; `null`→absent stays in §3.1 / §4.1 only); `applyBoardCommand` keyed hit with a different non-empty title and a different known column does **not** throw, returns that same board (stored title and column unchanged), `events: []`, no `card.created`; empty title / unknown column still throw before hit; case `Ab`≠`ab`; trim `"  k1  "` matches `k1`; `deleteCard` (in `src/domain/deleteCard.ts`) removes every entry whose value is the deleted id, omits `idempotencyKeys` when none remain, keeps other keys, and a later create with the freed key records a **new** id distinct from the deleted id and appends one `card.created`; domain purity.
- [ ] 1.2 Implement domain until green (`board.ts` create/map; `deleteCard.ts` reclaim; `events.ts` hit before mutating create).

## 2. Store round-trip for idempotencyKeys

- [ ] 2.1 Write tests (red): serialize omit empty/absent; round-trip own keys including `__proto__` name with null prototype; reject array/non-object/non-string values; reject a key or value that is empty after `trim()` **or** not equal to its own `trim()` (including `"  k1  "` / `"  id  "`), same `Invalid board payload in storage`; serialized tasks omit any idempotency field; only the board object carries `idempotencyKeys`; other board field whitelist preserves map across unrelated commands’ serialize path.
- [ ] 2.2 Implement store parse/serialize until green.

## 3. Service create replay + cardId response + multi-board

- [ ] 3.1 Write tests (red): every success is 200 with top-level `cardId` equal to the created id (unkeyed and first keyed; that id is `tasks[0]` because the card is prepended) or the mapped id (replay). On the replay fixture, `cardId` is `c1`, not `tasks[0]` (`c2`) and not a stale id. Unkeyed and first keyed create: one write, one `card.created`, one `kanban-flow.board-changed`; enqueue claim+stale whenever the new card’s column is `ready` (living `wakeModeAfterApply` / `schedulePass` — do **not** gate enqueue on `maxConcurrentRunning` or free capacity); a create into `todo` still writes and emits and does not wake. Replay `k1→c1` (`c1` edited, later card `c2` prepended) with another non-empty title and column `ready`: return inside mutex after board resolution and **before** `wireCommand`/`newId`/`nowIso`/`createCard`; body is `boardDocumentResponse(loaded entry)` plus `cardId`=`c1` not `c2`; stored title and column unchanged; catalog bytes unchanged; `events` are the pre-replay full journal, not `[]`; no `notice`; no emit; no claim and no stale pass. A second replay whose mapped card is already in `ready` and whose request `columnId` is `ready` enqueues neither claim nor stale. `"  k1  "` hits `k1`; `Ab` and `ab` are two cards. Missing, `null`, and `"  "` are absent: two creates yield two ids and no blank map entry. For `createCard` only, this order (and it moves the living id/nowIso check to after board resolution): (1) empty `boardSlug` → `400` `boardSlug is required`; missing catalog → `404` `Board document is missing; open the board once to migrate`; unknown or archived slug → `404` `Board not found: <slug>` — these three win over guest id/nowIso, a non-string key, title, and column; (2) guest `id` or `nowIso` → `400` `Invalid apply wire`, then any other non-string key → `400` `Invalid apply wire` — both win over blank title and unknown column, no write, no emit, even if the key is mapped; (3) blank title → `Card title is required`, then unknown column → `Unknown column: <columnId>`, board and map unchanged, not 200; (4) only then key lookup. Stale `k1→gone` and `k2→c2`: success stores `k1→` new id, keeps `k2`, `cardId` is the new id; `writeDocument` failure after that miss leaves `k1→gone` and `k2→c2` and no new card. Decompose child creates omit `idempotencyKey`. `APPLY_TYPES` length stays 30. Multi-board (same red suite): key `shared` on board `alpha` then on board `beta` creates two card ids and two own map entries; neither task list contains the other card; replay `shared` on `alpha` returns `alpha`'s `cardId` and leaves `beta`'s tasks and `idempotencyKeys` byte-identical; unknown/archived slug does not read another board’s map.
- [ ] 3.2 Implement `src/service/**` until green; rebuild `service/main.js`. For non-`createCard` commands keep living early id/nowIso reject. For `createCard`: after `openCatalog` + slug/catalog/404 resolution, then id/nowIso reject, then key normalize, then title/column, then hit return before `nowIso()`/`newId()`/`wireCommand`/`createCard`/write/emit/wake with `boardDocumentResponse` + `cardId` and no `notice`; miss path passes trimmed key via `wireCommand` and sets top-level `cardId` on success.
- [ ] 3.3 Re-run the multi-board assertions from 3.1. Implement only if one is still red. If 3.2 already turned them green, tick 3.3 on that green run and do not require another red.

## 4. Plugin kanban_create optional key

- [ ] 4.1 Write tests (red): schema accepts optional `idempotencyKey`; forwards trimmed; omits when missing, `null`, or blank after trim (`null` is omit, not `Invalid apply wire`); non-string number → error content `Invalid apply wire` without POST; success content includes `cardId`; replay with the same key and a different non-empty title returns the prior `cardId` and the content is not only a `notice`; blank boardSlug/title/unknown column living rejects unchanged.
- [ ] 4.2 Implement plugin until green; rebuild `plugin/index.js`.

## 5. UI non-change + purity + format

- [ ] 5.1 Write tests (expected green): create form still title-only (no key control) on panel/page inventory; guest `onCreateCard` wire omits `idempotencyKey`; create success whose body includes top-level `cardId` still deserializes and `renderBoard` receives that board. Open panel subscribed to `kanban-flow.board-changed`: a keyed replay that does not emit does not call `setBadge`, does not `storage.set` `kanban-flow.unread-cursors`, and does not call `onTriageDecompose` or `host.generate`, even when the journal already contains `card.created` and the board has `autoDecompose` — do **not** drive that replay through `applyAndSave` (that path still badges after a successful create response). A first create still emits once and the subscription reloads.
- [ ] 5.2 Confirm no UI field added; `bun test` + `bun run format` + `bun run typecheck` + `bun run lint` green (rebuild `panel/*` only if needed).

## 6. Apply / verify / Phase C commit

- [ ] 6.1 `bun run check` exit 0 on the feature branch.
- [ ] 6.2 Finalize `apply.md` red→green log. Downstream notes: recommend optional user-approved key length cap — not installed; slice 22+ unchanged.
- [ ] 6.3 Write `verify.md` Purpose covering all modified capabilities; tick checkboxes; `openspec validate kanban-21-idempotent-create`.
- [ ] 6.4 `bun run build`; confirm rebuilt artifacts as needed; stage **explicit file pathspecs only** under `src` `tests` `panel` (if touched) and planning/apply/verify under `openspec/changes/kanban-21-idempotent-create` (**never** `.openspec.yaml`) plus `package.json` / `service` / `plugin` / `scripts` only if changed; commit `feat(kanban-21): idempotent create with optional key`.

## 7. Phase D (master)

- [ ] 7.1 Two Shell calls, no semicolon: first `git checkout master`. Then `git merge --no-ff kanban-21-idempotent-create -m "Merge branch 'kanban-21-idempotent-create'"`.
- [ ] 7.2 `openspec archive kanban-21-idempotent-create --yes`; replace TBD Purpose in synced specs with Purpose from `verify.md`; confirm living specs reflect optional key, `cardId`, replay no-write.
- [ ] 7.3 Stage explicit paths under `openspec/specs` and `openspec/changes` for this archive only (never foreign files; never new `.openspec.yaml` if untracked foreign); commit `chore(kanban-21): sync specs and archive change`; `bun run check` green on master.
