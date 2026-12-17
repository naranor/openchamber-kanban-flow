Order: in every group write tests first and observe expected red failures (`bun test <file>`), then implement until green; record every red run in `apply.md` (create the file in `0.1` before the first red run). Tick test-authoring tasks once red is observed — **except** confirmation-only tasks noted below, which tick when green. Tick implementation only against explicit gates. Do not commit during intermediate tasks; final Phase C commit is `7.4` after `apply.md`/`verify.md` are complete.

Phases: Phase B (section `B` below) creates branch `kanban-23-card-runtime-pin` and commits planning artifacts. Phase C = sections `0`–`7` on that branch (no git worktree). Phase D = section `8` on `master`. Commits: Phase B planning, `7.4` feat, `8.3` chore.

One Shell call = one command (PowerShell, no `&&` / `;` / pipelines). Every Shell needs `required_permissions: ["all"]` and `block_until_ms >= 90000`.

Dirty-file rule (user-approved for this SFF run): ignore and never stage modified `openspec/goals/hermes-kanban-board/queue.md`, anything under `dev/**`, untracked `.agents/skills/*`, `.cursor/rules/simple-cli-commands.mdc`, untracked `openspec/changes/archive/**/.openspec.yaml`, untracked `test-out.xml`. Stop ONLY if unexpected dirty file appears inside `src/`, `tests/`, or `panel/` that this change did not touch. Stage ONLY explicit pathspecs for this change. Never stage `.openspec.yaml` under the change dir.

Purity / contracts:
- Domain: zero `document`/`window`/`Date`/`crypto`/`randomUUID`/`toISOString`/`@openchamber/sdk`; no FS imports.
- Guests via `host.serviceRequest` + `boardSlug`; sole writer = service; `sessions.start` only in `src/service/**`.
- Empty pin = omit overrides on start (no invented model/variant/agent/skills).
- Skills via `buildSessionStartPromptWithPin` header; model via `sessions.start` optional `model` (`` `${provider}/${model}` `` when both).
- Unpinned manual Start = guest worktree; pinned = `POST /v1/session/start`.
- `updateCard` preserves `tenant` and all other keys when pin keys absent.
- No domain length caps; no lint silence/`--no-verify`/push/PR/worktree/dotfile staging.
- Replay ignores pin fields; triage children omit pin.

Exact strings (tests MUST match verbatim):
- `Skill name must be a single line`
- `Model provider requires model`
- `Model must not contain '/' when provider is set`
- `Invalid apply wire`
- `Invalid task record: malformed fields`
- `boardSlug is required`
- `Card not found: <id>`
- Living session-start / attach oversize messages unchanged in wording

## B. Phase B (planning commit)

- [x] B.1 On integration branch (`master`), confirm dirty set is only the foreign allowlist above plus this change’s planning files under `openspec/changes/kanban-23-card-runtime-pin/` (no unexpected `src/`/`tests/`/`panel/`).
- [x] B.2 `git checkout -b kanban-23-card-runtime-pin`.
- [x] B.3 Stage **explicit file pathspecs** under `openspec/changes/kanban-23-card-runtime-pin/` (brainstorm/proposal/design/specs/**/tasks/plan — never `.openspec.yaml`); commit why these specs exist (planning commit).

## 0. Pre-flight

- [x] 0.1 Confirm HEAD is branch `kanban-23-card-runtime-pin` (no worktree). Stop if unexpected dirty paths under `src/`/`tests/`/`panel/`. Create `apply.md` stub (branch, no worktree, empty red→green log). Baseline `bun test` exit 0; record baseline in `apply.md`.

## 1. Domain pin + WithPin prompt + updateCard

- [x] 1.1 Write tests (red): `TaskCard` optional `skills`/`model`/`modelProvider`; `updateCard` absent preserves (incl. `tenant`); clear model clears provider; newline skill → `Skill name must be a single line`; provider without model → `Model provider requires model`; model with `/` + provider → `Model must not contain '/' when provider is set`; `CardUpdatedField`/`CARD_UPDATED_FIELDS` order after `tenant`; pin-only edit grows `card.updated`/`changedFields`; skills positional compare; `createCard` optional pin with same rules, absent → omit (no parent inherit); `addComment`/move/link/unlink/assignee/block/unblock preserve pin; `buildSessionStartPromptWithPin` header + equals living when no skills; domain purity.
- [x] 1.2 Implement domain (`board.ts`, `events.ts`, barrel) until green.

## 2. Store round-trip

- [x] 2.1 Write tests (red): serialize keys `…, attachments, tenant, skills, model, modelProvider`; reject empty skills/`[]`, whitespace model, provider-without-model, model-slash+provider (`Invalid task record: malformed fields`); preserve pin across unrelated serialize paths.
- [x] 2.2 Implement `boardRepository.ts` until green.

## 3. Service starter + dispatcher + session/start route

- [x] 3.1 Write tests (red): `ServiceSessionStartInput` optional `model`; starter passes/omits model and never sets `variant`/`agent`; model >256 after trim fails; `PreparedClaim` freezes WithPin prompt + model and after prepare pin edit still uses frozen values; dispatcher bounds use guest attach limits (not `SERVICE_PROMPT_MAX` alone); dispatcher `sessions.start` gets mapped model; `POST /v1/session/start` auth/body/reload/revalidate/bounds; unknown boardSlug 404; unknown card; failure stays ready; show JSON includes pin when present and omits when absent; apply wire pin + `Invalid apply wire`; create-wire pin; replay ignores pin.
- [x] 3.2 Implement `src/service/**` (`hostSessions.ts`, `dispatcher.ts`, `app.ts`) until green; rebuild `service/main.js`.

## 4. Plugin

- [x] 4.1 Write tests (red): `kanban_create` optional pin (omit→omit, no inherit); `kanban_show` lines `Skills: a, b` / `Model:` / `Model provider:` when present and omits those lines when absent.
- [x] 4.2 Implement plugin until green; rebuild `plugin/index.js`.

## 5. UI detail pin + boardReady dual Start

- [x] 5.1 Write tests (red): detail skills/model/provider fields on both surfaces; clear sends null; running edit no session APIs; unpinned Start still `host.startSession`+worktree with living warnings and clears `dispatchFailureCount`; skills-only (no model) and model pin both use `POST /v1/session/start` only `{ boardSlug, cardId }` (no guest startSession); pinned success omits sent/linked warning and clears `dispatchFailureCount`; pinned Phase 2 fail stays ready; Phase 3 orphan names sessionId/directory; create form title-only.
- [x] 5.2 Implement `surfaceRenderer.ts`, `boardReady.ts` until green; rebuild `panel/main.js` and `panel/page.js`.

## 6. Cross-cutting + format

- [x] 6.1 Write/adjust tests (red or confirm green): triage specify preserves pin / decompose children omit; bulk survivor keeps pin; deleteCard removes pin with card; live-board pin edit no retarget + `card.updated`; oversize WithPin including parent-handoff body; multi-board session/start slug scope; journal accepts pin `changedFields`.
- [x] 6.2 Four separate Shell calls: `bun test`; then `bun run format`; then `bun run typecheck`; then `bun run lint` — all green.

## 7. Apply / verify / Phase C commit

- [x] 7.1 `bun run check` exit 0 on the feature branch.
- [x] 7.2 Finalize `apply.md` red→green log. Downstream: slice 24+ preserve pin; recommend optional user-approved pin length cap — not installed; SDK skills-on-start when available.
- [x] 7.3 Write `verify.md` Purpose covering all modified capabilities; tick checkboxes including manual-only note that post-create unknown-skill chat errors do not revert column (SDK gap); `openspec validate kanban-23-card-runtime-pin`.
- [x] 7.4 `bun run build`; stage **explicit file pathspecs only** under `src` `tests` `panel` (if touched) and planning/apply/verify under `openspec/changes/kanban-23-card-runtime-pin` (**never** `.openspec.yaml`) plus `package.json` / `service` / `plugin` / `scripts` only if changed; commit `feat(kanban-23): card skills and model runtime pin`.

## 8. Phase D (master)

- [x] 8.1 Two Shell calls, no semicolon: first `git checkout master`. Then `git merge --no-ff kanban-23-card-runtime-pin -m "Merge branch 'kanban-23-card-runtime-pin'"`.
- [x] 8.2 `openspec archive kanban-23-card-runtime-pin --yes`; replace TBD Purpose in synced specs with Purpose from `verify.md`; confirm living specs reflect runtime pin.
- [x] 8.3 Stage explicit paths under `openspec/specs` and `openspec/changes` for this archive only (never foreign files; never new `.openspec.yaml` if untracked foreign); commit `chore(kanban-23): sync specs and archive change`; `bun run check` green on master.
