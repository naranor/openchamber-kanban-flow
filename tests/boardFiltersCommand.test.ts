import { describe, expect, test } from 'bun:test';
import { type BoardState, setBoardFilters } from '../src/domain/index.ts';
import { BOARD_STORAGE_KEY, serializeBoardState } from '../src/store/index.ts';
import { createBoardReady } from '../src/ui/boardReady.ts';
import { applyBodies, boardWithFilters, fakeHost, rendererSpy, seedCard } from './support/host.ts';

async function mount(board: BoardState) {
  const fake = fakeHost(new Map([[BOARD_STORAGE_KEY, serializeBoardState(board)]]));
  const spy = rendererSpy();
  await createBoardReady(spy.renderer, { surface: 'panel' })(fake.host);
  return { fake, spy };
}

describe('board filter command', () => {
  test('patches filters through service apply with zero guest storage writes', async () => {
    const initial = boardWithFilters({ search: 'bug' }, seedCard('a', 'todo'));
    const { fake, spy } = await mount(initial);
    const next = await spy.handlers().onSetBoardFilters({ assigneeProjectId: 'p1' });
    expect(next.filters).toEqual({ search: 'bug', assigneeProjectId: 'p1' });
    expect(fake.setCalls).toBe(0);
    expect(applyBodies(fake).at(-1)).toEqual({
      boardSlug: 'default',
      command: { type: 'setBoardFilters', input: { assigneeProjectId: 'p1' } },
    });
    const again = await spy.handlers().onSetBoardFilters({ assigneeProjectId: 'p1' });
    expect(again).toEqual(setBoardFilters(next, { assigneeProjectId: 'p1' }));
  });

  test('shares queue with card commands and keeps zero saveBoard sites', async () => {
    const { fake, spy } = await mount(boardWithFilters({}, seedCard('a', 'todo')));
    const createRun = spy.handlers().onCreateCard('todo', 'New');
    const filterRun = spy.handlers().onSetBoardFilters({ showArchived: true });
    await createRun;
    const filtered = await filterRun;
    expect(filtered.filters).toEqual({ showArchived: true });
    expect(fake.setCalls).toBe(0);
    const readySource = await Bun.file('src/ui/boardReady.ts').text();
    expect(readySource.match(/saveBoard\(/g) ?? []).toHaveLength(0);
  });
});
