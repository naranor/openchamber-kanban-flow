# Apply Receipt — `kanban-10-card-session-start`

> Generated at the end of the apply phase to mark code-implementation
> complete and provide verify with the state it needs.
> Overwritten on each apply iteration; iteration counter grows.

**Change**: `kanban-10-card-session-start`
**Iteration**: `1`
**Applied at**: `2026-12-05 00:15`
**Executor**: `openspec-sff`

---

## Workspace

- **Worktree**: `none (direct branch workflow)`
- **Branch**: `kanban-10-card-session-start` (branched from `master` at `c7d5418`)

---

## Commits

- **Range**: `bb72ee5` (`docs(kanban-10): add specs and plan for card session start`) — pre-implementation baseline; Phase C implementation commit pending `7.4`
- **Count**: `1` (planning baseline; code changes staged in `7.4`)

---

## Tasks

- **Completed**: `18 of 18` checkboxes in `tasks.md` flipped to `- [x]` (`0.1`–`7.4`)
- **Remaining**: `none`

---

## Red → Green Evidence Log

| Task | Test Suite | Red Observation | Green Verification |
| --- | --- | --- | --- |
| `1.1` → `1.2` | `tests/cardAssigneeDomain.test.ts`, `tests/cardDependenciesDomain.test.ts`, `tests/boardPersistenceDomain.test.ts`, `tests/sessionStartDomain.test.ts` | Missing `validateCardReadyToStart` / `startCardSession` / `buildSessionStartPrompt`, `card.session_started`, `assigneeSessionId`, and `previousSessionId` | All 4 domain suites pass + `bun run lint` exit `0` |
| `2.1` → `2.2` | `tests/cardAssigneeStore.test.ts`, `tests/boardPersistenceStore.test.ts`, `tests/sessionStartStore.test.ts` | Missing coupled `assigneeProjectId`+`assigneeSessionId` checks and `card.session_started`/`previousSessionId` codecs | Domain + store suites pass + `bun run lint` exit `0` |
| `3.0` | `tests/assigneeStyles.test.ts`, `tests/hostProjects.test.ts` | — | Guard narrowed to `src/host/sessions.ts` only; suites + `bun run lint` exit `0` |
| `3.1` → `3.2` | `tests/sessionStartHost.test.ts` | Missing module `../src/host/sessions.ts` | Host, guard, domain, store suites pass + `bun run lint` exit `0` |
| `4.1` | `tests/createCard.test.ts` | — | `tests/support/panel.ts` updated; `format`, `createCard`, `lint` exit `0` |
| `4.2` → `6.2` | `tests/sessionStartStyles.test.ts` | Missing `.card-session*` CSS rules in `panel/style.css` and `../host/sessions.ts` import in `boardReady.ts` | Passes (`2 pass, 0 fail`) after `5.2` + `6.2` |
| `5.1` → `5.2` | `tests/sessionStartCommand.test.ts`, `tests/boardPersistenceCommand.test.ts` | Missing `onStartCardSession` / `onOpenCardSession` handlers and two-phase `boardReady.ts` orchestration | `26 pass, 0 fail` across command suites + `69 pass` across domain/store/host/styles + `bun run lint` exit `0` |
| `6.1` → `6.2` | `tests/sessionStartPanel.test.ts`, `tests/createCard.test.ts`, `tests/assigneePanel.test.ts`, `tests/commentPanel.test.ts`, `tests/boardPersistencePanel.test.ts` | `13 fail` (missing `section.card-session`, `cardEvents` session entries, `cardDependencies` `disabled` lock, repeat-press & mutation locks) | `615 pass, 0 fail` (`5091 expect()` calls across `52` files), `typecheck`, `lint` exit `0` |
| `7.1` | `tests/manifest.test.ts`, `tests/boardPersistenceSource.test.ts` | `2 fail` (`['sessions']` vs expected `['sessions', 'prompt']`) | `package.json` updated to `["sessions", "prompt"]`; `3 pass, 0 fail` (`35 expect()`) |
| `7.2` | Full build & verification (`format`, `build`, `check`) | — | `bun run format`, `bun run build` (`panel/main.js`, `panel/page.js`), and `bun run check` (`615 pass, 0 fail`, `verify:manifest` ready) exit `0` |

---

## Deviations, Spec Notes & Design Decisions

1. **Manifest capabilities (`package.json`)**: `openchamber.contributes.capabilities` updated from `['sessions']` to `['sessions', 'prompt']`; `src/host/sessions.ts` isolates `startSession` / `openSession` while `listProjects`, `listWorktrees`, and `listSessions` remain absent across `src/**/*.ts`.
2. **`openParentsOf` gate on Start vs manual `moveCard`**: `validateCardReadyToStart` and `startCardSession` deliberately reject cards with open direct parents (`Cannot start card while direct parents are open: ...`) before calling `host.startSession`, aligning with `queue.md` entries 8, 13, 18 and `kanban-08` while leaving manual `moveCard(..., 'running')` (`card-move` D3a) ungated.
3. **SDK pre-validation without clamping or unapproved product limits**: `src/host/sessions.ts` validates trimmed inputs (`providerId`, `id`, `title`, `url`, `text`) against exported `GUEST_ATTACH_*` limits and raw `projectId` / `sessionId` against `HOST_IDENTITY_MAX = 1024` (local mirror of `@openchamber/sdk` `host.js` / `protocol.js` identity guard) before calling the host — avoiding silent SDK truncation or 180s blank-id hangs. Note: the domain (`startCardSession` / `TaskCard`) imposes no unapproved length cap on a host-returned `sessionId` (consistent with `no-unapproved-limits.mdc`), while `openHostSession` validates `sessionId.length <= 1024` matching the SDK host limit.
4. **Two-phase `applyAndSave` & orphan session reporting**: `boardReady.ts` keeps a single `saveBoard(` call site in `applyAndSave(toCommand, expectedHost?)`, executes `host.startSession` outside `tail` so unrelated board writes never stall behind 180s worktree creation, verifies `expectedHost === latestHost` before `loadBoard`, and enriches Phase-3 commit failures with the created `sessionId` and optional `worktree.directory` / `worktree.branch`.
5. **Non-fatal host warnings (`sent !== 'sent'` / `linked === false`)**: Surfaced in `DetailState.sessionWarning` (`div.card-session-note`) without failing Start or altering stored schemas; `Open session` clears `sessionError` while retaining `sessionWarning`, and `Unassign` / `Close` clear both.
6. **Coupled `assigneeProjectId` + `assigneeSessionId` invariant**: `parseTaskCard` and `serializeBoardState` require any present `assigneeSessionId` to be non-blank and paired with non-blank `assigneeProjectId` (keeping slice 1–9 payloads byte-identical when omitted); `setCardAssignee` preserves `assigneeSessionId`, and `clearCardAssignee` strips both fields while leaving `columnId` untouched.
7. **`Close` while Start is in flight**: Keeping `Close` enabled drops the closed `DetailState` so reopening shows a non-busy panel, while `boardReady.ts`'s `WeakMap<HostClient, Set<string>>` (`inFlightStarts`) blocks duplicate concurrent Start attempts on that host until Phase 2+3 finish.
8. **SDK button attribute order in `tests/sessionStartPanel.test.ts`**: `@openchamber/sdk`'s `mountButton.update` toggles `node.disabled` after `aria-busy` has been written, differing in attribute serialization order from initial mount; `tests/sessionStartPanel.test.ts` canonicalizes attribute order in `normalizeSdkIds` to preserve strict full-DOM `outerHTML` parity verification.

---

## Downstream Slice Guidance

- **Slice 11 (`kanban-11-agent-board-tools`)**: Migrates persistence to the host service; keep `startCardSession` event emission (`card.session_started` + `card.moved`), `previousSessionId` on `card.unassigned`, and coupled `assigneeProjectId`+`assigneeSessionId` invariants intact.
- **Slice 13**: Reuses `assigneeSessionId`, `validateCardReadyToStart`, and `buildSessionStartPrompt` when adding multi-attempt history or restarting sessions without overwriting prior attempt provenance.
- **Slice 16**: Reads `assigneeSessionId` directly from `TaskCard` for live session status badges/indicators without relying on transient `DetailState.sessionWarning`.
- **Slice 18**: Dispatcher automation should route `ready` card launches through `validateCardReadyToStart`, `buildSessionStartPrompt`, `startHostSession`, and `applyBoardCommand('startCardSession')` with the same open-parent gate.

---

## Next step

Run `openspec validate` checks and write `verify.md` (`7.3`).
