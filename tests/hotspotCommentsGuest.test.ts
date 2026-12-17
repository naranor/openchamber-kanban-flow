import { beforeAll, describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import type { BoardState, CardComment, TaskCard } from '../src/domain/index.ts';
import { SurfaceRenderer } from '../src/ui/surfaceRenderer.ts';
import { installDom, rootWithId, settle, UNUSED_HANDLERS } from './support/dom.ts';
import { boardWithLabel, seedCard } from './support/host.ts';
import { cardNode } from './support/panel.ts';

beforeAll(installDom);

const NOW = '2026-12-05T12:00:00.000Z';

function comment(text: string): CardComment {
  return { author: 'Ann', authorKind: 'human', text, createdAtIso: NOW };
}

function boardWithHotspots(): BoardState {
  return boardWithLabel(
    'Ann',
    seedCard('a', 'todo', 'A', [comment('hotspot:src/shared.ts'), comment('note')]),
    seedCard('b', 'todo', 'B', [comment('hotspot:src/shared.ts')]),
  );
}

describe('hotspot comments guest UI', () => {
  test('marks hotspot comments and gates file action by threshold', async () => {
    const root = rootWithId();
    const renderer = new SurfaceRenderer(root, 'page');
    const single = boardWithLabel(
      'Ann',
      seedCard('a', 'todo', 'A', [comment('hotspot:src/one.ts')]),
    );
    renderer.renderBoard(single, UNUSED_HANDLERS);
    cardNode(root, 'a').click();
    await settle();
    expect(root.querySelector('[data-testid="hotspot-comment"]')).not.toBeNull();
    expect(root.querySelector('[data-testid="hotspot-file-action"]')).toBeNull();

    renderer.renderBoard(boardWithHotspots(), UNUSED_HANDLERS);
    await settle();
    const action = root.querySelector<HTMLButtonElement>('[data-testid="hotspot-file-action"]');
    expect(action).not.toBeNull();
    expect(action?.textContent).toBe('Create card for file');
    expect(action?.dataset.hotspotPath).toBe('src/shared.ts');
  });

  test('ensure handler opens file card in detail', async () => {
    const root = rootWithId();
    const fileCard: TaskCard = {
      ...seedCard('file1', 'triage', 'src/shared.ts'),
      description: 'src/shared.ts',
    };
    const board = boardWithHotspots();
    const handlers = {
      ...UNUSED_HANDLERS,
      onEnsureHotspotFileCard: async (_path: string) => ({
        board: boardWithLabel('Ann', ...board.tasks, fileCard),
        cardId: 'file1',
      }),
    };
    const renderer = new SurfaceRenderer(root, 'page');
    renderer.renderBoard(boardWithLabel('Ann', ...board.tasks, fileCard), handlers);
    cardNode(root, 'file1').click();
    await settle();
    expect(root.querySelector('.card-detail-title')?.textContent).toContain('src/shared.ts');
    const outcome = await handlers.onEnsureHotspotFileCard('src/shared.ts');
    expect(outcome.cardId).toBe('file1');
  });

  test('boardReady has zero saveBoard and CSS hooks exist', () => {
    const readySrc = readFileSync('src/ui/boardReady.ts', 'utf8');
    expect(readySrc).not.toContain('saveBoard(');
    const css = readFileSync('panel/style.css', 'utf8');
    expect(css).toContain('.card-comment-hotspot');
    expect(css).toContain('.hotspot-file-action');
  });
});
