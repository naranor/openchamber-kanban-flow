import { describe, expect, test } from 'bun:test';
import {
  applyBoardCatalogCommand,
  createEmptyCatalog,
  DEFAULT_BOARD_NAME,
  DEFAULT_BOARD_SLUG,
  findBoardEntry,
  isValidBoardSlug,
  requireActiveBoardEntry,
  wrapLegacyDocument,
  createEmptyBoard,
  linkCardParent,
  createCard,
} from '../src/domain/index.ts';

describe('multi-board catalog domain', () => {
  test('default catalog has default board', () => {
    const catalog = createEmptyCatalog();
    expect(catalog.boards).toHaveLength(1);
    expect(catalog.boards[0]?.slug).toBe(DEFAULT_BOARD_SLUG);
    expect(catalog.boards[0]?.name).toBe(DEFAULT_BOARD_NAME);
    expect(catalog.boards[0]?.description).toBe('');
    expect(catalog.boards[0]?.archived).toBeUndefined();
  });

  test('slug validation', () => {
    expect(isValidBoardSlug('ops')).toBe(true);
    expect(isValidBoardSlug('a'.repeat(64))).toBe(true);
    expect(isValidBoardSlug('Bad')).toBe(false);
    expect(isValidBoardSlug('-x')).toBe(false);
    expect(isValidBoardSlug('')).toBe(false);
  });

  test('createBoard appends created event and trims name', () => {
    const catalog = createEmptyCatalog();
    const result = applyBoardCatalogCommand(catalog, {
      type: 'createBoard',
      input: {
        slug: 'ops',
        name: '  Ops  ',
        description: '  keep spaces  ',
        nowIso: 'T1',
      },
    });
    expect(result.entry.name).toBe('Ops');
    expect(result.entry.description).toBe('  keep spaces  ');
    expect(result.entry.events[0]).toEqual({
      kind: 'board.created',
      slug: 'ops',
      name: 'Ops',
      description: '  keep spaces  ',
      timestamp: 'T1',
      seq: 1,
    });
    expect(result.catalog.boards).toHaveLength(2);
  });

  test('createBoard rejects invalid slug and duplicate', () => {
    const catalog = createEmptyCatalog();
    expect(() =>
      applyBoardCatalogCommand(catalog, {
        type: 'createBoard',
        input: { slug: 'Bad!', name: 'X', description: '', nowIso: 'T' },
      }),
    ).toThrow('Invalid board slug');
    expect(() =>
      applyBoardCatalogCommand(catalog, {
        type: 'createBoard',
        input: { slug: 'default', name: 'X', description: '', nowIso: 'T' },
      }),
    ).toThrow('Board slug already exists: default');
  });

  test('cannot archive default; archive restore rename round-trip', () => {
    let catalog = createEmptyCatalog();
    catalog = applyBoardCatalogCommand(catalog, {
      type: 'createBoard',
      input: { slug: 'ops', name: 'Ops', description: '', nowIso: 'T1' },
    }).catalog;
    expect(() =>
      applyBoardCatalogCommand(catalog, {
        type: 'archiveBoard',
        input: { slug: 'default', nowIso: 'T2' },
      }),
    ).toThrow('Cannot archive the default board');
    const archived = applyBoardCatalogCommand(catalog, {
      type: 'archiveBoard',
      input: { slug: 'ops', nowIso: 'T2' },
    });
    expect(archived.entry.archived).toBe(true);
    expect(() => requireActiveBoardEntry(archived.catalog, 'ops')).toThrow('Board not found: ops');
    const restored = applyBoardCatalogCommand(archived.catalog, {
      type: 'restoreBoard',
      input: { slug: 'ops', nowIso: 'T3' },
    });
    expect(restored.entry.archived).toBeUndefined();
    const renamed = applyBoardCatalogCommand(restored.catalog, {
      type: 'renameBoard',
      input: { slug: 'ops', name: '  New  ', nowIso: 'T4' },
    });
    expect(renamed.entry.name).toBe('New');
    expect(renamed.entry.events.at(-1)?.kind).toBe('board.renamed');
  });

  test('wrapLegacyDocument preserves board and events', () => {
    const board = createEmptyBoard();
    const catalog = wrapLegacyDocument(board, []);
    expect(findBoardEntry(catalog, 'default')?.board).toBe(board);
  });

  test('cross-board parent id is missing on linkCardParent', () => {
    const boardA = createCard(createEmptyBoard(), {
      id: 'a',
      title: 'A',
      columnId: 'todo',
      nowIso: 'T',
    });
    const boardB = createCard(createEmptyBoard(), {
      id: 'b',
      title: 'B',
      columnId: 'todo',
      nowIso: 'T',
    });
    expect(() => linkCardParent(boardA, { childId: 'a', parentId: 'b', nowIso: 'T' })).toThrow();
    expect(boardB.tasks[0]?.id).toBe('b');
  });
});
