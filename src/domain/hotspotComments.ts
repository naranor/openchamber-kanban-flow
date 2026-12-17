import type { BoardState, TaskCard } from './board.ts';

/** Exact prefix for hotspot comments (case-sensitive). */
export const HOTSPOT_COMMENT_PREFIX = 'hotspot:' as const;

/** Idempotency key prefix for hotspot file cards; path is appended verbatim. */
export const HOTSPOT_FILE_IDEMPOTENCY_PREFIX = 'hotspot-file:' as const;

export function hotspotPathFromCommentText(text: string): string | undefined {
  if (!text.startsWith(HOTSPOT_COMMENT_PREFIX)) {
    return undefined;
  }
  const path = text.slice(HOTSPOT_COMMENT_PREFIX.length);
  return path.trim() === '' ? undefined : path;
}

export function hotspotFileIdempotencyKey(path: string): string {
  return `${HOTSPOT_FILE_IDEMPOTENCY_PREFIX}${path}`;
}

export function hotspotPathsOnBoard(board: BoardState): Map<string, number> {
  const counts = new Map<string, number>();
  for (const task of board.tasks) {
    for (const comment of task.comments ?? []) {
      const path = hotspotPathFromCommentText(comment.text);
      if (path === undefined) {
        continue;
      }
      counts.set(path, (counts.get(path) ?? 0) + 1);
    }
  }
  return counts;
}

export function hotspotPathsEligibleForAction(board: BoardState): ReadonlySet<string> {
  const eligible = new Set<string>();
  for (const [path, count] of hotspotPathsOnBoard(board)) {
    if (count >= 2) {
      eligible.add(path);
    }
  }
  return eligible;
}

export function hotspotPathsForCardActions(board: BoardState, card: TaskCard): readonly string[] {
  const eligible = hotspotPathsEligibleForAction(board);
  if (eligible.size === 0) {
    return [];
  }
  const seen = new Set<string>();
  const paths: string[] = [];
  for (const comment of card.comments ?? []) {
    const path = hotspotPathFromCommentText(comment.text);
    if (path === undefined || !eligible.has(path) || seen.has(path)) {
      continue;
    }
    seen.add(path);
    paths.push(path);
  }
  return paths;
}

export function findHotspotFileCardId(board: BoardState, path: string): string | undefined {
  for (const task of board.tasks) {
    if (task.title === path && task.description === path) {
      return task.id;
    }
  }
  return undefined;
}
