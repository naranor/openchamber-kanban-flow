import { describe, expect, test } from 'bun:test';
import {
  applyBoardCommand,
  BOARD_COLUMNS,
  type BoardState,
  leaveTriageToTodo,
  type TaskCard,
} from '../src/domain/index.ts';

const NOW = '2026-12-23T18:00:00.000Z';

function task(id: string, columnId: TaskCard['columnId'], extra: Partial<TaskCard> = {}): TaskCard {
  return {
    id,
    title: id,
    description: '',
    columnId,
    createdAtIso: NOW,
    updatedAtIso: NOW,
    ...extra,
  };
}

function board(...tasks: TaskCard[]): BoardState {
  return { columns: BOARD_COLUMNS, tasks };
}

describe('Ready and To Do placement', () => {
  test('ready card with an open child returns to todo', () => {
    const next = applyBoardCommand(
      board(task('parent', 'ready'), task('child', 'todo', { parentIds: ['parent'] })),
      { type: 'heartbeatCard', input: { id: 'parent', nowIso: NOW } },
    ).board;
    expect(next.tasks.find((card) => card.id === 'parent')?.columnId).toBe('todo');
  });

  test('todo leaf without a wait enters ready', () => {
    const next = applyBoardCommand(board(task('leaf', 'todo')), {
      type: 'heartbeatCard',
      input: { id: 'leaf', nowIso: NOW },
    }).board;
    expect(next.tasks[0]?.columnId).toBe('ready');
  });

  test('ready leaf without a project stays ready', () => {
    const next = applyBoardCommand(board(task('leaf', 'ready')), {
      type: 'heartbeatCard',
      input: { id: 'leaf', nowIso: NOW },
    }).board;
    expect(next.tasks[0]?.columnId).toBe('ready');
  });

  test('leave from triage places a leaf in ready without the marker', () => {
    const next = leaveTriageToTodo(board(task('leaf', 'triage')), { id: 'leaf', nowIso: NOW });
    expect(next.tasks[0]?.columnId).toBe('ready');
  });

  test('leave from triage places a parent with an open child in todo', () => {
    const next = leaveTriageToTodo(
      board(task('parent', 'triage'), task('child', 'todo', { parentIds: ['parent'] })),
      { id: 'parent', nowIso: NOW },
    );
    expect(next.tasks.find((card) => card.id === 'parent')?.columnId).toBe('todo');
  });
});
