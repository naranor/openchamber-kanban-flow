# Auto Review On Turn Finished Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A `running` card whose agent turn ended moves to Review (non-blank reply) or Blocked (blank reply, `turn-failed`) through the service, with no UI open.

**Architecture:** The manifest subscribes to host `sessionEvents`. A new pure module `src/service/sessionEvents.ts` parses the SDK event, finds the running card by session id, and plans `ignore-logged | review | block` as a board command. A new route in `src/service/app.ts` runs that inside one `enqueue` step, applies the command through `applyBoardCommand`, persists inline, emits once, and wakes the dispatcher without awaiting it.

**Tech Stack:** TypeScript strict, Bun (`bun:test`), Biome, `@openchamber/sdk` 2.8.2.

**Specs and design:** `openspec/changes/auto-review-on-turn-finished/{design.md,specs/**,tasks.md}`. Plan tasks map to `tasks.md` groups: Task 1 = 1.x, Task 2 = 2.x, Task 3 = 3.x, Task 4 = 4.1, Task 5 = 5.x.

## Global Constraints

- `capabilities` stays `['sessions','prompt','model']`; `sessionControl` stays `{ content: true }`; `engines.openchamber` stays `>=2.8.0`.
- `APPLY_TYPES` in `src/service/app.ts` stays at 37 entries. `src/service/main.ts` is not changed.
- Exactly one `async function writeDocument` in `src/service/app.ts`. `writeBoardEntry` is not used by the new route (it re-reads the catalog and emits itself).
- No `setTimeout`, `setInterval`, retry loop, truncation, or other limit in the new code. The only cut is `.slice(0, SESSION_EVENT_ERROR_MAX)` on `ok:false` errors (host contract).
- No `startSession`, `openSession`, `listSessions`, `onSessions`, `listProjects`, `listWorktrees`, `host.generate` in any `src/**` text, comments included (`tests/assigneeStyles.test.ts` scans all of `src/**`). `startServiceSession` / `StartServiceSession` are allowed.
- `service/main.js` must contain no `from "@openchamber/sdk"` after `bun run build`.
- Code comments in English. No lint or TypeScript config changes, no `--no-verify`, no dotfile staging (`.openspec.yaml`, `.agents/`, `.cursor/`).
- Shell: one action per call. Before every commit in this plan run `bun run format`, `bun run lint`, `bun run typecheck`, and the tests named in the task.
- Reason texts: `Agent finished its turn with an empty reply`, `Agent turn failed`, prefix `Agent turn failed: `, open parents `Cannot move card to Review while direct parents are open: "<title>" (<id>)` (parents joined by `, `); block type `needs_input`.

## File Structure

- Modify `package.json`: `openchamber.contributes.sessionEvents`.
- Create `src/service/sessionEvents.ts`: parse, lookup, plan, command builder, constants (pure, no fs).
- Modify `src/service/app.ts`: imports, `handleSessionEvent`, route in `handle`.
- Create `tests/support/sessionEvents.ts`: event fixtures.
- Create `tests/sessionEvents.test.ts`: unit tests and source scan for the module.
- Create `tests/serviceSessionEvents.test.ts`: route tests with their own harness.
- Modify `tests/manifest.test.ts`, `tests/service.test.ts` (401 list), `tests/liveBoardSessions.test.ts`, `tests/sessionStartPanel.test.ts`.
- Rebuilt: `service/main.js`.

---

## Task 1: Manifest and SDK wiring

**Files:**
- Modify: `package.json`, `tests/manifest.test.ts`

**Interfaces:**
- Produces: `openchamber.contributes.sessionEvents = { events: ['turn-finished','turn-failed'], content: true }`.

- [ ] **Step 1: Add the failing tests.** `tests/manifest.test.ts` loads the manifest inline (`parseManifestJson(raw)` then `result.manifest.contributes`). Add `import { requestedGuestCapabilities, toPublicSessionEvents } from '@openchamber/sdk';` to its top import block and append these tests inside the existing `describe('openchamber manifest', …)`:

```ts
  test('declares sessionEvents for turn-finished and turn-failed with content', async () => {
    const raw = await readFile(resolve('package.json'), 'utf8');
    const result = parseManifestJson(raw);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const { contributes } = result.manifest;
    expect(contributes.sessionEvents).toEqual({
      events: ['turn-finished', 'turn-failed'],
      content: true,
    });
    expect(toPublicSessionEvents(contributes.sessionEvents)).toEqual({
      events: ['turn-finished', 'turn-failed'],
      content: true,
    });
  });

  test('sessionControl content grants transcript and capabilities stay unchanged', async () => {
    const raw = await readFile(resolve('package.json'), 'utf8');
    const result = parseManifestJson(raw);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const { contributes } = result.manifest;
    expect(contributes.sessionControl).toEqual({ content: true });
    const requested = requestedGuestCapabilities(contributes);
    expect(requested).toContain('sessionControl');
    expect(requested).toContain('transcript');
    expect(contributes.capabilities).toEqual(['sessions', 'prompt', 'model']);
  });

  test('engines floor is pinned', async () => {
    const raw = await readFile(resolve('package.json'), 'utf8');
    const result = parseManifestJson(raw);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.manifest.engines.openchamber).toBe('>=2.8.0');
  });
```

If a property path or the `requestedGuestCapabilities` argument does not type-check, read `node_modules/@openchamber/sdk/dist/manifest.d.ts` and use the declared shape; the expected values stay.

- [ ] **Step 2: Run and verify failure**

Run: `bun test tests/manifest.test.ts`
Expected: the `sessionEvents` test FAILS (`undefined`); the other two PASS (they pin existing behavior).

- [ ] **Step 3: Add the manifest key.** In `package.json`, inside `openchamber.contributes`, next to `sessionControl`, add (multi-line like its neighbours):

```json
      "sessionEvents": {
        "events": ["turn-finished", "turn-failed"],
        "content": true
      },
```

- [ ] **Step 4: Run and verify pass**

Run: `bun test tests/manifest.test.ts`
Expected: PASS. If the SDK parser rejects the key, read its message and fix the JSON, not the test. No commit yet (committed with Task 2).

---

## Task 2: Pure module `src/service/sessionEvents.ts`

**Files:**
- Create: `tests/support/sessionEvents.ts`, `src/service/sessionEvents.ts`
- Test: `tests/sessionEvents.test.ts`

**Interfaces:**
- Produces from `tests/support/sessionEvents.ts`:
  - `eventOf(type: string, sessionId: string, options?: { content?: unknown; parentId?: string | null; directory?: string | null }): Record<string, unknown>`
  - `finishedContent(reply: string)`, `failedContent(errorType: string, message: string)`
- Produces from `src/service/sessionEvents.ts`:
  - `EMPTY_REPLY_REASON`, `TURN_FAILED_REASON`, `TURN_FAILED_PREFIX`, `AUTO_BLOCK_TYPE`
  - `HANDLED_EVENT_TYPES`, `isHandledEventType(type: string): boolean`
  - `parseSessionEvent(body: unknown): GuestSessionEventRequest | undefined`
  - `interface RunningCardMatch { entry: BoardCatalogEntry; card: TaskCard }`
  - `findRunningCardsBySession(catalog: BoardCatalog, sessionId: string): RunningCardMatch[]`
  - `type SessionEventPlan = { kind: 'ignore-logged'; message: string } | { kind: 'review'; summary: string } | { kind: 'block'; reason: string }`
  - `planSessionEvent(event: GuestSessionEventRequest, board: BoardState, card: TaskCard): SessionEventPlan` (only called for handled event types)
  - `commandForPlan(plan: { kind: 'review'; summary: string } | { kind: 'block'; reason: string }, cardId: string, nowIso: string): BoardCommand`

- [ ] **Step 1: Create the fixtures.**

```ts
// tests/support/sessionEvents.ts
import { SESSION_EVENTS_WIRE_VERSION } from '@openchamber/sdk';

interface EventOptions {
  readonly content?: unknown;
  readonly parentId?: string | null;
  readonly directory?: string | null;
}

// Builds a host session-event body that the SDK parser accepts.
export function eventOf(
  type: string,
  sessionId: string,
  options: EventOptions = {},
): Record<string, unknown> {
  return {
    v: SESSION_EVENTS_WIRE_VERSION,
    requestId: `req-${sessionId}`,
    event: {
      id: `evt-${sessionId}-${type}`,
      type,
      at: 1_700_000_000_000,
      session: { id: sessionId, parentId: options.parentId ?? null },
      project: { directory: options.directory ?? null },
      linked: [],
    },
    ...(options.content === undefined ? {} : { content: options.content }),
  };
}

export function finishedContent(reply: string): Record<string, unknown> {
  return { type: 'turn-finished', sessionTitle: null, reply, replyTruncated: false };
}

export function failedContent(errorType: string, message: string): Record<string, unknown> {
  return { type: 'turn-failed', sessionTitle: null, error: { type: errorType, message } };
}
```

- [ ] **Step 2: Write the failing tests.** Create `tests/sessionEvents.test.ts` with ONE import block at the top and all tests below it.

```ts
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { readSessionEventRequest } from '@openchamber/sdk';
import {
  AUTO_BLOCK_TYPE,
  commandForPlan,
  EMPTY_REPLY_REASON,
  findRunningCardsBySession,
  isHandledEventType,
  parseSessionEvent,
  planSessionEvent,
  TURN_FAILED_PREFIX,
  TURN_FAILED_REASON,
} from '../src/service/sessionEvents.ts';
import { createDefaultCatalogEntry } from '../src/domain/index.ts';
import { boardOf, seedCard } from './support/host.ts';
import { eventOf, failedContent, finishedContent } from './support/sessionEvents.ts';

describe('fixture', () => {
  test('eventOf is accepted by the SDK parser', () => {
    const body = eventOf('turn-finished', 's1', { content: finishedContent('hi') });
    expect(readSessionEventRequest(JSON.stringify(body))).not.toBeNull();
  });
});

describe('parseSessionEvent and isHandledEventType', () => {
  test('rejects absent, null, non-object and incomplete bodies', () => {
    for (const body of [undefined, null, 'text', 42, {}]) {
      expect(parseSessionEvent(body)).toBeUndefined();
    }
  });

  test('rejects content whose type differs from the event type', () => {
    const body = eventOf('turn-finished', 's1', { content: failedContent('Err', 'x') });
    expect(parseSessionEvent(body)).toBeUndefined();
  });

  test('accepts turn-finished and turn-failed', () => {
    const finished = parseSessionEvent(
      eventOf('turn-finished', 's1', { content: finishedContent('ok') }),
    );
    expect(finished?.event.type).toBe('turn-finished');
    expect(finished?.event.session.id).toBe('s1');
    const failed = parseSessionEvent(
      eventOf('turn-failed', 's2', { content: failedContent('Err', 'x') }),
    );
    expect(failed?.event.type).toBe('turn-failed');
  });

  test('only the two terminal turn types are handled', () => {
    expect(isHandledEventType('turn-finished')).toBe(true);
    expect(isHandledEventType('turn-failed')).toBe(true);
    expect(isHandledEventType('turn-started')).toBe(false);
    expect(isHandledEventType('session-deleted')).toBe(false);
  });
});

describe('findRunningCardsBySession', () => {
  test('matches running cards on non-archived boards by session id only', () => {
    const live = createDefaultCatalogEntry(
      boardOf(
        seedCard('a', 'running', 'a', undefined, 'p1', undefined, 's1'),
        seedCard('b', 'todo', 'b', undefined, 'p1', undefined, 's1'),
      ),
      [],
    );
    const archived = {
      ...createDefaultCatalogEntry(
        boardOf(seedCard('z', 'running', 'z', undefined, 'p1', undefined, 's1')),
        [],
      ),
      slug: 'old',
      archived: true as const,
    };
    const found = findRunningCardsBySession({ boards: [live, archived] }, 's1');
    expect(found.map((match) => match.card.id)).toEqual(['a']);
  });
});

function plan(type: string, content: unknown, board = boardOf(seedCard('c', 'running'))) {
  const event = parseSessionEvent(eventOf(type, 's1', content === undefined ? {} : { content }));
  if (event === undefined) throw new Error('fixture rejected');
  const card = board.tasks.find((task) => task.id === 'c');
  if (card === undefined) throw new Error('card missing');
  return planSessionEvent(event, board, card);
}

describe('planSessionEvent turn-finished', () => {
  test('non-blank reply reviews with the reply verbatim', () => {
    expect(plan('turn-finished', finishedContent('  Done.\n'))).toEqual({
      kind: 'review',
      summary: '  Done.\n',
    });
  });

  test('blank reply blocks with the empty-reply reason', () => {
    expect(plan('turn-finished', finishedContent(' \n '))).toEqual({
      kind: 'block',
      reason: EMPTY_REPLY_REASON,
    });
  });

  test('missing content or non-string reply is ignored with a log', () => {
    expect(plan('turn-finished', undefined).kind).toBe('ignore-logged');
    const notAString = { type: 'turn-finished', sessionTitle: null, reply: 5 };
    expect(plan('turn-finished', notAString).kind).toBe('ignore-logged');
  });

  test('open direct parents block instead of review', () => {
    const board = boardOf(
      seedCard('p1', 'todo', 'Alpha'),
      seedCard('p2', 'ready', 'Beta'),
      seedCard('c', 'running', 'c', undefined, undefined, ['p1', 'p2']),
    );
    expect(plan('turn-finished', finishedContent('Done'), board)).toEqual({
      kind: 'block',
      reason: 'Cannot move card to Review while direct parents are open: "Alpha" (p1), "Beta" (p2)',
    });
  });
});

describe('planSessionEvent turn-failed', () => {
  const cases: ReadonlyArray<readonly [string, unknown, string]> = [
    [
      'type and message',
      failedContent('RateLimit', 'slow down'),
      `${TURN_FAILED_PREFIX}RateLimit: slow down`,
    ],
    ['blank message', failedContent('RateLimit', '  '), `${TURN_FAILED_PREFIX}RateLimit`],
    ['blank type', failedContent(' ', 'slow down'), `${TURN_FAILED_PREFIX}slow down`],
    ['both blank', failedContent('', ' '), TURN_FAILED_REASON],
    [
      'malformed error',
      { type: 'turn-failed', sessionTitle: null, error: 'boom' },
      TURN_FAILED_REASON,
    ],
    ['no content', undefined, TURN_FAILED_REASON],
  ];
  for (const [name, content, reason] of cases) {
    test(name, () => {
      expect(plan('turn-failed', content)).toEqual({ kind: 'block', reason });
    });
  }

  test('open parents do not change a failed turn', () => {
    const board = boardOf(
      seedCard('p1', 'todo', 'Alpha'),
      seedCard('c', 'running', 'c', undefined, undefined, ['p1']),
    );
    expect(plan('turn-failed', failedContent('E', 'm'), board)).toEqual({
      kind: 'block',
      reason: `${TURN_FAILED_PREFIX}E: m`,
    });
  });
});

describe('commandForPlan', () => {
  test('review plan becomes requestReview', () => {
    expect(commandForPlan({ kind: 'review', summary: 'S' }, 'c', 'T')).toEqual({
      type: 'requestReview',
      input: { id: 'c', summary: 'S', nowIso: 'T' },
    });
  });

  test('block plan becomes blockCard with the auto block type', () => {
    expect(AUTO_BLOCK_TYPE).toBe('needs_input');
    expect(commandForPlan({ kind: 'block', reason: 'R' }, 'c', 'T')).toEqual({
      type: 'blockCard',
      input: { id: 'c', reason: 'R', blockType: AUTO_BLOCK_TYPE, nowIso: 'T' },
    });
  });
});

describe('sessionEvents.ts source rules', () => {
  test('has no fs, writes, timers, or banned session API names', () => {
    const source = readFileSync('src/service/sessionEvents.ts', 'utf8');
    expect(source).not.toMatch(/node:fs/);
    expect(source).not.toMatch(/writeFile|writeDocument/);
    expect(source).not.toMatch(/setTimeout|setInterval/);
    expect(source).not.toMatch(
      /startSession|openSession|listSessions|onSessions|listProjects|listWorktrees|host\.generate/,
    );
  });
});
```

`createDefaultCatalogEntry(board, events)` is used by `tests/liveBoardSessions.test.ts` (it returns a catalog entry with slug `default`).

- [ ] **Step 3: Run and verify failure**

Run: `bun test tests/sessionEvents.test.ts`
Expected: FAIL (module `src/service/sessionEvents.ts` not found).

- [ ] **Step 4: Implement the module.**

```ts
// src/service/sessionEvents.ts
import {
  readSessionEventRequest,
  type GuestSessionEventRequest,
  type GuestSessionEventType,
} from '@openchamber/sdk';
import {
  openParentsOf,
  type BlockType,
  type BoardCatalog,
  type BoardCatalogEntry,
  type BoardCommand,
  type BoardState,
  type TaskCard,
} from '../domain/index.ts';

export const EMPTY_REPLY_REASON = 'Agent finished its turn with an empty reply';
export const TURN_FAILED_REASON = 'Agent turn failed';
export const TURN_FAILED_PREFIX = 'Agent turn failed: ';
const OPEN_PARENTS_PREFIX = 'Cannot move card to Review while direct parents are open: ';
export const AUTO_BLOCK_TYPE: BlockType = 'needs_input';

// Terminal turn events this service reacts to; every other host event is ignored.
export const HANDLED_EVENT_TYPES = [
  'turn-finished',
  'turn-failed',
] as const satisfies readonly GuestSessionEventType[];

export type SessionEventPlan =
  | { readonly kind: 'ignore-logged'; readonly message: string }
  | { readonly kind: 'review'; readonly summary: string }
  | { readonly kind: 'block'; readonly reason: string };

export interface RunningCardMatch {
  readonly entry: BoardCatalogEntry;
  readonly card: TaskCard;
}

export function isHandledEventType(type: string): boolean {
  return (HANDLED_EVENT_TYPES as readonly string[]).includes(type);
}

// Parses a host session-event body; undefined means the body is not a valid event.
export function parseSessionEvent(body: unknown): GuestSessionEventRequest | undefined {
  if (typeof body !== 'object' || body === null) return undefined;
  return readSessionEventRequest(JSON.stringify(body)) ?? undefined;
}

// Running cards pinned to the session on non-archived boards; the session id is the only key.
export function findRunningCardsBySession(
  catalog: BoardCatalog,
  sessionId: string,
): RunningCardMatch[] {
  return catalog.boards
    .filter((entry) => entry.archived !== true)
    .flatMap((entry) =>
      entry.board.tasks
        .filter((card) => card.columnId === 'running' && card.assigneeSessionId === sessionId)
        .map((card) => ({ entry, card })),
    );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function failedReason(content: unknown): string {
  if (!isRecord(content) || !isRecord(content.error)) return TURN_FAILED_REASON;
  const parts = [content.error.type, content.error.message]
    .filter((part): part is string => typeof part === 'string')
    .map((part) => part.trim())
    .filter((part) => part !== '');
  return parts.length === 0 ? TURN_FAILED_REASON : `${TURN_FAILED_PREFIX}${parts.join(': ')}`;
}

function openParentsReason(board: BoardState, card: TaskCard): string | undefined {
  const open = openParentsOf(board, card.id);
  if (open.length === 0) return undefined;
  return `${OPEN_PARENTS_PREFIX}${open.map((parent) => `"${parent.title}" (${parent.id})`).join(', ')}`;
}

// Decides what a terminal turn event does to its card. Callers pass handled event types only.
// May throw when the board is inconsistent (for example a dangling parent id).
export function planSessionEvent(
  event: GuestSessionEventRequest,
  board: BoardState,
  card: TaskCard,
): SessionEventPlan {
  const content: unknown = event.content;
  if (event.event.type === 'turn-failed') {
    return { kind: 'block', reason: failedReason(content) };
  }
  if (!isRecord(content) || typeof content.reply !== 'string') {
    return {
      kind: 'ignore-logged',
      message: `turn-finished event ${event.event.id} has no usable reply content`,
    };
  }
  if (content.reply.trim() === '') {
    return { kind: 'block', reason: EMPTY_REPLY_REASON };
  }
  const parents = openParentsReason(board, card);
  if (parents !== undefined) return { kind: 'block', reason: parents };
  return { kind: 'review', summary: content.reply };
}

export function commandForPlan(
  plan: Exclude<SessionEventPlan, { kind: 'ignore-logged' }>,
  cardId: string,
  nowIso: string,
): BoardCommand {
  if (plan.kind === 'review') {
    return { type: 'requestReview', input: { id: cardId, summary: plan.summary, nowIso } };
  }
  return {
    type: 'blockCard',
    input: { id: cardId, reason: plan.reason, blockType: AUTO_BLOCK_TYPE, nowIso },
  };
}
```

If `BlockType`, `BoardCatalog`, `BoardCatalogEntry`, `BoardCommand`, or `openParentsOf` are not exported from `src/domain/index.ts`, import them from `../domain/board.ts`, `../domain/catalog.ts`, `../domain/events.ts` (check with `Grep`). `createDefaultCatalogEntry` is exported from the domain index (used by `tests/liveBoardSessions.test.ts`).

- [ ] **Step 5: Run and verify pass**

Run: `bun test tests/sessionEvents.test.ts`
Expected: PASS. If the SDK parser rejects the `turn-failed` malformed-error case, remove only that row from the table and keep the rest.

- [ ] **Step 6: Format, lint, typecheck**

Run: `bun run format`
Run: `bun run lint`
Run: `bun run typecheck`
Expected: clean. Fix findings by refactoring, never with ignore directives.

- [ ] **Step 7: Commit**

```bash
git add package.json tests/manifest.test.ts src/service/sessionEvents.ts tests/support/sessionEvents.ts tests/sessionEvents.test.ts
git commit -m "feat: manifest sessionEvents and session event planner"
```

---

## Task 3: Service route

**Files:**
- Modify: `src/service/app.ts`, `tests/service.test.ts`
- Create: `tests/serviceSessionEvents.test.ts`

**Interfaces:**
- Consumes: everything produced by Task 2; `SESSION_EVENTS_PATH`, `SESSION_EVENT_ERROR_MAX`, `SESSION_EVENT_REPLY_MAX` from `@openchamber/sdk`; existing `enqueue`, `openCatalog`, `writeDocument`, `schedulePass`, `wakeModeAfterApply`, `applyBoardCommand`, `messageOf`, `response`, `errorResponse`, `CHANGE_TOPIC`.
- Produces: `POST /session-events` answering `200 { ok: true } | 200 { ok: false, error } | 400 | 401`.

- [ ] **Step 1: Create the harness** at the top of `tests/serviceSessionEvents.test.ts` (one import block, then helpers). The helpers in `tests/service.test.ts` and `tests/serviceDispatcher.test.ts` are file-local; do not import them.

```ts
import { afterEach, describe, expect, spyOn, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import {
  SESSION_EVENT_ERROR_MAX,
  SESSION_EVENT_REPLY_MAX,
  SESSION_EVENTS_PATH,
} from '@openchamber/sdk';
import type { BoardState, TaskCard } from '../src/domain/index.ts';
import { createServiceApp } from '../src/service/app.ts';
import { wakeModeAfterApply } from '../src/service/dispatcher.ts';
import type { StartServiceSession } from '../src/service/hostSessions.ts';
import { createUnavailablePrCompletionChecksPort } from '../src/service/prCompletionChecks.ts';
import {
  AUTO_BLOCK_TYPE,
  EMPTY_REPLY_REASON,
  TURN_FAILED_PREFIX,
  TURN_FAILED_REASON,
} from '../src/service/sessionEvents.ts';
import { deserializeBoardCatalog, serializeBoardCatalog } from '../src/store/index.ts';
import { boardOf, NOW_ISO, seedCard } from './support/host.ts';
import { eventOf, failedContent, finishedContent } from './support/sessionEvents.ts';

const auth = { authorization: 'Bearer secret' };
const NOW = '2026-12-05T12:00:00.000Z';
const DOC = 'unused/board-document.json';

const spies: Array<{ mockRestore: () => void }> = [];
afterEach(() => {
  for (const spy of spies.splice(0)) spy.mockRestore();
});

// Silences and records a console method for one test.
function watch(method: 'error' | 'log') {
  const spy = spyOn(console, method).mockImplementation(() => {});
  spies.push(spy);
  return spy;
}

interface Overrides {
  readFile?: (path: string) => Promise<string | undefined>;
  writeFile?: (path: string, content: string, exclusive: boolean) => Promise<void>;
  emit?: (topic: string, data: { at: string }) => Promise<void>;
  startSession?: StartServiceSession;
  nowIso?: () => string;
}

function harness(overrides: Overrides = {}) {
  const files = new Map<string, string>();
  const writes: string[] = [];
  const emits: string[] = [];
  const starts: Array<{ prompt: string; projectId: string; title: string }> = [];
  const startServiceSession: StartServiceSession =
    overrides.startSession ??
    (async (input) => {
      starts.push(input);
      return { sessionId: `sess-new-${starts.length}`, directory: null };
    });
  const app = createServiceApp({
    dataDir: 'unused',
    token: 'secret',
    port: 0,
    nowIso: overrides.nowIso ?? (() => NOW),
    newId: () => 'id-1',
    prCompletionChecks: createUnavailablePrCompletionChecksPort(),
    startServiceSession,
    emit:
      overrides.emit ??
      (async (topic) => {
        emits.push(topic);
      }),
    readFile: overrides.readFile ?? (async (path) => files.get(path)),
    writeFile:
      overrides.writeFile ??
      (async (path, content) => {
        writes.push(path);
        files.set(path, content);
      }),
  });
  return { app, files, writes, emits, starts };
}

type Harness = ReturnType<typeof harness>;

interface SeedBoard {
  readonly slug: string;
  readonly board: BoardState;
  readonly archived?: true;
}

// Seeds an already migrated catalog (serialized catalog, no events). A legacy `{ board, events }`
// file migrates inside `openCatalog` with an extra write and emit, which would skew counts.
function seed(h: Harness, ...boards: SeedBoard[]) {
  h.files.set(
    DOC,
    JSON.stringify(
      serializeBoardCatalog({
        boards: boards.map((entry) => ({
          slug: entry.slug,
          name: entry.slug,
          description: '',
          ...(entry.archived === undefined ? {} : { archived: entry.archived }),
          board: entry.board,
          events: [],
        })),
      }),
    ),
  );
}

// A running card pinned to a session, with the open run attempt `seedCard` does not create.
function running(id: string, sessionId: string, extra: Partial<TaskCard> = {}): TaskCard {
  return {
    ...seedCard(id, 'running', id, undefined, 'proj', undefined, sessionId),
    runAttempts: [{ startedAtIso: NOW_ISO, sessionId }],
    ...extra,
  };
}

function waiting(id = 'w'): TaskCard {
  return seedCard(id, 'ready', id, undefined, 'proj');
}

// One free slot only when the running card is moved away; positive wake tests use this.
function tightBoard(...tasks: TaskCard[]): BoardState {
  return { ...boardOf(...tasks), maxConcurrentRunning: 1 };
}

// Room for a second running card, so a wrongly scheduled pass would visibly start `waiting()`.
function roomyBoard(...tasks: TaskCard[]): BoardState {
  return { ...boardOf(...tasks), maxConcurrentRunning: 2 };
}

function post(h: Harness, body: unknown, headers: Record<string, string> = auth) {
  return h.app.handle({ method: 'POST', path: SESSION_EVENTS_PATH, headers, body });
}

function entryOf(h: Harness, slug = 'default') {
  const raw = h.files.get(DOC);
  if (raw === undefined) throw new Error('document missing');
  const entry = deserializeBoardCatalog(JSON.parse(raw)).boards.find((b) => b.slug === slug);
  if (entry === undefined) throw new Error(`board missing: ${slug}`);
  return entry;
}

function cardOf(h: Harness, id: string, slug = 'default'): TaskCard | undefined {
  return entryOf(h, slug).board.tasks.find((task) => task.id === id);
}

const finished = (reply: string, sessionId = 's1') =>
  eventOf('turn-finished', sessionId, { content: finishedContent(reply) });
const failed = (type: string, message: string, sessionId = 's1') =>
  eventOf('turn-failed', sessionId, { content: failedContent(type, message) });
```

Also edit `tests/service.test.ts`: the 401 route list near line 58 is an array of path strings (the method is derived there). Add the string `'/session-events'` to it.

- [ ] **Step 2: Red slice A, route skeleton** (append).

```ts
describe('POST /session-events skeleton', () => {
  // 401 is already produced for every path before routing, so this one is green from the start.
  test('401 without Bearer', async () => {
    const h = harness();
    expect((await post(h, finished('x'), {})).status).toBe(401);
  });

  test('400 for unparsable bodies', async () => {
    const h = harness();
    seed(h, { slug: 'default', board: tightBoard(running('c', 's1')) });
    const bodies = [
      undefined,
      null,
      'text',
      {},
      eventOf('turn-finished', 's1', { content: failedContent('E', 'm') }),
    ];
    for (const body of bodies) {
      expect((await post(h, body)).status).toBe(400);
    }
  });

  test('silent ok:true for ignorable events', async () => {
    const h = harness();
    const logs = watch('log');
    const errors = watch('error');
    seed(h, { slug: 'default', board: tightBoard(running('c', 's1')) });
    const before = h.files.get(DOC);
    const ignorable = [
      eventOf('turn-started', 's1'),
      eventOf('turn-finished', 's1', { parentId: 'root', content: finishedContent('x') }),
      finished('x', 'unknown'),
    ];
    for (const body of ignorable) {
      expect(await post(h, body)).toEqual({ status: 200, body: { ok: true } });
    }
    expect(h.writes).toHaveLength(0);
    expect(h.emits).toHaveLength(0);
    expect(logs).not.toHaveBeenCalled();
    expect(errors).not.toHaveBeenCalled();
    expect(h.files.get(DOC)).toBe(before);
  });

  test('missing board document is ok:true', async () => {
    const h = harness();
    expect(await post(h, finished('x'))).toEqual({ status: 200, body: { ok: true } });
    expect(h.writes).toHaveLength(0);
  });
});
```

- [ ] **Step 3: Red slice B, outcomes** (append).

```ts
describe('POST /session-events outcomes', () => {
  test('non-blank reply reviews, closes the attempt abandoned, one write and one emit', async () => {
    const h = harness();
    seed(h, { slug: 'default', board: tightBoard(running('c', 's1')) });
    const result = await post(h, finished('Done. All tests pass.'));
    await h.app.flushDispatcherPasses();
    expect(result).toEqual({ status: 200, body: { ok: true } });
    const card = cardOf(h, 'c');
    expect(card?.columnId).toBe('review');
    expect(card?.reviewSummary).toBe('Done. All tests pass.');
    expect(card?.assigneeSessionId).toBe('s1');
    expect(card?.runAttempts?.[0]?.outcome).toBe('abandoned');
    expect(card?.runAttempts?.[0]?.summary).toBe('Done. All tests pass.');
    expect(h.writes).toHaveLength(1);
    expect(h.emits).toEqual(['kanban-flow.board-changed']);
  });

  test('blank reply blocks with the empty-reply reason', async () => {
    const h = harness();
    seed(h, { slug: 'default', board: tightBoard(running('c', 's1')) });
    await post(h, finished('   '));
    const card = cardOf(h, 'c');
    expect(card?.columnId).toBe('blocked');
    expect(card?.blockReason).toBe(EMPTY_REPLY_REASON);
    expect(card?.blockType).toBe(AUTO_BLOCK_TYPE);
    expect(card?.runAttempts?.[0]?.outcome).toBe('blocked');
  });

  test('open direct parents block with the parents text, one write and one emit', async () => {
    const h = harness();
    seed(h, {
      slug: 'default',
      board: tightBoard(seedCard('p', 'todo', 'Parent'), running('c', 's1', { parentIds: ['p'] })),
    });
    await post(h, finished('Done'));
    await h.app.flushDispatcherPasses();
    const card = cardOf(h, 'c');
    expect(card?.columnId).toBe('blocked');
    expect(card?.blockReason).toBe(
      'Cannot move card to Review while direct parents are open: "Parent" (p)',
    );
    expect(h.writes).toHaveLength(1);
    expect(h.emits).toEqual(['kanban-flow.board-changed']);
  });

  test('turn-finished without content or with a non-string reply is ignored with a log', async () => {
    const h = harness();
    const errors = watch('error');
    seed(h, { slug: 'default', board: tightBoard(running('c', 's1')) });
    expect(await post(h, eventOf('turn-finished', 's1'))).toEqual({
      status: 200,
      body: { ok: true },
    });
    const notAString = { type: 'turn-finished', sessionTitle: null, reply: 5 };
    await post(h, eventOf('turn-finished', 's1', { content: notAString }));
    expect(cardOf(h, 'c')?.columnId).toBe('running');
    expect(errors).toHaveBeenCalledTimes(2);
    expect(h.writes).toHaveLength(0);
  });

  const failures: ReadonlyArray<readonly [string, unknown, string]> = [
    ['type and message', failedContent('RateLimit', 'slow'), `${TURN_FAILED_PREFIX}RateLimit: slow`],
    ['blank message', failedContent('RateLimit', ' '), `${TURN_FAILED_PREFIX}RateLimit`],
    ['blank type', failedContent(' ', 'slow'), `${TURN_FAILED_PREFIX}slow`],
    ['both blank', failedContent('', ' '), TURN_FAILED_REASON],
    ['malformed error', { type: 'turn-failed', sessionTitle: null, error: 'boom' }, TURN_FAILED_REASON],
    ['no content', undefined, TURN_FAILED_REASON],
  ];
  for (const [name, content, reason] of failures) {
    test(`turn-failed ${name}`, async () => {
      const h = harness();
      seed(h, { slug: 'default', board: tightBoard(running('c', 's1')) });
      await post(h, eventOf('turn-failed', 's1', content === undefined ? {} : { content }));
      const card = cardOf(h, 'c');
      expect(card?.columnId).toBe('blocked');
      expect(card?.blockReason).toBe(reason);
      expect(card?.blockType).toBe(AUTO_BLOCK_TYPE);
    });
  }

  test('turn-failed ignores open parents', async () => {
    const h = harness();
    seed(h, {
      slug: 'default',
      board: tightBoard(seedCard('p', 'todo'), running('c', 's1', { parentIds: ['p'] })),
    });
    await post(h, failed('E', 'm'));
    expect(cardOf(h, 'c')?.blockReason).toBe(`${TURN_FAILED_PREFIX}E: m`);
  });

  test('same reason on a repeat lands in triage with both events', async () => {
    const h = harness();
    seed(h, {
      slug: 'default',
      board: tightBoard(running('c', 's1', { blockReason: EMPTY_REPLY_REASON, blockRetryCount: 1 })),
    });
    await post(h, finished(''));
    expect(cardOf(h, 'c')?.columnId).toBe('triage');
    const events = entryOf(h).events;
    expect(
      events.some((event) => event.kind === 'card.blocked' && event.destination === 'triage'),
    ).toBe(true);
    expect(
      events.some((event) => event.kind === 'card.moved' && event.toColumnId === 'triage'),
    ).toBe(true);
  });

  test('a second event after review is ignored and the pin stays', async () => {
    const h = harness();
    seed(h, { slug: 'default', board: tightBoard(running('c', 's1')) });
    await post(h, finished('first'));
    await post(h, finished('second'));
    expect(h.writes).toHaveLength(1);
    expect(cardOf(h, 'c')?.reviewSummary).toBe('first');
    expect(cardOf(h, 'c')?.assigneeSessionId).toBe('s1');
  });

  test('a maximum-size reply round-trips through catalog reload', async () => {
    const h = harness();
    seed(h, { slug: 'default', board: tightBoard(running('c', 's1')) });
    const reply = 'x'.repeat(SESSION_EVENT_REPLY_MAX);
    await post(
      h,
      eventOf('turn-finished', 's1', {
        content: { ...finishedContent(reply), replyTruncated: true },
      }),
    );
    expect(cardOf(h, 'c')?.reviewSummary).toBe(reply);
  });

  test('logs never contain the reply or the error message', async () => {
    const errors = watch('error');
    const h = harness({
      emit: async () => {
        throw new Error('bus down');
      },
    });
    seed(h, { slug: 'default', board: tightBoard(running('c', 's1'), running('d', 's2')) });
    await post(h, finished('SECRET-REPLY'));
    await post(h, failed('E', 'SECRET-ERROR', 's2'));
    await post(h, eventOf('turn-finished', 's9', { content: { type: 'turn-finished', reply: 7 } }));
    const logged = JSON.stringify(errors.mock.calls);
    expect(errors).toHaveBeenCalled();
    expect(logged).not.toContain('SECRET-REPLY');
    expect(logged).not.toContain('SECRET-ERROR');
  });
});
```

The last body in the logging test is malformed (`reply: 7`, no `sessionTitle`/`replyTruncated`); if the SDK parser rejects it with 400, replace it with a valid-shaped content with a non-string reply as in the ignore test above.

- [ ] **Step 4: Red slice C, lookup** (append).

```ts
describe('POST /session-events lookup', () => {
  test('goal card is untouched for both events', async () => {
    const h = harness();
    seed(h, { slug: 'default', board: tightBoard(running('g', 's1', { goal: true })) });
    await post(h, finished('Done'));
    await post(h, failed('E', 'm'));
    expect(cardOf(h, 'g')?.columnId).toBe('running');
    expect(h.writes).toHaveLength(0);
    expect(h.emits).toHaveLength(0);
  });

  for (const column of ['todo', 'ready', 'review', 'blocked', 'done'] as const) {
    test(`card in ${column} is ignored`, async () => {
      const h = harness();
      const card = seedCard('c', column, 'c', undefined, 'proj', undefined, 's1');
      seed(h, { slug: 'default', board: tightBoard(card) });
      await post(h, finished('Done'));
      expect(cardOf(h, 'c')?.columnId).toBe(column);
      expect(h.writes).toHaveLength(0);
      expect(h.emits).toHaveLength(0);
    });
  }

  test('card on a non-default board moves; archived boards are not scanned', async () => {
    const h = harness();
    seed(
      h,
      { slug: 'default', board: tightBoard() },
      { slug: 'ops', board: tightBoard(running('c', 's1')) },
      { slug: 'old', board: tightBoard(running('z', 's2')), archived: true },
    );
    await post(h, finished('Done'));
    await post(h, finished('Done', 's2'));
    expect(cardOf(h, 'c', 'ops')?.columnId).toBe('review');
    expect(cardOf(h, 'z', 'old')?.columnId).toBe('running');
  });

  test('project fields are not compared', async () => {
    const h = harness();
    seed(h, { slug: 'default', board: tightBoard(running('c', 's1')) });
    await post(
      h,
      eventOf('turn-finished', 's1', {
        content: finishedContent('Done'),
        directory: '/some/other/dir',
      }),
    );
    expect(cardOf(h, 'c')?.columnId).toBe('review');
  });

  test('ambiguous match on one board and across boards moves nothing and logs', async () => {
    const h = harness();
    const errors = watch('error');
    seed(h, { slug: 'default', board: tightBoard(running('a', 's1'), running('b', 's1')) });
    await post(h, finished('Done'));
    expect(cardOf(h, 'a')?.columnId).toBe('running');
    expect(cardOf(h, 'b')?.columnId).toBe('running');
    expect(errors).toHaveBeenCalledTimes(1);

    seed(
      h,
      { slug: 'default', board: tightBoard(running('a', 's1')) },
      { slug: 'ops', board: tightBoard(running('c', 's1')) },
    );
    await post(h, finished('Done'));
    expect(cardOf(h, 'a')?.columnId).toBe('running');
    expect(cardOf(h, 'c', 'ops')?.columnId).toBe('running');
    expect(errors).toHaveBeenCalledTimes(2);
    expect(h.writes).toHaveLength(0);
  });
});
```

- [ ] **Step 5: Red slice D, failure contract** (append).

```ts
describe('POST /session-events failure contract', () => {
  test('catalog read failure answers ok:false with a cut error', async () => {
    const h = harness({
      readFile: async () => {
        throw new Error('e'.repeat(5000));
      },
    });
    const result = await post(h, finished('Done'));
    const body = result.body as { ok: boolean; error: string };
    expect(result.status).toBe(200);
    expect(body.ok).toBe(false);
    expect(body.error).toHaveLength(SESSION_EVENT_ERROR_MAX);
    expect(Object.keys(body).sort()).toEqual(['error', 'ok']);
  });

  test('corrupt catalog JSON answers ok:false and writes nothing', async () => {
    const h = harness();
    h.files.set(DOC, '{not json');
    const result = await post(h, finished('Done'));
    expect((result.body as { ok: boolean }).ok).toBe(false);
    expect(h.writes).toHaveLength(0);
  });

  test('write failure answers ok:false, no emit, no card started', async () => {
    const h = harness({
      writeFile: async () => {
        throw new Error('disk full');
      },
    });
    // Roomy board: if a pass were wrongly scheduled, the waiting card would start.
    seed(h, { slug: 'default', board: roomyBoard(running('c', 's1'), waiting()) });
    const result = await post(h, finished('Done'));
    await h.app.flushDispatcherPasses();
    expect(result).toEqual({ status: 200, body: { ok: false, error: 'disk full' } });
    expect(h.emits).toHaveLength(0);
    expect(h.starts).toHaveLength(0);
  });

  test('emit failure after write answers ok:true, keeps state, still wakes the dispatcher', async () => {
    const errors = watch('error');
    const h = harness({
      emit: async () => {
        throw new Error('bus down');
      },
    });
    seed(h, { slug: 'default', board: tightBoard(running('c', 's1'), waiting()) });
    const result = await post(h, finished('Done'));
    await h.app.flushDispatcherPasses();
    expect(result).toEqual({ status: 200, body: { ok: true } });
    expect(cardOf(h, 'c')?.columnId).toBe('review');
    expect(errors).toHaveBeenCalled();
    expect(h.starts).toHaveLength(1);
  });

  test('unexpected domain throw (blank timestamp) writes nothing and answers ok:true', async () => {
    const errors = watch('error');
    const h = harness({ nowIso: () => '' });
    seed(h, { slug: 'default', board: tightBoard(running('c', 's1')) });
    expect(await post(h, finished('Done'))).toEqual({ status: 200, body: { ok: true } });
    expect(h.writes).toHaveLength(0);
    expect(errors).toHaveBeenCalled();
  });

  test('a dangling parent id is logged and answers ok:true instead of muting events', async () => {
    const errors = watch('error');
    const h = harness();
    seed(h, {
      slug: 'default',
      board: tightBoard(running('c', 's1', { parentIds: ['missing'] })),
    });
    expect(await post(h, finished('Done'))).toEqual({ status: 200, body: { ok: true } });
    expect(h.writes).toHaveLength(0);
    expect(errors).toHaveBeenCalled();
    expect(cardOf(h, 'c')?.columnId).toBe('running');
  });
});
```

If seeding a dangling `parentIds` is rejected by `deserializeBoardCatalog`, build the dangling case by writing the catalog JSON directly (parse the serialized document, edit the card's `parentIds`, store it back) instead of dropping the test.

- [ ] **Step 6: Red slice E, dispatcher wake** (append).

```ts
describe('POST /session-events dispatcher wake', () => {
  test('auto review frees the slot and a waiting ready card starts', async () => {
    const h = harness();
    seed(h, { slug: 'default', board: tightBoard(running('c', 's1'), waiting()) });
    await post(h, finished('Done'));
    await h.app.flushDispatcherPasses();
    expect(h.starts).toHaveLength(1);
    expect(cardOf(h, 'w')?.columnId).toBe('running');
  });

  test('auto block frees the slot too', async () => {
    const h = harness();
    seed(h, { slug: 'default', board: tightBoard(running('c', 's1'), waiting()) });
    await post(h, failed('E', 'm'));
    await h.app.flushDispatcherPasses();
    expect(h.starts).toHaveLength(1);
  });

  test('ignored events start nothing', async () => {
    const h = harness();
    // Room for a second running card and one non-goal running card: a wrongly scheduled pass
    // would start the waiting card, so zero starts proves no pass was scheduled.
    seed(h, {
      slug: 'default',
      board: roomyBoard(running('g', 'sg', { goal: true }), running('x', 'sx'), waiting()),
    });
    const ignored = [
      finished('x', 'nobody'),
      finished('x', 'sg'),
      eventOf('turn-finished', 'sx', { parentId: 'root', content: finishedContent('x') }),
      eventOf('turn-finished', 'sx'),
    ];
    for (const body of ignored) await post(h, body);
    await h.app.flushDispatcherPasses();
    expect(h.starts).toHaveLength(0);
  });

  test('the answer is not delayed by a pending host start', async () => {
    let release: (value: { sessionId: string; directory: null }) => void = () => {};
    let signalStarted: () => void = () => {};
    const started = new Promise<void>((resolve) => {
      signalStarted = resolve;
    });
    const h = harness({
      startSession: () =>
        new Promise((resolve) => {
          release = resolve;
          signalStarted();
        }),
    });
    seed(h, { slug: 'default', board: tightBoard(running('c', 's1'), waiting()) });
    // Awaiting the answer directly: a hang here would mean the handler awaited the pass.
    expect(await post(h, finished('Done'))).toEqual({ status: 200, body: { ok: true } });
    await started;
    release({ sessionId: 'sess-late', directory: null });
    await h.app.flushDispatcherPasses();
    expect(cardOf(h, 'w')?.assigneeSessionId).toBe('sess-late');
  });

  // Characterization: green before the route exists.
  test('requestReview and blockCard wake claim and stale', () => {
    const before = boardOf(running('c', 's1'));
    const afterReview = boardOf({ ...running('c', 's1'), columnId: 'review' });
    const afterBlocked = boardOf({ ...running('c', 's1'), columnId: 'blocked' });
    expect(wakeModeAfterApply('requestReview', before, afterReview)).toBe('claim+stale');
    expect(wakeModeAfterApply('blockCard', before, afterBlocked)).toBe('claim+stale');
  });
});
```

If `StartServiceSession` has a different parameter or result shape, copy it from `tests/serviceDispatcher.test.ts:59-63` and `src/service/hostSessions.ts`.

- [ ] **Step 7: Red slice F, timer-free source scan** (append).

```ts
describe('app.ts source rules for the session-events route', () => {
  test('has no timers', () => {
    expect(readFileSync('src/service/app.ts', 'utf8')).not.toMatch(/setTimeout|setInterval/);
  });
});
```

The "exactly one `async function writeDocument`" check already exists in `tests/service.test.ts` and stays green.

- [ ] **Step 8: Run and verify the red state**

Run: `bun test tests/serviceSessionEvents.test.ts`
Expected: slices B, C, D (except the read-failure cases that need the route), E positive tests FAIL because the route does not exist (the request falls through to the unknown-path answer). Already green by design: the 401 test, the timer scan, the characterization wake test, and the "ignores/leaves untouched" assertions that hold trivially. That is expected; the positive moves are what turn green in Step 9.

- [ ] **Step 9: Implement the route in `src/service/app.ts`.**

Imports (merge into the existing import blocks; `BoardCatalog`, `BoardCommand`, `applyBoardCommand` are already imported there):

```ts
import { SESSION_EVENT_ERROR_MAX, SESSION_EVENTS_PATH } from '@openchamber/sdk';
import {
  commandForPlan,
  findRunningCardsBySession,
  isHandledEventType,
  parseSessionEvent,
  planSessionEvent,
} from './sessionEvents.ts';
```

Handler, placed next to `applyGoalCommand` inside `createServiceApp`:

```ts
  // Handles one host session event. The route never rejects; see design D4.
  async function handleSessionEvent(body: unknown): Promise<ServiceResponse> {
    const event = parseSessionEvent(body);
    if (event === undefined) return errorResponse(400, 'Invalid session event');
    const ack = response(200, { ok: true });
    if (!isHandledEventType(event.event.type) || event.event.session.parentId !== null) {
      return ack;
    }
    try {
      return await enqueue(async () => {
        const catalog = await openCatalog();
        if (catalog === undefined) return ack;
        const matches = findRunningCardsBySession(catalog, event.event.session.id);
        const [match] = matches;
        if (match === undefined) return ack;
        if (matches.length > 1) {
          console.error(`Session event ${event.event.id}: session matches several running cards`);
          return ack;
        }
        if (match.card.goal === true) return ack;
        let moved:
          | { readonly type: string; readonly outcome: ReturnType<typeof applyBoardCommand> }
          | undefined;
        try {
          const plan = planSessionEvent(event, match.entry.board, match.card);
          if (plan.kind === 'ignore-logged') {
            console.error(plan.message);
          } else {
            const command = commandForPlan(plan, match.card.id, options.nowIso());
            moved = {
              type: command.type,
              outcome: applyBoardCommand(match.entry.board, command, match.entry.events.length),
            };
          }
        } catch (reason) {
          console.error(`Session event ${event.event.id}: ${messageOf(reason)}`);
          return ack;
        }
        if (moved === undefined) return ack;
        const nextCatalog: BoardCatalog = {
          boards: catalog.boards.map((entry) =>
            entry.slug === match.entry.slug
              ? {
                  ...entry,
                  board: moved.outcome.board,
                  events: [...entry.events, ...moved.outcome.events],
                }
              : entry,
          ),
        };
        await writeDocument(nextCatalog, false);
        try {
          await options.emit(CHANGE_TOPIC, { at: options.nowIso() });
        } catch (reason) {
          console.error(`Session event ${event.event.id}: emit failed: ${messageOf(reason)}`);
        }
        const wake = wakeModeAfterApply(moved.type, match.entry.board, moved.outcome.board);
        if (wake !== undefined) {
          schedulePass(match.entry.slug, wake);
        }
        return ack;
      });
    } catch (reason) {
      return response(200, {
        ok: false,
        error: messageOf(reason).slice(0, SESSION_EVENT_ERROR_MAX),
      });
    }
  }
```

Only `openCatalog()` and `writeDocument` can reject out of the inner callback, so only those reach the outer `ok:false` catch; the planning and domain step is caught inside and answers `ok:true`. `wakeModeAfterApply` takes `type: string`, so no literal-union cast is needed. If Biome reports cognitive-complexity or size findings, extract the persist half (`nextCatalog`, `writeDocument`, emit, wake) into a small `persistSessionMove(catalog, match, moved)` closure; do not add lint ignores.

Route in `handle`, immediately after the `authorized` check (`if (!authorized(request)) { return errorResponse(401, 'Unauthorized'); }`) and before the `/health` branch:

```ts
    if (request.method === 'POST' && request.path === SESSION_EVENTS_PATH) {
      return handleSessionEvent(request.body);
    }
```

- [ ] **Step 10: Run and verify green**

Run: `bun test tests/serviceSessionEvents.test.ts tests/sessionEvents.test.ts tests/service.test.ts tests/serviceDispatcher.test.ts tests/assigneeStyles.test.ts`
Expected: PASS. If `assigneeStyles` fails on a banned identifier in `app.ts`, reword that comment or name.

- [ ] **Step 11: Format, lint, typecheck**

Run: `bun run format`
Run: `bun run lint`
Run: `bun run typecheck`
Expected: clean; fix by refactoring.

- [ ] **Step 12: Commit**

```bash
git add src/service/app.ts tests/serviceSessionEvents.test.ts tests/service.test.ts
git commit -m "feat: move running cards on host turn events"
```

---

## Task 4: Guest characterization

**Files:**
- Modify: `tests/liveBoardSessions.test.ts`, `tests/sessionStartPanel.test.ts`

These pin existing guest behavior named in the delta specs. They must pass with no production change.

- [ ] **Step 1: Live-board test.** Append inside `describe('live session registry', …)` in `tests/liveBoardSessions.test.ts` (all helpers and imports already exist there: `fakeHost`, `rendererSpy`, `createBoardReady`, `settle`, `sessionRecord`, `serializeBoardCatalog`, `createDefaultCatalogEntry`, `boardOf`, `seedCard`):

```ts
  test('a service move to review appears through the usual reload and drops the subscription', async () => {
    const card = seedCard('r', 'running', 'R', undefined, 'p1', undefined, 'ses-1');
    const documentOf = (board: ReturnType<typeof boardOf>) =>
      JSON.stringify(serializeBoardCatalog({ boards: [createDefaultCatalogEntry(board, [])] }));
    const shared = { document: documentOf(boardOf(card)), idCounter: 0 };
    const fake = fakeHost(new Map(), [{ id: 'p1', name: 'P1', directory: '/p1' }], { shared });
    fake.setSessions('p1', [sessionRecord('ses-1', 'p1', 'idle', 'completed')]);
    const spy = rendererSpy();
    await createBoardReady(spy.renderer, { surface: 'panel' })(fake.host);
    await settle();
    expect(fake.sessionsListeners.filter((entry) => entry.projectId === 'p1')).toHaveLength(1);
    const appliesBefore = fake.serviceRequests.filter((r) => r.path === '/v1/apply').length;

    // The service writes the moved card, then emits board-changed.
    shared.document = documentOf(boardOf({ ...card, columnId: 'review' }));
    fake.emitServiceEvent('kanban-flow.board-changed', { at: '2026-12-05T12:00:00.000Z' });
    await settle();

    expect(spy.renders.at(-1)?.tasks[0]?.columnId).toBe('review');
    expect(fake.sessionsListeners.filter((entry) => entry.projectId === 'p1')).toHaveLength(0);
    expect(fake.serviceRequests.filter((r) => r.path === '/v1/apply').length).toBe(appliesBefore);
  });
```

- [ ] **Step 2: Session-start test.** Append inside `describe('section.card-session states and live setProjects sync', …)` in `tests/sessionStartPanel.test.ts` (helpers `setup`, `cardNode`, `panel`, `sessionIdText`, `boardOf`, `seedCard` are already imported):

```ts
  test('detail follows a service move after reload with the static prior-session presentation', () => {
    const card = seedCard('r', 'running', 'Run', undefined, 'p1', undefined, 'ses-1');
    const h = setup(boardOf(card));
    cardNode(h.root, 'r').click();
    h.renderer.setSessionProjections({
      r: { status: 'ready', activity: 'idle', outcome: 'completed' },
    });
    expect(h.root.querySelector('.card-session-status')?.textContent).toBe(
      'Activity: idle · Outcome: completed',
    );

    // The reload after the service moved the card repaints the board with the card in review.
    h.renderer.renderBoard(boardOf({ ...card, columnId: 'review' }), h.handlers);

    expect(panel(h.root)).not.toBeNull();
    expect(h.root.querySelector('.card-session-status')).toBeNull();
    expect(sessionIdText(h.root)).toBe('Session: ses-1');
    expect(h.moveCalls).toEqual([]);
  });
```

- [ ] **Step 3: Run**

Run: `bun test tests/liveBoardSessions.test.ts tests/sessionStartPanel.test.ts`
Expected: PASS with no production change. If a test fails, the spec scenario or the harness use is wrong (for example a repaint closes the detail): stop and report instead of changing guest code; do not weaken the assertion.

- [ ] **Step 4: Format and commit**

Run: `bun run format`
Run: `bun run lint`

```bash
git add tests/liveBoardSessions.test.ts tests/sessionStartPanel.test.ts
git commit -m "test: pin guest behaviour on service-driven column moves"
```

---

## Task 5: Build, check, living text

**Files:**
- Rebuilt: `service/main.js`

- [ ] **Step 1: Build**

Run: `bun run build`
Expected: succeeds; only `service/main.js` changes among bundles.

- [ ] **Step 2: Verify bundles**

Run: `git status --short`
Expected: among bundles only `service/main.js` is modified; `panel/*.js` and `plugin/index.js` unchanged.

Run: `rg -c 'from "@openchamber/sdk"' service/main.js`
Expected: no matches (exit code 1).

- [ ] **Step 3: Format check and full check**

Run: `bun run format:check`
Expected: clean (otherwise `bun run format`, review `git diff --stat` for unrelated rewrites).

Run: `bun run check`
Expected: lint, typecheck, tests, build, `verify:manifest` all pass. Fix findings by refactoring.

- [ ] **Step 4: Commit the build**

```bash
git add service/main.js
git commit -m "build: rebuild service bundle with session events route"
```

If `bun run check` produced further tracked changes (rebuilt bundle after format), stage exactly those files by name.

- [ ] **Step 5: Hand off to sync.** The `live-board` Purpose line is reworded by hand after `openspec-sync-specs`: the guest registry never mutates the board on session end, and the service moves running cards on terminal turn events. `.openspec.yaml` and every dotfile stay unstaged.

---

## Self-Review

- Spec coverage: manifest/engines (T1), route + status codes + log hygiene + lookup + outcomes + parents + failed texts + repeat→triage + one write/emit + timer-free (T2–T3), dispatcher wake incl. emit-failure, ignored causes with a free slot, and non-awaited pass (T3 slice E), guest scenarios (T4), build/verify (T5), Purpose reword (T5.5).
- Names used consistently: `parseSessionEvent`, `planSessionEvent`, `findRunningCardsBySession`, `commandForPlan`, `isHandledEventType`, `HANDLED_EVENT_TYPES`, `EMPTY_REPLY_REASON`, `TURN_FAILED_REASON`, `TURN_FAILED_PREFIX`, `AUTO_BLOCK_TYPE`, `eventOf`, `finishedContent`, `failedContent`, `harness`, `seed`, `running`, `waiting`, `tightBoard`, `roomyBoard`, `post`, `entryOf`, `cardOf`, `watch`.
