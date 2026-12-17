import { describe, expect, test } from 'bun:test';
import type { JsonValue } from '@openchamber/sdk';
import { BOARD_COLUMNS, type BoardState, type TaskCard } from '../src/domain/index.ts';
import { deserializeBoardState, serializeBoardState } from '../src/store/index.ts';

const FIELD = 'Invalid task record: malformed fields';

function sample(extra: Partial<TaskCard> = {}): TaskCard {
  return {
    id: 't1',
    title: 'One',
    description: '',
    columnId: 'todo',
    createdAtIso: '2026-12-04T00:00:00.000Z',
    updatedAtIso: '2026-12-04T01:00:00.000Z',
    ...extra,
  };
}

describe('runtime pin store', () => {
  test('canonical key order ends attachments, tenant, skills, model, modelProvider', () => {
    const state: BoardState = {
      columns: BOARD_COLUMNS,
      tasks: [
        sample({
          attachments: [
            {
              id: 'a1',
              name: 'n',
              relativePath: 'attachments/a1',
              byteLength: 1,
            },
          ],
          tenant: 'acme',
          skills: ['s1', 's2'],
          model: 'm1',
          modelProvider: 'p1',
        }),
      ],
    };
    const raw = serializeBoardState(state) as { tasks: Array<Record<string, JsonValue>> };
    const keys = Object.keys(raw.tasks[0] ?? {});
    expect(keys.slice(-5)).toEqual(['attachments', 'tenant', 'skills', 'model', 'modelProvider']);
  });

  test('round-trips pin and omits when absent', () => {
    const withPin = sample({ skills: ['a'], model: 'm', modelProvider: 'prov' });
    const without = sample({ id: 't2' });
    const loaded = deserializeBoardState(
      serializeBoardState({ columns: BOARD_COLUMNS, tasks: [withPin, without] }),
    );
    expect(loaded.tasks[0]).toMatchObject({
      skills: ['a'],
      model: 'm',
      modelProvider: 'prov',
    });
    expect('skills' in (loaded.tasks[1] ?? {})).toBe(false);
    expect('model' in (loaded.tasks[1] ?? {})).toBe(false);
  });

  test('rejects empty skills, whitespace model, provider without model, slash+provider', () => {
    const base = {
      id: 't1',
      title: 'One',
      description: '',
      columnId: 'todo',
      createdAtIso: 'T0',
      updatedAtIso: 'T1',
    };
    const bad: Array<Record<string, unknown>> = [
      { ...base, skills: [] },
      { ...base, skills: [''] },
      { ...base, model: '   ' },
      { ...base, modelProvider: 'p1' },
      { ...base, model: 'a/b', modelProvider: 'p1' },
    ];
    for (const task of bad) {
      expect(() => deserializeBoardState({ tasks: [task] } as unknown as JsonValue)).toThrow(FIELD);
    }
  });

  test('unrelated serialize path preserves pin', () => {
    const state: BoardState = {
      columns: BOARD_COLUMNS,
      tasks: [sample({ skills: ['keep'], model: 'm' })],
      userLabel: 'Ann',
      filters: { search: 'x' },
    };
    const again = deserializeBoardState(serializeBoardState(state));
    expect(again.tasks[0]?.skills).toEqual(['keep']);
    expect(again.tasks[0]?.model).toBe('m');
    expect(again.userLabel).toBe('Ann');
  });
});
