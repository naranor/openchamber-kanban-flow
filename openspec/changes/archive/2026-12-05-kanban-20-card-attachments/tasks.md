Order: in every group write tests first and observe expected red failures (`bun test <file>`), then implement until green; record every red run in `apply.md` (create the file in `0.1` before the first red run). Tick test-authoring tasks once red is observed. Tick implementation only against explicit gates. Do not commit during intermediate tasks; final Phase C commit is `6.4` after `apply.md`/`verify.md` are complete.

Phases: Phase B (section `B` below) creates branch `kanban-20-card-attachments` and commits planning artifacts. Phase C = sections `0`–`6` on that branch (no git worktree). Phase D = section `7` on `master`. Commits: Phase B planning, `6.4` feat, `7.3` chore.

One Shell call = one command (PowerShell, no `&&` / `;` / pipelines). Every Shell needs `required_permissions: ["all"]` and `block_until_ms >= 90000`.

Dirty-file rule (user-approved for this SFF run): ignore and never stage modified `openspec/goals/hermes-kanban-board/queue.md`, anything under `dev/**`, `.agents/**`, `.cursor/**`, untracked `openspec/changes/archive/**/.openspec.yaml`, untracked `test-out.xml`. Stop ONLY if unexpected dirty file appears inside `src/`, `tests/`, or `panel/` that this change did not touch. Stage ONLY explicit pathspecs for this change. Never stage `.openspec.yaml` under the change dir. Never `git add` a whole change directory without excluding that file.

Purity / contracts:
- Domain: zero `document`/`window`/`Date`/`crypto`/`randomUUID`/`toISOString`/`@openchamber/sdk`; no FS imports.
- Bytes NEVER in `host.storage` or board JSON; root SoT stays `board-document.json`.
- Guests via `host.serviceRequest` + `boardSlug`; service injects `nowIso`/attachment ids.
- No invented numeric default for `maxAttachmentBytes`; no lint silence/`--no-verify`/push/PR/worktree/dotfile staging.
- `deleteCard` GC via shared helper; bulk `gcWarning` is not a failure.

Exact strings (tests MUST match verbatim):
- `Board setting maxAttachmentBytes is required before attaching files`
- `Attachment exceeds maxAttachmentBytes (<n>)`
- `Attachment name is required`
- `Attachment name contains control characters`
- `Invalid contentBase64`
- `Attachment not found: <attachmentId>`
- `Attachment path escapes data directory`
- `maxAttachmentBytes must be a positive integer or null`
- `Invalid apply wire` (extra keys / guest nowIso/id on apply or attach-equivalent)

## B. Phase B (planning commit)

- [x] B.1 On integration branch (`master`), confirm dirty set is only the foreign allowlist above plus this change’s planning files under `openspec/changes/kanban-20-card-attachments/` (no unexpected `src/`/`tests/`/`panel/`). Baseline product tests are the living suite on `master` @ planning HEAD; foreign dirty does not block this SFF (explicit user override).
- [x] B.2 `git checkout -b kanban-20-card-attachments`.
- [x] B.3 Stage **explicit file pathspecs** under `openspec/changes/kanban-20-card-attachments/` (brainstorm/proposal/design/specs/**/tasks/plan later — never `.openspec.yaml`); commit why these specs exist (planning commit).

## 0. Pre-flight

- [x] 0.1 Confirm HEAD is branch `kanban-20-card-attachments` (no worktree). Stop if unexpected dirty paths under `src/`/`tests/`/`panel/`. Create `apply.md` stub (branch, no worktree, empty red→green log). Baseline `bun test` exit 0; record baseline in `apply.md`.

## 1. Domain + store metadata / setting / remove / events

- [x] 1.1 Write tests (red): `CardAttachment` + `maxAttachmentBytes` parse/serialize (omit empty; reject malformed/empty array/unknown keys; `relativePath === attachments/<id>`; id alphabet); `setMaxAttachmentBytes` set/clear/reject 0/negative/non-int/`NaN`/`Infinity` with exact string; `removeCardAttachment` success + `Attachment not found:`; events round-trip + strip unknown keys; `board.max_attachment_bytes_set` excluded from `CardEvent`; timeline labels; primitives count 28; `deleteCard` prune drops attachment events by cardId; no content bytes in JSON.
- [x] 1.2 Implement domain/store until green.

## 2. Service routes + FS + GC + APPLY_TYPES

- [x] 2.1 Write tests (red): `APPLY_TYPES` length 30; POST/GET `/v1/attachments` Bearer 401; missing/blank `boardSlug` → 400 (`boardSlug is required` or living equivalent) before FS; missing/wrong card/archived/cross-board 404; POST extra body keys / guest `nowIso`/`id` rejected without write; apply wire extra keys / guest `nowIso` for both `setMaxAttachmentBytes` and `removeCardAttachment` → `Invalid apply wire` without write/emit; exact strings for unset/over/exact limit, blank/control name, invalid base64, empty→0 bytes; writeDocument failure rolls back file (unlink new file; card unchanged); show JSON absolutePath; remove apply wire; deleteCard GC last-ref unlink / keep other-board ref / missing file silent / relativePath mismatch → gcWarning / containment on corrupted relativePath; startup orphan GC (regular only; skip symlink/dir; missing `attachments/` does not mkdir; unreadable dir → warning + still listen); board-changed emit on attach; wake neither for new apply types; bulk sequential delete: gcWarning not on failure list, partial success keeps earlier GC.
- [x] 2.2 Implement `src/service/**` (+ FS helpers) until green; rebuild `service/main.js`.

## 3. UI detail + settings (panel and page)

- [x] 3.1 Write tests (red): `section.card-attachments` view-only (hidden in description edit); Add/Remove/download with required `boardSlug`; exact UI errors (unset limit, over-limit, name/base64, download length mismatch); `holdsDrafts` + `attachmentBusy`; detail/BoardState never hold `contentBase64`; `maxAttachmentBytes` settings empty→`null` apply / invalid no apply; dual-surface; search ignores attachment name; foreign board-changed reloads attachment metadata without changing session/live-status snapshots; attachment-only events do not bump unread badge; CSS + control inventory.
- [x] 3.2 Implement `src/ui/**` + `boardReady` glue + CSS until green; rebuild `panel/*.js`.

## 4. Plugin tools + show lines

- [x] 4.1 Write tests (red): fourteen tool ids; no package imports; `kanban_attach` / `kanban_attachment_read` schemas + success content fields (id/name/absolutePath/byteLength; read + contentBase64); blank `boardSlug` fails; discovery/listen/Bearer failures leave board unchanged (no invented URL/port/token); cross-board/card 404 error content; show `Attachment:` lines exact format; APPLY docs length 30.
- [x] 4.2 Implement plugin until green; rebuild `plugin/index.js`.

## 5. Purity, format, full suite

- [x] 5.1 `bun test` purity: no bytes in storage/JSON helpers; domain purity; capabilities unchanged; no numeric default / prefill for maxAttachmentBytes.
- [x] 5.2 `bun test` + `bun run format` + `bun run typecheck` + `bun run lint` green.

## 6. Apply / verify / Phase C commit

- [x] 6.1 `bun run check` exit 0 on the feature branch.
- [x] 6.2 Finalize `apply.md` red→green log. Downstream notes: recommend optional user-approved default for `maxAttachmentBytes` (e.g. 5242880) — not installed; slices 21+ unchanged.
- [x] 6.3 Write `verify.md` Purpose covering `card-attachments` plus all modified capabilities; tick checkboxes; `openspec validate kanban-20-card-attachments`.
- [x] 6.4 `bun run build`; confirm `panel/main.js`, `panel/page.js`, `service/main.js`, `plugin/index.js`; stage **explicit file pathspecs only** under `src` `tests` `panel` and planning/apply/verify under `openspec/changes/kanban-20-card-attachments` (**never** `.openspec.yaml`) plus `package.json` / `service` / `plugin` / `scripts` only if changed; commit `feat(kanban-20): card attachments via service data dir`.

## 7. Phase D (master)

- [x] 7.1 `git checkout master`; `git merge --no-ff kanban-20-card-attachments -m "Merge branch 'kanban-20-card-attachments'"`.
- [x] 7.2 `openspec archive kanban-20-card-attachments --yes`; replace TBD Purpose in new main specs from verify.md; confirm living `openspec/specs` reflect APPLY_TYPES 30, primitives 29, fourteen tools, attachment routes/GC (grep old twenty-eight/twelve counts where superseded).
- [x] 7.3 Stage explicit paths under `openspec/specs` and `openspec/changes` for this archive only (never foreign files; never new `.openspec.yaml` if untracked foreign); commit `chore(kanban-20): sync specs and archive change`; `bun run check` green on master.
