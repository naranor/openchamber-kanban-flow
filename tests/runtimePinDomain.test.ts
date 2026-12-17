import { describe, expect, test } from 'bun:test';
import {
  applyBoardCommand,
  BOARD_COLUMNS,
  type BoardState,
  buildSessionStartPrompt,
  buildSessionStartPromptWithPin,
  CARD_UPDATED_FIELDS,
  type ColumnId,
  createCard,
  createEmptyBoard,
  linkCardParent,
  moveCard,
  resolveSessionStartModel,
  type TaskCard,
  unlinkCardParent,
  updateCard,
} from '../src/domain/index.ts';

const NOW = '2026-12-05T12:00:00.000Z';

function seed(id: string, columnId: ColumnId, extra: Partial<TaskCard> = {}): TaskCard {
  return {
    id,
    title: id,
    description: '',
    columnId,
    createdAtIso: '2026-12-04T00:00:00.000Z',
    updatedAtIso: '2026-12-04T01:00:00.000Z',
    triageSpecified: true,
    ...extra,
  };
}

function board(...tasks: TaskCard[]): BoardState {
  return { columns: BOARD_COLUMNS, tasks };
}

describe('runtime pin domain', () => {
  test('CARD_UPDATED_FIELDS order includes pin after tenant', () => {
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
  });

  test('updateCard absent pin preserves tenant and pin', () => {
    const card = seed('a', 'todo', {
      tenant: 'acme',
      skills: ['s1'],
      model: 'm1',
      modelProvider: 'p1',
    });
    const next = updateCard(board(card), {
      id: 'a',
      title: 'renamed',
      description: '',
      priorityText: '',
      nowIso: NOW,
    });
    expect(next.tasks[0]).toMatchObject({
      title: 'renamed',
      tenant: 'acme',
      skills: ['s1'],
      model: 'm1',
      modelProvider: 'p1',
    });
  });

  test('clear model also clears provider', () => {
    const card = seed('a', 'todo', { model: 'm1', modelProvider: 'p1' });
    const next = updateCard(board(card), {
      id: 'a',
      title: 'a',
      description: '',
      priorityText: '',
      nowIso: NOW,
      model: null,
    });
    expect(next.tasks[0]?.model).toBeUndefined();
    expect(next.tasks[0]?.modelProvider).toBeUndefined();
  });

  test('newline skill rejected', () => {
    expect(() =>
      updateCard(board(seed('a', 'todo')), {
        id: 'a',
        title: 'a',
        description: '',
        priorityText: '',
        nowIso: NOW,
        skills: ['ok', 'bad\nname'],
      }),
    ).toThrow('Skill name must be a single line');
  });

  test('provider without model rejected', () => {
    expect(() =>
      updateCard(board(seed('a', 'todo')), {
        id: 'a',
        title: 'a',
        description: '',
        priorityText: '',
        nowIso: NOW,
        modelProvider: 'p1',
      }),
    ).toThrow('Model provider requires model');
  });

  test('model with slash and provider rejected', () => {
    expect(() =>
      updateCard(board(seed('a', 'todo')), {
        id: 'a',
        title: 'a',
        description: '',
        priorityText: '',
        nowIso: NOW,
        model: 'a/b',
        modelProvider: 'p1',
      }),
    ).toThrow("Model must not contain '/' when provider is set");
  });

  test('createCard stores pin and does not inherit from parents', () => {
    const parent = seed('p', 'done', { skills: ['parent'], model: 'pm' });
    const next = createCard(board(parent), {
      id: 'c',
      title: 'child',
      columnId: 'todo',
      nowIso: NOW,
      parentIds: ['p'],
    });
    expect(next.tasks[0]?.skills).toBeUndefined();
    expect(next.tasks[0]?.model).toBeUndefined();
  });

  test('createCard with explicit pin', () => {
    const next = createCard(createEmptyBoard(), {
      id: 'c',
      title: 'c',
      columnId: 'todo',
      nowIso: NOW,
      skills: ['s1'],
      model: 'm1',
      modelProvider: 'p1',
    });
    expect(next.tasks[0]).toMatchObject({
      skills: ['s1'],
      model: 'm1',
      modelProvider: 'p1',
    });
  });

  test('link unlink preserve pin', () => {
    const child = seed('c', 'todo', { skills: ['s1'], model: 'm1' });
    const parent = seed('p', 'done');
    const linked = linkCardParent(board(child, parent), {
      childId: 'c',
      parentId: 'p',
      nowIso: NOW,
    });
    expect(linked.tasks.find((t) => t.id === 'c')).toMatchObject({
      skills: ['s1'],
      model: 'm1',
    });
    const unlinked = unlinkCardParent(linked, {
      childId: 'c',
      parentId: 'p',
      nowIso: NOW,
    });
    expect(unlinked.tasks.find((t) => t.id === 'c')).toMatchObject({
      skills: ['s1'],
      model: 'm1',
    });
  });

  test('move preserves pin', () => {
    const card = seed('a', 'todo', { skills: ['a'], model: 'm' });
    const next = moveCard(board(card), { id: 'a', columnId: 'ready', nowIso: NOW });
    expect(next.tasks[0]).toMatchObject({ skills: ['a'], model: 'm', columnId: 'ready' });
  });

  test('WithPin prepends skills header', () => {
    const card = seed('c1', 'ready', { title: 'T', skills: ['alpha', 'beta'] });
    const body = buildSessionStartPrompt(board(card), card, 'default');
    expect(buildSessionStartPromptWithPin(board(card), card, 'default')).toBe(
      `Skills:\n- alpha\n- beta\n\n${body}`,
    );
  });

  test('WithPin equals living when no skills', () => {
    const card = seed('c1', 'ready', { title: 'T' });
    expect(buildSessionStartPromptWithPin(board(card), card, 'default')).toBe(
      buildSessionStartPrompt(board(card), card, 'default'),
    );
  });

  test('resolveSessionStartModel maps provider', () => {
    expect(resolveSessionStartModel(seed('a', 'todo', { model: 'm', modelProvider: 'p' }))).toBe(
      'p/m',
    );
    expect(resolveSessionStartModel(seed('a', 'todo', { model: 'm' }))).toBe('m');
    expect(resolveSessionStartModel(seed('a', 'todo'))).toBeUndefined();
  });

  test('pin-only update emits changedFields', () => {
    const card = seed('a', 'todo');
    const result = applyBoardCommand(board(card), {
      type: 'updateCard',
      input: {
        id: 'a',
        title: 'a',
        description: '',
        priorityText: '',
        nowIso: NOW,
        skills: ['s1'],
        model: 'm1',
      },
    });
    const updated = result.events.find((e) => e.kind === 'card.updated');
    expect(updated?.kind).toBe('card.updated');
    if (updated?.kind === 'card.updated') {
      expect(updated.changedFields).toEqual(['skills', 'model']);
    }
  });
});
