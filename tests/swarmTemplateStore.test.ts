import { describe, expect, test } from 'bun:test';
import { deserializeEventLog, serializeEventLog } from '../src/store/index.ts';

const NOW = '2026-12-05T12:00:00.000Z';

describe('swarm template store', () => {
  test('round-trips card.swarm_template_applied', () => {
    const encoded = serializeEventLog([
      {
        kind: 'card.swarm_template_applied',
        cardId: 'root',
        workerIds: ['w1'],
        verifierId: 'v',
        assemblerId: 'a',
        timestamp: NOW,
      },
    ]);
    const parsed = deserializeEventLog(encoded);
    expect(parsed).toEqual([
      {
        kind: 'card.swarm_template_applied',
        cardId: 'root',
        workerIds: ['w1'],
        verifierId: 'v',
        assemblerId: 'a',
        timestamp: NOW,
        seq: 1,
      },
    ]);
  });

  test('skips a swarm event with empty workerIds', () => {
    expect(
      deserializeEventLog({
        events: [
          {
            kind: 'card.swarm_template_applied',
            cardId: 'root',
            workerIds: [],
            verifierId: 'v',
            assemblerId: 'a',
            timestamp: NOW,
            seq: 1,
          },
        ],
      }),
    ).toEqual([]);
  });

  test('skips a swarm event missing verifierId', () => {
    expect(
      deserializeEventLog({
        events: [
          {
            kind: 'card.swarm_template_applied',
            cardId: 'root',
            workerIds: ['w1'],
            assemblerId: 'a',
            timestamp: NOW,
            seq: 1,
          },
        ],
      }),
    ).toEqual([]);
  });
});
