# Waiting-input auto-block and resume Implementation Plan

> **For agentic workers:** Use superpowers:subagent-driven-development
> to implement this plan task-by-task. Do not commit unless the user asks (AGENTS.md).
> Specs: `specs/waiting-input-session-resume/spec.md` plus the MODIFIED deltas in this change.
> Design: `design.md`. Tasks: `tasks.md`.

**Goal:** A Running card whose session waits for a question or permission becomes Blocked on its own and returns to Running on the same session once the session runs again.

**Architecture:** Two pure domain commands (`blockAwaitingInput`, `resumeBlockedSession`) with a `awaitingInput` card marker. The existing session-events route plans them (ask events block; terminal events resume first). A new timer module `waitingInputPoller.ts` polls host `sessions.status` per board setting `waitingInputPollSeconds` and calls an app-level resume function that runs inside the service `enqueue`.

**Tech Stack:** TypeScript strict, Bun (`bun:test`), Biome, `@openchamber/sdk` (`ServiceHost.sessions.status`).

Conventions for every task: tests first (red), minimal code (green), then `bun run format` and `bun run typecheck`. Comments in code in English. No lint suppressions. Run only the test files named in a step, run the whole `bun run check` in Task 9.

---

## Task 1: Card marker `awaitingInput` (domain + store)

Files: `src/domain/board.ts`, `src/store/boardRepository.ts`, new `tests/awaitingInputMarker.test.ts`.

- [ ] **Step 1:** Write `tests/awaitingInputMarker.test.ts` (red). Use `deserializeBoardState` / `serializeBoardState` from `../src/store/index.ts` and `boardOf`, `seedCard` from `./support/host.ts`:

```ts
import { describe, expect, test } from 'bun:test';
import { deserializeBoardState, serializeBoardState } from '../src/store/index.ts';
import { boardOf, seedCard } from './support/host.ts';

const blockedWithMarker = {
  ...seedCard('c', 'blocked', 'c', undefined, 'proj', undefined, 'ses-1'),
  blockType: 'needs_input' as const,
  awaitingInput: 'question' as const,
};

describe('awaitingInput marker store', () => {
  test('round-trips on a blocked card', () => {
    const restored = deserializeBoardState(serializeBoardState(boardOf(blockedWithMarker)));
    expect(restored.tasks[0]?.awaitingInput).toBe('question');
  });

  test('serialize omits the marker outside blocked', () => {
    const card = { ...seedCard('c', 'running'), awaitingInput: 'question' as const };
    const json = JSON.stringify(serializeBoardState(boardOf(card)));
    expect(json).not.toContain('awaitingInput');
  });

  test('parse rejects the marker outside blocked', () => {
    const raw = JSON.parse(JSON.stringify(serializeBoardState(boardOf(blockedWithMarker))));
    raw.tasks[0].columnId = 'running';
    expect(() => deserializeBoardState(raw)).toThrow('Invalid task record: malformed fields');
  });

  test('parse rejects an unknown marker value', () => {
    const raw = JSON.parse(JSON.stringify(serializeBoardState(boardOf(blockedWithMarker))));
    raw.tasks[0].awaitingInput = 'other';
    expect(() => deserializeBoardState(raw)).toThrow('Invalid task record: malformed fields');
  });
});
```

- [ ] **Step 2:** `bun test tests/awaitingInputMarker.test.ts` fails (red).
- [ ] **Step 3:** `src/domain/board.ts`: add next to `blockType` (L66):

```ts
export type AwaitingInputKind = 'question' | 'permission';
export const AWAITING_INPUT_KINDS: readonly AwaitingInputKind[] = ['question', 'permission'];
// Present only while the card is Blocked because its session waits for the user.
readonly awaitingInput?: AwaitingInputKind;
```

(type goes next to `BlockType`, the field on `TaskCard`). Export `AwaitingInputKind` and `AWAITING_INPUT_KINDS` from `src/domain/index.ts`.

- [ ] **Step 4:** Clear the marker on every leave of blocked: extend `withoutBlockType` (L680) and `withoutBlockMemory` (L690) in `board.ts` to also destructure out `awaitingInput`. Their return types change to `Omit<TaskCard, 'blockType' | 'awaitingInput'>` and the `withoutBlockType(...)` call sites keep compiling.
- [ ] **Step 5:** `src/store/boardRepository.ts`: in the task parser near L424 add

```ts
let awaitingInput: AwaitingInputKind | undefined;
if ('awaitingInput' in raw) {
  if (
    typeof raw.awaitingInput !== 'string' ||
    !AWAITING_INPUT_KINDS.includes(raw.awaitingInput as AwaitingInputKind)
  ) {
    throw new Error(fieldError);
  }
  awaitingInput = raw.awaitingInput as AwaitingInputKind;
}
```

extend the L437 guard to `columnId !== 'blocked' && (blockType !== undefined || blockedFromReview !== undefined || awaitingInput !== undefined)`, add `...(awaitingInput === undefined ? {} : { awaitingInput })` to the returned card (after `blockedFromReview`, L582), and in the serializer (L947) add

```ts
...(task.columnId === 'blocked' && task.awaitingInput !== undefined
  ? { awaitingInput: task.awaitingInput }
  : {}),
```

- [ ] **Step 6:** `bun test tests/awaitingInputMarker.test.ts` green; `bun run typecheck`.

## Task 2: Events and `blockAwaitingInput`

Files: `src/domain/board.ts`, `src/domain/events.ts`, `src/domain/index.ts`, `src/store/boardRepository.ts`, `src/ui/cardEvents.ts`, new `tests/blockAwaitingInput.test.ts`.

- [ ] **Step 1:** Write failing tests for `blockAwaitingInput` through `applyBoardCommand` (events) and the pure function (errors):

```ts
import { describe, expect, test } from 'bun:test';
import { applyBoardCommand, blockAwaitingInput } from '../src/domain/index.ts';
import { boardOf, NOW_ISO, seedCard } from './support/host.ts';

const NOW = '2026-12-15T00:00:00.000Z';
function running(extra = {}) {
  return {
    ...seedCard('c', 'running', 'c', undefined, 'proj', undefined, 'ses-1'),
    runAttempts: [{ startedAtIso: NOW_ISO, sessionId: 'ses-1' }],
    ...extra,
  };
}

describe('blockAwaitingInput', () => {
  test('blocks a running card, closes the attempt, keeps the session', () => {
    const board = blockAwaitingInput(boardOf(running()), { id: 'c', kind: 'question', nowIso: NOW });
    const card = board.tasks[0];
    expect(card?.columnId).toBe('blocked');
    expect(card?.blockType).toBe('needs_input');
    expect(card?.awaitingInput).toBe('question');
    expect(card?.assigneeSessionId).toBe('ses-1');
    expect(card?.runAttempts?.[0]).toMatchObject({
      outcome: 'blocked',
      endedAtIso: NOW,
      summary: 'Waiting for user input: question',
    });
  });

  test('leaves block memory untouched', () => {
    const card = running({ blockReason: 'r', blockRetryCount: 2 });
    const next = blockAwaitingInput(boardOf(card), { id: 'c', kind: 'permission', nowIso: NOW });
    expect(next.tasks[0]).toMatchObject({ blockReason: 'r', blockRetryCount: 2 });
  });

  test('repeated waits never route to triage', () => {
    // second block after a resume lands in blocked again (resume covered in Task 3)
    const first = blockAwaitingInput(boardOf(running()), { id: 'c', kind: 'question', nowIso: NOW });
    expect(first.tasks[0]?.columnId).toBe('blocked');
  });

  test('refuses non-running, missing session, blank time', () => {
    expect(() =>
      blockAwaitingInput(boardOf(seedCard('c', 'ready')), { id: 'c', kind: 'question', nowIso: NOW }),
    ).toThrow('Card must be in Running to await input');
    expect(() =>
      blockAwaitingInput(boardOf(seedCard('c', 'running')), { id: 'c', kind: 'question', nowIso: NOW }),
    ).toThrow('Card has no session to await input');
    expect(() =>
      blockAwaitingInput(boardOf(running()), { id: 'c', kind: 'question', nowIso: ' ' }),
    ).toThrow('Timestamp is required');
    expect(() =>
      blockAwaitingInput(boardOf(running()), { id: 'x', kind: 'question', nowIso: NOW }),
    ).toThrow('Card not found: x');
  });

  test('event order is run_ended, awaiting_input, moved', () => {
    const result = applyBoardCommand(
      boardOf(running()),
      { type: 'blockAwaitingInput', input: { id: 'c', kind: 'question', nowIso: NOW } },
      0,
    );
    expect(result.events.map((event) => event.kind)).toEqual([
      'card.run_ended',
      'card.awaiting_input',
      'card.moved',
    ]);
  });
});
```

- [ ] **Step 2:** Run it (red).
- [ ] **Step 3:** `board.ts`: add the pure function after `unblockCard` (or after `planBlockCard`), reusing `closeOpenRunAttemptAt`, `findOpenRunAttemptIndex`, `moveCardInternal`:

```ts
export interface BlockAwaitingInputInput {
  readonly id: string;
  readonly kind: AwaitingInputKind;
  readonly nowIso: string;
}

export const AWAITING_INPUT_SUMMARY_PREFIX = 'Waiting for user input: ';

// Pure command: running card with a session -> Blocked, marked as waiting for the user.
export function blockAwaitingInput(board: BoardState, input: BlockAwaitingInputInput): BoardState {
  const card = board.tasks.find((task) => task.id === input.id);
  if (card === undefined) {
    throw new Error(`Card not found: ${input.id}`);
  }
  if (input.nowIso.trim() === '') {
    throw new Error('Timestamp is required');
  }
  if (card.columnId !== 'running') {
    throw new Error('Card must be in Running to await input');
  }
  if (card.assigneeSessionId === undefined || card.assigneeSessionId.trim() === '') {
    throw new Error('Card has no session to await input');
  }
  const openIndex = findOpenRunAttemptIndex(card);
  const working =
    openIndex === undefined
      ? card
      : closeOpenRunAttemptAt(
          card,
          openIndex,
          input.nowIso,
          'blocked',
          `${AWAITING_INPUT_SUMMARY_PREFIX}${input.kind}`,
        );
  const moved = moveCardInternal(
    {
      ...board,
      columns: BOARD_COLUMNS,
      tasks: board.tasks.map((task) => (task.id === input.id ? working : task)),
    },
    { id: input.id, columnId: 'blocked', nowIso: input.nowIso },
    false,
    { skipLeaveRunningRunClose: true },
  );
  return {
    ...moved,
    columns: BOARD_COLUMNS,
    tasks: moved.tasks.map((task) =>
      task.id === input.id
        ? { ...task, blockType: 'needs_input' as const, awaitingInput: input.kind }
        : task,
    ),
  };
}
```

Verify the actual `closeOpenRunAttemptAt` signature at `board.ts` ~L747 while implementing; adapt the argument list to it. Export from `src/domain/index.ts`.

- [ ] **Step 4:** `events.ts`: add to the `BoardEvent` union

```ts
| { readonly kind: 'card.awaiting_input'; readonly cardId: string; readonly awaitingInput: AwaitingInputKind; readonly timestamp: string }
| { readonly kind: 'card.session_resumed'; readonly cardId: string; readonly sessionId: string; readonly timestamp: string }
```

add both strings to `BOARD_EVENT_KIND_VALUES`, add `| { type: 'blockAwaitingInput'; input: BlockAwaitingInputInput }` and `| { type: 'resumeBlockedSession'; input: ResumeBlockedSessionInput }` to `BoardCommand` (the second type is defined in Task 3; add its import then), import `blockAwaitingInput`, and add the `applyBoardCommand` case after `blockCard`:

```ts
case 'blockAwaitingInput': {
  const prevCard = requireCard(board.tasks, command.input.id);
  const next = blockAwaitingInput(board, command.input);
  const timestamp = requireTimestamp(command.input.nowIso);
  const afterCard = requireCard(next.tasks, command.input.id);
  return finishCommand(
    next,
    [
      ...runEndedOnLeaveRunning(prevCard, afterCard, timestamp),
      {
        kind: 'card.awaiting_input',
        cardId: command.input.id,
        awaitingInput: command.input.kind,
        timestamp,
      },
      {
        kind: 'card.moved',
        cardId: command.input.id,
        fromColumnId: prevCard.columnId,
        toColumnId: afterCard.columnId,
        timestamp,
      },
    ],
    priorEventCount,
  );
}
```

- [ ] **Step 5:** `boardRepository.ts`: event parse (next to `card.blocked`, L1233) and serialize (L1672):

```ts
case 'card.awaiting_input': {
  const kind = raw.awaitingInput;
  if (typeof kind !== 'string' || !AWAITING_INPUT_KINDS.includes(kind as AwaitingInputKind)) {
    throw new Error(fieldError);
  }
  return {
    kind: 'card.awaiting_input',
    cardId: requireNonBlankString(raw.cardId, fieldError),
    awaitingInput: kind as AwaitingInputKind,
    timestamp: requireNonBlankString(raw.timestamp, fieldError),
  };
}
case 'card.session_resumed':
  return {
    kind: 'card.session_resumed',
    cardId: requireNonBlankString(raw.cardId, fieldError),
    sessionId: requireNonBlankString(raw.sessionId, fieldError),
    timestamp: requireNonBlankString(raw.timestamp, fieldError),
  };
```

and the matching serialize cases returning `{ kind, cardId, awaitingInput | sessionId, timestamp, seq }`. Reuse the local error-string variable name the neighbouring `card.blocked` case uses.

- [ ] **Step 6:** `src/ui/cardEvents.ts` labels (next to `card.unblocked`):

```ts
case 'card.awaiting_input':
  return `Waiting for user input (${event.awaitingInput})`;
case 'card.session_resumed':
  return 'Session resumed';
```

- [ ] **Step 7:** Add one round-trip test for both events (serialize/deserialize event log, label text) to `tests/awaitingInputMarker.test.ts`. `bun test tests/blockAwaitingInput.test.ts tests/awaitingInputMarker.test.ts`, `bun run typecheck` green. Fix any exhaustive-switch error the compiler reports for the new event kinds.

## Task 3: `resumeBlockedSession`

Files: `src/domain/board.ts`, `src/domain/events.ts`, `src/domain/index.ts`, new `tests/resumeBlockedSession.test.ts`.

- [ ] **Step 1:** Failing tests:

```ts
import { describe, expect, test } from 'bun:test';
import { applyBoardCommand, blockAwaitingInput, resumeBlockedSession } from '../src/domain/index.ts';
import { boardOf, NOW_ISO, seedCard } from './support/host.ts';

const T1 = '2026-12-15T00:00:00.000Z';
const T2 = '2026-12-15T00:05:00.000Z';
function awaiting() {
  const running = {
    ...seedCard('c', 'running', 'c', undefined, 'proj', undefined, 'ses-1'),
    runAttempts: [{ startedAtIso: NOW_ISO, sessionId: 'ses-1' }],
  };
  return blockAwaitingInput(boardOf(running), { id: 'c', kind: 'question', nowIso: T1 });
}

describe('resumeBlockedSession', () => {
  test('returns to running on the same session with a new open attempt', () => {
    const next = resumeBlockedSession(awaiting(), { id: 'c', nowIso: T2 });
    const card = next.tasks[0];
    expect(card?.columnId).toBe('running');
    expect(card?.blockType).toBeUndefined();
    expect(card?.awaitingInput).toBeUndefined();
    expect(card?.assigneeSessionId).toBe('ses-1');
    expect(card?.runAttempts).toHaveLength(2);
    expect(card?.runAttempts?.[1]).toEqual({ startedAtIso: T2, sessionId: 'ses-1' });
  });

  test('ignores maxConcurrentRunning', () => {
    const base = awaiting();
    const other = seedCard('o', 'running', 'o', undefined, 'proj', undefined, 'ses-2');
    const board = { ...base, tasks: [...base.tasks, other], maxConcurrentRunning: 1 };
    const next = resumeBlockedSession(board, { id: 'c', nowIso: T2 });
    expect(next.tasks.filter((task) => task.columnId === 'running')).toHaveLength(2);
  });

  test('repeated waits stay blocked, never triage', () => {
    const resumed = resumeBlockedSession(awaiting(), { id: 'c', nowIso: T2 });
    const again = blockAwaitingInput(resumed, { id: 'c', kind: 'question', nowIso: '2026-12-15T00:10:00.000Z' });
    expect(again.tasks[0]?.columnId).toBe('blocked');
  });

  test('refuses a plain blocked card and a card without session', () => {
    const plain = boardOf({ ...seedCard('c', 'blocked', 'c', undefined, 'proj', undefined, 'ses-1'), blockType: 'needs_input' as const });
    expect(() => resumeBlockedSession(plain, { id: 'c', nowIso: T2 })).toThrow('Card is not awaiting input');
    const { assigneeSessionId: _s, ...noSession } = awaiting().tasks[0]!;
    expect(() => resumeBlockedSession(boardOf(noSession), { id: 'c', nowIso: T2 })).toThrow('Card has no session to resume');
  });

  test('events are session_resumed then moved', () => {
    const result = applyBoardCommand(awaiting(), { type: 'resumeBlockedSession', input: { id: 'c', nowIso: T2 } }, 0);
    expect(result.events.map((event) => event.kind)).toEqual(['card.session_resumed', 'card.moved']);
  });

  test('raw moveCard cannot take an awaiting card to running', () => {
    expect(() =>
      applyBoardCommand(awaiting(), { type: 'moveCard', input: { id: 'c', columnId: 'running', nowIso: T2 } }, 0),
    ).toThrow('Cannot move card out of Blocked until the error is resolved');
  });
});
```

The `moveCard` test also pins the Blocked exit rule; it must already pass because the awaiting card carries `blockType` (`cardHasActiveError`).

- [ ] **Step 2:** `board.ts`:

```ts
export interface ResumeBlockedSessionInput {
  readonly id: string;
  readonly nowIso: string;
}

// Pure command: Blocked (waiting for input) -> Running on the existing session; no limit check.
export function resumeBlockedSession(board: BoardState, input: ResumeBlockedSessionInput): BoardState {
  const index = board.tasks.findIndex((task) => task.id === input.id);
  const card = board.tasks[index];
  if (card === undefined) {
    throw new Error(`Card not found: ${input.id}`);
  }
  if (input.nowIso.trim() === '') {
    throw new Error('Timestamp is required');
  }
  if (card.columnId !== 'blocked' || card.awaitingInput === undefined) {
    throw new Error('Card is not awaiting input');
  }
  const sessionId = card.assigneeSessionId;
  if (sessionId === undefined || sessionId.trim() === '') {
    throw new Error('Card has no session to resume');
  }
  const { blockType: _bt, awaitingInput: _ai, blockedFromReview: _bf, ...rest } = card;
  const next: TaskCard = {
    ...rest,
    columnId: 'running',
    updatedAtIso: input.nowIso,
    runAttempts: [...(card.runAttempts ?? []), { startedAtIso: input.nowIso, sessionId }],
  };
  return {
    ...board,
    columns: BOARD_COLUMNS,
    tasks: board.tasks.map((task, position) => (position === index ? next : task)),
  };
}
```

Export from `index.ts`. In the test, "blockAwaitingInput then raw move" is covered by the existing placement logic.

- [ ] **Step 3:** `events.ts` case:

```ts
case 'resumeBlockedSession': {
  const prevCard = requireCard(board.tasks, command.input.id);
  const next = resumeBlockedSession(board, command.input);
  const timestamp = requireTimestamp(command.input.nowIso);
  const afterCard = requireCard(next.tasks, command.input.id);
  return finishCommand(
    next,
    [
      {
        kind: 'card.session_resumed',
        cardId: command.input.id,
        sessionId: afterCard.assigneeSessionId as string,
        timestamp,
      },
      {
        kind: 'card.moved',
        cardId: command.input.id,
        fromColumnId: prevCard.columnId,
        toColumnId: afterCard.columnId,
        timestamp,
      },
    ],
    priorEventCount,
  );
}
```

Avoid the `as string` cast: narrow with an explicit check and throw if undefined.

- [ ] **Step 4:** `bun test tests/resumeBlockedSession.test.ts tests/blockAwaitingInput.test.ts`, then `bun test tests/block*.test.ts tests/runHistory*.test.ts` (existing suites must stay green). Clearing on other exits: add to `tests/awaitingInputMarker.test.ts` — `unblockCard` on an awaiting card yields a card without `awaitingInput` and `blockType`; raw `moveCard` to `triage` likewise; `completeCard` likewise.

## Task 4: Board setting `waitingInputPollSeconds`

Files: `src/domain/board.ts`, `src/store/boardRepository.ts`, `src/service/app.ts`, `src/ui/boardDispatcherSettings.ts`, `src/ui/surfaceRenderer.ts`, `src/ui/boardReady.ts`, tests next to the existing dispatcher-settings tests (find them with `rg -l claimTtlMs tests`).

- [ ] **Step 1:** Mirror `claimTtlMs` everywhere it appears (`rg -n claimTtlMs src` lists every site: `board.ts` L160/2215/2279/2284/2293, `boardRepository.ts` L738/772/997, `app.ts` L472/1348, `boardDispatcherSettings.ts`, `surfaceRenderer.ts` L120/1131, `boardReady.ts` L822). Add `waitingInputPollSeconds` with `patchOptionalPositive(board.waitingInputPollSeconds, input.waitingInputPollSeconds, 'waitingInputPollSeconds')`. No default anywhere; `null` clears.
- [ ] **Step 2:** Tests first, in the file that already tests `claimTtlMs` settings: set to 20, serialize and parse, `null` clears, `0` throws `waitingInputPollSeconds must be a positive integer`, old document without the key parses unchanged, `/v1/apply` with `setBoardDispatcherSettings` and the new key is accepted (app.ts L1347 allow-list), unknown keys still rejected.
- [ ] **Step 3:** UI: add a field in a new group `Waiting input` with label `Waiting-input poll interval (seconds)` and helper `Seconds; empty = off`. Draft/parse follows `claimTtlMs`. UI test: field mounts, empty draft parses to `null`, `20` parses to 20, `abc` throws the existing positive-integer-or-empty error.
- [ ] **Step 4:** `bun test` for the touched test files, `bun run typecheck`, `bun run lint`.

## Task 5: Service planning for ask and terminal events

Files: `src/service/sessionEvents.ts`, `src/service/app.ts`, `src/service/dispatcher.ts` (only if the wake needs it), `tests/sessionEvents.test.ts`, `tests/serviceSessionEvents.test.ts`, `tests/support/sessionEvents.ts`.

- [ ] **Step 1:** Add fixtures to `tests/support/sessionEvents.ts`:

```ts
export function questionContent(): Record<string, unknown> {
  return { type: 'question-asked', sessionTitle: null, ask: { kind: 'page', id: 'frm-1', title: 'Q' } };
}
export function permissionContent(): Record<string, unknown> {
  return { type: 'permission-asked', sessionTitle: null, action: 'edit', resources: [], message: null };
}
```

- [ ] **Step 2:** Pure tests in `tests/sessionEvents.test.ts` (red):
  - `isHandledEventType` true for the four handled types, false for `turn-started`, `session-deleted` (update the existing test named "only the two terminal turn types are handled").
  - `planSessionEvent` for `question-asked` and `permission-asked` returns `{ kind: 'await-input', awaitingInput: 'question' | 'permission' }` and `commandsForPlan` yields one `blockAwaitingInput` command.
  - `findSessionCards(catalog, sessionId, 'ask')` matches only running cards; `'terminal'` also matches `blocked` cards with `awaitingInput`; archived boards skipped.
  - for a terminal event on an awaiting-blocked card, `commandsForPlan` returns `[resumeBlockedSession, requestReview]` (or `[resumeBlockedSession, blockCard]` for failed or empty reply or open parents).
- [ ] **Step 3:** Implement in `sessionEvents.ts`:

```ts
export const HANDLED_EVENT_TYPES = [
  'turn-finished',
  'turn-failed',
  'question-asked',
  'permission-asked',
] as const satisfies readonly GuestSessionEventType[];

export type SessionEventPlan =
  | { readonly kind: 'ignore-logged'; readonly message: string }
  | { readonly kind: 'review'; readonly summary: string }
  | { readonly kind: 'block'; readonly reason: string }
  | { readonly kind: 'await-input'; readonly awaitingInput: AwaitingInputKind };

export type SessionLookup = 'ask' | 'terminal';

// Keeps findRunningCardsBySession for existing callers; widened lookup for the route.
export function findSessionCards(catalog: BoardCatalog, sessionId: string, lookup: SessionLookup): RunningCardMatch[] {
  return catalog.boards
    .filter((entry) => entry.archived !== true)
    .flatMap((entry) =>
      entry.board.tasks
        .filter(
          (card) =>
            card.assigneeSessionId === sessionId &&
            (card.columnId === 'running' ||
              (lookup === 'terminal' && card.columnId === 'blocked' && card.awaitingInput !== undefined)),
        )
        .map((card) => ({ entry, card })),
    );
}
```

`planSessionEvent` early branches: `question-asked` -> `await-input` `question`, `permission-asked` -> `await-input` `permission`. Replace `commandForPlan` with `commandsForPlan(plan, card, nowIso): BoardCommand[]` that prepends `{ type: 'resumeBlockedSession', input: { id: card.id, nowIso } }` when `card.columnId === 'blocked'`, and maps `await-input` to `blockAwaitingInput` (no `blockCard`). Keep exporting `commandForPlan` only if existing tests still import it; otherwise migrate them. Keep the module free of `node:fs`, timers and the banned session-API names.

- [ ] **Step 4:** `app.ts` `handleSessionEvent` (L1073): replace `findRunningCardsBySession` by `findSessionCards(catalog, id, lookup)` with `lookup = type is turn-finished/failed ? 'terminal' : 'ask'`; apply the command list sequentially (accumulate board and events with `applyBoardCommand(board, command, priorCount + events.length)`); `moved.type` for the wake is the last command type. Keep one write and one emit. If any step throws, log and write nothing (existing try/catch).
- [ ] **Step 5:** Wake: check `wakeModeAfterApply` default branch (`dispatcher.ts` L292+). If it returns `undefined` for unknown types, add `blockAwaitingInput` to the types returning `'claim+stale'` (a slot became free) and let `resumeBlockedSession` return `undefined`. Test in `tests/serviceSessionEvents.test.ts`: block by `question-asked` while a ready card waits, `await app.flushDispatcherPasses()`, assert it started.
- [ ] **Step 6:** Service tests (red then green) in `tests/serviceSessionEvents.test.ts` for every scenario in `specs/waiting-input-session-resume/spec.md` sections "Service blocks..." and "Terminal turn event resumes...", plus the lookup scenarios in `specs/session-turn-review/spec.md` ("Ask event ignores a card that is not running", "Waiting-input blocked card is found by a terminal event", goal card for ask events). One write and one emit asserted via the harness `writes` / `emits` arrays. Update the existing scenario "Card not in running is ignored" to cover `blocked` without marker.
- [ ] **Step 7:** `bun test tests/sessionEvents.test.ts tests/serviceSessionEvents.test.ts`.

## Task 6: Manifest

Files: `package.json`, `tests/manifest.test.ts`, `service/main.js` (built).

- [ ] **Step 1:** Update `tests/manifest.test.ts` expectations to `['turn-finished','turn-failed','permission-asked','question-asked']` (red).
- [ ] **Step 2:** `package.json` `openchamber.contributes.sessionEvents.events` to the four types in that order.
- [ ] **Step 3:** `bun test tests/manifest.test.ts`, then `bun run verify:manifest`. If the SDK parser rejects the engines floor `>=2.8.0` for the new types, report to the user before changing the floor (design open question).

## Task 7: Status port and poller

Files: `src/service/hostSessions.ts`, new `src/service/waitingInputPoller.ts`, `src/service/app.ts`, `src/service/main.ts`, new `tests/waitingInputPoller.test.ts`.

- [ ] **Step 1:** `hostSessions.ts`: add a separate port so existing session-control fakes stay unchanged:

```ts
export type ServiceSessionStatusPort = {
  readonly status: (sessionId: string) => Promise<'idle' | 'busy' | 'waiting'>;
};

export function createHostSessionStatus(host: ServiceHost): ServiceSessionStatusPort {
  return { status: async (sessionId) => (await host.sessions.status(sessionId)).status };
}
```

- [ ] **Step 2:** `app.ts`: extend `ServiceApp` with two functions that contain no timers:

```ts
export interface WaitingInputTarget {
  readonly slug: string;
  readonly cardId: string;
  readonly sessionId: string;
  readonly pollSeconds: number;
}
// ServiceApp additions
listWaitingInputTargets(): Promise<readonly WaitingInputTarget[]>;
resumeWaitingInput(target: { slug: string; cardId: string; sessionId: string }): Promise<boolean>;
```

`listWaitingInputTargets` runs in `enqueue`, opens the catalog, and returns one entry per card in `blocked` with `awaitingInput` and `assigneeSessionId` on non-archived boards whose `waitingInputPollSeconds` is set. `resumeWaitingInput` runs in `enqueue`, re-reads the catalog, re-checks column, marker and session id, applies `resumeBlockedSession` via `applyBoardCommand`, writes with `writeDocument`, emits `kanban-flow.board-changed`, schedules the dispatcher with the wake mode for `resumeBlockedSession`, and returns `true` only when it applied. Add an optional app option `onCatalogWritten?: () => void`, called at the end of the single write helper (`writeDocument`, L850) so the poller can reconcile; the call must be fire-and-forget (never awaited inside `enqueue`).

- [ ] **Step 3:** Failing tests `tests/waitingInputPoller.test.ts` with injected fakes (no real timers): a fake `timers` object `{ every(seconds, fn): () => void }` that records armed intervals and lets the test fire them; a fake app (`list`, `resume`); a fake status port.
  - `reconcile()` arms one interval per board slug that appears in targets, with the board's seconds; no targets means no timer and `status` never called (unset setting test: app returns no targets).
  - firing a tick with status `busy` calls `resume` once for that card; `waiting` and `idle` do not.
  - a rejecting `status` for one card is logged (`console.error` spied, message without session content) and the other card in the same tick is still checked.
  - changing the seconds on the next `reconcile()` re-arms; clearing disarms (returned stop function called).
  - two concurrent ticks for the same card: `resume` is the only place that mutates and returns `false` on the second call; poller does not throw.
- [ ] **Step 4:** Implement `src/service/waitingInputPoller.ts` (the only timer owner):

```ts
export type PollerTimers = {
  readonly every: (seconds: number, run: () => void) => () => void;
};

export interface WaitingInputPollerDeps {
  readonly list: () => Promise<readonly WaitingInputTarget[]>;
  readonly resume: (target: { slug: string; cardId: string; sessionId: string }) => Promise<boolean>;
  readonly status: ServiceSessionStatusPort['status'];
  readonly timers: PollerTimers;
  readonly log: (message: string) => void;
}

export function createWaitingInputPoller(deps: WaitingInputPollerDeps) {
  const armed = new Map<string, { seconds: number; stop: () => void }>();

  async function tick(slug: string): Promise<void> {
    const targets = (await deps.list()).filter((target) => target.slug === slug);
    for (const target of targets) {
      try {
        if ((await deps.status(target.sessionId)) === 'busy') {
          await deps.resume(target);
        }
      } catch (reason) {
        deps.log(`Waiting-input poll failed for card ${target.cardId}: ${reason instanceof Error ? reason.message : String(reason)}`);
      }
    }
  }

  async function reconcile(): Promise<void> {
    const wanted = new Map<string, number>();
    for (const target of await deps.list()) wanted.set(target.slug, target.pollSeconds);
    for (const [slug, entry] of [...armed]) {
      if (wanted.get(slug) !== entry.seconds) {
        entry.stop();
        armed.delete(slug);
      }
    }
    for (const [slug, seconds] of wanted) {
      if (armed.has(slug)) continue;
      armed.set(slug, {
        seconds,
        stop: deps.timers.every(seconds, () => {
          void tick(slug).catch((reason) => deps.log(String(reason)));
        }),
      });
    }
  }

  return { reconcile, tick, stop: () => { for (const entry of armed.values()) entry.stop(); armed.clear(); } };
}
```

The log line must not include a reply or event content (statuses only). The reason text of a status failure is an `Error.message`, allowed by the spec.

- [ ] **Step 5:** `main.ts`: build real timers with `setInterval(run, seconds * 1000)` / `clearInterval`, construct the status port with `createHostSessionStatus(host)`, create the poller after `createServiceApp` (pass `onCatalogWritten: () => void poller.reconcile().catch(log)`; resolve the circular reference with a `let poller` set after creation), and call `await poller.reconcile()` once after listen. Ensure `service/main.js` still has no `from "@openchamber/sdk"` import (existing `verify:manifest` check) — `createServiceHost` is already imported in `main.ts`, so follow the same import path as it.
- [ ] **Step 6:** Source-scan test (extend the existing timer-free scan test, `rg -ln "setTimeout|setInterval" tests`): `app.ts` and `sessionEvents.ts` contain none; `waitingInputPoller.ts` contains none either (timers are injected); only `main.ts` holds `setInterval`.
- [ ] **Step 7:** Service-level test for `listWaitingInputTargets` / `resumeWaitingInput` through the harness in `tests/serviceSessionEvents.test.ts` or a new `tests/serviceWaitingInput.test.ts`: busy path writes once and emits once; unblocked card between list and resume returns `false` and writes nothing; unset board setting yields no targets.
- [ ] **Step 8:** `bun test tests/waitingInputPoller.test.ts tests/serviceWaitingInput.test.ts`.

## Task 8: Guest UI activity on awaiting cards

Files: `src/ui/boardReady.ts`, `src/ui/surfaceRenderer.ts`, UI tests next to the existing live-session tests (`rg -l "Activity:" tests`).

- [ ] **Step 1:** Failing tests: a blocked card with `awaitingInput` and a ready snapshot with activity `waiting-question` paints `Activity: waiting-question`; a blocked card without the marker paints no activity; projections include the awaiting card; `runningProjectIds` includes its project so the subscription stays active.
- [ ] **Step 2:** `boardReady.ts`: in `runningProjectIds` (L231) and `buildSessionProjections` (L246) treat a card as live when `card.columnId === 'running' || (card.columnId === 'blocked' && card.awaitingInput !== undefined)`; extract that predicate into one helper `isLiveSessionCard(card)` used by both. `surfaceRenderer.ts` `liveSessionFact` (L3102): same predicate instead of `columnId !== 'running'`.
- [ ] **Step 3:** The goal catch-up block (`boardReady.ts` L319) keys on `activity === 'idle'` of any card with the session; confirm via test that an awaiting card with `idle` activity does not start `runGoalCatchUp` for non-goal cards (existing behavior; leave unchanged if so).
- [ ] **Step 4:** Run the UI tests, `bun run typecheck`, `bun run lint`.

## Task 9: Existing-test sweep, build, check

- [ ] **Step 1:** `bun test` and fix tests that asserted the old contract: handled-event list, `findRunningCardsBySession` callers, manifest events, `BOARD_EVENT_KINDS` counts, `APPLY_TYPES` size (must stay 37, the new commands are not wire commands), command-count assertions, run-history "only startCardSession opens attempts" source scans. Each fix keeps the intent of the old test and adds the new behavior, never deleting coverage.
- [ ] **Step 2:** `bun run format`, then `bun run check` (format check, lint, typecheck, tests, build, manifest verification). Built artifacts `service/main.js`, `panel/main.js`, `panel/page.js`, `plugin/index.js` are tracked and must be committed by the user's request together with the sources.
- [ ] **Step 3:** Update `tasks.md` checkboxes as each task group lands, write `apply.md`.

## Self-review of this plan

- Spec coverage: marker (Task 1), events and block command (2), resume command (3), setting (4), service block and terminal resume (5), manifest (6), poller (7), UI (8), regression sweep (9).
- Unapproved limits: the poll interval is a user-set board field with no default; no retry counts, no max attempts, no timeouts are introduced.
- Out of scope per design: Ready fallback, answering questions from the board, handling a user-stopped turn.
