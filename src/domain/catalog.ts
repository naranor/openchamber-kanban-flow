import { createEmptyBoard, type BoardState } from './board.ts';
import type { BoardEvent } from './events.ts';
import { stampEventSeqs } from './eventSeq.ts';

export const DEFAULT_BOARD_SLUG = 'default';
export const DEFAULT_BOARD_NAME = 'Default';

export const BOARD_SLUG_PATTERN = /^[a-z0-9][a-z0-9_-]{0,63}$/;

export interface BoardCatalogEntry {
  readonly slug: string;
  readonly name: string;
  readonly description: string;
  readonly archived?: true;
  readonly board: BoardState;
  readonly events: readonly BoardEvent[];
}

export interface BoardCatalog {
  readonly boards: readonly BoardCatalogEntry[];
}

export type BoardCatalogCommand =
  | {
      readonly type: 'createBoard';
      readonly input: {
        readonly slug: string;
        readonly name: string;
        readonly description: string;
        readonly nowIso: string;
      };
    }
  | {
      readonly type: 'archiveBoard';
      readonly input: { readonly slug: string; readonly nowIso: string };
    }
  | {
      readonly type: 'restoreBoard';
      readonly input: { readonly slug: string; readonly nowIso: string };
    }
  | {
      readonly type: 'renameBoard';
      readonly input: {
        readonly slug: string;
        readonly name?: string;
        readonly description?: string;
        readonly nowIso: string;
      };
    };

export interface BoardCatalogCommandResult {
  readonly catalog: BoardCatalog;
  readonly entry: BoardCatalogEntry;
}

export function isValidBoardSlug(slug: string): boolean {
  return BOARD_SLUG_PATTERN.test(slug);
}

export function createDefaultCatalogEntry(
  board: BoardState = createEmptyBoard(),
  events: readonly BoardEvent[] = [],
): BoardCatalogEntry {
  return {
    slug: DEFAULT_BOARD_SLUG,
    name: DEFAULT_BOARD_NAME,
    description: '',
    board,
    events,
  };
}

export function createEmptyCatalog(): BoardCatalog {
  return { boards: [createDefaultCatalogEntry()] };
}

export function wrapLegacyDocument(board: BoardState, events: readonly BoardEvent[]): BoardCatalog {
  return { boards: [createDefaultCatalogEntry(board, events)] };
}

export function findBoardEntry(catalog: BoardCatalog, slug: string): BoardCatalogEntry | undefined {
  return catalog.boards.find((entry) => entry.slug === slug);
}

export function requireActiveBoardEntry(catalog: BoardCatalog, slug: string): BoardCatalogEntry {
  const entry = findBoardEntry(catalog, slug);
  if (entry === undefined || entry.archived === true) {
    throw new Error(`Board not found: ${slug}`);
  }
  return entry;
}

function replaceEntry(catalog: BoardCatalog, slug: string, next: BoardCatalogEntry): BoardCatalog {
  return {
    boards: catalog.boards.map((entry) => (entry.slug === slug ? next : entry)),
  };
}

function assertName(name: string): string {
  const trimmed = name.trim();
  if (trimmed === '') {
    throw new Error('Board name is required');
  }
  return trimmed;
}

function requireStampedEvent(events: readonly BoardEvent[]): BoardEvent {
  const event = events[0];
  if (event === undefined) {
    throw new Error('Expected stamped catalog event');
  }
  return event;
}

export function applyBoardCatalogCommand(
  catalog: BoardCatalog,
  command: BoardCatalogCommand,
): BoardCatalogCommandResult {
  switch (command.type) {
    case 'createBoard': {
      const { slug, description, nowIso } = command.input;
      if (!isValidBoardSlug(slug)) {
        throw new Error('Invalid board slug');
      }
      if (findBoardEntry(catalog, slug) !== undefined) {
        throw new Error(`Board slug already exists: ${slug}`);
      }
      const name = assertName(command.input.name);
      const created = requireStampedEvent(
        stampEventSeqs(0, [
          {
            kind: 'board.created',
            slug,
            name,
            description,
            timestamp: nowIso,
          },
        ]),
      );
      const entry: BoardCatalogEntry = {
        slug,
        name,
        description,
        board: createEmptyBoard(),
        events: [created],
      };
      return {
        catalog: { boards: [...catalog.boards, entry] },
        entry,
      };
    }
    case 'archiveBoard': {
      const { slug, nowIso } = command.input;
      if (slug === DEFAULT_BOARD_SLUG) {
        throw new Error('Cannot archive the default board');
      }
      const current = findBoardEntry(catalog, slug);
      if (current === undefined) {
        throw new Error(`Board not found: ${slug}`);
      }
      if (current.archived === true) {
        throw new Error('Board is already archived');
      }
      const event = requireStampedEvent(
        stampEventSeqs(current.events.length, [
          {
            kind: 'board.archived',
            slug,
            timestamp: nowIso,
          },
        ]),
      );
      const entry: BoardCatalogEntry = {
        ...current,
        archived: true,
        events: [...current.events, event],
      };
      return { catalog: replaceEntry(catalog, slug, entry), entry };
    }
    case 'restoreBoard': {
      const { slug, nowIso } = command.input;
      const current = findBoardEntry(catalog, slug);
      if (current === undefined) {
        throw new Error(`Board not found: ${slug}`);
      }
      if (current.archived !== true) {
        throw new Error('Board is not archived');
      }
      const event = requireStampedEvent(
        stampEventSeqs(current.events.length, [
          {
            kind: 'board.restored',
            slug,
            timestamp: nowIso,
          },
        ]),
      );
      const entry: BoardCatalogEntry = {
        slug: current.slug,
        name: current.name,
        description: current.description,
        board: current.board,
        events: [...current.events, event],
      };
      return { catalog: replaceEntry(catalog, slug, entry), entry };
    }
    case 'renameBoard': {
      const { slug, nowIso } = command.input;
      if (!('name' in command.input) && !('description' in command.input)) {
        throw new Error('Board name or description is required');
      }
      const current = requireActiveBoardEntry(catalog, slug);
      const name =
        'name' in command.input && command.input.name !== undefined
          ? assertName(command.input.name)
          : current.name;
      const description =
        'description' in command.input && command.input.description !== undefined
          ? command.input.description
          : current.description;
      const event = requireStampedEvent(
        stampEventSeqs(current.events.length, [
          {
            kind: 'board.renamed',
            slug,
            name,
            description,
            timestamp: nowIso,
          },
        ]),
      );
      const entry: BoardCatalogEntry = {
        ...current,
        name,
        description,
        events: [...current.events, event],
      };
      return { catalog: replaceEntry(catalog, slug, entry), entry };
    }
  }
}

export function boardDocumentResponse(entry: BoardCatalogEntry): {
  readonly slug: string;
  readonly name: string;
  readonly description: string;
  readonly archived: boolean;
  readonly board: BoardState;
  readonly events: readonly BoardEvent[];
} {
  return {
    slug: entry.slug,
    name: entry.name,
    description: entry.description,
    archived: entry.archived === true,
    board: entry.board,
    events: entry.events,
  };
}

export function isBoardArchived(board: { readonly archived: boolean }): boolean {
  return board.archived;
}

export function boardsListResponse(catalog: BoardCatalog): {
  readonly boards: ReadonlyArray<{
    readonly slug: string;
    readonly name: string;
    readonly description: string;
    readonly archived: boolean;
  }>;
} {
  return {
    boards: catalog.boards.map((entry) => ({
      slug: entry.slug,
      name: entry.name,
      description: entry.description,
      archived: entry.archived === true,
    })),
  };
}
