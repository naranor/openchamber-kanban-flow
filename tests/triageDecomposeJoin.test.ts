import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { SESSION_EVENTS_PATH } from '@openchamber/sdk';
import {
  applyBoardCommand,
  applyBoardCommandChain,
  buildSessionStartPrompt,
  buildTriageAgentPrompt,
  completeCard,
  createDefaultCatalogEntry,
  createEmptyBoard,
  listDispatchClaimCandidates,
  listTriageClaimCandidates,
  moveCard,
  recordTriageAgentFailure,
  validateCardReadyToStart,
  type BoardState,
  type TaskCard,
} from '../src/domain/index.ts';
import { createServiceApp } from '../src/service/app.ts';
import {
  applyHostStartFailure,
  prepareNextClaim,
  wakeModeAfterApply,
} from '../src/service/dispatcher.ts';
import {
  findSessionCards,
  parseSessionEvent,
  planSessionEvent,
  TRIAGE_AGENT_ENDED_REASON,
} from '../src/service/sessionEvents.ts';
import { expandDecomposeTriageCard } from '../src/service/triageWire.ts';
import type { ServiceSessionControl, StartServiceSession } from '../src/service/hostSessions.ts';
import { createUnavailablePrCompletionChecksPort } from '../src/service/prCompletionChecks.ts';
import { deserializeBoardState, serializeBoardState } from '../src/store/index.ts';
import { seedCard } from './support/host.ts';
import { eventOf, failedContent, finishedContent } from './support/sessionEvents.ts';

const NOW = '2026-12-16T12:00:00.000Z';

function card(id: string, columnId: TaskCard['columnId'], extra: Partial<TaskCard> = {}): TaskCard {
  return {
    ...seedCard(id, columnId, id, undefined, 'p1'),
    description: `${id} body`,
    ...extra,
  };
}

function board(tasks: readonly TaskCard[], extra: Partial<BoardState> = {}): BoardState {
  return { ...createEmptyBoard(), ...extra, tasks: [...tasks] };
}

describe('triage decompose join domain', () => {
  test('reopening a child demotes a ready consumer', () => {
    const before = board([
      card('report', 'ready'),
      card('data', 'done', { parentIds: ['report'] }),
      card('other', 'ready'),
    ]);
    const after = moveCard(before, { id: 'data', columnId: 'todo', nowIso: NOW });
    expect(after.tasks.find((c) => c.id === 'report')?.columnId).toBe('todo');
    expect(after.tasks.find((c) => c.id === 'other')?.columnId).toBe('ready');
    expect(listDispatchClaimCandidates(after, NOW).map((c) => c.id)).toEqual(['other']);
  });

  test('a manually linked producer wakes its consumer', () => {
    const before = board([
      card('report', 'todo'),
      card('data', 'running', { parentIds: ['report'] }),
      card('unrelated', 'todo'),
    ]);
    const after = completeCard(before, { id: 'data', summary: 'verified', nowIso: NOW });
    expect(after.tasks.find((c) => c.id === 'report')?.columnId).toBe('ready');
    expect(after.tasks.find((c) => c.id === 'unrelated')?.columnId).toBe('todo');
  });

  test('child starts while any open parents remain', () => {
    const state = board([
      card('p', 'todo', { triageDecomposedChildIds: ['c'] }),
      card('q', 'todo'),
      card('c', 'ready', { parentIds: ['p', 'q'] }),
    ]);
    expect(validateCardReadyToStart(state, 'c').id).toBe('c');
    expect(listDispatchClaimCandidates(state, NOW).map((task) => task.id)).toEqual(['c']);
  });

  test('decompose puts children linked only to the parent in ready', () => {
    const state = board([card('t', 'triage')]);
    const commands = expandDecomposeTriageCard(
      state,
      't',
      undefined,
      [{ title: 'A' }, { title: 'B' }, { title: 'C' }],
      [
        { childIndex: 0, parentCardId: 't' },
        { childIndex: 1, parentCardId: 't' },
        { childIndex: 2, parentCardId: 't' },
      ],
      NOW,
      (() => {
        const ids = ['a', 'b', 'c'];
        return () => ids.shift() ?? 'extra';
      })(),
    );
    const result = applyBoardCommandChain(state, commands, 0);
    const byId = new Map(result.board.tasks.map((task) => [task.id, task]));
    expect(byId.get('a')?.columnId).toBe('ready');
    expect(byId.get('b')?.columnId).toBe('ready');
    expect(byId.get('c')?.columnId).toBe('ready');
    expect(byId.get('t')?.columnId).toBe('todo');
  });

  test('decompose puts a nested leaf in ready and leaves its parent in todo', () => {
    const state = board([card('t', 'triage')]);
    const commands = expandDecomposeTriageCard(
      state,
      't',
      undefined,
      [{ title: 'A' }, { title: 'B' }],
      [
        { childIndex: 0, parentCardId: 't' },
        { childIndex: 1, parentCardId: 't' },
        { childIndex: 1, parentChildIndex: 0 },
      ],
      NOW,
      (() => {
        const ids = ['a', 'b'];
        return () => ids.shift() ?? 'extra';
      })(),
    );
    const result = applyBoardCommandChain(state, commands, 0);
    const byId = new Map(result.board.tasks.map((task) => [task.id, task]));
    expect(byId.get('b')?.columnId).toBe('ready');
    expect(byId.get('a')?.columnId).toBe('todo');
    expect(byId.get('a')?.triageDecomposedChildIds).toEqual(['b']);
    expect(byId.get('t')?.columnId).toBe('todo');
    expect(byId.get('t')?.triageDecomposedChildIds).toEqual(['a', 'b']);
  });

  test('closing the nested leaf joins its parent to ready and leaves the triage card in todo', () => {
    const state = board([card('t', 'triage')]);
    const commands = expandDecomposeTriageCard(
      state,
      't',
      undefined,
      [{ title: 'A' }, { title: 'B' }],
      [
        { childIndex: 0, parentCardId: 't' },
        { childIndex: 1, parentCardId: 't' },
        { childIndex: 1, parentChildIndex: 0 },
      ],
      NOW,
      (() => {
        const ids = ['a', 'b'];
        return () => ids.shift() ?? 'extra';
      })(),
    );
    const decomposed = applyBoardCommandChain(state, commands, 0);
    const closed = applyBoardCommand(decomposed.board, {
      type: 'completeCard',
      input: { id: 'b', summary: 'leaf', nowIso: NOW },
    });
    const byId = new Map(closed.board.tasks.map((task) => [task.id, task]));
    expect(byId.get('b')?.columnId).toBe('done');
    expect(byId.get('a')?.columnId).toBe('ready');
    expect(byId.get('t')?.columnId).toBe('todo');
    expect(
      closed.events.some(
        (event) =>
          event.kind === 'card.moved' &&
          event.cardId === 'a' &&
          event.fromColumnId === 'todo' &&
          event.toColumnId === 'ready' &&
          event.cascade === true,
      ),
    ).toBe(true);
  });

  test('last child close joins the parent to ready and an earlier close does not', () => {
    const state = board([
      card('p', 'todo', { triageDecomposedChildIds: ['c1', 'c2'] }),
      card('c1', 'ready', { parentIds: ['p'] }),
      card('c2', 'ready', { parentIds: ['p'] }),
    ]);
    const first = applyBoardCommand(state, {
      type: 'completeCard',
      input: { id: 'c1', summary: 'one', nowIso: NOW },
    });
    expect(first.board.tasks.find((task) => task.id === 'p')?.columnId).toBe('todo');
    const second = applyBoardCommand(first.board, {
      type: 'completeCard',
      input: { id: 'c2', summary: 'two', nowIso: NOW },
    });
    expect(second.board.tasks.find((task) => task.id === 'p')?.columnId).toBe('ready');
    expect(
      second.events.some(
        (event) =>
          event.kind === 'card.moved' &&
          event.cardId === 'p' &&
          event.fromColumnId === 'todo' &&
          event.toColumnId === 'ready' &&
          event.cascade === true,
      ),
    ).toBe(true);
    const done = completeCard(second.board, { id: 'p', summary: 'joined', nowIso: NOW });
    expect(done.tasks.find((task) => task.id === 'p')?.columnId).toBe('done');
  });

  test('assembler prompt names children and ordinary cards omit it', () => {
    const parent = card('p', 'ready', { triageDecomposedChildIds: ['c1', 'c2', 'c3'] });
    const prompt = buildSessionStartPrompt(
      board([
        parent,
        card('c1', 'done', { parentIds: ['p'] }),
        card('c2', 'done', { parentIds: ['p'] }),
        card('c3', 'done', { parentIds: ['p'] }),
      ]),
      parent,
      'default',
    );
    expect(prompt).toContain('Assembler:');
    expect(prompt).toContain('kanban_show');
    expect(prompt).toContain('c1');
    expect(prompt).toContain('c2');
    expect(prompt).toContain('c3');
    expect(prompt).toContain('kanban_complete');
    expect(prompt).toContain('workReport');
    expect(prompt).toContain('completionSummary');
    const plain = buildSessionStartPrompt(
      board([card('x', 'ready')]),
      card('x', 'ready'),
      'default',
    );
    expect(plain).not.toContain('Assembler:');
    const unlinked = buildSessionStartPrompt(
      board([card('p', 'ready', { triageDecomposedChildIds: ['c1'] })]),
      card('p', 'ready', { triageDecomposedChildIds: ['c1'] }),
      'default',
    );
    expect(unlinked).not.toContain('Assembler:');
    const triagePrompt = buildTriageAgentPrompt(card('t', 'triage'), 'default');
    for (const term of [
      'kanban_show',
      'kanban_list',
      'kanban_clarify',
      'finalize',
      'kanban_block',
    ]) {
      expect(triagePrompt).toContain(term);
    }
    expect(triagePrompt).toContain('kanban_clarify');
    expect(triagePrompt).toContain('kanban_decompose');
    expect(triagePrompt).toContain('mark work complete');
    expect(triagePrompt).toContain("Do not perform the card's work");
    expect(triagePrompt).toContain('deliverable type');
    expect(triagePrompt).toContain('weather report');
    expect(triagePrompt).toContain('may run in parallel');
    expect(triagePrompt).toContain('Ready only when all direct children are Done or Archived');
    expect(triagePrompt).toContain('parentChildIndex');
    expect(triagePrompt).toContain('The producer is the child');
    expect(triagePrompt).toContain('start child sessions');
    expect(triagePrompt).toContain('question the user directly');
    expect(triagePrompt).toContain('inspect the repository');
    expect(triagePrompt).toContain('Do not replace the task with a paraphrase');
    expect(triagePrompt).toContain('check whether the five files exist');
    expect(triagePrompt).not.toContain('invent a reasonable concrete specification');
    expect(triagePrompt).not.toContain('split it into child cards');
  });

  test('triage agent fields round-trip and reject blanks', () => {
    const state = board([
      card('t', 'triage', { triageAgentError: 'start failed', triageAgentPending: true }),
    ]);
    const loaded = deserializeBoardState(JSON.parse(JSON.stringify(serializeBoardState(state))));
    expect(loaded.tasks[0]?.triageAgentError).toBe('start failed');
    expect(loaded.tasks[0]?.triageAgentPending).toBe(true);
    const task = {
      id: 't',
      title: 't',
      description: '',
      columnId: 'triage',
      createdAtIso: NOW,
      updatedAtIso: NOW,
    };
    expect(() =>
      deserializeBoardState({ tasks: [{ ...task, triageAgentError: '' }] } as never),
    ).toThrow('Invalid task record: malformed fields');
    expect(() =>
      deserializeBoardState({ tasks: [{ ...task, triageAgentPending: false }] } as never),
    ).toThrow('Invalid task record: malformed fields');
  });

  test('swarm verifier stays in todo while a worker is open', () => {
    const state = board([
      card('root', 'done'),
      card('w1', 'ready', { parentIds: ['v'] }),
      card('w2', 'done', { parentIds: ['v'] }),
      card('v', 'todo', { parentIds: ['a'] }),
      card('a', 'todo', { parentIds: ['root'] }),
    ]);
    expect(listDispatchClaimCandidates(state, NOW).map((task) => task.id)).toEqual(['w1']);
    expect(state.tasks.find((task) => task.id === 'v')?.columnId).toBe('todo');
    const prompt = buildSessionStartPrompt(state, card('a', 'todo', { parentIds: ['v'] }), 'ops');
    expect(prompt).not.toContain('Assembler:');
  });

  test('eligible triage cards are listed and marked ones are not', () => {
    const state = board([
      card('open', 'triage'),
      card('marked', 'triage', { triageDecomposedChildIds: ['c'] }),
      card('settled', 'triage', { triageClaimDisposition: 'settled' }),
      card('busy', 'triage', { assigneeSessionId: 's1' }),
      card('pending', 'triage', { triageAgentPending: true }),
    ]);
    expect(listTriageClaimCandidates(state).map((task) => task.id)).toEqual(['open', 'marked']);
  });
});

describe('triage claim and session events', () => {
  test('unset cap starts nothing and a ready card wins the only slot', () => {
    const open = board([card('r', 'ready'), card('t', 'triage')]);
    const idle = prepareNextClaim({
      board: open,
      events: [],
      nowIso: NOW,
      skipCardIds: new Set(),
      boardSlug: 'default',
    });
    expect(idle.prepared).toBeUndefined();
    expect(idle.mutated).toBe(false);
    const raced = prepareNextClaim({
      board: { ...open, maxConcurrentRunning: 1 },
      events: [],
      nowIso: NOW,
      skipCardIds: new Set(),
      boardSlug: 'default',
    });
    expect(raced.prepared?.kind).toBe('ready');
    expect(raced.prepared?.cardId).toBe('r');
  });

  test('a failed triage start stores the error and the next pass retries', () => {
    const open = { ...board([card('t', 'triage')]), maxConcurrentRunning: 1 };
    const claimed = prepareNextClaim({
      board: open,
      events: [],
      nowIso: NOW,
      skipCardIds: new Set(),
      boardSlug: 'default',
    });
    expect(claimed.prepared?.kind).toBe('triage');
    expect(claimed.board.tasks[0]?.triageAgentPending).toBe(true);
    expect(claimed.board.tasks[0]?.columnId).toBe('triage');
    const failed = applyHostStartFailure(claimed.board, claimed.events, 't', 'start failed', NOW);
    expect(failed.board.tasks[0]?.triageAgentError).toBe('start failed');
    expect(failed.board.tasks[0]?.triageAgentPending).toBeUndefined();
    expect(failed.board.tasks[0]?.columnId).toBe('triage');
    const again = prepareNextClaim({
      board: failed.board,
      events: [],
      nowIso: NOW,
      skipCardIds: new Set(),
      boardSlug: 'default',
    });
    expect(again.prepared?.cardId).toBe('t');
    expect(again.board.tasks[0]?.triageAgentError).toBeUndefined();
    expect(again.board.tasks[0]?.triageAgentPending).toBe(true);
  });

  test('creating a triage card wakes a claim', () => {
    const before = createEmptyBoard();
    const created = applyBoardCommand(before, {
      type: 'createCard',
      input: { id: 't', title: 'Epic', columnId: 'triage', nowIso: NOW },
    });
    expect(wakeModeAfterApply('createCard', before, created.board)).toBe('claim');
  });

  test('terminal triage events retry in place and ask events do not match', () => {
    const state = board([
      card('t', 'triage', { assigneeSessionId: 's1', triageAgentPending: true }),
    ]);
    const catalog = { boards: [createDefaultCatalogEntry(state, [])] };
    expect(findSessionCards(catalog, 's1', 'ask')).toEqual([]);
    expect(findSessionCards(catalog, 's1', 'terminal').map((match) => match.card.id)).toEqual([
      't',
    ]);
    const finished = parseSessionEvent(
      eventOf('turn-finished', 's1', { content: finishedContent('left') }),
    );
    const failed = parseSessionEvent(
      eventOf('turn-failed', 's1', { content: failedContent('Boom', 'x') }),
    );
    if (finished === undefined || failed === undefined) {
      throw new Error('session event fixture was rejected');
    }
    const task = state.tasks[0];
    if (task === undefined) {
      throw new Error('missing triage card');
    }
    expect(planSessionEvent(finished, state, task)).toEqual({
      kind: 'triage-settled',
      reason: TRIAGE_AGENT_ENDED_REASON,
    });
    expect(planSessionEvent(failed, state, task).kind).toBe('triage-retry');
    const recorded = recordTriageAgentFailure(state, {
      id: 't',
      reason: TRIAGE_AGENT_ENDED_REASON,
      nowIso: NOW,
    });
    const after = recorded.tasks[0];
    expect(after?.columnId).toBe('triage');
    expect(after?.assigneeSessionId).toBeUndefined();
    expect(after?.triageAgentPending).toBeUndefined();
    expect(after?.triageAgentError).toBe(TRIAGE_AGENT_ENDED_REASON);
  });
});

describe('triage decompose join service', () => {
  test('closed-ui triage card decomposes, children run, parent joins, replay is a no-op', async () => {
    const files = new Map<string, string>();
    const starts: Array<{ prompt: string; projectId: string }> = [];
    const stops: string[] = [];
    let idCounter = 0;
    const startServiceSession: StartServiceSession = async (input) => {
      starts.push({ prompt: input.prompt, projectId: input.projectId });
      return { sessionId: `sess-${String(starts.length)}`, directory: null };
    };
    const sessionControl = {
      lastReply: async () => null,
      send: async () => undefined,
      stop: async (sessionId: string) => {
        stops.push(sessionId);
      },
    } satisfies ServiceSessionControl;
    const app = createServiceApp({
      dataDir: 'unused',
      token: 'secret',
      port: 0,
      nowIso: () => NOW,
      newId: () => {
        idCounter += 1;
        return `id-${String(idCounter)}`;
      },
      prCompletionChecks: createUnavailablePrCompletionChecksPort(),
      sessionControl,
      startServiceSession,
      emit: async () => undefined,
      readFile: async (path) => files.get(path),
      writeFile: async (path, content) => {
        files.set(path, content);
      },
      renameFile: async (from, to) => {
        const content = files.get(from);
        if (content === undefined) {
          throw new Error(`Missing file: ${from}`);
        }
        files.delete(from);
        files.set(to, content);
      },
    });
    const auth = { authorization: 'Bearer secret' };
    await app.handle({ method: 'POST', path: '/v1/migrate', headers: auth, body: {} });
    await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'default',
        command: {
          type: 'setBoardDispatcherSettings',
          input: { maxConcurrentRunning: 4, defaultProjectId: 'p1' },
        },
      },
    });
    const created = await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'default',
        command: { type: 'createCard', input: { title: 'Epic', columnId: 'triage' } },
      },
    });
    expect(created.status).toBe(200);
    const parentId = (created.body as { cardId: string }).cardId;
    await app.flushDispatcherPasses();
    expect(starts).toHaveLength(1);
    expect(starts[0]?.prompt).toContain('kanban_decompose');
    expect(starts[0]?.prompt).toContain(parentId);
    expect(readFileSync('src/service/dispatcher.ts', 'utf8')).not.toContain('host/generate');
    expect(readFileSync('src/plugin/index.ts', 'utf8')).not.toContain('host/generate');

    const decomposed = await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'default',
        command: {
          type: 'decomposeTriageCard',
          input: {
            cardId: parentId,
            kind: 'decompose',
            children: [{ title: 'One' }, { title: 'Two' }, { title: 'Three' }],
            links: [
              { childIndex: 0, parentCardId: parentId },
              { childIndex: 1, parentCardId: parentId },
              { childIndex: 2, parentCardId: parentId },
            ],
          },
        },
      },
    });
    expect(decomposed.status).toBe(200);
    const afterDecompose = (decomposed.body as { board: { tasks: TaskCard[] } }).board.tasks;
    const parent = afterDecompose.find((task) => task.id === parentId);
    const children = afterDecompose.filter((task) => task.id !== parentId);
    expect(parent?.columnId).toBe('todo');
    expect(parent?.triageDecomposedChildIds).toHaveLength(3);
    expect(parent?.assigneeSessionId).toBeUndefined();
    expect(children.map((task) => task.columnId)).toEqual(['ready', 'ready', 'ready']);
    await app.flushDispatcherPasses();
    expect(stops).toContain('sess-1');

    let latest = afterDecompose;
    for (const child of children) {
      const completed = await app.handle({
        method: 'POST',
        path: '/v1/apply',
        headers: auth,
        body: {
          boardSlug: 'default',
          command: {
            type: 'completeCard',
            input: { id: child.id, summary: `done ${child.title}` },
          },
        },
      });
      expect(completed.status).toBe(200);
      latest = (completed.body as { board: { tasks: TaskCard[] } }).board.tasks;
    }
    expect(latest.find((task) => task.id === parentId)?.columnId).toBe('ready');
    await app.flushDispatcherPasses();
    const assembler =
      starts.map((start) => start.prompt).find((prompt) => prompt.includes('Assembler:')) ?? '';
    expect(assembler).toContain('Assembler:');
    for (const childId of parent?.triageDecomposedChildIds ?? []) {
      expect(assembler).toContain(childId);
    }
    const joined = await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'default',
        command: {
          type: 'completeCard',
          input: { id: parentId, summary: 'assembled' },
        },
      },
    });
    expect(joined.status).toBe(200);
    expect(
      (joined.body as { board: { tasks: TaskCard[] } }).board.tasks.find(
        (task) => task.id === parentId,
      )?.columnId,
    ).toBe('done');

    const replay = await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'default',
        command: {
          type: 'decomposeTriageCard',
          input: {
            cardId: parentId,
            kind: 'decompose',
            children: [{ title: 'Extra' }],
            links: [{ childIndex: 0, parentCardId: parentId }],
          },
        },
      },
    });
    expect(replay.status).toBe(200);
    expect((replay.body as { notice?: string }).notice).toBe('triage_children_already_created');
    const replayTasks = (replay.body as { board: { tasks: TaskCard[] } }).board.tasks;
    expect(replayTasks).toHaveLength(4);
  });

  test('clarify then decompose keeps session through specify and stops only after decompose', async () => {
    const files = new Map<string, string>();
    const starts: Array<{ prompt: string; projectId: string }> = [];
    const stops: string[] = [];
    let idCounter = 0;
    const startServiceSession: StartServiceSession = async (input) => {
      starts.push({ prompt: input.prompt, projectId: input.projectId });
      return { sessionId: `sess-${String(starts.length)}`, directory: null };
    };
    const sessionControl = {
      lastReply: async () => null,
      send: async () => undefined,
      stop: async (sessionId: string) => {
        stops.push(sessionId);
      },
    } satisfies ServiceSessionControl;
    const app = createServiceApp({
      dataDir: 'unused',
      token: 'secret',
      port: 0,
      nowIso: () => NOW,
      newId: () => {
        idCounter += 1;
        return `id-${String(idCounter)}`;
      },
      prCompletionChecks: createUnavailablePrCompletionChecksPort(),
      sessionControl,
      startServiceSession,
      emit: async () => undefined,
      readFile: async (path) => files.get(path),
      writeFile: async (path, content) => {
        files.set(path, content);
      },
      renameFile: async (from, to) => {
        const content = files.get(from);
        if (content === undefined) {
          throw new Error(`Missing file: ${from}`);
        }
        files.delete(from);
        files.set(to, content);
      },
    });
    const auth = { authorization: 'Bearer secret' };
    await app.handle({ method: 'POST', path: '/v1/migrate', headers: auth, body: {} });
    await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'default',
        command: {
          type: 'setBoardDispatcherSettings',
          input: { maxConcurrentRunning: 4, defaultProjectId: 'p1' },
        },
      },
    });
    const created = await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'default',
        command: { type: 'createCard', input: { title: 'Vague', columnId: 'triage' } },
      },
    });
    expect(created.status).toBe(200);
    const parentId = (created.body as { cardId: string }).cardId;
    await app.flushDispatcherPasses();
    expect(starts).toHaveLength(1);
    expect(stops).toEqual([]);

    const clarified = await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'default',
        command: {
          type: 'specifyTriageCard',
          input: {
            cardId: parentId,
            title: 'Concrete',
            description: 'Do the concrete work',
          },
        },
      },
    });
    expect(clarified.status).toBe(200);
    const afterClarify = (clarified.body as { board: { tasks: TaskCard[] } }).board.tasks.find(
      (task) => task.id === parentId,
    );
    expect(afterClarify?.columnId).toBe('triage');
    expect(afterClarify?.triageSpecified).toBe(true);
    expect(afterClarify?.assigneeSessionId).toBe('sess-1');
    expect(stops).toEqual([]);

    const decomposed = await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'default',
        command: {
          type: 'decomposeTriageCard',
          input: {
            cardId: parentId,
            kind: 'decompose',
            children: [{ title: 'Child A' }, { title: 'Child B' }],
            links: [
              { childIndex: 0, parentCardId: parentId },
              { childIndex: 1, parentCardId: parentId },
            ],
          },
        },
      },
    });
    expect(decomposed.status).toBe(200);
    const afterDecompose = (decomposed.body as { board: { tasks: TaskCard[] } }).board.tasks.find(
      (task) => task.id === parentId,
    );
    expect(afterDecompose?.columnId).toBe('todo');
    expect(afterDecompose?.assigneeSessionId).toBeUndefined();
    expect(stops).toContain('sess-1');
  });

  test('agent accident after clarify keeps the card in triage, not todo', async () => {
    const files = new Map<string, string>();
    const starts: Array<{ prompt: string; projectId: string }> = [];
    const stops: string[] = [];
    let idCounter = 0;
    const startServiceSession: StartServiceSession = async (input) => {
      starts.push({ prompt: input.prompt, projectId: input.projectId });
      return { sessionId: `sess-${String(starts.length)}`, directory: null };
    };
    const sessionControl = {
      lastReply: async () => null,
      send: async () => undefined,
      stop: async (sessionId: string) => {
        stops.push(sessionId);
      },
    } satisfies ServiceSessionControl;
    const app = createServiceApp({
      dataDir: 'unused',
      token: 'secret',
      port: 0,
      nowIso: () => NOW,
      newId: () => {
        idCounter += 1;
        return `id-${String(idCounter)}`;
      },
      prCompletionChecks: createUnavailablePrCompletionChecksPort(),
      sessionControl,
      startServiceSession,
      emit: async () => undefined,
      readFile: async (path) => files.get(path),
      writeFile: async (path, content) => {
        files.set(path, content);
      },
      renameFile: async (from, to) => {
        const content = files.get(from);
        if (content === undefined) {
          throw new Error(`Missing file: ${from}`);
        }
        files.delete(from);
        files.set(to, content);
      },
    });
    const auth = { authorization: 'Bearer secret' };
    await app.handle({ method: 'POST', path: '/v1/migrate', headers: auth, body: {} });
    await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'default',
        command: {
          type: 'setBoardDispatcherSettings',
          input: { maxConcurrentRunning: 4, defaultProjectId: 'p1' },
        },
      },
    });
    const created = await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'default',
        command: { type: 'createCard', input: { title: 'Vague', columnId: 'triage' } },
      },
    });
    const parentId = (created.body as { cardId: string }).cardId;
    await app.flushDispatcherPasses();

    await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'default',
        command: {
          type: 'specifyTriageCard',
          input: { cardId: parentId, title: 'Concrete', description: 'spec' },
        },
      },
    });

    const crashed = await app.handle({
      method: 'POST',
      path: SESSION_EVENTS_PATH,
      headers: auth,
      body: eventOf('turn-finished', 'sess-1', { content: finishedContent('died') }),
    });
    expect(crashed.status).toBe(200);
    await app.flushDispatcherPasses();
    const doc = await app.handle({
      method: 'GET',
      path: '/v1/document',
      query: { boardSlug: 'default' },
      headers: auth,
    });
    const card = (doc.body as { board: { tasks: TaskCard[] } }).board.tasks.find(
      (task) => task.id === parentId,
    );
    // Accident: never a successful leave to todo. Retry may re-claim in triage.
    expect(card?.columnId).toBe('triage');
    expect(card?.triageDecomposedChildIds).toBeUndefined();
  });
});
