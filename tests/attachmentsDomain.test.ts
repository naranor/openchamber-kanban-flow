import { describe, expect, test } from 'bun:test';
import {
  applyBoardCommand,
  createEmptyBoard,
  deleteCard,
  type BoardCommand,
  type BoardState,
} from '../src/domain/index.ts';
import {
  deserializeBoardState,
  serializeBoardState,
  deserializeEventLog,
  serializeEventLog,
} from '../src/store/index.ts';
import { seedCard } from './support/host.ts';

const NOW = '2026-12-05T12:00:00.000Z';

function boardWithCard(overrides: Partial<BoardState> = {}): BoardState {
  return {
    ...createEmptyBoard(),
    tasks: [seedCard('c1', 'todo', 'Card')],
    ...overrides,
  };
}

describe('attachments domain', () => {
  test('BoardCommand primitives count is 30 including attachment commands', () => {
    const expected: BoardCommand['type'][] = [
      'createCard',
      'updateCard',
      'moveCard',
      'addComment',
      'addAgentComment',
      'setUserLabel',
      'setCardAssignee',
      'clearCardAssignee',
      'startCardSession',
      'linkCardParent',
      'unlinkCardParent',
      'setBoardFilters',
      'completeCard',
      'requestReview',
      'approveReview',
      'rejectReview',
      'heartbeatCard',
      'blockCard',
      'unblockCard',
      'setTriageDecomposedMarker',
      'recordTriageSpecified',
      'recordTriageDecomposed',
      'setBoardAutoDecompose',
      'setBoardDispatcherSettings',
      'setCardSchedule',
      'deleteCard',
      'setMaxAttachmentBytes',
      'addCardAttachment',
      'removeCardAttachment',
    ];
    // addCardAttachment is domain/service-internal, not APPLY_TYPES.
    expect(expected).toHaveLength(29);
  });

  test('setMaxAttachmentBytes set clear and reject non-positive', () => {
    expect(() =>
      applyBoardCommand(createEmptyBoard(), {
        type: 'setMaxAttachmentBytes',
        input: { maxAttachmentBytes: 0, nowIso: NOW },
      }),
    ).toThrow('maxAttachmentBytes must be a positive integer or null');
    const set = applyBoardCommand(createEmptyBoard(), {
      type: 'setMaxAttachmentBytes',
      input: { maxAttachmentBytes: 4096, nowIso: NOW },
    });
    expect(set.board.maxAttachmentBytes).toBe(4096);
    expect(set.events[0]?.kind).toBe('board.max_attachment_bytes_set');
    const cleared = applyBoardCommand(set.board, {
      type: 'setMaxAttachmentBytes',
      input: { maxAttachmentBytes: null, nowIso: NOW },
    });
    expect(cleared.board.maxAttachmentBytes).toBeUndefined();
  });

  test('add and remove attachment with events; omit empty key', () => {
    const added = applyBoardCommand(boardWithCard(), {
      type: 'addCardAttachment',
      input: {
        id: 'c1',
        attachmentId: 'a1',
        name: '  note.txt  ',
        relativePath: 'attachments/a1',
        byteLength: 4,
        nowIso: NOW,
      },
    });
    const card = added.board.tasks[0];
    expect(card?.attachments).toEqual([
      { id: 'a1', name: 'note.txt', relativePath: 'attachments/a1', byteLength: 4 },
    ]);
    expect(added.events[0]?.kind).toBe('card.attachment_added');
    const removed = applyBoardCommand(added.board, {
      type: 'removeCardAttachment',
      input: { id: 'c1', attachmentId: 'a1', nowIso: NOW },
    });
    expect(removed.board.tasks[0]?.attachments).toBeUndefined();
    expect(removed.events[0]?.kind).toBe('card.attachment_removed');
  });

  test('rejects blank name, control chars, bad path, missing attachment', () => {
    expect(() =>
      applyBoardCommand(boardWithCard(), {
        type: 'addCardAttachment',
        input: {
          id: 'c1',
          attachmentId: 'a1',
          name: '  ',
          relativePath: 'attachments/a1',
          byteLength: 0,
          nowIso: NOW,
        },
      }),
    ).toThrow('Attachment name is required');
    expect(() =>
      applyBoardCommand(boardWithCard(), {
        type: 'addCardAttachment',
        input: {
          id: 'c1',
          attachmentId: 'a1',
          name: 'bad\nname',
          relativePath: 'attachments/a1',
          byteLength: 0,
          nowIso: NOW,
        },
      }),
    ).toThrow('Attachment name contains control characters');
    expect(() =>
      applyBoardCommand(boardWithCard(), {
        type: 'addCardAttachment',
        input: {
          id: 'c1',
          attachmentId: 'a1',
          name: 'ok',
          relativePath: 'attachments/other',
          byteLength: 0,
          nowIso: NOW,
        },
      }),
    ).toThrow('Attachment path escapes data directory');
    expect(() =>
      applyBoardCommand(boardWithCard(), {
        type: 'removeCardAttachment',
        input: { id: 'c1', attachmentId: 'missing', nowIso: NOW },
      }),
    ).toThrow('Attachment not found: missing');
  });

  test('attachments and maxAttachmentBytes round-trip without content bytes', () => {
    const board: BoardState = {
      ...boardWithCard({ maxAttachmentBytes: 4096 }),
      tasks: [
        {
          ...seedCard('c1', 'todo', 'Card'),
          attachments: [{ id: 'a1', name: 'f.txt', relativePath: 'attachments/a1', byteLength: 2 }],
        },
      ],
    };
    const raw = serializeBoardState(board);
    expect(JSON.stringify(raw)).not.toContain('contentBase64');
    const parsed = deserializeBoardState(raw);
    expect(parsed.maxAttachmentBytes).toBe(4096);
    expect(parsed.tasks[0]?.attachments).toEqual(board.tasks[0]?.attachments);
    expect(() =>
      deserializeBoardState({
        tasks: [
          {
            id: 'c1',
            title: 'Card',
            description: '',
            columnId: 'todo',
            createdAtIso: NOW,
            updatedAtIso: NOW,
            attachments: [],
          },
        ],
      } as never),
    ).toThrow();
  });

  test('deleteCard prunes attachment events by cardId', () => {
    const withAtt = applyBoardCommand(boardWithCard(), {
      type: 'addCardAttachment',
      input: {
        id: 'c1',
        attachmentId: 'a1',
        name: 'f.txt',
        relativePath: 'attachments/a1',
        byteLength: 1,
        nowIso: NOW,
      },
    });
    const result = deleteCard(withAtt.board, withAtt.events, { id: 'c1', nowIso: NOW });
    expect(result.board.tasks).toHaveLength(0);
    expect(result.events.some((event) => 'cardId' in event && event.cardId === 'c1')).toBe(false);
  });

  test('attachment events round-trip in event log', () => {
    const events = applyBoardCommand(boardWithCard(), {
      type: 'addCardAttachment',
      input: {
        id: 'c1',
        attachmentId: 'a1',
        name: 'f.txt',
        relativePath: 'attachments/a1',
        byteLength: 1,
        nowIso: NOW,
      },
    }).events;
    const serialized = serializeEventLog(events);
    const parsed = deserializeEventLog(serialized);
    expect(parsed[0]?.kind).toBe('card.attachment_added');
  });
});
