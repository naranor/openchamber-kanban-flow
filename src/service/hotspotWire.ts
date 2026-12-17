import {
  type BoardCommand,
  type BoardState,
  findHotspotFileCardId,
  hotspotFileIdempotencyKey,
} from '../domain/index.ts';

export function expandEnsureHotspotFileCard(
  board: BoardState,
  path: string,
  nowIso: string,
  newId: () => string,
): BoardCommand[] {
  const existingId = findHotspotFileCardId(board, path);
  if (existingId !== undefined) {
    return [];
  }
  const id = newId();
  return [
    {
      type: 'createCard',
      input: {
        id,
        columnId: 'triage',
        title: path,
        nowIso,
        idempotencyKey: hotspotFileIdempotencyKey(path),
      },
    },
    {
      type: 'updateCard',
      input: {
        id,
        title: path,
        description: path,
        priorityText: '',
        nowIso,
      },
    },
  ];
}
