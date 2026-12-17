import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import {
  applyBoardCommand,
  createEmptyBoard,
  eventsForCard,
  type BoardCommand,
  type BoardState,
  type TaskCard,
} from '../src/domain/index.ts';

const NOW = '2026-12-05T12:00:00.000Z';

function task(id: string, columnId: TaskCard['columnId']): TaskCard {
  return {
    id,
    title: id,
    description: '',
    columnId,
    createdAtIso: NOW,
    updatedAtIso: NOW,
  };
}

function board(...tasks: TaskCard[]): BoardState {
  return { ...createEmptyBoard(), tasks };
}

describe('swarm template domain', () => {
  test('recordSwarmTemplateApplied appends event on root; eventsForCard includes it', () => {
    const root = task('root', 'done');
    const result = applyBoardCommand(board(root), {
      type: 'recordSwarmTemplateApplied',
      input: {
        rootId: 'root',
        workerIds: ['w1', 'w2'],
        verifierId: 'v',
        assemblerId: 'a',
        nowIso: NOW,
      },
    });
    expect(result.board.tasks).toEqual([root]);
    expect(result.events).toEqual([
      {
        kind: 'card.swarm_template_applied',
        cardId: 'root',
        workerIds: ['w1', 'w2'],
        verifierId: 'v',
        assemblerId: 'a',
        timestamp: NOW,
        seq: 1,
      },
    ]);
    expect(eventsForCard(result.events, 'root').map((event) => event.kind)).toEqual([
      'card.swarm_template_applied',
    ]);
  });

  test('empty workerIds throws', () => {
    expect(() =>
      applyBoardCommand(board(task('root', 'done')), {
        type: 'recordSwarmTemplateApplied',
        input: {
          rootId: 'root',
          workerIds: [],
          verifierId: 'v',
          assemblerId: 'a',
          nowIso: NOW,
        },
      }),
    ).toThrow('Swarm worker ids are required');
  });

  test('domain purity: no DOM Date crypto sdk in events deleteCard', () => {
    const eventsSrc = readFileSync('src/domain/events.ts', 'utf8');
    const deleteSrc = readFileSync('src/domain/deleteCard.ts', 'utf8');
    for (const src of [eventsSrc, deleteSrc]) {
      expect(src).not.toMatch(/\bdocument\b|\bwindow\b|\bDate\b|\bcrypto\b|@openchamber\/sdk/);
    }
  });

  test('BoardCommand includes recordSwarmTemplateApplied', () => {
    const typed: BoardCommand['type'] = 'recordSwarmTemplateApplied';
    expect(typed).toBe('recordSwarmTemplateApplied');
  });
});
