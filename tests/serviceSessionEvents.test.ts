import { afterEach, describe, expect, spyOn, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { SESSION_EVENT_REPLY_MAX, SESSION_EVENTS_PATH } from '@openchamber/sdk';
import type { BoardState, TaskCard } from '../src/domain/index.ts';
import { createServiceApp } from '../src/service/app.ts';
import { wakeModeAfterApply } from '../src/service/dispatcher.ts';
import type { ServiceSessionControl, StartServiceSession } from '../src/service/hostSessions.ts';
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
  sessionControl?: ServiceSessionControl;
  nowIso?: () => string;
  onCatalogWritten?: () => void;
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
    ...(overrides.onCatalogWritten === undefined
      ? {}
      : { onCatalogWritten: overrides.onCatalogWritten }),
    ...(overrides.sessionControl === undefined ? {} : { sessionControl: overrides.sessionControl }),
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
    renameFile: async (from, to) => {
      const content = files.get(from);
      if (content === undefined) {
        throw new Error(`Missing file: ${from}`);
      }
      files.delete(from);
      files.set(to, content);
    },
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

// One slot only: moving the running card away frees it. Positive wake tests use this.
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

describe('POST /session-events outcomes', () => {
  test('non-blank reply reviews, closes the attempt abandoned, one write and one emit', async () => {
    const h = harness();
    seed(h, { slug: 'default', board: tightBoard(running('c', 's1')) });
    const result = await post(h, finished('Done. All tests pass.'));
    await h.app.flushDispatcherPasses();
    expect(result).toEqual({ status: 200, body: { ok: true } });
    const card = cardOf(h, 'c');
    expect(card?.columnId).toBe('review');
    expect(card?.workReport).toBe('Done. All tests pass.');
    expect(card?.reviewSummary).toBeUndefined();
    expect(card?.assigneeSessionId).toBeUndefined();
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

  test('open direct parents still request review', async () => {
    const h = harness();
    seed(h, {
      slug: 'default',
      board: tightBoard(seedCard('p', 'todo', 'Parent'), running('c', 's1', { parentIds: ['p'] })),
    });
    await post(h, finished('Done'));
    await h.app.flushDispatcherPasses();
    const card = cardOf(h, 'c');
    expect(card?.columnId).toBe('review');
    expect(card?.workReport).toBe('Done');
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
    [
      'type and message',
      failedContent('RateLimit', 'slow'),
      `${TURN_FAILED_PREFIX}RateLimit: slow`,
    ],
    ['blank message', failedContent('RateLimit', ' '), `${TURN_FAILED_PREFIX}RateLimit`],
    ['blank type', failedContent(' ', 'slow'), `${TURN_FAILED_PREFIX}slow`],
    ['both blank', failedContent('', ' '), TURN_FAILED_REASON],
    [
      'malformed error',
      { type: 'turn-failed', sessionTitle: null, error: 'boom' },
      TURN_FAILED_REASON,
    ],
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

  test('same reason on a repeat stays blocked and increments the count', async () => {
    const h = harness();
    seed(h, {
      slug: 'default',
      board: tightBoard(
        running('c', 's1', { blockReason: EMPTY_REPLY_REASON, blockRetryCount: 1 }),
      ),
    });
    await post(h, finished(''));
    const card = cardOf(h, 'c');
    expect(card?.columnId).toBe('blocked');
    expect(card?.blockRetryCount).toBe(2);
    const events = entryOf(h).events;
    expect(
      events.some((event) => event.kind === 'card.blocked' && event.destination === 'blocked'),
    ).toBe(true);
    expect(
      events.some((event) => event.kind === 'card.moved' && event.toColumnId === 'blocked'),
    ).toBe(true);
  });

  test('a second event after review is ignored because the session pin is cleared', async () => {
    const h = harness();
    seed(h, { slug: 'default', board: tightBoard(running('c', 's1')) });
    await post(h, finished('first'));
    await post(h, finished('second'));
    expect(h.writes).toHaveLength(1);
    expect(cardOf(h, 'c')?.workReport).toBe('first');
    expect(cardOf(h, 'c')?.assigneeSessionId).toBeUndefined();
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
    expect(cardOf(h, 'c')?.workReport).toBe(reply);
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
    const logged = JSON.stringify(errors.mock.calls);
    expect(errors).toHaveBeenCalled();
    expect(logged).not.toContain('SECRET-REPLY');
    expect(logged).not.toContain('SECRET-ERROR');
  });
});

describe('POST /session-events lookup', () => {
  test('goal worker turn-finished marks a judge and failure stays ignored', async () => {
    const h = harness();
    seed(h, { slug: 'default', board: tightBoard(running('g', 's1', { goal: true })) });
    await post(h, finished('Done'));
    await h.app.flushDispatcherPasses();
    expect(cardOf(h, 'g')?.columnId).toBe('running');
    expect(cardOf(h, 'g')?.goalAwaitingJudge).toBe(true);
    expect(cardOf(h, 'g')?.goalPendingReply).toBe('Done');
    expect(cardOf(h, 'g')?.assigneeSessionId).toBe('s1');
    const before = cardOf(h, 'g');
    const writes = h.writes.length;
    await post(h, failed('E', 'm'));
    expect(cardOf(h, 'g')).toEqual(before);
    expect(h.writes).toHaveLength(writes);
  });

  for (const column of ['todo', 'ready', 'blocked', 'done'] as const) {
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

describe('POST /session-events failure contract', () => {
  test('catalog read failure answers ok:true and logs', async () => {
    const errors = watch('error');
    const h = harness({
      readFile: async () => {
        throw new Error('e'.repeat(5000));
      },
    });
    const result = await post(h, finished('Done'));
    const body = result.body as { ok: boolean };
    expect(result.status).toBe(200);
    expect(body).toEqual({ ok: true });
    expect(errors).toHaveBeenCalled();
  });

  test('corrupt catalog JSON answers ok:true and writes nothing', async () => {
    const h = harness();
    h.files.set(DOC, '{not json');
    const result = await post(h, finished('Done'));
    expect(result.body).toEqual({ ok: true });
    expect(h.writes).toHaveLength(0);
  });

  test('write failure answers ok:true, no emit, no card started', async () => {
    const h = harness({
      writeFile: async () => {
        throw new Error('disk full');
      },
    });
    // Roomy board: if a pass were wrongly scheduled, the waiting card would start.
    seed(h, { slug: 'default', board: roomyBoard(running('c', 's1'), waiting()) });
    const result = await post(h, finished('Done'));
    await h.app.flushDispatcherPasses();
    expect(result).toEqual({ status: 200, body: { ok: true } });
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
});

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
    watch('error');
    const h = harness();
    // Room for a second running card and one non-goal running card: a wrongly scheduled pass
    // would start the waiting card, so zero starts proves no pass was scheduled.
    seed(h, {
      slug: 'default',
      board: roomyBoard(running('g', 'sg', { goal: true }), running('x', 'sx'), waiting()),
    });
    const ignored = [
      finished('x', 'nobody'),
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
    expect(wakeModeAfterApply('requestReview', before, afterReview)).toBe('claim');
    expect(wakeModeAfterApply('blockCard', before, afterBlocked)).toBe('claim');
  });
});

// A card parked in Blocked by `blockAwaitingInput`: marker set, session kept, attempt closed.
function awaitingBlocked(id: string, sessionId: string, extra: Partial<TaskCard> = {}): TaskCard {
  return {
    ...seedCard(id, 'blocked', id, undefined, 'proj', undefined, sessionId),
    blockType: AUTO_BLOCK_TYPE,
    awaitingInput: 'question',
    runAttempts: [{ startedAtIso: NOW_ISO, sessionId, outcome: 'blocked', endedAtIso: NOW_ISO }],
    ...extra,
  };
}

const asked = (type: 'question-asked' | 'permission-asked', sessionId = 's1') =>
  eventOf(type, sessionId);

describe('POST /session-events awaiting input', () => {
  for (const [type, kind] of [
    ['question-asked', 'question'],
    ['permission-asked', 'permission'],
  ] as const) {
    test(`${type} blocks the running card, keeps the session, one write and one emit`, async () => {
      const h = harness();
      seed(h, { slug: 'default', board: tightBoard(running('c', 's1')) });
      expect(await post(h, asked(type))).toEqual({ status: 200, body: { ok: true } });
      await h.app.flushDispatcherPasses();
      const card = cardOf(h, 'c');
      expect(card?.columnId).toBe('blocked');
      expect(card?.awaitingInput).toBe(kind);
      expect(card?.blockType).toBe(AUTO_BLOCK_TYPE);
      expect(card?.blockReason).toBeUndefined();
      expect(card?.blockRetryCount).toBeUndefined();
      expect(card?.assigneeSessionId).toBe('s1');
      expect(card?.runAttempts?.[0]?.outcome).toBe('blocked');
      expect(card?.runAttempts?.[0]?.summary).toBe(`Waiting for user input: ${kind}`);
      expect(h.writes).toHaveLength(1);
      expect(h.emits).toEqual(['kanban-flow.board-changed']);
    });
  }

  test('page question stores the host title and omits it without content', async () => {
    const withTitle = harness();
    seed(withTitle, { slug: 'default', board: tightBoard(running('c', 's1')) });
    await post(
      withTitle,
      eventOf('question-asked', 's1', {
        content: {
          type: 'question-asked',
          sessionTitle: null,
          ask: { kind: 'page', id: 'page-1', title: 'Page' },
        },
      }),
    );
    const askedEvent = entryOf(withTitle).events.find(
      (event) => event.kind === 'card.awaiting_input',
    );
    expect(askedEvent).toMatchObject({ awaitingInput: 'question', questionText: 'Page' });
    expect(cardOf(withTitle, 'c')?.blockReason).toBeUndefined();

    const bare = harness();
    seed(bare, { slug: 'default', board: tightBoard(running('c', 's1')) });
    await post(bare, asked('question-asked'));
    const bareEvent = entryOf(bare).events.find((event) => event.kind === 'card.awaiting_input');
    expect(bareEvent).toMatchObject({ awaitingInput: 'question' });
    expect(bareEvent !== undefined && 'questionText' in bareEvent).toBe(false);
  });

  test('permission event stores no question text', async () => {
    const h = harness();
    seed(h, { slug: 'default', board: tightBoard(running('c', 's1')) });
    await post(h, asked('permission-asked'));
    const askedEvent = entryOf(h).events.find((event) => event.kind === 'card.awaiting_input');
    expect(askedEvent).toMatchObject({ awaitingInput: 'permission' });
    expect(askedEvent !== undefined && 'questionText' in askedEvent).toBe(false);
  });

  test('failed auto-answer still stores the page title', async () => {
    const h = harness();
    seed(h, {
      slug: 'default',
      board: {
        ...tightBoard(running('c', 's1')),
        agentAskPolicy: 'auto-answer',
        agentPermissionDecision: 'allow',
        agentQuestionMessage: 'No',
      },
    });
    await post(
      h,
      eventOf('question-asked', 's1', {
        content: {
          type: 'question-asked',
          sessionTitle: null,
          ask: { kind: 'page', id: 'page-1', title: 'Page' },
        },
      }),
    );
    const card = cardOf(h, 'c');
    expect(card?.columnId).toBe('blocked');
    expect(card?.awaitingInput).toBe('question');
    expect(
      card?.comments?.some((comment) => comment.text === 'Auto-answer cannot answer this question'),
    ).toBe(true);
    const askedEvent = entryOf(h).events.find((event) => event.kind === 'card.awaiting_input');
    expect(askedEvent).toMatchObject({ questionText: 'Page' });
  });

  test('ask frees the slot and a waiting ready card starts', async () => {
    const h = harness();
    seed(h, { slug: 'default', board: tightBoard(running('c', 's1'), waiting()) });
    await post(h, asked('question-asked'));
    await h.app.flushDispatcherPasses();
    expect(h.starts).toHaveLength(1);
    expect(cardOf(h, 'w')?.columnId).toBe('running');
  });

  test('ask events for goal, non-running, subagent or unknown sessions change nothing', async () => {
    const h = harness();
    seed(h, {
      slug: 'default',
      board: roomyBoard(
        running('g', 'sg', { goal: true }),
        awaitingBlocked('b', 'sb'),
        seedCard('t', 'todo', 't', undefined, 'proj', undefined, 'st'),
        waiting(),
      ),
    });
    const bodies = [
      asked('question-asked', 'sg'),
      asked('permission-asked', 'sb'),
      asked('question-asked', 'st'),
      asked('question-asked', 'nobody'),
      eventOf('question-asked', 'sg', { parentId: 'root' }),
    ];
    for (const body of bodies) await post(h, body);
    await h.app.flushDispatcherPasses();
    expect(h.writes).toHaveLength(0);
    expect(h.emits).toHaveLength(0);
    expect(h.starts).toHaveLength(0);
  });

  test('ambiguous ask moves nothing and logs', async () => {
    const h = harness();
    const errors = watch('error');
    seed(h, { slug: 'default', board: tightBoard(running('a', 's1'), running('b', 's1')) });
    await post(h, asked('question-asked'));
    expect(cardOf(h, 'a')?.columnId).toBe('running');
    expect(cardOf(h, 'b')?.columnId).toBe('running');
    expect(errors).toHaveBeenCalledTimes(1);
    expect(h.writes).toHaveLength(0);
  });

  test('turn-finished on an awaiting card resumes then reviews in one write and one emit', async () => {
    const h = harness();
    seed(h, { slug: 'default', board: tightBoard(awaitingBlocked('c', 's1')) });
    await post(h, finished('All done'));
    await h.app.flushDispatcherPasses();
    const card = cardOf(h, 'c');
    expect(card?.columnId).toBe('review');
    expect(card?.awaitingInput).toBeUndefined();
    expect(card?.assigneeSessionId).toBeUndefined();
    expect(card?.runAttempts).toHaveLength(2);
    expect(card?.runAttempts?.[1]?.outcome).toBe('abandoned');
    expect(h.writes).toHaveLength(1);
    expect(h.emits).toEqual(['kanban-flow.board-changed']);
    const kinds = entryOf(h).events.map((event) => event.kind);
    expect(kinds).toContain('card.session_resumed');
    expect(kinds).toContain('card.run_ended');
  });

  test('turn-failed on an awaiting card resumes then blocks with the failure reason', async () => {
    const h = harness();
    seed(h, { slug: 'default', board: tightBoard(awaitingBlocked('c', 's1')) });
    await post(h, failed('E', 'm'));
    const card = cardOf(h, 'c');
    expect(card?.columnId).toBe('blocked');
    expect(card?.awaitingInput).toBeUndefined();
    expect(card?.blockReason).toBe(`${TURN_FAILED_PREFIX}E: m`);
    expect(h.writes).toHaveLength(1);
  });

  test('terminal event matching an awaiting card and a running card is ambiguous', async () => {
    const h = harness();
    const errors = watch('error');
    seed(h, {
      slug: 'default',
      board: tightBoard(awaitingBlocked('a', 's1'), running('b', 's1')),
    });
    await post(h, finished('Done'));
    expect(cardOf(h, 'a')?.columnId).toBe('blocked');
    expect(cardOf(h, 'b')?.columnId).toBe('running');
    expect(errors).toHaveBeenCalledTimes(1);
    expect(h.writes).toHaveLength(0);
  });

  test('terminal event on a goal card that awaits input changes nothing', async () => {
    const h = harness();
    seed(h, {
      slug: 'default',
      board: tightBoard(awaitingBlocked('g', 's1', { goal: true })),
    });
    await post(h, finished('Done'));
    expect(h.writes).toHaveLength(0);
  });
});

describe('waiting-input targets and resume', () => {
  const polling = (board: BoardState, seconds = 5): BoardState => ({
    ...board,
    waitingInputPollSeconds: seconds,
  });

  test('lists waiting and running cards only on non-archived boards that set the interval', async () => {
    const h = harness();
    seed(
      h,
      {
        slug: 'default',
        board: polling(tightBoard(awaitingBlocked('a', 's1'), running('r', 's2'))),
      },
      { slug: 'unset', board: tightBoard(awaitingBlocked('b', 's3')) },
      { slug: 'old', board: polling(tightBoard(awaitingBlocked('z', 's4'))), archived: true },
    );
    expect(await h.app.listWaitingInputTargets()).toEqual([
      {
        slug: 'default',
        cardId: 'a',
        sessionId: 's1',
        pollSeconds: 5,
        column: 'blocked',
        resumeOnBusy: true,
      },
      {
        slug: 'default',
        cardId: 'r',
        sessionId: 's2',
        pollSeconds: 5,
        column: 'running',
        resumeOnBusy: true,
      },
    ]);
  });

  test('lists running cards with a session, including goals, and skips sessionless ones', async () => {
    const h = harness();
    seed(h, {
      slug: 'default',
      board: polling(
        roomyBoard(
          running('r', 's1'),
          running('g', 'sg', { goal: true }),
          seedCard('n', 'running', 'n'),
        ),
      ),
    });
    expect(await h.app.listWaitingInputTargets()).toEqual([
      {
        slug: 'default',
        cardId: 'r',
        sessionId: 's1',
        pollSeconds: 5,
        column: 'running',
        resumeOnBusy: true,
      },
      {
        slug: 'default',
        cardId: 'g',
        sessionId: 'sg',
        pollSeconds: 5,
        column: 'running',
        resumeOnBusy: true,
      },
    ]);
  });

  test('block writes once, emits once and parks the running card with kind unknown', async () => {
    const h = harness();
    seed(h, { slug: 'default', board: polling(tightBoard(running('c', 's1'), waiting())) });
    const ref = { slug: 'default', cardId: 'c', sessionId: 's1' };
    expect(await h.app.blockWaitingSession(ref)).toBe(true);
    expect(h.writes).toHaveLength(1);
    expect(h.emits).toEqual(['kanban-flow.board-changed']);
    await h.app.flushDispatcherPasses();
    const card = cardOf(h, 'c');
    expect(card?.columnId).toBe('blocked');
    expect(card?.awaitingInput).toBe('unknown');
    expect(card?.assigneeSessionId).toBe('s1');
    expect(card?.runAttempts?.[0]?.summary).toBe('Waiting for user input: unknown');
    expect(cardOf(h, 'w')?.columnId).toBe('running');
    expect(await h.app.blockWaitingSession(ref)).toBe(false);
  });

  test('block parks a goal card and ignores moved, session-changed, archived and missing cards', async () => {
    const h = harness();
    seed(
      h,
      {
        slug: 'default',
        board: polling(
          roomyBoard(
            running('a', 's1'),
            running('g', 'sg', { goal: true }),
            seedCard('t', 'done', 't', undefined, 'proj', undefined, 's2'),
          ),
        ),
      },
      { slug: 'old', board: polling(tightBoard(running('z', 's4'))), archived: true },
    );
    expect(await h.app.blockWaitingSession({ slug: 'default', cardId: 'g', sessionId: 'sg' })).toBe(
      true,
    );
    expect(cardOf(h, 'g')?.columnId).toBe('blocked');
    expect(cardOf(h, 'g')?.awaitingInput).toBe('unknown');
    for (const ref of [
      { slug: 'default', cardId: 'a', sessionId: 'other' },
      { slug: 'default', cardId: 't', sessionId: 's2' },
      { slug: 'default', cardId: 'missing', sessionId: 's1' },
      { slug: 'nope', cardId: 'a', sessionId: 's1' },
      { slug: 'old', cardId: 'z', sessionId: 's4' },
    ]) {
      expect(await h.app.blockWaitingSession(ref)).toBe(false);
    }
    expect(h.writes).toHaveLength(1);
    expect(h.emits).toHaveLength(1);
  });

  test('block returns false when the document is missing', async () => {
    const h = harness();
    expect(await h.app.blockWaitingSession({ slug: 'default', cardId: 'a', sessionId: 's1' })).toBe(
      false,
    );
  });

  test('lists nothing without a document', async () => {
    expect(await harness().app.listWaitingInputTargets()).toEqual([]);
  });

  test('resume writes once, emits once and returns true', async () => {
    const h = harness();
    seed(h, { slug: 'default', board: polling(tightBoard(awaitingBlocked('a', 's1'))) });
    const ref = { slug: 'default', cardId: 'a', sessionId: 's1' };
    expect(await h.app.resumeWaitingInput(ref)).toBe(true);
    await h.app.flushDispatcherPasses();
    const card = cardOf(h, 'a');
    expect(card?.columnId).toBe('running');
    expect(card?.awaitingInput).toBeUndefined();
    expect(card?.assigneeSessionId).toBe('s1');
    expect(card?.runAttempts).toHaveLength(2);
    expect(card?.runAttempts?.[1]?.outcome).toBeUndefined();
    expect(h.writes).toHaveLength(1);
    expect(h.emits).toEqual(['kanban-flow.board-changed']);
  });

  test('a second resume for the same card is a no-op', async () => {
    const h = harness();
    seed(h, { slug: 'default', board: polling(tightBoard(awaitingBlocked('a', 's1'))) });
    const ref = { slug: 'default', cardId: 'a', sessionId: 's1' };
    expect(await h.app.resumeWaitingInput(ref)).toBe(true);
    expect(await h.app.resumeWaitingInput(ref)).toBe(false);
    expect(h.writes).toHaveLength(1);
  });

  test('resume ignores a card that moved, lost its marker or changed session', async () => {
    const h = harness();
    seed(
      h,
      {
        slug: 'default',
        board: polling(
          tightBoard(
            awaitingBlocked('a', 's1'),
            seedCard('t', 'todo', 't', undefined, 'proj', undefined, 's2'),
            {
              ...seedCard('p', 'blocked', 'p', undefined, 'proj', undefined, 's3'),
              blockType: AUTO_BLOCK_TYPE,
              blockReason: 'r',
              blockRetryCount: 1,
            },
          ),
        ),
      },
      { slug: 'old', board: polling(tightBoard(awaitingBlocked('z', 's4'))), archived: true },
    );
    for (const ref of [
      { slug: 'default', cardId: 'a', sessionId: 'other' },
      { slug: 'default', cardId: 't', sessionId: 's2' },
      { slug: 'default', cardId: 'p', sessionId: 's3' },
      { slug: 'default', cardId: 'missing', sessionId: 's1' },
      { slug: 'nope', cardId: 'a', sessionId: 's1' },
      { slug: 'old', cardId: 'z', sessionId: 's4' },
    ]) {
      expect(await h.app.resumeWaitingInput(ref)).toBe(false);
    }
    expect(h.writes).toHaveLength(0);
    expect(h.emits).toHaveLength(0);
  });

  test('resume ignores everything when the document is missing', async () => {
    const h = harness();
    expect(await h.app.resumeWaitingInput({ slug: 'default', cardId: 'a', sessionId: 's1' })).toBe(
      false,
    );
  });

  test('onCatalogWritten fires after each board write', async () => {
    let calls = 0;
    const h = harness({
      onCatalogWritten: () => {
        calls += 1;
      },
    });
    seed(h, { slug: 'default', board: polling(tightBoard(running('c', 's1'))) });
    await post(h, asked('question-asked'));
    expect(calls).toBe(1);
  });
});

describe('machine unavailability', () => {
  test('quota and transport failures park capability without nudge or question', async () => {
    const sends: string[] = [];
    const h = harness({
      sessionControl: {
        lastReply: async () => null,
        send: async (_sessionId, prompt) => {
          sends.push(prompt);
        },
        stop: async () => undefined,
      },
    });
    seed(h, {
      slug: 'default',
      board: {
        ...boardOf(running('c', 's1')),
        nudgeMaxAttempts: 2,
        dispatchFailureLimit: 3,
      },
    });
    expect(await post(h, failed('quota_exhausted', 'provider quota exhausted'))).toEqual({
      status: 200,
      body: { ok: true },
    });
    const card = cardOf(h, 'c');
    expect(card?.columnId).toBe('blocked');
    expect(card?.blockType).toBe('capability');
    expect(card?.blockReason).toContain('provider quota exhausted');
    expect(card?.awaitingInput).toBeUndefined();
    expect(card?.dispatchFailureCount).toBeUndefined();
    expect(h.starts).toHaveLength(0);
    expect(sends).toEqual([]);
  });

  test('transport unavailability parks the running card as capability', async () => {
    const h = harness();
    seed(h, { slug: 'default', board: boardOf(running('c', 's1')) });
    await post(h, failed('transport_unavailable', 'provider transport down'));
    const card = cardOf(h, 'c');
    expect(card?.columnId).toBe('blocked');
    expect(card?.blockType).toBe('capability');
    expect(card?.blockReason).toContain('provider transport down');
    expect(card?.awaitingInput).toBeUndefined();
  });

  test('permission, ordinary failure and missing message stay on the ordinary path', async () => {
    const permission = harness();
    seed(permission, { slug: 'default', board: boardOf(running('c', 's1')) });
    await post(permission, asked('permission-asked'));
    expect(cardOf(permission, 'c')?.awaitingInput).toBe('permission');

    const ordinary = harness();
    seed(ordinary, { slug: 'default', board: boardOf(running('c', 's1')) });
    await post(ordinary, failed('Error', 'build failed'));
    expect(cardOf(ordinary, 'c')?.columnId).toBe('blocked');
    expect(cardOf(ordinary, 'c')?.blockType).toBe('needs_input');
    expect(cardOf(ordinary, 'c')?.blockReason).toBe('Agent turn failed: Error: build failed');

    const missing = harness();
    seed(missing, { slug: 'default', board: boardOf(running('c', 's1')) });
    await post(missing, eventOf('turn-failed', 's1', { content: { type: 'turn-failed' } }));
    expect(cardOf(missing, 'c')?.blockReason).toBe('Agent turn failed');
    expect(cardOf(missing, 'c')?.blockType).toBe('needs_input');
  });

  test('machine cause stays visible and does not complete, review or replace the run', async () => {
    const h = harness();
    seed(h, {
      slug: 'default',
      board: {
        ...boardOf(running('c', 's1')),
        maxConcurrentRunning: 1,
      },
    });
    await post(h, failed('quota_exhausted', 'provider quota exhausted'));
    const parked = cardOf(h, 'c');
    expect(parked?.columnId).toBe('blocked');
    expect(parked?.blockType).toBe('capability');
    expect(parked?.blockReason).toContain('provider quota exhausted');
    expect(parked?.completionSummary).toBeUndefined();
    expect(parked?.reviewAgentPending).toBeUndefined();
    const idle = await h.app.handle({
      method: 'GET',
      path: '/v1/boards/default/dispatch-idle',
      headers: auth,
    });
    expect(idle.status).toBe(200);
    const reasons = (idle.body as { reasons: Array<{ message: string; cardId?: string }> }).reasons;
    expect(
      reasons.some(
        (reason) => reason.cardId === 'c' && reason.message.includes('provider quota exhausted'),
      ),
    ).toBe(true);
    await h.app.handle({
      method: 'POST',
      path: '/v1/dispatcher/tick',
      headers: auth,
      body: {},
    });
    await h.app.flushDispatcherPasses();
    expect(h.starts).toHaveLength(0);
    expect(cardOf(h, 'c')?.columnId).toBe('blocked');
    expect(cardOf(h, 'c')?.assigneeSessionId).toBeUndefined();
  });

  test('triage quota failure parks capability and does not split', async () => {
    const h = harness();
    seed(h, {
      slug: 'default',
      board: boardOf({
        ...seedCard('t', 'triage', 't', undefined, 'proj', undefined, 'st'),
        triageClaimId: 'claim-1',
      }),
    });
    await post(h, failed('quota_exhausted', 'provider quota exhausted', 'st'));
    const card = cardOf(h, 't');
    expect(card?.columnId).toBe('blocked');
    expect(card?.blockType).toBe('capability');
    expect(entryOf(h).board.tasks).toHaveLength(1);
  });
});

describe('app.ts source rules for the session-events route', () => {
  test('has no timers', () => {
    expect(readFileSync('src/service/app.ts', 'utf8')).not.toMatch(/setTimeout|setInterval/);
  });
});
