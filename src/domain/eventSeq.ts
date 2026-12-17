import type { BoardEvent, BoardEventDraft } from './events.ts';

export type { BoardEventDraft };

export function stampEventSeqs(
  priorLength: number,
  drafts: readonly BoardEventDraft[],
): BoardEvent[] {
  return drafts.map((draft, index) => ({
    ...draft,
    seq: priorLength + index + 1,
  }));
}

export function isContiguousEventSeq(events: readonly BoardEvent[]): boolean {
  for (let index = 0; index < events.length; index += 1) {
    const event = events[index];
    if (event === undefined) {
      return false;
    }
    const { seq } = event;
    if (typeof seq !== 'number' || !Number.isInteger(seq) || seq !== index + 1) {
      return false;
    }
  }
  return true;
}

export function renumberEventSeqs(events: readonly BoardEventDraft[]): BoardEvent[] {
  return stampEventSeqs(0, events);
}

export function asEventDrafts(events: readonly BoardEvent[]): BoardEventDraft[] {
  return events.map((event) => {
    const { seq: _seq, ...draft } = event;
    return draft as BoardEventDraft;
  });
}
