import type { TaskCard } from '../../src/domain/index.ts';
import { boardOf, seedCard } from './host.ts';

export const RECOVERY_PRODUCER_IDS = ['p1', 'p2', 'p3', 'p4', 'p5'] as const;

export function reversedReport() {
  return boardOf(
    seedCard('report', 'triage', 'Assemble report', undefined, 'project', [
      ...RECOVERY_PRODUCER_IDS,
    ]),
    ...RECOVERY_PRODUCER_IDS.map((id) => seedCard(id, 'todo', id, undefined, 'project')),
  );
}

export function markedReturningReport() {
  const state = reversedReport();
  const report = state.tasks.find((task) => task.id === 'report');
  if (report === undefined) {
    throw new Error('missing report');
  }
  const marked: TaskCard = {
    ...report,
    triageDecomposedChildIds: [...RECOVERY_PRODUCER_IDS],
    blockReason: 'five inputs missing',
    blockRetryCount: 1,
  };
  return {
    ...state,
    tasks: state.tasks.map((task) => (task.id === 'report' ? marked : task)),
  };
}
