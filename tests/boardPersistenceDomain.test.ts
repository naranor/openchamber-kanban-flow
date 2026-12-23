import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import * as domainBarrel from '../src/domain/index.ts';
import {
  type AddCommentInput,
  addComment,
  applyBoardCommand,
  BOARD_COLUMNS,
  type BoardCommand,
  type BoardCommandResult,
  type BoardFilters,
  type BoardState,
  CARD_UPDATED_FIELDS,
  type CardEvent,
  type CardUpdatedField,
  type ClearCardAssigneeInput,
  type ColumnId,
  type CreateCardInput,
  clearCardAssignee,
  createCard,
  eventsForCard,
  type LinkCardParentInput,
  linkCardParent,
  type MoveCardInput,
  moveCard,
  type SetBoardFiltersInput,
  type SetCardAssigneeInput,
  type SetUserLabelCommandInput,
  setBoardFilters,
  setCardAssignee,
  settleReadyPlacement,
  setUserLabel,
  type TaskCard,
  type UnlinkCardParentInput,
  type UpdateCardInput,
  unlinkCardParent,
  updateCard,
  asEventDrafts,
  stampEventSeqs,
} from '../src/domain/index.ts';

const NOW_ISO = '2026-12-04T08:00:00.000Z';

function makeTask(
  id: string,
  columnId: ColumnId,
  extra: Partial<TaskCard> & Record<string, unknown> = {},
): TaskCard {
  return {
    id,
    title: id.toUpperCase(),
    description: '',
    columnId,
    createdAtIso: '2026-12-04T00:00:00.000Z',
    updatedAtIso: '2026-12-04T01:00:00.000Z',
    triageSpecified: true,
    ...extra,
  } as unknown as TaskCard;
}

function boardOf(
  opts: { readonly userLabel?: string; readonly filters?: BoardFilters },
  ...tasks: TaskCard[]
): BoardState {
  return {
    columns: BOARD_COLUMNS,
    tasks,
    ...(opts.userLabel === undefined ? {} : { userLabel: opts.userLabel }),
    ...(opts.filters === undefined ? {} : { filters: opts.filters }),
  };
}

describe('domain events barrel, existing signatures, and purity', () => {
  test('exports new event types/functions and keeps existing src/domain/board.ts signatures intact', () => {
    const _field: CardUpdatedField = 'title';
    const _cmd: BoardCommand = {
      type: 'createCard',
      input: { id: 'x', title: 'X', columnId: 'todo', nowIso: NOW_ISO },
    };
    const _labelCmd: SetUserLabelCommandInput = { label: 'Ann', nowIso: NOW_ISO };
    expect(_field).toBe('title');
    expect(_cmd.type).toBe('createCard');
    expect(_labelCmd.label).toBe('Ann');

    expect(CARD_UPDATED_FIELDS).toEqual([
      'title',
      'description',
      'priority',
      'tenant',
      'skills',
      'model',
      'modelProvider',
      'goal',
      'goalMoveLimit',
      'prCompletionContract',
    ]);
    expect(typeof domainBarrel.applyBoardCommand).toBe('function');
    expect(typeof domainBarrel.eventsForCard).toBe('function');

    const _create = createCard satisfies (b: BoardState, i: CreateCardInput) => BoardState;
    const _update = updateCard satisfies (b: BoardState, i: UpdateCardInput) => BoardState;
    const _move = moveCard satisfies (b: BoardState, i: MoveCardInput) => BoardState;
    const _comment = addComment satisfies (b: BoardState, i: AddCommentInput) => BoardState;
    const _setLabel = setUserLabel satisfies (
      b: BoardState,
      i: { readonly label: string },
    ) => BoardState;
    const _assign = setCardAssignee satisfies (
      b: BoardState,
      i: SetCardAssigneeInput,
    ) => BoardState;
    const _clearAssign = clearCardAssignee satisfies (
      b: BoardState,
      i: ClearCardAssigneeInput,
    ) => BoardState;
    const _link = linkCardParent satisfies (b: BoardState, i: LinkCardParentInput) => BoardState;
    const _unlink = unlinkCardParent satisfies (
      b: BoardState,
      i: UnlinkCardParentInput,
    ) => BoardState;
    const _filters = setBoardFilters satisfies (
      b: BoardState,
      i: SetBoardFiltersInput,
    ) => BoardState;
    expect([
      _create,
      _update,
      _move,
      _comment,
      _setLabel,
      _assign,
      _clearAssign,
      _link,
      _unlink,
      _filters,
    ]).toHaveLength(10);
  });

  test('src/domain/events.ts is pure and avoids DOM, clocks, randomness, and SDK', () => {
    const src = readFileSync('src/domain/events.ts', 'utf8');
    expect(src).not.toMatch(/\b(document|window|Date|crypto|randomUUID|toISOString)\b/);
    expect(src).not.toContain('@openchamber/sdk');
  });
});

describe('applyBoardCommand emission across all 10 commands', () => {
  test('emits exact events for createCard, updateCard (incl. no-change and -0 vs 0), moveCard (incl. cascade), addComment, setUserLabel, assign/unassign, link/unlink, and setBoardFilters', () => {
    // 1. createCard (incl. non-trimmed whitespace nowIso preserved verbatim)
    const empty = boardOf({});
    const created: BoardCommandResult = applyBoardCommand(empty, {
      type: 'createCard',
      input: { id: 'c1', title: '  Alpha  ', columnId: 'todo', nowIso: ' T ' },
    });
    expect(created.board).toEqual(
      settleReadyPlacement(
        createCard(empty, { id: 'c1', title: '  Alpha  ', columnId: 'todo', nowIso: ' T ' }),
        ' T ',
      ),
    );
    expect(asEventDrafts(created.events)).toEqual([
      { kind: 'card.created', cardId: 'c1', columnId: 'todo', timestamp: ' T ' },
    ]);

    // 2. updateCard changedFields in canonical order + no-change + negative zero parity
    const upBoard = boardOf(
      {},
      makeTask('u1', 'todo', { title: 'Old', description: 'D0', priority: 1 }),
      makeTask('u2', 'todo', { title: 'NegZero', description: '', priority: -0 }),
    );
    const allChanged = applyBoardCommand(upBoard, {
      type: 'updateCard',
      input: { id: 'u1', title: 'New', description: 'D1', priorityText: '2', nowIso: NOW_ISO },
    });
    expect(asEventDrafts(allChanged.events)).toEqual([
      {
        kind: 'card.updated',
        cardId: 'u1',
        changedFields: ['title', 'description', 'priority'],
        timestamp: NOW_ISO,
      },
    ]);
    const twoChanged = applyBoardCommand(upBoard, {
      type: 'updateCard',
      input: { id: 'u1', title: 'Old', description: 'D1', priorityText: '', nowIso: NOW_ISO },
    });
    expect(asEventDrafts(twoChanged.events)).toEqual([
      {
        kind: 'card.updated',
        cardId: 'u1',
        changedFields: ['description', 'priority'],
        timestamp: NOW_ISO,
      },
    ]);
    const noChange = applyBoardCommand(upBoard, {
      type: 'updateCard',
      input: { id: 'u1', title: '  Old ', description: 'D0', priorityText: '1', nowIso: NOW_ISO },
    });
    expect(asEventDrafts(noChange.events)).toEqual([
      { kind: 'card.updated', cardId: 'u1', timestamp: NOW_ISO },
    ]);
    expect('changedFields' in (noChange.events[0] ?? {})).toBe(false);

    const negZeroNoChange = applyBoardCommand(upBoard, {
      type: 'updateCard',
      input: { id: 'u2', title: 'NegZero', description: '', priorityText: '0', nowIso: NOW_ISO },
    });
    expect(asEventDrafts(negZeroNoChange.events)).toEqual([
      { kind: 'card.updated', cardId: 'u2', timestamp: NOW_ISO },
    ]);
    expect('changedFields' in (negZeroNoChange.events[0] ?? {})).toBe(false);

    // 3. moveCard primary only — parent close/reopen does not cascade children
    const mvBoard = boardOf(
      {},
      makeTask('ch1', 'todo', { parentIds: ['p'] }),
      makeTask('grand', 'todo', { parentIds: ['ch1'] }),
      makeTask('p', 'todo'),
      makeTask('ch2', 'todo', { parentIds: ['p'] }),
      makeTask('ch-triage', 'triage', { parentIds: ['p'] }),
      makeTask('ch-multi', 'todo', { parentIds: ['p', 'open2'] }),
      makeTask('open2', 'running'),
      makeTask('pReady', 'ready'),
      makeTask('chReady', 'todo', { parentIds: ['pReady'] }),
      makeTask('sealed', 'done'),
      makeTask('leaf', 'todo'),
    );
    const openToOpen = applyBoardCommand(mvBoard, {
      type: 'moveCard',
      input: { id: 'leaf', columnId: 'running', nowIso: NOW_ISO },
    });
    expect(asEventDrafts(openToOpen.events)).toEqual([
      {
        kind: 'card.moved',
        cardId: 'leaf',
        fromColumnId: 'todo',
        toColumnId: 'running',
        timestamp: NOW_ISO,
      },
    ]);

    const closedMove = applyBoardCommand(mvBoard, {
      type: 'completeCard',
      input: { id: 'p', summary: 'Closed', nowIso: NOW_ISO },
    });
    expect(asEventDrafts(closedMove.events)).toEqual([
      {
        kind: 'card.completed',
        cardId: 'p',
        summary: 'Closed',
        timestamp: NOW_ISO,
      },
      {
        kind: 'card.run_ended',
        cardId: 'p',
        outcome: 'completed',
        summary: 'Closed',
        timestamp: NOW_ISO,
      },
      {
        kind: 'card.moved',
        cardId: 'p',
        fromColumnId: 'todo',
        toColumnId: 'done',
        timestamp: NOW_ISO,
      },
    ]);
    expect(closedMove.events.some((event) => 'cardId' in event && event.cardId === 'ch2')).toBe(
      false,
    );
    expect(closedMove.board.tasks.find((task) => task.id === 'ch2')?.columnId).toBe('ready');

    const closedFromReady = applyBoardCommand(mvBoard, {
      type: 'completeCard',
      input: { id: 'pReady', summary: 'Closed', nowIso: NOW_ISO },
    });
    expect(asEventDrafts(closedFromReady.events)).toEqual([
      {
        kind: 'card.completed',
        cardId: 'pReady',
        summary: 'Closed',
        timestamp: NOW_ISO,
      },
      {
        kind: 'card.run_ended',
        cardId: 'pReady',
        outcome: 'completed',
        summary: 'Closed',
        timestamp: NOW_ISO,
      },
      {
        kind: 'card.moved',
        cardId: 'pReady',
        fromColumnId: 'ready',
        toColumnId: 'done',
        timestamp: NOW_ISO,
      },
    ]);
    expect(closedFromReady.board.tasks.find((task) => task.id === 'chReady')?.columnId).toBe(
      'ready',
    );

    const doneToArchived = applyBoardCommand(mvBoard, {
      type: 'moveCard',
      input: { id: 'sealed', columnId: 'archived', nowIso: NOW_ISO },
    });
    expect(asEventDrafts(doneToArchived.events)).toEqual([
      {
        kind: 'card.moved',
        cardId: 'sealed',
        fromColumnId: 'done',
        toColumnId: 'archived',
        timestamp: NOW_ISO,
      },
    ]);

    const reopenedToTodo = applyBoardCommand(closedMove.board, {
      type: 'moveCard',
      input: { id: 'p', columnId: 'todo', nowIso: NOW_ISO },
    });
    expect(asEventDrafts(reopenedToTodo.events)).toEqual([
      {
        kind: 'card.moved',
        cardId: 'p',
        fromColumnId: 'done',
        toColumnId: 'todo',
        timestamp: NOW_ISO,
      },
    ]);

    const reopenedToReady = applyBoardCommand(closedFromReady.board, {
      type: 'moveCard',
      input: { id: 'pReady', columnId: 'todo', nowIso: NOW_ISO },
    });
    expect(asEventDrafts(reopenedToReady.events)).toEqual([
      {
        kind: 'card.moved',
        cardId: 'pReady',
        fromColumnId: 'done',
        toColumnId: 'todo',
        timestamp: NOW_ISO,
      },
    ]);

    // 4. addComment preserves pre-stored verbatim userLabel and omits text
    const commentBoard = boardOf({ userLabel: '  Ann  ' }, makeTask('c1', 'todo'));
    const commented = applyBoardCommand(commentBoard, {
      type: 'addComment',
      input: { id: 'c1', text: 'Hi', nowIso: NOW_ISO },
    });
    expect(asEventDrafts(commented.events)).toEqual([
      { kind: 'card.commented', cardId: 'c1', author: '  Ann  ', timestamp: NOW_ISO },
    ]);
    expect('text' in (commented.events[0] ?? {})).toBe(false);

    // 5. setUserLabel trims userLabel, omits cardId, and emits even on unchanged repeat
    const lbl1 = applyBoardCommand(boardOf({}), {
      type: 'setUserLabel',
      input: { label: '  Ann  ', nowIso: NOW_ISO },
    });
    expect(asEventDrafts(lbl1.events)).toEqual([
      { kind: 'board.user_label_set', userLabel: 'Ann', timestamp: NOW_ISO },
    ]);
    expect('cardId' in (lbl1.events[0] ?? {})).toBe(false);
    const lbl2 = applyBoardCommand(lbl1.board, {
      type: 'setUserLabel',
      input: { label: 'Ann', nowIso: NOW_ISO },
    });
    expect(asEventDrafts(lbl2.events)).toEqual([
      { kind: 'board.user_label_set', userLabel: 'Ann', timestamp: NOW_ISO },
    ]);

    // 6 & 7. setCardAssignee / clearCardAssignee emit ONLY on real change of assigneeProjectId
    const asBoard = boardOf({}, makeTask('a1', 'todo'));
    const assigned = applyBoardCommand(asBoard, {
      type: 'setCardAssignee',
      input: { id: 'a1', projectId: ' p1 ', nowIso: NOW_ISO },
    });
    expect(asEventDrafts(assigned.events)).toEqual([
      { kind: 'card.assigned', cardId: 'a1', projectId: ' p1 ', timestamp: NOW_ISO },
    ]);
    expect('previousProjectId' in (assigned.events[0] ?? {})).toBe(false);

    const repeatIso = '2026-12-04T08:30:00.000Z';
    const sameAssign = applyBoardCommand(assigned.board, {
      type: 'setCardAssignee',
      input: { id: 'a1', projectId: ' p1 ', nowIso: repeatIso },
    });
    expect(asEventDrafts(sameAssign.events)).toEqual([]);
    expect(sameAssign.board.tasks[0]?.updatedAtIso).toBe(repeatIso);

    const reassigned = applyBoardCommand(assigned.board, {
      type: 'setCardAssignee',
      input: { id: 'a1', projectId: 'p2', nowIso: NOW_ISO },
    });
    expect(asEventDrafts(reassigned.events)).toEqual([
      {
        kind: 'card.assigned',
        cardId: 'a1',
        projectId: 'p2',
        previousProjectId: ' p1 ',
        timestamp: NOW_ISO,
      },
    ]);

    const cleared = applyBoardCommand(reassigned.board, {
      type: 'clearCardAssignee',
      input: { id: 'a1', nowIso: NOW_ISO },
    });
    expect(asEventDrafts(cleared.events)).toEqual([
      { kind: 'card.unassigned', cardId: 'a1', previousProjectId: 'p2', timestamp: NOW_ISO },
    ]);
    expect('previousSessionId' in (cleared.events[0] ?? {})).toBe(false);
    const clearedAgain = applyBoardCommand(cleared.board, {
      type: 'clearCardAssignee',
      input: { id: 'a1', nowIso: NOW_ISO },
    });
    expect(asEventDrafts(clearedAgain.events)).toEqual([]);

    // 7b. startCardSession transitions ready->running & logs [card.session_started, card.moved]; clearCardAssignee logs optional previousSessionId
    const sessionBoard = boardOf({}, makeTask('s1', 'ready', { assigneeProjectId: 'proj-1' }));
    const started = applyBoardCommand(sessionBoard, {
      type: 'startCardSession',
      input: { id: 's1', projectId: 'proj-1', sessionId: ' ses-1 ', nowIso: ' T1 ' },
    });
    expect(started.board.tasks[0]?.columnId).toBe('running');
    expect(started.board.tasks[0]?.assigneeSessionId).toBe(' ses-1 ');
    expect(started.board.tasks[0]?.updatedAtIso).toBe(' T1 ');
    expect(asEventDrafts(started.events)).toEqual([
      {
        kind: 'card.session_started',
        cardId: 's1',
        sessionId: ' ses-1 ',
        projectId: 'proj-1',
        timestamp: ' T1 ',
      },
      {
        kind: 'card.run_started',
        cardId: 's1',
        sessionId: ' ses-1 ',
        timestamp: ' T1 ',
      },
      {
        kind: 'card.moved',
        cardId: 's1',
        fromColumnId: 'ready',
        toColumnId: 'running',
        timestamp: ' T1 ',
      },
    ]);
    const leftRunning = applyBoardCommand(started.board, {
      type: 'moveCard',
      input: { id: 's1', columnId: 'todo', nowIso: NOW_ISO },
    });
    const clearedStarted = applyBoardCommand(leftRunning.board, {
      type: 'clearCardAssignee',
      input: { id: 's1', nowIso: NOW_ISO },
    });
    expect(asEventDrafts(clearedStarted.events)).toEqual([
      {
        kind: 'card.unassigned',
        cardId: 's1',
        previousProjectId: 'proj-1',
        timestamp: NOW_ISO,
      },
    ]);

    // 8 & 9. linkCardParent / unlinkCardParent emit link events only — no column cascade
    const depBoard = boardOf(
      {},
      makeTask('pOpen', 'todo'),
      makeTask('pClosed', 'done'),
      makeTask('cReady', 'ready'),
      makeTask('cTodo', 'todo'),
    );
    const linkedCascade = applyBoardCommand(depBoard, {
      type: 'linkCardParent',
      input: { childId: 'cReady', parentId: 'pOpen', nowIso: NOW_ISO },
    });
    expect(asEventDrafts(linkedCascade.events)).toEqual([
      { kind: 'card.linked', cardId: 'cReady', parentId: 'pOpen', timestamp: NOW_ISO },
    ]);
    expect(linkedCascade.board.tasks.find((task) => task.id === 'cReady')?.columnId).toBe('ready');
    const linkedClosedParent = applyBoardCommand(linkedCascade.board, {
      type: 'linkCardParent',
      input: { childId: 'cTodo', parentId: 'pClosed', nowIso: NOW_ISO },
    });
    expect(asEventDrafts(linkedClosedParent.events)).toEqual([
      { kind: 'card.linked', cardId: 'cTodo', parentId: 'pClosed', timestamp: NOW_ISO },
    ]);

    const unlinkedCascade = applyBoardCommand(linkedClosedParent.board, {
      type: 'unlinkCardParent',
      input: { childId: 'cReady', parentId: 'pOpen', nowIso: NOW_ISO },
    });
    expect(asEventDrafts(unlinkedCascade.events)).toEqual([
      { kind: 'card.unlinked', cardId: 'cReady', parentId: 'pOpen', timestamp: NOW_ISO },
    ]);
    expect(unlinkedCascade.board.tasks.find((task) => task.id === 'cReady')?.columnId).toBe(
      'ready',
    );
    const unlinkedClosedParent = applyBoardCommand(unlinkedCascade.board, {
      type: 'unlinkCardParent',
      input: { childId: 'cTodo', parentId: 'pClosed', nowIso: NOW_ISO },
    });
    expect(asEventDrafts(unlinkedClosedParent.events)).toEqual([
      { kind: 'card.unlinked', cardId: 'cTodo', parentId: 'pClosed', timestamp: NOW_ISO },
    ]);

    // 10. setBoardFilters emits zero events and needs no nowIso
    const filtered = applyBoardCommand(unlinkedClosedParent.board, {
      type: 'setBoardFilters',
      input: { search: 'x' },
    });
    expect(filtered.board.filters).toEqual({ search: 'x' });
    expect(asEventDrafts(filtered.events)).toEqual([]);
  });
});

describe('applyBoardCommand validation order, immutability, and eventsForCard', () => {
  test('enforces domain-first error precedence and rejects blank/empty nowIso on all 9 logged commands (including no-op assign/unassign)', () => {
    const full = boardOf(
      { userLabel: 'Ann' },
      makeTask('a', 'todo', { assigneeProjectId: 'p1', parentIds: ['p'] }),
      makeTask('p', 'todo'),
      makeTask('b', 'todo'),
    );
    const noLabel = boardOf({}, makeTask('a', 'todo'));

    // createCard order: title -> Unknown column -> Card id already exists -> Card id is required -> Timestamp is required
    expect(() =>
      applyBoardCommand(full, {
        type: 'createCard',
        input: { id: ' ', title: ' ', columnId: 'nope' as ColumnId, nowIso: ' ' },
      }),
    ).toThrow('Card title is required');
    expect(() =>
      applyBoardCommand(full, {
        type: 'createCard',
        input: { id: 'a', title: 'Ok', columnId: 'nope' as ColumnId, nowIso: ' ' },
      }),
    ).toThrow('Unknown column: nope');
    expect(() =>
      applyBoardCommand(full, {
        type: 'createCard',
        input: { id: 'a', title: 'Ok', columnId: 'todo', nowIso: ' ' },
      }),
    ).toThrow('Card id already exists: a');
    expect(() =>
      applyBoardCommand(full, {
        type: 'createCard',
        input: { id: '   ', title: 'Ok', columnId: 'todo', nowIso: ' ' },
      }),
    ).toThrow('Card id is required');
    expect(() =>
      applyBoardCommand(full, {
        type: 'createCard',
        input: { id: 'fresh', title: 'Ok', columnId: 'todo', nowIso: '' },
      }),
    ).toThrow('Timestamp is required');

    // Domain errors precede Timestamp is required across remaining 8 logged commands
    const domainFirst: Array<{ cmd: BoardCommand; msg: string }> = [
      {
        cmd: {
          type: 'updateCard',
          input: { id: 'a', title: ' ', description: '', priorityText: '', nowIso: ' ' },
        },
        msg: 'Card title is required',
      },
      {
        cmd: { type: 'moveCard', input: { id: 'a', columnId: 'todo', nowIso: '' } },
        msg: 'Card already in column: todo',
      },
      {
        cmd: { type: 'addComment', input: { id: 'a', text: 'Hi', nowIso: '' } },
        msg: 'User label is not set',
      },
      {
        cmd: { type: 'setUserLabel', input: { label: '  ', nowIso: '' } },
        msg: 'User label is required',
      },
      {
        cmd: { type: 'setCardAssignee', input: { id: 'a', projectId: '  ', nowIso: '' } },
        msg: 'Project id is required',
      },
      {
        cmd: { type: 'clearCardAssignee', input: { id: 'missing', nowIso: '' } },
        msg: 'Card not found: missing',
      },
      {
        cmd: { type: 'linkCardParent', input: { childId: 'a', parentId: 'a', nowIso: '' } },
        msg: 'Card cannot depend on itself: a',
      },
      {
        cmd: { type: 'unlinkCardParent', input: { childId: 'a', parentId: 'b', nowIso: '' } },
        msg: 'Parent link not found: b',
      },
      {
        cmd: {
          type: 'startCardSession',
          input: { id: 'missing', projectId: '  ', sessionId: '  ', nowIso: '  ' },
        },
        msg: 'Project id is required',
      },
      {
        cmd: {
          type: 'startCardSession',
          input: { id: 'a', projectId: 'p1', sessionId: 'ses-1', nowIso: '  ' },
        },
        msg: 'Card must be in ready to start: todo',
      },
    ];
    for (const item of domainFirst) {
      const targetBoard = item.cmd.type === 'addComment' ? noLabel : full;
      expect(() => applyBoardCommand(targetBoard, item.cmd)).toThrow(item.msg);
    }

    const readyBoard = boardOf(
      { userLabel: 'Ann' },
      makeTask('r1', 'ready', { assigneeProjectId: 'p1' }),
    );
    expect(() =>
      applyBoardCommand(readyBoard, {
        type: 'startCardSession',
        input: { id: 'r1', projectId: 'p1', sessionId: 'ses-1', nowIso: '  ' },
      }),
    ).toThrow('Timestamp is required');

    // Valid domain inputs still require non-blank nowIso, even on no-op assignee repeats
    const timestampErrors: BoardCommand[] = [
      {
        type: 'updateCard',
        input: { id: 'a', title: 'T', description: '', priorityText: '', nowIso: '   ' },
      },
      { type: 'moveCard', input: { id: 'a', columnId: 'ready', nowIso: '' } },
      { type: 'addComment', input: { id: 'a', text: 'Hi', nowIso: ' ' } },
      { type: 'setUserLabel', input: { label: 'Ann', nowIso: '\t' } },
      { type: 'setCardAssignee', input: { id: 'a', projectId: 'p1', nowIso: '' } },
      { type: 'clearCardAssignee', input: { id: 'b', nowIso: '   ' } },
      { type: 'linkCardParent', input: { childId: 'b', parentId: 'p', nowIso: '' } },
      { type: 'unlinkCardParent', input: { childId: 'a', parentId: 'p', nowIso: '' } },
    ];
    for (const cmd of timestampErrors) {
      expect(() => applyBoardCommand(full, cmd)).toThrow('Timestamp is required');
    }
  });

  test('never mutates input board or command across succeeding and throwing calls', () => {
    const board = boardOf(
      { userLabel: 'Ann', filters: { search: 'a' } },
      makeTask('a', 'todo', { comments: [], assigneeProjectId: 'p1', parentIds: ['p'] }),
      makeTask('p', 'todo'),
    );
    const boardSnap = structuredClone(board);

    const commands: BoardCommand[] = [
      { type: 'createCard', input: { id: 'c', title: 'C', columnId: 'todo', nowIso: NOW_ISO } },
      {
        type: 'updateCard',
        input: { id: 'a', title: 'A2', description: 'D', priorityText: '1', nowIso: NOW_ISO },
      },
      { type: 'moveCard', input: { id: 'p', columnId: 'done', nowIso: NOW_ISO } },
      { type: 'addComment', input: { id: 'a', text: 'Hi', nowIso: NOW_ISO } },
      { type: 'setUserLabel', input: { label: 'Bob', nowIso: NOW_ISO } },
      { type: 'setCardAssignee', input: { id: 'a', projectId: 'p2', nowIso: NOW_ISO } },
      { type: 'clearCardAssignee', input: { id: 'a', nowIso: NOW_ISO } },
      { type: 'linkCardParent', input: { childId: 'p', parentId: 'a', nowIso: NOW_ISO } },
      { type: 'unlinkCardParent', input: { childId: 'a', parentId: 'p', nowIso: NOW_ISO } },
      { type: 'setBoardFilters', input: { search: '' } },
      { type: 'createCard', input: { id: 'x', title: ' ', columnId: 'todo', nowIso: NOW_ISO } },
    ];
    for (const cmd of commands) {
      const cmdSnap = structuredClone(cmd);
      try {
        applyBoardCommand(board, cmd);
      } catch {
        // Expected on invalid commands.
      }
      expect(board).toEqual(boardSnap);
      expect(cmd).toEqual(cmdSnap);
    }
  });

  test('eventsForCard keeps append order without sorting timestamps, drops board.user_label_set, and includes link/unlink for both child and parent', () => {
    const journal = stampEventSeqs(0, [
      { kind: 'board.user_label_set', userLabel: 'Ann', timestamp: '2026-12-04T09:00:00.000Z' },
      {
        kind: 'card.created',
        cardId: 'p',
        columnId: 'todo',
        timestamp: '2026-12-04T05:00:00.000Z',
      },
      {
        kind: 'card.created',
        cardId: 'c',
        columnId: 'ready',
        timestamp: '2026-12-04T04:00:00.000Z',
      },
      {
        kind: 'card.linked',
        cardId: 'c',
        parentId: 'p',
        timestamp: '2026-12-04T01:00:00.000Z',
      },
      {
        kind: 'card.unlinked',
        cardId: 'c',
        parentId: 'p',
        timestamp: '2026-12-04T02:00:00.000Z',
      },
      {
        kind: 'card.commented',
        cardId: 'other',
        author: 'Ann',
        timestamp: '2026-12-04T03:00:00.000Z',
      },
      {
        kind: 'card.session_started',
        cardId: 'c',
        sessionId: 'ses-1',
        projectId: 'p1',
        timestamp: '2026-12-04T00:30:00.000Z',
      },
    ]);
    const forChild: readonly CardEvent[] = eventsForCard(journal, 'c');
    const forParent: readonly CardEvent[] = eventsForCard(journal, 'p');

    expect(forChild).toEqual([
      journal[2] as CardEvent,
      journal[3] as CardEvent,
      journal[4] as CardEvent,
      journal[6] as CardEvent,
    ]);
    expect(forParent).toEqual([
      journal[1] as CardEvent,
      journal[3] as CardEvent,
      journal[4] as CardEvent,
    ]);
    expect(eventsForCard(journal, 'none')).toEqual([]);
  });
});
