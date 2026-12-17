import { describe, expect, test } from 'bun:test';
import { BOARD_COLUMNS, type BoardState } from '../src/domain/index.ts';
import { deserializeBoardState, serializeBoardState } from '../src/store/index.ts';

describe('idempotent create store', () => {
  test('round-trips null-prototype map including proto-like key name', () => {
    const map = Object.create(null) as Record<string, string>;
    Object.defineProperty(map, '__proto__', {
      value: 'card-1',
      enumerable: true,
      configurable: true,
      writable: true,
    });
    map.k1 = 'card-2';
    const board: BoardState = { columns: BOARD_COLUMNS, tasks: [], idempotencyKeys: map };
    const raw = serializeBoardState(board);
    const next = deserializeBoardState(raw);
    const keys = next.idempotencyKeys;
    expect(keys).toBeDefined();
    if (keys === undefined) {
      throw new Error('expected map');
    }
    expect(Object.getPrototypeOf(keys)).toBe(null);
    expect(Object.hasOwn(keys, '__proto__')).toBe(true);
    expect(Object.getOwnPropertyDescriptor(keys, '__proto__')?.value).toBe('card-1');
    expect(keys.k1).toBe('card-2');
  });

  test('omits empty map', () => {
    const board: BoardState = { columns: BOARD_COLUMNS, tasks: [] };
    const raw = serializeBoardState(board) as Record<string, unknown>;
    expect('idempotencyKeys' in raw).toBe(false);
  });

  test('rejects invalid shapes', () => {
    expect(() => deserializeBoardState({ tasks: [], idempotencyKeys: [] } as never)).toThrow(
      'Invalid board payload in storage',
    );
    expect(() => deserializeBoardState({ tasks: [], idempotencyKeys: { k1: 1 } } as never)).toThrow(
      'Invalid board payload in storage',
    );
    expect(() =>
      deserializeBoardState({ tasks: [], idempotencyKeys: { '  k1  ': 'c1' } } as never),
    ).toThrow('Invalid board payload in storage');
    expect(() =>
      deserializeBoardState({ tasks: [], idempotencyKeys: { k1: '  c1  ' } } as never),
    ).toThrow('Invalid board payload in storage');
    expect(() =>
      deserializeBoardState({ tasks: [], idempotencyKeys: { '': 'c1' } } as never),
    ).toThrow('Invalid board payload in storage');
  });
});
