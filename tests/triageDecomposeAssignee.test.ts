import { describe, expect, test } from 'bun:test';
import { applyBoardCommandChain, createEmptyBoard, eventsForCard } from '../src/domain/index.ts';
import { expandDecomposeTriageCard } from '../src/service/triageWire.ts';
import { seedCard } from './support/host.ts';

const NOW = '2026-12-15T00:00:00.000Z';

function triageParent(assigneeProjectId?: string) {
  const { triageSpecified: _omitSpecified, ...seed } = seedCard(
    't1',
    'triage',
    'Parent',
    undefined,
    assigneeProjectId,
  );
  return {
    ...createEmptyBoard(),
    tasks: [{ ...seed, description: 'Body' }],
  };
}

function expandAndApply(
  board: ReturnType<typeof triageParent>,
  children: ReadonlyArray<{
    title: string;
    description?: string;
    assigneeProjectId?: string;
  }>,
) {
  let n = 0;
  const commands = expandDecomposeTriageCard(
    board,
    't1',
    undefined,
    children,
    children.map((_, childIndex) => ({ childIndex, parentCardId: 't1' })),
    NOW,
    () => {
      n += 1;
      return `c${String(n)}`;
    },
  );
  return { commands, result: applyBoardCommandChain(board, commands, 0) };
}

describe('decompose inherit parent assignee', () => {
  test('child without assignee inherits parent project', () => {
    const { commands, result } = expandAndApply(triageParent('p-parent'), [{ title: 'Child A' }]);
    expect(
      commands.some(
        (command) =>
          command.type === 'setCardAssignee' &&
          command.input.id === 'c1' &&
          command.input.projectId === 'p-parent',
      ),
    ).toBe(true);
    expect(result.board.tasks.find((task) => task.id === 'c1')?.assigneeProjectId).toBe('p-parent');
    const kinds = eventsForCard(result.events, 'c1').map((event) => event.kind);
    const assignedAt = kinds.indexOf('card.assigned');
    const linkedAt = kinds.indexOf('card.linked');
    expect(assignedAt).toBeGreaterThanOrEqual(0);
    expect(linkedAt).toBeGreaterThan(assignedAt);
  });

  test('explicit child assignee overrides parent', () => {
    const { result } = expandAndApply(triageParent('p-parent'), [
      { title: 'Child A', assigneeProjectId: 'p-child' },
    ]);
    expect(result.board.tasks.find((task) => task.id === 'c1')?.assigneeProjectId).toBe('p-child');
  });

  test('parent without assignee omits setCardAssignee', () => {
    const { commands, result } = expandAndApply(triageParent(), [{ title: 'Child A' }]);
    expect(commands.some((command) => command.type === 'setCardAssignee')).toBe(false);
    expect(result.board.tasks.find((task) => task.id === 'c1')?.assigneeProjectId).toBeUndefined();
  });
});
