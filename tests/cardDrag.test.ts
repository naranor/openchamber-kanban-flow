import { beforeAll, describe, expect, test } from 'bun:test';
import type { BoardState, ColumnId, TaskCard } from '../src/domain/index.ts';
import { type BoardHandlers, SurfaceRenderer } from '../src/ui/surfaceRenderer.ts';
import { installDom, NO_RETRY, rootWithId, settle, UNUSED_HANDLERS } from './support/dom.ts';
import { boardOf, type Deferred, deferred, seedCard } from './support/host.ts';
import {
  cardNode,
  columnNode,
  type DragStub,
  dragEvent,
  dragStub,
  listenerErrors,
  panel,
  panelButton,
  panelButtons,
  panelCount,
  panelField,
  setField,
} from './support/panel.ts';

beforeAll(installDom);

const DRAG_TYPE = 'application/x-kanban-card';

interface Harness {
  readonly root: HTMLElement;
  readonly renderer: SurfaceRenderer;
  readonly handlers: BoardHandlers;
  readonly moves: Array<{ cardId: string; columnId: ColumnId }>;
  readonly gates: Array<Deferred<BoardState>>;
}

// A real renderer whose move handler records the call and waits for the test to settle it.
function setup(...tasks: TaskCard[]): Harness {
  const root = rootWithId();
  const renderer = new SurfaceRenderer(root, 'page');
  const moves: Harness['moves'] = [];
  const gates: Harness['gates'] = [];
  const handlers: BoardHandlers = {
    ...UNUSED_HANDLERS,
    onMoveCard: (cardId, columnId) => {
      moves.push({ cardId, columnId });
      const gate = deferred<BoardState>();
      gates.push(gate);
      return gate.promise;
    },
  };
  renderer.renderBoard(boardOf(...tasks), handlers);
  return { root, renderer, handlers, moves, gates };
}

function fire(target: HTMLElement, type: string, transfer: DragStub | null): Event {
  const event = dragEvent(type, transfer);
  target.dispatchEvent(event);
  return event;
}

function startDrag(root: HTMLElement, cardId: string): DragStub {
  const stub = dragStub();
  fire(cardNode(root, cardId), 'dragstart', stub);
  return stub;
}

function headerOf(root: HTMLElement, columnId: ColumnId): HTMLElement {
  const node = columnNode(root, columnId).querySelector<HTMLElement>('div.board-column-header');
  if (!node) {
    throw new Error(`header missing: ${columnId}`);
  }
  return node;
}

function dropCard(root: HTMLElement, cardId: string, columnId: ColumnId): Event {
  return fire(columnNode(root, columnId), 'drop', startDrag(root, cardId));
}

function gateAt(harness: Harness, index: number): Deferred<BoardState> {
  const found = harness.gates[index];
  if (found === undefined) {
    throw new Error(`move ${String(index)} was not requested`);
  }
  return found;
}

function twoCards(): TaskCard[] {
  return [seedCard('a', 'todo'), seedCard('b', 'todo')];
}

describe('draggable cards', () => {
  test('every card node is draggable', () => {
    const h = setup(seedCard('a', 'todo'), seedCard('b', 'done'));

    const nodes = [...h.root.querySelectorAll('div.board-card')];

    expect(nodes).toHaveLength(2);
    expect(nodes.every((node) => node.getAttribute('draggable') === 'true')).toBe(true);
  });

  test('the renderer source names the drag constants and keeps the column ids out', async () => {
    const source = await Bun.file('src/ui/surfaceRenderer.ts').text();

    expect(source).toContain("const DRAG_DATA_TYPE = 'application/x-kanban-card'");
    expect(source).toContain("const DRAG_EFFECT = 'move'");
    expect(source.split('application/x-kanban-card')).toHaveLength(2);
    expect(source.split("'move'")).toHaveLength(2);
    expect(source).not.toMatch(/blocked|done|archived/);
    expect(source).toMatch(
      /import \{[^}]*moveNeedsConfirmation[^}]*\} from '\.\.\/domain\/index\.ts'/,
    );
  });
});

describe('drag start', () => {
  test('stores the card id under the private type and allows a move', () => {
    const h = setup(...twoCards());

    const stub = startDrag(h.root, 'a');

    expect(stub.getData(DRAG_TYPE)).toBe('a');
    expect(stub.effectAllowed).toBe('move');
  });

  test('a null data transfer throws nothing and no drop moves the card', () => {
    const errors = listenerErrors();
    const h = setup(...twoCards());

    fire(cardNode(h.root, 'a'), 'dragstart', null);
    const event = fire(columnNode(h.root, 'ready'), 'drop', dragStub());

    expect(errors).toEqual([]);
    expect(h.moves).toEqual([]);
    expect(event.defaultPrevented).toBe(false);
  });
});

describe('drag over', () => {
  test('a valid column is prevented, also from a child node', () => {
    const h = setup(...twoCards());
    const stub = startDrag(h.root, 'a');

    const onSection = fire(columnNode(h.root, 'ready'), 'dragover', stub);
    expect(onSection.defaultPrevented).toBe(true);
    expect(stub.dropEffect).toBe('move');

    stub.dropEffect = '';
    const onChild = fire(headerOf(h.root, 'ready'), 'dragover', stub);
    expect(onChild.defaultPrevented).toBe(true);
    expect(stub.dropEffect).toBe('move');
  });

  test('an unanswered prompt of another card does not refuse it', () => {
    const h = setup(...twoCards());
    dropCard(h.root, 'b', 'done');
    const stub = startDrag(h.root, 'a');

    const event = fire(columnNode(h.root, 'ready'), 'dragover', stub);

    expect(event.defaultPrevented).toBe(true);
    expect(h.moves).toEqual([]);
  });

  const refusals: Array<{
    name: string;
    column: ColumnId;
    arrange: (h: Harness) => DragStub | null;
  }> = [
    { name: 'the own column', column: 'todo', arrange: (h) => startDrag(h.root, 'a') },
    {
      name: 'types that miss the private type',
      column: 'ready',
      arrange: (h) => {
        startDrag(h.root, 'a');
        return dragStub();
      },
    },
    {
      name: 'a null data transfer',
      column: 'ready',
      arrange: (h) => {
        startDrag(h.root, 'a');
        return null;
      },
    },
    { name: 'no drag started', column: 'ready', arrange: () => dragStub([[DRAG_TYPE, 'a']]) },
    {
      name: 'a busy move',
      column: 'ready',
      arrange: (h) => {
        dropCard(h.root, 'b', 'ready');
        return startDrag(h.root, 'a');
      },
    },
    {
      name: 'a card removed by a load',
      column: 'ready',
      arrange: (h) => {
        startDrag(h.root, 'a');
        h.renderer.renderBoard(boardOf(seedCard('b', 'todo')), h.handlers);
        return dragStub([[DRAG_TYPE, 'a']]);
      },
    },
  ];

  for (const refusal of refusals) {
    test(`is refused for ${refusal.name}`, () => {
      const errors = listenerErrors();
      const h = setup(...twoCards());
      const transfer = refusal.arrange(h);

      const event = fire(columnNode(h.root, refusal.column), 'dragover', transfer);

      expect(errors).toEqual([]);
      expect(event.defaultPrevented).toBe(false);
    });
  }
});

describe('drop', () => {
  test('moves the card from a child of the column section', () => {
    const h = setup(...twoCards());
    const stub = startDrag(h.root, 'a');

    const event = fire(headerOf(h.root, 'ready'), 'drop', stub);

    expect(h.moves).toEqual([{ cardId: 'a', columnId: 'ready' }]);
    expect(event.defaultPrevented).toBe(true);
  });

  const refusals: Array<{
    name: string;
    column: ColumnId;
    arrange: (h: Harness) => DragStub | null;
  }> = [
    {
      name: 'a foreign id',
      column: 'ready',
      arrange: (h) => {
        startDrag(h.root, 'a');
        return dragStub([[DRAG_TYPE, 'x']]);
      },
    },
    {
      name: 'a null data transfer',
      column: 'ready',
      arrange: (h) => {
        startDrag(h.root, 'a');
        return null;
      },
    },
    { name: 'no drag started', column: 'ready', arrange: () => dragStub([[DRAG_TYPE, 'a']]) },
    { name: 'the own column', column: 'todo', arrange: (h) => startDrag(h.root, 'a') },
    {
      name: 'a busy move',
      column: 'ready',
      arrange: (h) => {
        dropCard(h.root, 'b', 'ready');
        return startDrag(h.root, 'a');
      },
    },
    {
      name: 'a card removed by a load',
      column: 'ready',
      arrange: (h) => {
        const stub = startDrag(h.root, 'a');
        h.renderer.renderBoard(boardOf(seedCard('b', 'todo')), h.handlers);
        return stub;
      },
    },
  ];

  for (const refusal of refusals) {
    test(`does nothing for ${refusal.name}`, () => {
      const errors = listenerErrors();
      const h = setup(...twoCards());
      const transfer = refusal.arrange(h);
      const movesBefore = h.moves.length;

      const event = fire(columnNode(h.root, refusal.column), 'drop', transfer);

      expect(errors).toEqual([]);
      expect(h.moves).toHaveLength(movesBefore);
      expect(event.defaultPrevented).toBe(false);
    });
  }
});

describe('drag end and repaints', () => {
  test('a drag end clears the drag and a late drag end of another card does not', () => {
    const h = setup(...twoCards());
    const stubA = startDrag(h.root, 'a');
    fire(cardNode(h.root, 'a'), 'dragend', null);
    const afterEnd = fire(columnNode(h.root, 'ready'), 'drop', stubA);
    expect(h.moves).toEqual([]);
    expect(afterEnd.defaultPrevented).toBe(false);

    const stubB = startDrag(h.root, 'b');
    fire(cardNode(h.root, 'a'), 'dragend', null);
    fire(columnNode(h.root, 'ready'), 'drop', stubB);
    expect(h.moves).toEqual([{ cardId: 'b', columnId: 'ready' }]);
  });

  test('a repaint keeps the drag', () => {
    const h = setup(...twoCards());
    const stub = startDrag(h.root, 'a');

    h.renderer.renderBoard(boardOf(...twoCards()), h.handlers);
    fire(columnNode(h.root, 'ready'), 'drop', stub);

    expect(h.moves).toEqual([{ cardId: 'a', columnId: 'ready' }]);
  });

  test('a load error drops the drag', () => {
    const h = setup(...twoCards());
    const stub = startDrag(h.root, 'a');

    h.renderer.renderError('load boom', NO_RETRY);
    h.renderer.renderBoard(boardOf(...twoCards()), h.handlers);
    fire(columnNode(h.root, 'ready'), 'drop', stub);

    expect(h.moves).toEqual([]);
  });
});

describe('drop leaves the panel alone', () => {
  test('no panel exists after a drop without a panel', async () => {
    const h = setup(...twoCards());

    dropCard(h.root, 'a', 'ready');
    gateAt(h, 0).resolve(boardOf(seedCard('a', 'ready'), seedCard('b', 'todo')));
    await settle();

    expect(panelCount(h.root)).toBe(0);
  });

  test('the edit panel of another card keeps its id, mode, and draft', async () => {
    const h = setup(...twoCards());
    cardNode(h.root, 'b').click();
    panelButton(h.root, 'Edit').click();
    setField(panelField(h.root, 'Title'), 'draft D');

    dropCard(h.root, 'a', 'ready');
    gateAt(h, 0).resolve(boardOf(seedCard('a', 'ready'), seedCard('b', 'todo')));
    await settle();

    expect(panel(h.root)?.getAttribute('data-card-id')).toBe('b');
    expect(panelButtons(h.root)).toEqual(['Save', 'Cancel']);
    expect(panelField(h.root, 'Title').value).toBe('draft D');
  });
});
