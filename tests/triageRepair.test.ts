import { describe, expect, test } from 'bun:test';
import { childCardsOf } from '../src/domain/index.ts';
import { ORIGIN_SESSIONS_DIFFER } from '../src/domain/originSession.ts';
import { applyGraphRepair } from '../src/domain/triageRepair.ts';
import { seedCard } from './support/host.ts';
import {
  RECOVERY_PRODUCER_IDS,
  markedReturningReport,
  reversedReport,
} from './support/recovery.ts';

const NOW = '2026-12-23T08:00:00.000Z';

describe('atomic graph repair', () => {
  test('reverses producer links without creating cards', () => {
    const before = reversedReport();
    const repaired = applyGraphRepair(before, {
      remove: RECOVERY_PRODUCER_IDS.map((parentId) => ({ childId: 'report', parentId })),
      add: RECOVERY_PRODUCER_IDS.map((childId) => ({ childId, parentId: 'report' })),
      nowIso: NOW,
    });
    expect(
      childCardsOf(repaired, 'report')
        .map((card) => card.id)
        .sort(),
    ).toEqual([...RECOVERY_PRODUCER_IDS].sort());
    expect(repaired.tasks.map((card) => card.id).sort()).toEqual(
      before.tasks.map((card) => card.id).sort(),
    );
    expect(repaired.tasks.find((card) => card.id === 'report')?.columnId).toBe('triage');
    for (const id of RECOVERY_PRODUCER_IDS) {
      expect(repaired.tasks.find((card) => card.id === id)?.columnId).toBe('ready');
    }
  });

  test('rejects self-links, missing endpoints and duplicate edits', () => {
    const before = reversedReport();
    expect(() =>
      applyGraphRepair(before, {
        remove: [],
        add: [{ childId: 'p1', parentId: 'p1' }],
        nowIso: NOW,
      }),
    ).toThrow('Card cannot depend on itself: p1');
    expect(() =>
      applyGraphRepair(before, {
        remove: [],
        add: [{ childId: 'missing', parentId: 'report' }],
        nowIso: NOW,
      }),
    ).toThrow('Card not found: missing');
    expect(() =>
      applyGraphRepair(before, {
        remove: [
          { childId: 'report', parentId: 'p1' },
          { childId: 'report', parentId: 'p1' },
        ],
        add: [],
        nowIso: NOW,
      }),
    ).toThrow('Parent link not found: p1');
  });

  test('rejects a repair that would move an active card', () => {
    const before = reversedReport();
    const running = {
      ...before,
      tasks: before.tasks.map((task) =>
        task.id === 'p1' ? { ...task, columnId: 'running' as const } : task,
      ),
    };
    expect(() =>
      applyGraphRepair(running, {
        remove: [{ childId: 'report', parentId: 'p1' }],
        add: [{ childId: 'p1', parentId: 'report' }],
        nowIso: NOW,
      }),
    ).toThrow('Cannot repair links of active card: p1');
  });

  test('rejects a cycle and leaves the board unchanged', () => {
    const before = reversedReport();
    const snapshot = structuredClone(before);
    expect(() =>
      applyGraphRepair(before, {
        remove: [],
        add: [{ childId: 'p1', parentId: 'report' }],
        nowIso: NOW,
      }),
    ).toThrow(/Dependency cycle detected/);
    expect(before).toEqual(snapshot);
  });

  test('keeps unrelated edges and card history while reversing producers', () => {
    const before = markedReturningReport();
    const withHistory = {
      ...before,
      tasks: [
        ...before.tasks.map((task) =>
          task.id === 'report'
            ? {
                ...task,
                comments: [
                  {
                    author: 'operator',
                    text: 'ack',
                    createdAtIso: NOW,
                    authorKind: 'human' as const,
                  },
                ],
                runAttempts: [
                  {
                    startedAtIso: NOW,
                    endedAtIso: NOW,
                    outcome: 'blocked' as const,
                    summary: 'five inputs missing',
                  },
                ],
              }
            : task,
        ),
        seedCard('side', 'todo', 'side', undefined, 'project', ['p1']),
      ],
    };
    const repaired = applyGraphRepair(withHistory, {
      remove: RECOVERY_PRODUCER_IDS.map((parentId) => ({ childId: 'report', parentId })),
      add: RECOVERY_PRODUCER_IDS.map((childId) => ({ childId, parentId: 'report' })),
      nowIso: NOW,
    });
    const report = repaired.tasks.find((card) => card.id === 'report');
    expect(report?.blockReason).toBe('five inputs missing');
    expect(report?.triageDecomposedChildIds).toEqual([...RECOVERY_PRODUCER_IDS]);
    expect(report?.comments?.[0]?.text).toBe('ack');
    expect(report?.runAttempts?.[0]?.summary).toBe('five inputs missing');
    expect(repaired.tasks.find((card) => card.id === 'side')?.parentIds).toEqual(['p1']);
    expect(repaired.tasks.find((card) => card.id === 'side')?.columnId).toBe('todo');
  });

  test('rejects a conflicting remove and add of the same edge', () => {
    const before = reversedReport();
    expect(() =>
      applyGraphRepair(before, {
        remove: [{ childId: 'report', parentId: 'p1' }],
        add: [{ childId: 'report', parentId: 'p1' }],
        nowIso: NOW,
      }),
    ).toThrow('Conflicting parent link edit: p1');
  });

  test('rejects linking cards with incompatible origins', () => {
    const before = reversedReport();
    const mixed = {
      ...before,
      tasks: before.tasks.map((task) =>
        task.id === 'report'
          ? { ...task, originSessionId: 'origin-a' }
          : task.id === 'p1'
            ? { ...task, originSessionId: 'origin-b' }
            : task,
      ),
    };
    expect(() =>
      applyGraphRepair(mixed, {
        remove: [{ childId: 'report', parentId: 'p1' }],
        add: [{ childId: 'p1', parentId: 'report' }],
        nowIso: NOW,
      }),
    ).toThrow(ORIGIN_SESSIONS_DIFFER);
  });

  test('stages one new producer with existing edge reversal against the final graph', () => {
    const before = markedReturningReport();
    let nextId = 0;
    const repaired = applyGraphRepair(before, {
      remove: RECOVERY_PRODUCER_IDS.map((parentId) => ({ childId: 'report', parentId })),
      add: RECOVERY_PRODUCER_IDS.map((childId) => ({ childId, parentId: 'report' })),
      children: [
        {
          title: 'Missing appendix',
          description: 'Produces the appendix the report still lacks',
        },
      ],
      childLinks: [{ childIndex: 0, parentCardId: 'report' }],
      newId: () => {
        nextId += 1;
        return `new-${nextId}`;
      },
      nowIso: NOW,
    });
    const created = repaired.tasks.find((card) => card.id === 'new-1');
    expect(created?.title).toBe('Missing appendix');
    expect(created?.parentIds).toEqual(['report']);
    expect(created?.columnId).toBe('ready');
    expect(
      childCardsOf(repaired, 'report')
        .map((card) => card.id)
        .sort(),
    ).toEqual([...RECOVERY_PRODUCER_IDS, 'new-1'].sort());
    expect(repaired.tasks.find((card) => card.id === 'report')?.columnId).toBe('triage');
    expect(repaired.tasks.find((card) => card.id === 'p1')?.columnId).toBe('ready');
    expect(
      repaired.tasks.filter((card) => card.id.startsWith('new-')).map((card) => card.id),
    ).toEqual(['new-1']);
  });

  test('resolves new-child indexes and keeps a nested producer ready while its consumer waits', () => {
    const before = reversedReport();
    let nextId = 0;
    const repaired = applyGraphRepair(before, {
      remove: [],
      add: [],
      children: [{ title: 'Appendix data' }, { title: 'Appendix draft' }],
      childLinks: [
        { childIndex: 0, parentChildIndex: 1 },
        { childIndex: 1, parentCardId: 'report' },
      ],
      newId: () => {
        nextId += 1;
        return `n${nextId}`;
      },
      nowIso: NOW,
    });
    expect(repaired.tasks.find((card) => card.id === 'n1')?.parentIds).toEqual(['n2']);
    expect(repaired.tasks.find((card) => card.id === 'n2')?.parentIds).toEqual(['report']);
    expect(repaired.tasks.find((card) => card.id === 'n1')?.columnId).toBe('ready');
    expect(repaired.tasks.find((card) => card.id === 'n2')?.columnId).toBe('todo');
    expect(repaired.tasks.find((card) => card.id === 'report')?.columnId).toBe('triage');
  });

  test('rejects a new child without a resolved consumer', () => {
    const before = reversedReport();
    const snapshot = structuredClone(before);
    expect(() =>
      applyGraphRepair(before, {
        remove: [],
        add: [],
        children: [{ title: 'Orphan' }],
        childLinks: [],
        newId: () => 'orphan',
        nowIso: NOW,
      }),
    ).toThrow('Each repair child must have a parent link');
    expect(before).toEqual(snapshot);
  });
});
