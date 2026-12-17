import type { BoardEvent } from './events.ts';

export function maxEventSeq(events: readonly BoardEvent[]): number {
  let max = 0;
  for (const event of events) {
    if (event.seq > max) {
      max = event.seq;
    }
  }
  return max;
}

export function countUnreadTerminalMoves(events: readonly BoardEvent[], cursor: number): number {
  let count = 0;
  for (const event of events) {
    if (
      event.kind === 'card.moved' &&
      (event.toColumnId === 'done' || event.toColumnId === 'blocked') &&
      event.seq > cursor
    ) {
      count += 1;
    }
  }
  return count;
}
