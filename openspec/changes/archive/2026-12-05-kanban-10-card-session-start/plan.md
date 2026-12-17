# Card Session Start Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Enable starting an OpenChamber worktree session from a `ready` card (`ready -> running`), persisting `assigneeSessionId` + `card.session_started` / `card.unassigned.previousSessionId` across two-key `host.storage`, validating SDK bounds and open-parent gates without silent truncation, and reopening sessions via `Open session` or repeat card press on both `panel` and `page`.

**Architecture:** `src/domain/` adds `TaskCard.assigneeSessionId`, `ReadyToStartCard`, `validateCardReadyToStart`, `startCardSession`, `buildSessionStartPrompt`, `withoutAssignee` clearing project+session, `BoardEvent` `card.session_started`, and `card.unassigned.previousSessionId` purely without clocks/DOM/SDK. `src/store/boardRepository.ts` enforces coupled `assigneeProjectId`+`assigneeSessionId` validation/serialization while keeping slices 1–9 boards byte-identical. `src/host/sessions.ts` isolates `host.startSession` / `host.openSession` with pre-send SDK bounds (`GUEST_ATTACH_*` + local `HOST_IDENTITY_MAX = 1024`) and explicit warning/retained-worktree errors. `src/ui/boardReady.ts` runs three-phase non-blocking Start (`tail` pre-flight -> host launch outside `tail` -> single-site `applyAndSave`) and tail-synchronized Open, while `src/ui/surfaceRenderer.ts`, `src/ui/cardDependencies.ts`, `src/ui/cardEvents.ts`, `panel/style.css`, and `package.json` (`['sessions', 'prompt']`) expose `section.card-session`, same-card busy locks, repeat-press navigation, and event formatting.

**Tech Stack:** TypeScript strict (`exactOptionalPropertyTypes`, `noUncheckedIndexedAccess`, `noUnusedLocals`, `noUnusedParameters`, `verbatimModuleSyntax`), Bun, `bun:test` with happy-dom, `@openchamber/sdk` (`v2.8.2`) and `@openchamber/sdk/ui`, Biome recommended (`--error-on-warnings`).

## Global Constraints

- Exact manifest & host constants: `package.json` `openchamber.id = 'kanban-flow'`, `capabilities = ['sessions', 'prompt']`; `SESSION_PROVIDER_ID = 'kanban-flow'`, `HOST_IDENTITY_MAX = 1024`, `buildCardSessionUrl(cardId) = \`${SESSION_PROVIDER_ID}://card/${encodeURIComponent(cardId.trim())}\``.
- Exact SDK type distinction (`@openchamber/sdk@2.8.2`): `StartSessionRequest.worktree` uses `GuestSessionWorktree` (`worktree: true`), whereas `StartedHostSession.worktree` (`StartSessionResult.worktree`) uses **`GuestWorktree`** (`{ directory, name, branch, status }`).
- Exact domain & command error precedence:
  - `validateCardReadyToStart(board, cardId): ReadyToStartCard`: (1) `Card not found: ${cardId}`, (2) `Card must be in ready to start: ${card.columnId}`, (3) `Card already has session: ${card.assigneeSessionId}`, (4) `Project is required to start`, (5) `openParentsOf` (`Card not found: <pid>` -> `Cannot start card while direct parents are open: ${open.map(formatCardRef).join(', ')}`).
  - `startCardSession(board, input)`: (1) `Project id is required`, (2) `Session id is required`, (3) `validateCardReadyToStart`, (4) `Assigned project changed during start: expected ${input.projectId}, got ${card.assigneeProjectId}`.
  - `applyBoardCommand` (`startCardSession`): calls `startCardSession(board, command.input)` FIRST, then `requireTimestamp(command.input.nowIso)` (`Timestamp is required`), WITHOUT pre-calling `requireCard`.
  - `validateStartSessionInput(input)`: (1) `Invalid session provider id`, (2) `Card id is required to start session` / `Card id exceeds OpenChamber limit (${id.length} / ${GUEST_ATTACH_ID_MAX} chars)`, (3) `Card title is required to start session` / `Card title exceeds OpenChamber limit (${title.length} / ${GUEST_ATTACH_TITLE_MAX} chars)`, (4) `Session url is required` / `Session url exceeds OpenChamber limit (${url.length} / ${GUEST_ATTACH_URL_MAX} chars)`, (5) `Project id is required` / `Project id exceeds OpenChamber limit (${HOST_IDENTITY_MAX} chars)` (checking raw `input.projectId`), (6) `Prompt text is required` / `Prompt exceeds OpenChamber limit (${text.length} / ${GUEST_ATTACH_TEXT_MAX} chars)`.
  - `startHostSession`: `sessionId === null` -> `${reason}; worktree retained at ${dir}${branchPart}. Inspect before starting again.`; blank/non-string `sessionId` -> `Host returned an empty session id`.
  - `openHostSession`: `Session id is required`, `Session id exceeds OpenChamber limit (${HOST_IDENTITY_MAX} chars)`.
  - `onStartCardSession` / `onOpenCardSession`: `Host is not ready`, `Session start already in progress for card: ${cardId}`, `Host changed during operation` (Phase 1), `Projects are still loading`, `latestProjects.message`, `Assigned project is unavailable: ${card.assigneeProjectId}`, `Host changed during session start` (Phase 3), `Session ${started.sessionId}${worktreePart} was created on host, but saving the card failed: ${messageOf(reason)}`, `Card has no session: ${cardId}`.
- Store & canonical task JSON order: `id`, `title`, `description`, `columnId`, `createdAtIso`, `updatedAtIso`, `priority`, `comments`, `assigneeProjectId`, `assigneeSessionId`, `parentIds`. Coupled invariant on deserialize (`Invalid task record: malformed fields`) AND serialize (`Invalid board payload in storage`): `assigneeSessionId` (when defined) must be non-blank string AND `assigneeProjectId` must be present and non-blank; blank in-memory `assigneeProjectId` also rejects with `Invalid board payload in storage`.
- Purity & style gates (regexes scan comments too — keep comments clean of forbidden words!):
  - `src/domain/board.ts` & `src/domain/events.ts`: zero `/\b(document|window|Date|crypto|randomUUID|toISOString)\b/` and zero `@openchamber/sdk`.
  - `src/host/sessions.ts`: ONLY file in `src/` permitted to reference `startSession` / `openSession`; `listProjects`, `listWorktrees`, `listSessions` remain banned across ALL `src/**/*.ts`.
  - `src/ui/boardReady.ts`: **exactly one `saveBoard(`**, zero `randomUUID`/`toISOString`, imports directly from `../host/projects.ts` and `../host/sessions.ts` (never `../host/index.ts`).
  - `src/ui/surfaceRenderer.ts` (`source.split('focus(').length - 1 === 2`) & `src/ui/cardDependencies.ts` (`0` `focus(`): zero `/blocked|done|archived/`, `.get(`, `.set(`, `.delete(`, `saveBoard`, `scrollIntoView`.
  - `src/ui/cardEvents.ts` & `src/ui/formatTime.ts`: zero import of `surfaceRenderer.ts`, zero `/blocked|done|archived/`, `.get(`, `.set(`, `.delete(`, `saveBoard`, `focus(`, `scrollIntoView`, `startSession`, `openSession`, `listProjects`, `listWorktrees`, `listSessions`.
  - `panel/style.css`: `.card-session*` declarations contain zero `px`, zero `--*:`, zero pre-selector comments; `#root { padding: 12px; }` unchanged; `.card-session-row .oc-sdk-btn` inside the second rule (`min-height: 2.75rem`) of the existing **first** `@media (pointer: coarse)` block.
- Dirty-file & shell rules (explicit user decision): `dev/` (concurrent user edits) is ignored/never staged/never reverted (if concurrent edits in `dev/` fail `bun run typecheck`, STOP and report exact error to user without modifying `dev/`); foreign paths outside `src/`, `tests/`, `panel/`, `package.json`, and `openspec/changes/kanban-10-card-session-start/` never block and are never staged (`git add -- <explicit pathspecs>` excluding `.openspec.yaml`); PowerShell one command per Shell call (`&&`/`;`/`|` forbidden); zero unapproved limits/fallbacks.

---

## Group 0: Pre-flight

### Task 0.1: Verify branch, committed specs + plan, git status, and clean baseline

- [ ] **Step 1:** Run `git branch --show-current` (expect `kanban-10-card-session-start`).
- [ ] **Step 2:** Run `git log -1 -- openspec/changes/kanban-10-card-session-start/specs` (expect non-empty commit).
- [ ] **Step 3:** Run `git log -1 -- openspec/changes/kanban-10-card-session-start/plan.md` (expect non-empty commit).
- [ ] **Step 4:** Run `git status --short` (stop ONLY if unexpected dirty file inside `src/`, `tests/`, `panel/`, `package.json`; ignore `dev/`, `.agents/`, `.cursor/`, `queue.md`, `.openspec.yaml`).
- [ ] **Step 5:** Run `bun test` (expect 0 failures). Tick `0.1` in `tasks.md`.

---

## Group 1: Domain Model, Start Validation, Prompt Builder, & Events

### Task 1.1: Author red domain tests

**Files:**
- Modify: `tests/cardAssigneeDomain.test.ts`, `tests/cardDependenciesDomain.test.ts`, `tests/boardPersistenceDomain.test.ts`
- Create: `tests/sessionStartDomain.test.ts`

- [ ] **Step 1:** Update `tests/cardAssigneeDomain.test.ts` verifying `setCardAssignee`, `updateCard`, `moveCard` (including cascade), and `addComment` preserve `assigneeSessionId` verbatim or omit when absent; `createCard` omits `assigneeSessionId`; `clearCardAssignee` strips BOTH `assigneeProjectId` and `assigneeSessionId` on `'running'` and `'ready'` cards leaving `columnId` untouched.
- [ ] **Step 2:** Update `tests/cardDependenciesDomain.test.ts` verifying `linkCardParent` (including `ready -> todo`) and `unlinkCardParent` (including `todo -> ready`) preserve `assigneeSessionId` when set and omit when absent.
- [ ] **Step 3:** Update `tests/boardPersistenceDomain.test.ts` adding `startCardSession` (`ready -> running`, `[card.session_started, card.moved]`, `startCardSession` checked BEFORE `requireTimestamp` and without pre-calling `requireCard`, immutability), `card.unassigned` (`previousSessionId` included when present and omitted when absent, keeping `previousProjectId` required), and `eventsForCard` (`card.session_started` in append order).
- [ ] **Step 4:** Create `tests/sessionStartDomain.test.ts` verifying `ReadyToStartCard`, `StartCardSessionInput`, `validateCardReadyToStart`, `startCardSession`, `buildSessionStartPrompt` (full + minimal + closed parents + `\r\n` -> `\n  ` + un-trimmed description + dangling parent `Card not found: <pid>` when `parentIds` non-empty), and `src/domain/board.ts` + `src/domain/events.ts` purity.
- [ ] **Step 5:** Run `bun test tests/cardAssigneeDomain.test.ts tests/cardDependenciesDomain.test.ts tests/boardPersistenceDomain.test.ts tests/sessionStartDomain.test.ts` and observe red failures. Tick `1.1` in `tasks.md`.

### Task 1.2: Implement domain changes (`src/domain/board.ts`, `src/domain/events.ts`, `src/domain/index.ts`)

**Files:**
- Modify: `src/domain/board.ts`, `src/domain/events.ts`, `src/domain/index.ts`

- [ ] **Step 1:** Update `src/domain/board.ts`:
  - Add `readonly assigneeSessionId?: string;` on `TaskCard` after `assigneeProjectId` and before `parentIds`.
  - Update `withoutAssignee`:
```ts
function withoutAssignee(
  card: TaskCard,
): Omit<TaskCard, 'assigneeProjectId' | 'assigneeSessionId'> {
  const { assigneeProjectId: _omittedProject, assigneeSessionId: _omittedSession, ...rest } = card;
  return rest;
}
```
  - Export `ReadyToStartCard`, `StartCardSessionInput`, `validateCardReadyToStart`, `startCardSession`, and `buildSessionStartPrompt`:
```ts
export type ReadyToStartCard = TaskCard & { readonly assigneeProjectId: string };

export interface StartCardSessionInput {
  readonly id: string;
  readonly projectId: string;
  readonly sessionId: string;
  readonly nowIso: string;
}

export function validateCardReadyToStart(board: BoardState, cardId: string): ReadyToStartCard {
  const card = board.tasks.find((task) => task.id === cardId);
  if (card === undefined) {
    throw new Error(`Card not found: ${cardId}`);
  }
  if (card.columnId !== 'ready') {
    throw new Error(`Card must be in ready to start: ${card.columnId}`);
  }
  if (card.assigneeSessionId !== undefined) {
    throw new Error(`Card already has session: ${card.assigneeSessionId}`);
  }
  if (card.assigneeProjectId === undefined) {
    throw new Error('Project is required to start');
  }
  const open = openParentsOf(board, cardId);
  if (open.length > 0) {
    throw new Error(
      `Cannot start card while direct parents are open: ${open.map(formatCardRef).join(', ')}`,
    );
  }
  return { ...card, assigneeProjectId: card.assigneeProjectId };
}

export function startCardSession(board: BoardState, input: StartCardSessionInput): BoardState {
  if (input.projectId.trim() === '') {
    throw new Error('Project id is required');
  }
  if (input.sessionId.trim() === '') {
    throw new Error('Session id is required');
  }
  const card = validateCardReadyToStart(board, input.id);
  if (card.assigneeProjectId !== input.projectId) {
    throw new Error(
      `Assigned project changed during start: expected ${input.projectId}, got ${card.assigneeProjectId}`,
    );
  }
  const index = board.tasks.findIndex((task) => task.id === input.id);
  const existing = board.tasks[index];
  if (existing === undefined) {
    throw new Error(`Card not found: ${input.id}`);
  }
  const nextCard: TaskCard = {
    ...existing,
    assigneeSessionId: input.sessionId,
    columnId: 'running',
    updatedAtIso: input.nowIso,
  };
  return {
    ...board,
    columns: BOARD_COLUMNS,
    tasks: board.tasks.map((task, position) => (position === index ? nextCard : task)),
  };
}

export function buildSessionStartPrompt(board: BoardState, card: TaskCard): string {
  const parents =
    card.parentIds !== undefined && card.parentIds.length > 0
      ? parentCardsOf(board, card.id)
      : [];
  const headerLines = [
    `Title: ${card.title}`,
    `Card: ${card.id}`,
    ...(card.priority === undefined ? [] : [`Priority: ${formatPriority(card.priority)}`]),
    ...(parents.length === 0 ? [] : [`Parents: ${parents.map(formatCardRef).join(', ')}`]),
  ];
  const sections = [headerLines.join('\n')];
  if (card.description.trim() !== '') {
    sections.push(`Description:\n${card.description}`);
  }
  if (card.comments !== undefined && card.comments.length > 0) {
    const lines = card.comments.map(
      (comment) => `- ${comment.author}: ${comment.text.replace(/\r?\n/g, '\n  ')}`,
    );
    sections.push(`Comments:\n${lines.join('\n')}`);
  }
  return sections.join('\n\n');
}
```
- [ ] **Step 2:** Update `src/domain/events.ts`:
  - Import `startCardSession` and `type StartCardSessionInput` from `./board.ts`.
  - Add `card.session_started` to `BoardEvent`, add `readonly previousSessionId?: string` to `card.unassigned`, and add `{ readonly type: 'startCardSession'; readonly input: StartCardSessionInput }` to `BoardCommand`.
  - In `case 'clearCardAssignee'`:
```ts
case 'clearCardAssignee': {
  const prevCard = requireCard(board.tasks, command.input.id);
  const next = clearCardAssignee(board, command.input);
  const timestamp = requireTimestamp(command.input.nowIso);
  if (prevCard.assigneeProjectId === undefined) {
    return { board: next, events: [] };
  }
  return {
    board: next,
    events: [
      {
        kind: 'card.unassigned',
        cardId: command.input.id,
        previousProjectId: prevCard.assigneeProjectId,
        ...(prevCard.assigneeSessionId === undefined
          ? {}
          : { previousSessionId: prevCard.assigneeSessionId }),
        timestamp,
      },
    ],
  };
}
```
  - In `case 'startCardSession'`:
```ts
case 'startCardSession': {
  const next = startCardSession(board, command.input);
  const timestamp = requireTimestamp(command.input.nowIso);
  return {
    board: next,
    events: [
      {
        kind: 'card.session_started',
        cardId: command.input.id,
        sessionId: command.input.sessionId,
        projectId: command.input.projectId,
        timestamp,
      },
      {
        kind: 'card.moved',
        cardId: command.input.id,
        fromColumnId: 'ready',
        toColumnId: 'running',
        timestamp,
      },
    ],
  };
}
```
- [ ] **Step 3:** Export `type ReadyToStartCard`, `type StartCardSessionInput`, `validateCardReadyToStart`, `startCardSession`, `buildSessionStartPrompt` from `src/domain/index.ts`.
- [ ] **Step 4:** Run `bun test tests/cardAssigneeDomain.test.ts tests/cardDependenciesDomain.test.ts tests/boardPersistenceDomain.test.ts tests/sessionStartDomain.test.ts` and `bun run lint` (both exit 0). Tick `1.2` in `tasks.md`.

---

## Group 2: Two-Key Store Validation & Serialization

### Task 2.1: Author red store tests

**Files:**
- Modify: `tests/cardAssigneeStore.test.ts`, `tests/boardPersistenceStore.test.ts`
- Create: `tests/sessionStartStore.test.ts`

- [ ] **Step 1:** Update `tests/cardAssigneeStore.test.ts`:
  - Assert `serializeBoardState` rejects blank `assigneeProjectId: '   '` with `'Invalid board payload in storage'` (and `saveBoard` makes 0 writes), keeping valid slices 1–9 payloads byte-identical.
- [ ] **Step 2:** Update `tests/boardPersistenceStore.test.ts`:
  - Add `card.session_started` round trip (`['kind', 'cardId', 'sessionId', 'projectId', 'timestamp']`), verbatim whitespace fields, unknown key stripping, and malformed rejections (`'Invalid event record: malformed fields'` on deserialize / `'Invalid event log in storage'` on serialize) for missing/blank/non-string `cardId`, `sessionId`, `projectId`, `timestamp`.
  - Add `card.unassigned` `previousSessionId` round trip (present verbatim `' ses-1 '` in canonical position before `'timestamp'`, omitted when absent AND when `previousSessionId: undefined` in `serializeEventLog`), rejection when `'previousSessionId' in raw` is `null` / `''` / `'   '` / non-string while `previousProjectId` stays required, AND verify `previousSessionId` and `sessionId` on unrelated variants (e.g. `card.assigned` with extra `previousSessionId: ''` and `card.created` with extra `sessionId: 123`) are ignored and stripped cleanly without throwing.
- [ ] **Step 3:** Create `tests/sessionStartStore.test.ts`:
  - `TaskCard` round trip with `assigneeProjectId` + `assigneeSessionId` (`' ses-1 '`) verifying canonical key order `['id', 'title', 'description', 'columnId', 'createdAtIso', 'updatedAtIso', 'priority', 'comments', 'assigneeProjectId', 'assigneeSessionId', 'parentIds']`.
  - Byte-identity across slices 1–9 serialized boards without `assigneeSessionId` + in-memory `{ ...task, assigneeSessionId: undefined }` omitting key cleanly.
  - Coupled rejections: `deserializeBoardState` throws `'Invalid task record: malformed fields'` BEFORE board-level errors when `assigneeSessionId` lacks `assigneeProjectId`, or `assigneeSessionId` is `null`/`''`/`'   '`/number; `serializeBoardState` and `saveBoard` throw `'Invalid board payload in storage'` BEFORE `GUEST_STORAGE_VALUE_BYTES` on blank `assigneeProjectId`, orphan `assigneeSessionId`, or blank/non-string `assigneeSessionId`.
- [ ] **Step 4:** Run `bun test tests/cardAssigneeStore.test.ts tests/boardPersistenceStore.test.ts tests/sessionStartStore.test.ts` and observe red failures. Tick `2.1` in `tasks.md`.

### Task 2.2: Implement store changes (`src/store/boardRepository.ts`)

**Files:**
- Modify: `src/store/boardRepository.ts`

- [ ] **Step 1:** Update `parseTaskCard` (`src/store/boardRepository.ts:136-161`):
```ts
  let assigneeSessionId: string | undefined;
  if ('assigneeSessionId' in raw) {
    if (
      typeof raw.assigneeSessionId !== 'string' ||
      raw.assigneeSessionId.trim() === '' ||
      assigneeProjectId === undefined
    ) {
      throw new Error('Invalid task record: malformed fields');
    }
    assigneeSessionId = raw.assigneeSessionId;
  }
```
  Return `...(assigneeSessionId === undefined ? {} : { assigneeSessionId })` between `assigneeProjectId` and `parentIds`.
- [ ] **Step 2:** Update `serializeBoardState` (`src/store/boardRepository.ts:269-294`):
```ts
  const serializedTasks = state.tasks.map((task) => {
    if (task.assigneeProjectId !== undefined && task.assigneeProjectId.trim() === '') {
      throw new Error('Invalid board payload in storage');
    }
    if (
      task.assigneeSessionId !== undefined &&
      (typeof task.assigneeSessionId !== 'string' ||
        task.assigneeSessionId.trim() === '' ||
        task.assigneeProjectId === undefined)
    ) {
      throw new Error('Invalid board payload in storage');
    }
    const parentIds = serializeTaskParentIds(task);
    return {
      // ... existing keys ...
      ...(task.assigneeProjectId === undefined
        ? {}
        : { assigneeProjectId: task.assigneeProjectId }),
      ...(task.assigneeSessionId === undefined
        ? {}
        : { assigneeSessionId: task.assigneeSessionId }),
      ...(parentIds === undefined ? {} : { parentIds: [...parentIds] }),
    };
  });
```
- [ ] **Step 3:** Update `parseBoardEvent` and `eventToJson` (`src/store/boardRepository.ts:424-522`):
  - In `parseBoardEvent`:
```ts
    case 'card.session_started': {
      return {
        kind: 'card.session_started',
        cardId: requireNonBlankString(raw.cardId, fieldError),
        sessionId: requireNonBlankString(raw.sessionId, fieldError),
        projectId: requireNonBlankString(raw.projectId, fieldError),
        timestamp: requireNonBlankString(raw.timestamp, fieldError),
      };
    }
    case 'card.unassigned': {
      const cardId = requireNonBlankString(raw.cardId, fieldError);
      const previousProjectId = requireNonBlankString(raw.previousProjectId, fieldError);
      const previousSessionId = hasOptional('previousSessionId')
        ? requireNonBlankString(raw.previousSessionId, fieldError)
        : undefined;
      const timestamp = requireNonBlankString(raw.timestamp, fieldError);
      return {
        kind: 'card.unassigned',
        cardId,
        previousProjectId,
        ...(previousSessionId === undefined ? {} : { previousSessionId }),
        timestamp,
      };
    }
```
  - In `eventToJson` (inputs already validated by `parseBoardEvent(..., true)` inside `serializeEventLog`):
```ts
    case 'card.session_started':
      return {
        kind: event.kind,
        cardId: event.cardId,
        sessionId: event.sessionId,
        projectId: event.projectId,
        timestamp: event.timestamp,
      };
    case 'card.unassigned':
      return {
        kind: event.kind,
        cardId: event.cardId,
        previousProjectId: event.previousProjectId,
        ...(event.previousSessionId === undefined
          ? {}
          : { previousSessionId: event.previousSessionId }),
        timestamp: event.timestamp,
      };
```
- [ ] **Step 4:** Run `bun test tests/cardAssigneeStore.test.ts tests/boardPersistenceStore.test.ts tests/sessionStartStore.test.ts` + domain suites + `bun run lint` (all exit 0). Tick `2.2` in `tasks.md`.

---

## Group 3: Host Fake, Guard Narrowing, & Host Session Adapter

### Task 3.0: Extend `tests/support/host.ts` and narrow `tests/assigneeStyles.test.ts`

**Files:**
- Modify: `tests/support/host.ts`, `tests/assigneeStyles.test.ts`

- [ ] **Step 1:** Update `tests/support/host.ts`:
  - Export `StartSessionStep = (request: StartSessionRequest) => Promise<StartSessionResult>` and `OpenSessionStep = (sessionId: string) => Promise<void>`.
  - Add `startSessionRequests: StartSessionRequest[]`, `startSessionCalls: number`, `openSessionIds: string[]`, `openSessionCalls: number`, `nextStartSession(step: StartSessionStep): void`, `nextOpenSession(step: OpenSessionStep): void` to `FakeHost`.
  - Keep internal `startSessionSteps: StartSessionStep[]` and `openSessionSteps: OpenSessionStep[]` arrays inside `fakeHost` (matching existing `getSteps`/`setSteps`/`deleteSteps`). Attach `startSession` and `openSession` onto the returned `host` object literal (`{ storage, openUrl, onProjects, listProjects, startSession, openSession } as unknown as HostClient`). Inside `startSession(request)`: increment `startSessionCalls += 1`, push `request` to `startSessionRequests`, shift `startSessionSteps` and await if present, otherwise return `{ sessionId: 'ses-default', sent: 'sent', linked: true }`. Inside `openSession(sessionId)`: increment `openSessionCalls += 1`, push `sessionId` to `openSessionIds`, shift `openSessionSteps` and await if present.
- [ ] **Step 2:** Update `tests/assigneeStyles.test.ts`:
  - Keep `for await (const path of new Bun.Glob('src/**/*.ts').scan())`, enforce `listProjects|listWorktrees|listSessions` across all files, and check `startSession|openSession` only when `path.replace(/\\/g, '/') !== 'src/host/sessions.ts'`.
- [ ] **Step 3:** Run `bun test tests/assigneeStyles.test.ts tests/hostProjects.test.ts` and `bun run lint` (both exit 0). Tick `3.0` in `tasks.md`.

### Task 3.1: Create `tests/sessionStartHost.test.ts` (red)

**Files:**
- Create: `tests/sessionStartHost.test.ts`

- [ ] **Step 1:** Write `tests/sessionStartHost.test.ts` testing:
  - Barrel exports from `src/host/index.ts` (`SESSION_PROVIDER_ID`, `HOST_IDENTITY_MAX`, `buildCardSessionUrl`, `validateStartSessionInput`, `startHostSession`, `openHostSession`, `type StartSessionInput`, `type StartedHostSession`).
  - `SESSION_PROVIDER_ID === 'kanban-flow'` matches `package.json` `openchamber.id`; `HOST_IDENTITY_MAX === 1024`.
  - `buildCardSessionUrl('c/1 a') === 'kanban-flow://card/c%2F1%20a'`, `'  c1  ' -> 'kanban-flow://card/c1'`, `''` & `'   '` -> `'kanban-flow://card/'`.
  - `validateStartSessionInput` & `startHostSession` check order & exact bounds (including padded `'  c1  '` trimmed, `' p1 '` `projectId` preserved UNTRIMMED, invalid `providerId` `''`, `'Kanban-flow'`, `'1kanban'`, max bounds `128`, `200`, `2000`, `1024`, `16000`, exact boundary passing and `+1` throwing with 0 `host.startSession` calls).
  - `startHostSession`: sends `{ providerId, id, title, url, text, projectId, worktree: true, navigation: 'preserve' }` once with zero retry; `{ sessionId: 'ses-1', sent: 'sent', linked: true }` -> `{ sessionId: 'ses-1' }` (`'worktree' in res === false`, `'warning' in res === false`); `{ sessionId: 'ses-2', sent: 'no-model', linked: false, worktree }` (`GuestWorktree`) -> `{ sessionId: 'ses-2', worktree, warning: 'Session ses-2 created (initial prompt no-model; card link failed)' }`; `{ sessionId: '   ', ... }` or non-string `sessionId` -> `'Host returned an empty session id'`; `{ sessionId: null, failure: 'bootstrap-failed' }` with `branch: 'feat-a'` and `{ sessionId: null, failure: 'session-create-failed' }` with `branch: ''` (and verbatim padded branch when non-blank); rejections (`HostRequestError`, plain string).
  - `openHostSession`: rejects `'   '` (`'Session id is required'`) and `'x'.repeat(1025)` (`'Session id exceeds OpenChamber limit (1024 chars)'`) before calling `host.openSession`, allows `'x'.repeat(1024)`, calls `host.openSession` once with zero retry, propagates rejections.
- [ ] **Step 2:** Run `bun test tests/sessionStartHost.test.ts` and observe red failures. Tick `3.1` in `tasks.md`.

### Task 3.2: Create `src/host/sessions.ts` and re-export from `src/host/index.ts`

**Files:**
- Create: `src/host/sessions.ts`
- Modify: `src/host/index.ts`

- [ ] **Step 1:** Write `src/host/sessions.ts`:
```ts
import {
  GUEST_ATTACH_ID_MAX,
  GUEST_ATTACH_TEXT_MAX,
  GUEST_ATTACH_TITLE_MAX,
  GUEST_ATTACH_URL_MAX,
  type GuestWorktree,
  type HostClient,
  type StartSessionRequest,
  type StartSessionResult,
} from '@openchamber/sdk';

export const SESSION_PROVIDER_ID = 'kanban-flow';
// Local mirror of OpenChamber SDK host.js / protocol.js identity length cap.
export const HOST_IDENTITY_MAX = 1024;
const PROVIDER_ID_PATTERN = /^[a-z][a-z0-9-]*$/;

export interface StartSessionInput {
  readonly providerId: string;
  readonly id: string;
  readonly title: string;
  readonly url: string;
  readonly text: string;
  readonly projectId: string;
}

export interface StartedHostSession {
  readonly sessionId: string;
  readonly worktree?: GuestWorktree;
  readonly warning?: string;
}

export function buildCardSessionUrl(cardId: string): string {
  return `${SESSION_PROVIDER_ID}://card/${encodeURIComponent(cardId.trim())}`;
}

function requireBounded(
  raw: string,
  emptyError: string,
  max: number,
  tooLongError: (length: number) => string,
): string {
  const value = raw.trim();
  if (value === '') {
    throw new Error(emptyError);
  }
  if (value.length > max) {
    throw new Error(tooLongError(value.length));
  }
  return value;
}

export function validateStartSessionInput(input: StartSessionInput): StartSessionRequest {
  const providerId = input.providerId.trim();
  if (!PROVIDER_ID_PATTERN.test(providerId)) {
    throw new Error('Invalid session provider id');
  }
  const id = requireBounded(
    input.id,
    'Card id is required to start session',
    GUEST_ATTACH_ID_MAX,
    (len) => `Card id exceeds OpenChamber limit (${len} / ${GUEST_ATTACH_ID_MAX} chars)`,
  );
  const title = requireBounded(
    input.title,
    'Card title is required to start session',
    GUEST_ATTACH_TITLE_MAX,
    (len) => `Card title exceeds OpenChamber limit (${len} / ${GUEST_ATTACH_TITLE_MAX} chars)`,
  );
  const url = requireBounded(
    input.url,
    'Session url is required',
    GUEST_ATTACH_URL_MAX,
    (len) => `Session url exceeds OpenChamber limit (${len} / ${GUEST_ATTACH_URL_MAX} chars)`,
  );
  if (input.projectId.trim() === '') {
    throw new Error('Project id is required');
  }
  if (input.projectId.length > HOST_IDENTITY_MAX) {
    throw new Error(`Project id exceeds OpenChamber limit (${HOST_IDENTITY_MAX} chars)`);
  }
  const text = requireBounded(
    input.text,
    'Prompt text is required',
    GUEST_ATTACH_TEXT_MAX,
    (len) => `Prompt exceeds OpenChamber limit (${len} / ${GUEST_ATTACH_TEXT_MAX} chars)`,
  );
  return {
    providerId,
    id,
    title,
    url,
    text,
    projectId: input.projectId,
    worktree: true,
    navigation: 'preserve',
  };
}

function formatWorktreeSuffix(worktree: GuestWorktree): string {
  return worktree.branch.trim() === '' ? '' : ` (branch ${worktree.branch})`;
}

function formatStartWarning(
  result: Extract<StartSessionResult, { sessionId: string }>,
): string | undefined {
  const parts: string[] = [];
  if (result.sent !== 'sent') {
    parts.push(`initial prompt ${result.sent}`);
  }
  if (result.linked === false) {
    parts.push('card link failed');
  }
  return parts.length === 0 ? undefined : `Session ${result.sessionId} created (${parts.join('; ')})`;
}

export async function startHostSession(
  host: HostClient,
  input: StartSessionInput,
): Promise<StartedHostSession> {
  const request = validateStartSessionInput(input);
  const result = await host.startSession(request);
  if (result.sessionId === null) {
    const reason =
      result.failure === 'bootstrap-failed' ? 'Worktree bootstrap failed' : 'Session creation failed';
    const branchPart = formatWorktreeSuffix(result.worktree);
    throw new Error(
      `${reason}; worktree retained at ${result.worktree.directory}${branchPart}. Inspect before starting again.`,
    );
  }
  if (typeof result.sessionId !== 'string' || result.sessionId.trim() === '') {
    throw new Error('Host returned an empty session id');
  }
  const warning = formatStartWarning(result);
  return {
    sessionId: result.sessionId,
    ...(result.worktree === undefined ? {} : { worktree: result.worktree }),
    ...(warning === undefined ? {} : { warning }),
  };
}

export async function openHostSession(host: HostClient, sessionId: string): Promise<void> {
  if (sessionId.trim() === '') {
    throw new Error('Session id is required');
  }
  if (sessionId.length > HOST_IDENTITY_MAX) {
    throw new Error(`Session id exceeds OpenChamber limit (${HOST_IDENTITY_MAX} chars)`);
  }
  await host.openSession(sessionId);
}
```
- [ ] **Step 2:** Re-export all exports from `src/host/index.ts`.
- [ ] **Step 3:** Run `bun test tests/sessionStartHost.test.ts tests/assigneeStyles.test.ts`, domain + store suites, and `bun run lint` (all exit 0). Tick `3.2` in `tasks.md`.

---

## Group 4: Panel Support & Session CSS Guards

### Task 4.1: Update `tests/support/panel.ts`

**Files:**
- Modify: `tests/support/panel.ts`

- [ ] **Step 1:** Exclude `node.closest('section.card-session') === null` in BOTH `panelButton` and `panelAllButtons`.
- [ ] **Step 2:** Export `sessionSection`, `sessionRow`, `sessionButton`, `sessionIdText`, `sessionNotes`, `sessionErrorText`.
- [ ] **Step 3:** Run `bun run format`, `bun test tests/createCard.test.ts`, and `bun run lint` (all exit 0). Tick `4.1` in `tasks.md`.

### Task 4.2: Create `tests/sessionStartStyles.test.ts` (red)

**Files:**
- Create: `tests/sessionStartStyles.test.ts`

- [ ] **Step 1:** Write `tests/sessionStartStyles.test.ts` verifying:
  - CSS declarations via `declarationsOf`:
    - `.card-session`: `display: flex`, `flex-direction: column`, `gap: var(--board-gap)`, `min-width: 0`, `overflow-wrap: anywhere`
    - `.card-session-row`: `display: flex`, `flex-wrap: wrap`, `align-items: center`, `gap: var(--board-gap)`
    - `.card-session-id` & `.card-session-note`: `color: var(--oc-muted)`, `font-size: 0.8125rem`, `min-width: 0`, `overflow-wrap: anywhere`
    - `.card-session-error`: `color: var(--oc-error-text)`, `min-width: 0`, `overflow-wrap: anywhere`
  - Second rule inside the existing first `@media (pointer: coarse)` block (using a local copy of `extractMediaBlock` matching `tests/cardDependenciesStyles.test.ts`) includes `.card-session-row .oc-sdk-btn` with `min-height: 2.75rem`;
  - `.card-session*` selector rule declarations contain zero `px`, zero `--[\w-]+\s*:`, and zero pre-selector comments (`/\*[\s\S]*?\*/\s*\.card-session`); `#root` keeps `padding: 12px`;
  - Source purity checks on `src/ui/surfaceRenderer.ts` (`focus(` count `2`, no forbidden words), `src/ui/cardDependencies.ts` (`0` `focus(`), `src/ui/cardEvents.ts`, `src/ui/formatTime.ts`, `src/ui/boardReady.ts` (one `saveBoard(`, direct imports from `../host/projects.ts` and `../host/sessions.ts`, zero `../host/index.ts`).
- [ ] **Step 2:** Run `bun test tests/sessionStartStyles.test.ts` and observe red failures on missing `.card-session*` CSS rules and `boardReady.ts` `../host/sessions.ts` import. Tick `4.2` in `tasks.md`.

---

## Group 5: Two-Phase Commands in `src/ui/boardReady.ts` & `BoardHandlers`

### Task 5.1: Write `tests/sessionStartCommand.test.ts` & extend `tests/boardPersistenceCommand.test.ts` (red)

**Files:**
- Create: `tests/sessionStartCommand.test.ts`
- Modify: `tests/boardPersistenceCommand.test.ts`

- [ ] **Step 1:** Write `tests/sessionStartCommand.test.ts` covering all scenarios in `tasks.md` `5.1` (`tail` Phase-1 serialization + error non-stalling, all pre-flight rejections before `host.startSession`, `ready(host2)` and `ready(sameHost)` `latestProjects` reset, Phase-2 concurrency without blocking `tail`, per-host `WeakMap` lock, Phase-2 failure & zero retry, Phase-3 failures wrapping `Session ... was created on host, but saving the card failed: ...`, `onOpenCardSession` ignoring `ProjectsState`/project change and stale load token, source checks).
- [ ] **Step 2:** Update `tests/boardPersistenceCommand.test.ts` adding `onStartCardSession` event logging (`card.session_started` + `card.moved`) and `onStartCardSession` event-log oversize rejection (`GUEST_STORAGE_VALUE_BYTES - bytes === 1`).
- [ ] **Step 3:** Run `bun test tests/sessionStartCommand.test.ts tests/boardPersistenceCommand.test.ts` and observe red failures. Tick `5.1` in `tasks.md`.

### Task 5.2: Implement `BoardHandlers`, `UNUSED_HANDLERS`, and `src/ui/boardReady.ts`

**Files:**
- Modify: `src/ui/surfaceRenderer.ts`, `tests/support/dom.ts`, `src/ui/boardReady.ts`

- [ ] **Step 1:** In `src/ui/surfaceRenderer.ts`, export `StartCardSessionOutcome` (`{ readonly board: BoardState; readonly warning?: string }`) and add `onStartCardSession(cardId: string): Promise<StartCardSessionOutcome>` and `onOpenCardSession(cardId: string): Promise<void>` to `BoardHandlers`.
- [ ] **Step 2:** In `tests/support/dom.ts`, add `onStartCardSession: () => Promise.reject(new Error('unused'))` and `onOpenCardSession: () => Promise.reject(new Error('unused'))` to `UNUSED_HANDLERS`.
- [ ] **Step 3:** Update `src/ui/boardReady.ts`:
  - Import directly from `../host/sessions.ts` and `../host/projects.ts` (zero `../host/index.ts`), plus `buildSessionStartPrompt`, `validateCardReadyToStart` from `../domain/index.ts`.
  - Add module-local `messageOf(reason: unknown): string`, `let latestProjects: ProjectsState = { status: 'loading', projects: [] };`, `const inFlightStarts = new WeakMap<HostClient, Set<string>>();`.
  - Update `applyAndSave(toCommand: () => BoardCommand, expectedHost?: HostClient)` keeping **one `saveBoard(` call site** and checking `if (expectedHost !== undefined && host !== expectedHost) { throw new Error('Host changed during session start'); }` before `repository.loadBoard(BOARD_STORAGE_KEY)`.
  - Reset `latestProjects = { status: 'loading', projects: [] }` in `ready(host)` after cancelling `stopProjects`, guarding the callback with `if (host !== latestHost) { return; } latestProjects = projects; renderer.setProjects(projects);`.
  - Implement `onStartCardSession(cardId)` (three-phase with error-absorbing `tail` and `try / finally` cleaning `hostSet.delete(cardId)` only when `acquired === true`) and `onOpenCardSession(cardId)` (read-only error-absorbing `tail` -> `openHostSession(host, sessionId)` outside `tail`).
- [ ] **Step 4:** Run `bun test tests/sessionStartCommand.test.ts tests/boardPersistenceCommand.test.ts tests/assigneeCommand.test.ts`, domain/store/host suites, and `bun run lint` (all exit 0). Tick `5.2` in `tasks.md`.

---

## Group 6: Event Formatting, Session CSS, `cardDependencies.ts`, & `SurfaceRenderer` UI

### Task 6.1: Audit UI tests and write session UI tests (red)

**Files:**
- Modify: `tests/createCard.test.ts`, `tests/assigneePanel.test.ts`, `tests/commentPanel.test.ts`, `tests/boardPersistencePanel.test.ts`
- Audit (read & update if any `ready`-card button/child count changes): `tests/cardDetail.test.ts`, `tests/moveButtons.test.ts`, `tests/movePrompt.test.ts`, `tests/cardDependenciesPanel.test.ts`, `tests/cardDrag.test.ts`, `tests/boardFiltersPanel.test.ts`, `tests/assigneePanelSync.test.ts`
- Create: `tests/sessionStartPanel.test.ts`

- [ ] **Step 1:** Audit the 7 additional UI suites for `ready`-card view assertions; update `tests/createCard.test.ts` (`27, 28, 28, 29, 19, 29, 28, 28` intact on non-ready unstarted cards, `+1` `Start` on `ready` unstarted, `+1` `Open session` on started, omitted in edit mode), `tests/assigneePanel.test.ts`, `tests/commentPanel.test.ts`, and `tests/boardPersistencePanel.test.ts` (`card.session_started` and `card.unassigned` `previousSessionId`).
- [ ] **Step 2:** Create `tests/sessionStartPanel.test.ts` covering all scenarios in `tasks.md` `6.1` including `Load keeps session busy, error, and warning`, `canMove` (`dragover`/`drop` blocked during `sessionBusy === 'start'`), `setProjects` keeping `Assignee` `disabled: true`, `Close -> Reopen` duplicate start error, `Remove`/`Unassign`/`Move` disabled without spinners, repeat press (`click`, `Enter`, `Space`) vs edit mode vs `holdsDrafts`, and `panel` + `page` end-to-end persistence/reopen.
- [ ] **Step 3:** Run `bun test tests/sessionStartPanel.test.ts tests/createCard.test.ts tests/assigneePanel.test.ts tests/commentPanel.test.ts tests/boardPersistencePanel.test.ts` and observe red failures. Tick `6.1` in `tasks.md`.

### Task 6.2: Implement `cardEvents.ts`, `panel/style.css`, `cardDependencies.ts`, & `surfaceRenderer.ts`

**Files:**
- Modify: `src/ui/cardEvents.ts`, `panel/style.css`, `src/ui/cardDependencies.ts`, `src/ui/surfaceRenderer.ts`

- [ ] **Step 1:** Update `src/ui/cardEvents.ts` adding `card.session_started` and optional `previousSessionId` formatting on `card.unassigned`.
- [ ] **Step 2:** Update `panel/style.css` adding `.card-session`, `.card-session-row`, `.card-session-id`, `.card-session-note`, `.card-session-error` (zero `px`, zero `--*:`, zero pre-selector comments) and inserting `.card-session-row .oc-sdk-btn` into the second rule (`min-height: 2.75rem`) of the existing **first** `@media (pointer: coarse)` block.
- [ ] **Step 3:** Update `src/ui/cardDependencies.ts` adding `readonly disabled?: boolean` on `mountCardDependencies`'s inline `ui` parameter and passing `const locked = ui.busy !== null || ui.disabled === true` to `mountDependencyList` and `Add parent` `mountSelect`.
- [ ] **Step 4:** Update `src/ui/surfaceRenderer.ts`:
  - Import `type ButtonHandle` from `@openchamber/sdk/ui`.
  - Add `SessionView`, `this.sessionView`, `DetailState.sessionBusy`/`sessionError`/`sessionWarning`, `holdsDrafts` inclusion of `detail.sessionBusy !== null`, `isStartBusyFor(cardId)`.
  - Update `removeBoardBody()`, `setProjects` (call `syncSessionView` right after `syncAssigneeView` when `card.columnId === 'ready' && card.assigneeSessionId === undefined && this.sessionView !== null`), `buildSelectProps`, `paintAssigneeSection`, `paintDetailView` (mount `section.card-session` conditionally, pass `disabled: detail.sessionBusy === 'start'` to `mountCardDependencies`, disable `Move to` select), `paintMove` (disable `Move` when `move.busy || this.isStartBusyFor(move.cardId)`), `startDrag`, `canMove`, `submitMove`, `runAssigneeCommand`, `runDependencyCommand`, `submitUnassign`, `submitSessionStart`, `submitOpenSession`, and `openDetail` repeat press. Keep `focus(` count `2` (`focusFirstField`, `focusCard`) and zero forbidden tokens.
- [ ] **Step 5:** Run ALL `tests/*.test.ts`, `bun run typecheck`, and `bun run lint` (all exit 0!). Tick `6.2` in `tasks.md`.

---

## Group 7: Manifest Capabilities, Build, Verify, and Commit

### Task 7.1: Update capability assertions & `package.json`

**Files:**
- Modify: `tests/manifest.test.ts`, `tests/boardPersistenceSource.test.ts`, `package.json`

- [ ] **Step 1:** Update `tests/manifest.test.ts` and `tests/boardPersistenceSource.test.ts` (including renaming test title/comment at lines 30–31) to expect `['sessions', 'prompt']`. Run both and observe red failures.
- [ ] **Step 2:** Update `package.json` `openchamber.contributes.capabilities` to `['sessions', 'prompt']`.
- [ ] **Step 3:** Run full `bun test`, `bun run typecheck`, and `bun run lint` (all exit 0). Tick `7.1` in `tasks.md`.

### Task 7.2: Format, bundle build, and full check gate

**Files:**
- Rebuilt tracked bundles: `panel/main.js`, `panel/page.js`

- [ ] **Step 1:** Run `bun run format`.
- [ ] **Step 2:** Run `bun run build`.
- [ ] **Step 3:** Run `bun run check` (`format:check`, `lint`, `typecheck`, `test`, `build`, `verify:manifest`) -> must exit 0. (If concurrent edits inside `dev/` fail `typecheck`, stop immediately and report exact error to user without modifying `dev/`.) Tick `7.2` in `tasks.md`.

### Task 7.3: Write `apply.md`, validate OpenSpec, and write `verify.md`

**Files:**
- Create: `openspec/changes/kanban-10-card-session-start/apply.md`, `openspec/changes/kanban-10-card-session-start/verify.md`
- Modify: `openspec/changes/kanban-10-card-session-start/tasks.md`

- [ ] **Step 1:** Write `apply.md` matching `openspec/schemas/superspec/templates/apply.md`.
- [ ] **Step 2:** Flip checkboxes `0.1`–`7.2` -> `[x]` in `tasks.md`.
- [ ] **Step 3:** Run `openspec validate kanban-10-card-session-start --json` and `openspec validate --all --json` as separate Shell calls.
- [ ] **Step 4:** Write `verify.md` matching `openspec/schemas/superspec/templates/verify.md` (Push: `N/A — local branch workflow; no push performed`, coverage matrix, `bun run check` output, and exact post-archive `## Purpose` text for `openspec/specs/session-start/spec.md`). Tick `7.3` in `tasks.md`.

### Task 7.4: Final hygiene check and single Phase C commit

- [ ] **Step 1:** Tick `7.4` in `tasks.md` (`16 of 16`, `Remaining: none`) and update final `Tasks` counts in `apply.md` / `verify.md`.
- [ ] **Step 2:** Run `git status --short` confirming zero unexpected dirty files inside `src/`, `tests/`, `panel/`, `package.json` (ignoring `dev/`, `.agents/`, `.cursor/`, `queue.md`, `.openspec.yaml`).
- [ ] **Step 3:** Run `git ls-files openspec/changes/kanban-10-card-session-start/.openspec.yaml` (confirm empty).
- [ ] **Step 4:** Run `git add -- src tests panel package.json openspec/changes/kanban-10-card-session-start ':(exclude)openspec/changes/kanban-10-card-session-start/.openspec.yaml'`.
- [ ] **Step 5:** Run `git diff --cached --name-only` (confirm zero dotfiles, zero `dev/`, zero `openspec/goals/`, zero `openspec/specs/`).
- [ ] **Step 6:** Run `git commit -m "feat(kanban-10): start and reopen card sessions"`.

---

## Group 8: Phase D — Merge to `master`, Sync & Archive, Final Check

- [ ] **Step 1:** Run `git checkout master`.
- [ ] **Step 2:** Run `git merge kanban-10-card-session-start --no-edit`.
- [ ] **Step 3:** Run `openspec archive kanban-10-card-session-start --yes`.
- [ ] **Step 4:** Replace `TBD` `## Purpose` in `openspec/specs/session-start/spec.md` with the exact text from `verify.md` and inspect all 8 merged specs under `openspec/specs/`.
- [ ] **Step 5:** Run `openspec validate --all --json` (must exit 0 with `"failed": 0`).
- [ ] **Step 6:** Run `git add -- openspec/specs openspec/changes ':(exclude)openspec/changes/**/.openspec.yaml'`.
- [ ] **Step 7:** Run `git diff --cached --name-only` (confirm zero dotfiles, zero `dev/`, zero `openspec/goals/`).
- [ ] **Step 8:** Run `git commit -m "chore(kanban-10): sync specs and archive change"`.
- [ ] **Step 9:** Run final `bun run check` on `master` (exit 0).
