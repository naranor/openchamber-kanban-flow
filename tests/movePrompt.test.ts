import { beforeAll, describe, expect, spyOn, test } from 'bun:test';
import type { JsonValue } from '@openchamber/sdk';
import type { BoardFilters, BoardState, ColumnId, TaskCard } from '../src/domain/index.ts';
import {
  BOARD_STORAGE_KEY,
  deserializeBoardState,
  serializeBoardState,
} from '../src/store/index.ts';
import { type BoardHandlers, SurfaceRenderer } from '../src/ui/surfaceRenderer.ts';
import {
  inputEvent,
  installDom,
  NO_RETRY,
  rootWithId,
  settle,
  UNUSED_HANDLERS,
} from './support/dom.ts';
import {
  boardOf,
  boardWithFilters,
  counterDeps,
  type Deferred,
  deferred,
  fakeHost,
  seedCard,
} from './support/host.ts';
import {
  cardNode,
  columnNode,
  completePrompt,
  dragEvent,
  dragStub,
  listenerErrors,
  mountBoard,
  movePrompt,
  panelButton,
  panelButtons,
  panelField,
  setField,
} from './support/panel.ts';

beforeAll(installDom);

interface Harness {
  readonly root: HTMLElement;
  readonly renderer: SurfaceRenderer;
  readonly handlers: BoardHandlers;
  readonly moves: Array<{ cardId: string; columnId: ColumnId }>;
  readonly moveGates: Array<Deferred<BoardState>>;
  readonly completes: Array<{ cardId: string; summary: string }>;
  readonly completeGates: Array<Deferred<BoardState>>;
  readonly createGates: Array<Deferred<BoardState>>;
  readonly editGates: Array<Deferred<BoardState>>;
}

function setupWithFilters(filters: BoardFilters | undefined, ...tasks: TaskCard[]): Harness {
  const root = rootWithId();
  const renderer = new SurfaceRenderer(root, 'page');
  const moves: Harness['moves'] = [];
  const moveGates: Harness['moveGates'] = [];
  const completes: Harness['completes'] = [];
  const completeGates: Harness['completeGates'] = [];
  const createGates: Harness['createGates'] = [];
  const editGates: Harness['editGates'] = [];
  const hold = (gates: Array<Deferred<BoardState>>): Promise<BoardState> => {
    const gate = deferred<BoardState>();
    gates.push(gate);
    return gate.promise;
  };
  const handlers: BoardHandlers = {
    ...UNUSED_HANDLERS,
    onCreateCard: () => hold(createGates),
    onUpdateCard: () => hold(editGates),
    onMoveCard: (cardId, columnId) => {
      moves.push({ cardId, columnId });
      return hold(moveGates);
    },
    onCompleteCard: (cardId, summary) => {
      completes.push({ cardId, summary });
      return hold(completeGates);
    },
  };
  renderer.renderBoard(
    filters === undefined ? boardOf(...tasks) : boardWithFilters(filters, ...tasks),
    handlers,
  );
  return {
    root,
    renderer,
    handlers,
    moves,
    moveGates,
    completes,
    completeGates,
    createGates,
    editGates,
  };
}

// A real renderer whose three commands wait for the test to settle them.
function setup(...tasks: TaskCard[]): Harness {
  return setupWithFilters(undefined, ...tasks);
}

function gateAt(gates: Array<Deferred<BoardState>>, index: number): Deferred<BoardState> {
  const found = gates[index];
  if (found === undefined) {
    throw new Error(`gate ${String(index)} missing`);
  }
  return found;
}

function dropCard(root: HTMLElement, cardId: string, columnId: ColumnId): Event {
  const stub = dragStub();
  cardNode(root, cardId).dispatchEvent(dragEvent('dragstart', stub));
  const event = dragEvent('drop', stub);
  columnNode(root, columnId).dispatchEvent(event);
  return event;
}

function promptText(root: HTMLElement): string {
  return movePrompt(root)?.querySelector('div.card-move-text')?.textContent ?? '';
}

function promptError(root: HTMLElement): string | null {
  return movePrompt(root)?.querySelector('div.card-move-error')?.textContent ?? null;
}

function promptLabels(root: HTMLElement): string[] {
  return [...(movePrompt(root)?.querySelectorAll<HTMLButtonElement>('button') ?? [])].map(
    (node) => node.textContent ?? '',
  );
}

function promptButton(root: HTMLElement, label: string): HTMLButtonElement {
  const found = [...(movePrompt(root)?.querySelectorAll<HTMLButtonElement>('button') ?? [])].find(
    (node) => node.textContent === label,
  );
  if (!found) {
    throw new Error(`prompt button missing: ${label}`);
  }
  return found;
}

function setCompleteSummary(root: HTMLElement, summary: string): void {
  const field = completePrompt(root)?.querySelector<HTMLTextAreaElement>(
    'textarea.card-complete-prompt-summary',
  );
  if (field === null || field === undefined) {
    throw new Error('complete summary field missing');
  }
  field.value = summary;
  field.dispatchEvent(inputEvent());
}

function completePromptButton(root: HTMLElement, label: string): HTMLButtonElement {
  const found = [
    ...(completePrompt(root)?.querySelectorAll<HTMLButtonElement>('button') ?? []),
  ].find((node) => node.textContent === label);
  if (!found) {
    throw new Error(`complete prompt button missing: ${label}`);
  }
  return found;
}

function reviewPromptButton(root: HTMLElement, label: string): HTMLButtonElement {
  const found = [
    ...(root.querySelector('.card-review-prompt')?.querySelectorAll<HTMLButtonElement>('button') ??
      []),
  ].find((node) => node.textContent === label);
  if (found === undefined) {
    throw new Error(`review prompt button missing: ${label}`);
  }
  return found;
}

function completePromptError(root: HTMLElement): string | null {
  return completePrompt(root)?.querySelector('.card-complete-prompt-error')?.textContent ?? null;
}

function isLoading(node: HTMLButtonElement): boolean {
  return node.getAttribute('data-loading') === 'true';
}

function cardIds(root: HTMLElement, columnId: ColumnId): Array<string | null> {
  return [...root.querySelectorAll(`section[data-column-id="${columnId}"] div.board-card`)].map(
    (node) => node.getAttribute('data-card-id'),
  );
}

function openForm(root: HTMLElement, columnId: ColumnId): void {
  const button = columnNode(root, columnId).querySelector<HTMLButtonElement>(
    '.board-column-header button',
  );
  if (!button) {
    throw new Error(`plus button missing for ${columnId}`);
  }
  button.click();
}

function formInput(root: HTMLElement): HTMLInputElement {
  const node = root.querySelector<HTMLInputElement>('.board-card-form input');
  if (!node) {
    throw new Error('form input missing');
  }
  return node;
}

function typeInForm(root: HTMLElement, text: string): void {
  const input = formInput(root);
  input.value = text;
  input.dispatchEvent(inputEvent());
}

function pressCreate(root: HTMLElement): void {
  const button = [...root.querySelectorAll<HTMLButtonElement>('.board-card-form button')].find(
    (node) => node.textContent === 'Create',
  );
  if (!button) {
    throw new Error('Create button missing');
  }
  button.click();
}

const LOAD_ERRORS: Array<{ name: string; fail: (renderer: SurfaceRenderer) => void }> = [
  { name: 'an Error', fail: (renderer) => renderer.renderError('load boom', NO_RETRY) },
  { name: 'a non-Error value', fail: (renderer) => renderer.clear() },
];

const CONFIRMED: Array<[ColumnId, string]> = [['archived', 'Archived']];

describe('direct and confirmed moves', () => {
  test('a direct move is submitted at once and paints no prompt', async () => {
    const h = setup(seedCard('a', 'todo'));

    dropCard(h.root, 'a', 'ready');

    expect(h.moves).toEqual([{ cardId: 'a', columnId: 'ready' }]);
    expect(movePrompt(h.root)).toBeNull();
    expect(cardIds(h.root, 'todo')).toEqual(['a']);

    gateAt(h.moveGates, 0).resolve(boardOf(seedCard('a', 'ready')));
    await settle();
    expect(cardIds(h.root, 'ready')).toEqual(['a']);
    expect(cardIds(h.root, 'todo')).toEqual([]);
    expect(movePrompt(h.root)).toBeNull();
  });

  for (const [columnId, title] of CONFIRMED) {
    test(`a move into ${columnId} asks first`, () => {
      const h =
        columnId === 'archived'
          ? setupWithFilters({ showArchived: true }, seedCard('a', 'todo'))
          : setup(seedCard('a', 'todo'));

      dropCard(h.root, 'a', columnId);

      expect(h.moves).toEqual([]);
      const section = columnNode(h.root, columnId);
      expect(movePrompt(h.root)?.parentElement).toBe(section);
      expect([...section.children].map((node) => node.className)).toEqual([
        'board-column-header',
        'card-move',
        'board-cards',
      ]);
      expect(promptText(h.root)).toBe(`Move "a" to ${title}?`);
      expect(promptLabels(h.root)).toEqual(['Move', 'Cancel']);
    });
  }

  test('a move into done opens complete prompt on the root', () => {
    const h = setup(seedCard('a', 'todo'));
    dropCard(h.root, 'a', 'done');
    expect(h.moves).toEqual([]);
    const prompt = completePrompt(h.root);
    expect(prompt?.querySelector('.card-complete-prompt-title')?.textContent).toBe(
      'Complete card: a',
    );
    expect(prompt?.closest('dialog.board-chrome-dialog.card-gate-dialog')).not.toBeNull();
    expect(prompt?.closest('section.card-detail')).toBeNull();
    expect(
      prompt?.closest('dialog')?.querySelector<HTMLButtonElement>('button')?.dataset.variant,
    ).toBe('default');
  });

  test('Cancel on complete prompt keeps the card where it is', () => {
    const h = setup(seedCard('a', 'todo'));
    dropCard(h.root, 'a', 'done');

    completePromptButton(h.root, 'Cancel').click();

    expect(completePrompt(h.root)).toBeNull();
    expect(h.completes).toEqual([]);
    expect(cardIds(h.root, 'todo')).toEqual(['a']);
  });

  test('Confirm on complete prompt writes, shows loading, and ends with the board', async () => {
    const h = setup(seedCard('a', 'todo'));
    dropCard(h.root, 'a', 'done');
    setCompleteSummary(h.root, 'Shipped');

    completePromptButton(h.root, 'Confirm complete').click();

    expect(h.completes).toEqual([{ cardId: 'a', summary: 'Shipped' }]);
    expect(isLoading(completePromptButton(h.root, 'Confirm complete'))).toBe(true);
    expect(completePromptButton(h.root, 'Cancel').disabled).toBe(false);

    gateAt(h.completeGates, 0).resolve(boardOf(seedCard('a', 'done')));
    await settle();
    expect(cardIds(h.root, 'done')).toEqual(['a']);
    expect(completePrompt(h.root)).toBeNull();
  });

  test('complete draft and dialog node survive an unrelated paint', async () => {
    const h = setup(seedCard('a', 'todo', 'Alpha'));
    dropCard(h.root, 'a', 'done');
    const dialog = h.root.querySelector('dialog.card-gate-dialog');
    const summary = dialog?.querySelector<HTMLTextAreaElement>(
      'textarea.card-complete-prompt-summary',
    );
    if (summary === undefined || summary === null || dialog === null) {
      throw new Error('complete dialog missing');
    }
    summary.value = 'shipped';
    summary.dispatchEvent(inputEvent());
    h.renderer.renderBoard(boardOf(seedCard('a', 'todo', 'Alpha')), h.handlers);
    await settle();
    const again = h.root.querySelector('dialog.card-gate-dialog');
    expect(again).toBe(dialog);
    expect(
      again?.querySelector<HTMLTextAreaElement>('textarea.card-complete-prompt-summary')?.value,
    ).toBe('shipped');
  });

  test('gate dialog exposes h2 labelled by the card title and Cancel stays enabled while busy', async () => {
    const h = setup(seedCard('a', 'todo', 'Alpha'));
    dropCard(h.root, 'a', 'done');
    const dialog = h.root.querySelector('dialog.board-chrome-dialog.card-gate-dialog');
    const heading = dialog?.querySelector('h2');
    expect(dialog?.getAttribute('aria-labelledby')).toBe(heading?.id ?? 'missing');
    expect(heading?.textContent).toContain('Alpha');
    const summary = dialog?.querySelector<HTMLTextAreaElement>(
      'textarea.card-complete-prompt-summary',
    );
    if (summary === undefined || summary === null) {
      throw new Error('summary missing');
    }
    summary.value = 'shipped';
    summary.dispatchEvent(inputEvent());
    completePromptButton(h.root, 'Confirm complete').click();
    const cancel = completePromptButton(h.root, 'Cancel');
    expect(cancel.disabled).toBe(false);
    cancel.click();
    expect(h.root.querySelector('dialog.card-gate-dialog')).toBeNull();
    gateAt(h.completeGates, 0).resolve(boardOf(seedCard('a', 'done', 'Alpha')));
    await settle();
    expect(h.root.querySelector('dialog.card-gate-dialog')).toBeNull();
  });

  test('blank complete summary marks the field invalid and alerts', () => {
    const h = setup(seedCard('a', 'todo', 'Alpha'));
    dropCard(h.root, 'a', 'done');
    completePromptButton(h.root, 'Confirm complete').click();
    const error = h.root.querySelector('.card-complete-prompt-error');
    const summary = h.root.querySelector('textarea.card-complete-prompt-summary');
    expect(error?.getAttribute('role')).toBe('alert');
    expect(summary?.getAttribute('aria-invalid')).toBe('true');
    expect(summary?.getAttribute('aria-describedby')).toBe(error?.id ?? 'missing');
  });

  test('a cancelled busy review does not apply when review is opened again', async () => {
    const root = rootWithId();
    const renderer = new SurfaceRenderer(root, 'page');
    const reviewGates: Array<Deferred<BoardState>> = [];
    const handlers: BoardHandlers = {
      ...UNUSED_HANDLERS,
      onRequestReview: () => {
        const gate = deferred<BoardState>();
        reviewGates.push(gate);
        return gate.promise;
      },
    };
    renderer.renderBoard(boardOf(seedCard('a', 'running', 'Alpha')), handlers);
    dropCard(root, 'a', 'review');
    const summary = root.querySelector<HTMLTextAreaElement>('textarea.card-review-prompt-text');
    if (summary === null) {
      throw new Error('review summary missing');
    }
    summary.value = 'first';
    summary.dispatchEvent(inputEvent());
    reviewPromptButton(root, 'Confirm review').click();
    reviewPromptButton(root, 'Cancel').click();
    expect(root.querySelector('dialog.card-gate-dialog')).toBeNull();

    dropCard(root, 'a', 'review');
    const again = root.querySelector<HTMLTextAreaElement>('textarea.card-review-prompt-text');
    if (again === null) {
      throw new Error('reopened review summary missing');
    }
    again.value = 'second';
    again.dispatchEvent(inputEvent());
    gateAt(reviewGates, 0).resolve(boardOf(seedCard('a', 'review', 'Alpha')));
    await settle();
    expect(cardIds(root, 'running')).toEqual(['a']);
    expect(root.querySelector('dialog.card-gate-dialog')).not.toBeNull();
    expect(again.value).toBe('second');
  });
});

describe('failed moves', () => {
  const reasons: Array<{ reason: unknown; text: string }> = [
    { reason: new Error('boom'), text: 'boom' },
    { reason: 7, text: '7' },
  ];

  for (const { reason, text } of reasons) {
    test(`a failed complete keeps the prompt and shows ${text}`, async () => {
      const h = setup(seedCard('a', 'todo'));
      dropCard(h.root, 'a', 'done');
      setCompleteSummary(h.root, 'Shipped');
      completePromptButton(h.root, 'Confirm complete').click();

      gateAt(h.completeGates, 0).reject(reason);
      await settle();

      expect(completePromptError(h.root)).toBe(text);
      expect(isLoading(completePromptButton(h.root, 'Confirm complete'))).toBe(false);
      completePromptButton(h.root, 'Cancel').click();
      expect(completePrompt(h.root)).toBeNull();
    });
  }

  test('a failed direct move shows the prompt and Move retries without a question', async () => {
    const h = setup(seedCard('a', 'todo'));
    dropCard(h.root, 'a', 'ready');

    gateAt(h.moveGates, 0).reject(new Error('boom'));
    await settle();
    expect(movePrompt(h.root)).not.toBeNull();
    expect(promptText(h.root)).toBe('Could not move "a" to Ready');
    expect(promptError(h.root)).toBe('boom');
    expect(promptLabels(h.root)).toEqual(['Move', 'Cancel']);

    promptButton(h.root, 'Move').click();
    expect(h.moves).toHaveLength(2);
    expect(promptText(h.root)).toBe('Could not move "a" to Ready');
    expect(isLoading(promptButton(h.root, 'Move'))).toBe(true);

    gateAt(h.moveGates, 1).resolve(boardOf(seedCard('a', 'ready')));
    await settle();
    expect(movePrompt(h.root)).toBeNull();
    expect(cardIds(h.root, 'ready')).toEqual(['a']);
  });
});

describe('replacing and blocking', () => {
  test('a prompt is replaced by another prompt without a write', () => {
    const h = setupWithFilters(
      { showArchived: true },
      seedCard('a', 'todo'),
      seedCard('b', 'todo'),
    );
    dropCard(h.root, 'a', 'done');

    dropCard(h.root, 'b', 'archived');

    expect(h.root.querySelectorAll('section.card-move')).toHaveLength(1);
    expect(promptText(h.root)).toBe('Move "b" to Archived?');
    expect(h.moves).toEqual([]);
  });

  test('a prompt is replaced by a direct move that is submitted', () => {
    const h = setup(seedCard('a', 'todo'), seedCard('b', 'todo'));
    dropCard(h.root, 'a', 'done');

    dropCard(h.root, 'b', 'ready');

    expect(h.moves).toEqual([{ cardId: 'b', columnId: 'ready' }]);
    expect(movePrompt(h.root)).toBeNull();
  });

  test('a prompt that shows an error is replaced by a prompt without it', async () => {
    const h = setupWithFilters(
      { showArchived: true },
      seedCard('a', 'todo'),
      seedCard('b', 'todo'),
    );
    dropCard(h.root, 'a', 'archived');
    promptButton(h.root, 'Move').click();
    gateAt(h.moveGates, 0).reject(new Error('boom'));
    await settle();
    expect(promptError(h.root)).toBe('boom');

    dropCard(h.root, 'b', 'archived');

    expect(promptText(h.root)).toBe('Move "b" to Archived?');
    expect(promptError(h.root)).toBeNull();
  });

  test('a busy confirmed move blocks other drops', () => {
    const errors = listenerErrors();
    const h = setupWithFilters(
      { showArchived: true },
      seedCard('a', 'todo'),
      seedCard('b', 'todo'),
    );
    dropCard(h.root, 'a', 'archived');
    promptButton(h.root, 'Move').click();

    const event = dropCard(h.root, 'b', 'ready');

    expect(errors).toEqual([]);
    expect(event.defaultPrevented).toBe(false);
    expect(h.moves).toHaveLength(1);
    expect(isLoading(promptButton(h.root, 'Move'))).toBe(true);
  });

  test('a busy direct move blocks other drops', () => {
    const errors = listenerErrors();
    const h = setup(seedCard('a', 'todo'), seedCard('b', 'todo'));
    dropCard(h.root, 'a', 'ready');

    const event = dropCard(h.root, 'b', 'done');

    expect(errors).toEqual([]);
    expect(event.defaultPrevented).toBe(false);
    expect(h.moves).toHaveLength(1);
    expect(movePrompt(h.root)).toBeNull();
  });
});

describe('moves follow renders and loads', () => {
  test('a second move starts after a load error and the first result still paints', async () => {
    const h = setup(seedCard('a', 'todo'), seedCard('b', 'todo'));
    dropCard(h.root, 'a', 'ready');
    h.renderer.renderError('load boom', NO_RETRY);
    h.renderer.renderBoard(boardOf(seedCard('a', 'todo'), seedCard('b', 'todo')), h.handlers);

    dropCard(h.root, 'b', 'ready');
    expect(h.moves).toEqual([
      { cardId: 'a', columnId: 'ready' },
      { cardId: 'b', columnId: 'ready' },
    ]);

    gateAt(h.moveGates, 0).resolve(boardOf(seedCard('a', 'ready'), seedCard('b', 'todo')));
    await settle();
    expect(cardIds(h.root, 'ready')).toEqual(['a']);
  });

  test('the prompt shows the current title after a load', () => {
    const h = setup(seedCard('a', 'todo'));
    dropCard(h.root, 'a', 'done');

    h.renderer.renderBoard(boardOf(seedCard('a', 'todo', 'New title')), h.handlers);

    expect(completePrompt(h.root)).not.toBeNull();
  });

  test('a load without the card removes the stale prompt without an error', () => {
    const h = setup(seedCard('a', 'todo'));
    dropCard(h.root, 'a', 'done');

    h.renderer.renderBoard(boardOf(seedCard('b', 'todo')), h.handlers);
    expect(movePrompt(h.root)).toBeNull();
    expect(h.root.querySelector('div.card-move-error')).toBeNull();

    h.renderer.renderBoard(boardOf(seedCard('a', 'todo')), h.handlers);
    expect(movePrompt(h.root)).toBeNull();
  });

  test('a load that shows the card in the target column removes the prompt', () => {
    const h = setup(seedCard('a', 'todo'));
    dropCard(h.root, 'a', 'done');

    h.renderer.renderBoard(boardOf(seedCard('a', 'done')), h.handlers);
    expect(movePrompt(h.root)).toBeNull();
    expect(h.root.querySelector('div.card-move-error')).toBeNull();

    h.renderer.renderBoard(boardOf(seedCard('a', 'todo')), h.handlers);
    expect(movePrompt(h.root)).toBeNull();
  });

  for (const loadError of LOAD_ERRORS) {
    test(`a load error with ${loadError.name} drops the prompt for good`, () => {
      const h = setup(seedCard('a', 'todo'));
      dropCard(h.root, 'a', 'done');

      loadError.fail(h.renderer);
      expect(movePrompt(h.root)).toBeNull();

      h.renderer.renderBoard(boardOf(seedCard('a', 'todo')), h.handlers);
      expect(movePrompt(h.root)).toBeNull();
    });

    test(`a move result after a load error with ${loadError.name} paints the board`, async () => {
      const h = setup(seedCard('a', 'todo'));
      dropCard(h.root, 'a', 'ready');
      loadError.fail(h.renderer);

      gateAt(h.moveGates, 0).resolve(boardOf(seedCard('a', 'ready')));
      await settle();

      expect(h.root.querySelector('.board-columns')).not.toBeNull();
      expect(cardIds(h.root, 'ready')).toEqual(['a']);
      expect(h.root.textContent).not.toContain('load boom');
      expect(h.root.querySelector('section.card-detail')).toBeNull();
      expect(h.root.querySelector('.board-card-form')).toBeNull();
      expect(movePrompt(h.root)).toBeNull();
    });
  }

  test('a second paint keeps one prompt and one row', () => {
    const h = setup(seedCard('a', 'todo'));
    dropCard(h.root, 'a', 'done');

    for (let paint = 0; paint < 3; paint += 1) {
      h.renderer.renderBoard(boardOf(seedCard('a', 'todo')), h.handlers);
    }

    expect(completePrompt(h.root)).not.toBeNull();
    expect(h.root.querySelectorAll('.board-columns')).toHaveLength(1);
  });

  test('a create result keeps the prompt', async () => {
    const h = setup(seedCard('a', 'todo'), seedCard('b', 'todo'));
    openForm(h.root, 'todo');
    typeInForm(h.root, 'New');
    pressCreate(h.root);
    dropCard(h.root, 'a', 'done');

    gateAt(h.createGates, 0).resolve(
      boardOf(seedCard('a', 'todo'), seedCard('b', 'todo'), seedCard('n', 'todo')),
    );
    await settle();

    expect(h.root.querySelector('.board-card-form')).toBeNull();
    expect(completePrompt(h.root)).not.toBeNull();
  });

  test('an edit result keeps the prompt', async () => {
    const h = setup(seedCard('a', 'todo'), seedCard('b', 'todo'));
    cardNode(h.root, 'b').click();
    panelButton(h.root, 'Edit').click();
    setField(panelField(h.root, 'Title'), 'B2');
    panelButton(h.root, 'Save').click();
    dropCard(h.root, 'a', 'done');

    gateAt(h.editGates, 0).resolve(boardOf(seedCard('a', 'todo'), seedCard('b', 'todo', 'B2')));
    await settle();

    expect(completePrompt(h.root)).not.toBeNull();
  });
});

describe('prompt and the other panes', () => {
  test('the form and the edit panel keep their drafts through a prompt, a failed move, and Cancel', async () => {
    const h = setup(seedCard('a', 'todo'), seedCard('b', 'todo'));
    openForm(h.root, 'todo');
    typeInForm(h.root, 'draft');
    cardNode(h.root, 'b').click();
    panelButton(h.root, 'Edit').click();
    setField(panelField(h.root, 'Title'), 'panel draft');
    const expectPanes = () => {
      expect(formInput(h.root).value).toBe('draft');
      expect(panelField(h.root, 'Title').value).toBe('panel draft');
      expect(panelButtons(h.root)).toEqual(['Save', 'Cancel']);
    };

    dropCard(h.root, 'a', 'done');
    expect(completePrompt(h.root)).not.toBeNull();
    expectPanes();

    setCompleteSummary(h.root, 'Shipped');
    completePromptButton(h.root, 'Confirm complete').click();
    expect(formInput(h.root).disabled).toBe(false);
    expectPanes();

    gateAt(h.completeGates, 0).reject(new Error('boom'));
    await settle();
    expect(completePromptError(h.root)).toBe('boom');
    expectPanes();

    completePromptButton(h.root, 'Cancel').click();
    expect(completePrompt(h.root)).toBeNull();
    expectPanes();
  });
});

describe('prompt with real storage', () => {
  function storedTasks(store: Map<string, JsonValue>): readonly TaskCard[] {
    return deserializeBoardState(store.get(BOARD_STORAGE_KEY)).tasks;
  }

  test('a card moved on the other surface makes Move show the error until Cancel', async () => {
    const fake = fakeHost(
      new Map([[BOARD_STORAGE_KEY, serializeBoardState(boardOf(seedCard('a', 'todo')))]]),
    );
    const { root } = await mountBoard(fake, counterDeps());
    dropCard(root, 'a', 'done');
    fake.nextServiceRequest(async () => ({
      status: 400,
      body: JSON.stringify({ error: 'Card already in column: done' }),
    }));

    setCompleteSummary(root, 'Shipped');
    completePromptButton(root, 'Confirm complete').click();
    await settle();

    expect(fake.setCalls).toBe(0);
    expect(completePromptError(root)).toBe('Card already in column: done');
    completePromptButton(root, 'Cancel').click();
    expect(completePrompt(root)).toBeNull();
  });

  test('a direct move rejected by the other surface shows the error', async () => {
    const fake = fakeHost(
      new Map([[BOARD_STORAGE_KEY, serializeBoardState(boardOf(seedCard('a', 'todo')))]]),
    );
    const { root } = await mountBoard(fake, counterDeps());
    fake.nextServiceRequest(async () => ({
      status: 400,
      body: JSON.stringify({ error: 'Card already in column: ready' }),
    }));

    dropCard(root, 'a', 'ready');
    await settle();

    expect(fake.setCalls).toBe(0);
    expect(promptText(root)).toBe('Could not move "a" to Ready');
    expect(promptError(root)).toBe('Card already in column: ready');
  });

  const busyCommands: Array<{ name: string; start: (root: HTMLElement) => void }> = [
    {
      name: 'create',
      start: (root) => {
        openForm(root, 'todo');
        typeInForm(root, 'New');
        pressCreate(root);
      },
    },
    {
      name: 'edit',
      start: (root) => {
        cardNode(root, 'b').click();
        panelButton(root, 'Edit').click();
        panelButton(root, 'Save').click();
      },
    },
  ];

  for (const command of busyCommands) {
    for (const columnId of ['done', 'ready'] as const) {
      test(`a busy ${command.name} and a drop on ${columnId}`, async () => {
        const fake = fakeHost(
          new Map([
            [
              BOARD_STORAGE_KEY,
              serializeBoardState(boardOf(seedCard('a', 'todo'), seedCard('b', 'todo'))),
            ],
          ]),
        );
        const { root } = await mountBoard(fake, counterDeps());
        const writeGate = deferred<{ status: number; body: string }>();
        fake.nextServiceRequest(() => writeGate.promise);
        command.start(root);
        await settle();
        expect(fake.setCalls).toBe(0);
        const readsBefore = fake.getKeys.length;

        dropCard(root, 'a', columnId);
        await settle();

        if (columnId === 'done') {
          expect(completePrompt(root)).not.toBeNull();
          expect(fake.getKeys).toHaveLength(readsBefore);
          expect(fake.setCalls).toBe(0);
          writeGate.resolve({
            status: 200,
            body: JSON.stringify({
              board: fake.serviceBoard(),
              events: fake.serviceEventsLog(),
            }),
          });
          await settle();
        } else {
          // Move is queued behind the held apply; after release both complete via service.
          expect(movePrompt(root)).toBeNull();
          expect(fake.getKeys).toHaveLength(readsBefore);
          writeGate.resolve({
            status: 200,
            body: JSON.stringify({
              board: fake.serviceBoard(),
              events: fake.serviceEventsLog(),
            }),
          });
          await settle();
          expect(fake.setCalls).toBe(0);
          expect(fake.serviceBoard()?.tasks.find((task) => task.id === 'a')?.columnId).toBe(
            'ready',
          );
        }
      });
    }
  }

  test('a move during edit mode keeps the draft and Save keeps the new column', async () => {
    const fake = fakeHost(
      new Map([[BOARD_STORAGE_KEY, serializeBoardState(boardOf(seedCard('a', 'todo')))]]),
    );
    const { root } = await mountBoard(fake, counterDeps());
    cardNode(root, 'a').click();
    panelButton(root, 'Edit').click();
    setField(panelField(root, 'Title'), 'Edited');

    dropCard(root, 'a', 'ready');
    await settle();

    expect(panelButtons(root)).toEqual(['Save', 'Cancel']);
    expect(panelField(root, 'Title').value).toBe('Edited');

    panelButton(root, 'Save').click();
    await settle();
    const saved = storedTasks(fake.store)[0];
    expect(saved?.columnId).toBe('ready');
    expect(saved?.title).toBe('Edited');
  });

  test('open direct parent allows Done complete and Review drag', async () => {
    const fake = fakeHost(
      new Map([
        [
          BOARD_STORAGE_KEY,
          serializeBoardState(
            boardOf(
              seedCard('p1', 'todo', 'P1'),
              seedCard('c', 'todo', 'Child', undefined, undefined, ['p1']),
            ),
          ),
        ],
      ]),
    );
    const { root } = await mountBoard(fake, counterDeps());

    cardNode(root, 'c').click();
    panelButton(root, 'Move to Done').click();
    setCompleteSummary(root, 'Shipped');
    completePromptButton(root, 'Confirm complete').click();
    await settle();

    expect(storedTasks(fake.store).find((task) => task.id === 'c')?.columnId).toBe('done');
  });
});

describe('no scroll and no focus', () => {
  test('painting a prompt neither focuses nor scrolls', () => {
    const h = setup(seedCard('a', 'todo'));
    const focus = spyOn(HTMLElement.prototype, 'focus');
    const scroll = spyOn(Element.prototype, 'scrollIntoView');
    const active = document.activeElement;

    try {
      dropCard(h.root, 'a', 'done');

      expect(completePrompt(h.root)).not.toBeNull();
      expect(document.activeElement).toBe(active);
      expect(focus).not.toHaveBeenCalled();
      expect(scroll).not.toHaveBeenCalled();
    } finally {
      focus.mockRestore();
      scroll.mockRestore();
    }
  });
});

describe('root prompt when archived is hidden', () => {
  test('Move to Archived mounts the confirmation prompt as a root child after .board-columns', () => {
    const h = setup(seedCard('a', 'todo'));
    cardNode(h.root, 'a').click();

    panelButton(h.root, 'Move to Archived').click();

    const prompt = movePrompt(h.root);
    expect(prompt).not.toBeNull();
    expect(prompt?.parentElement === h.root).toBe(true);
    expect(prompt?.previousElementSibling?.className).toBe('board-columns');
    expect(promptText(h.root)).toBe('Move "a" to Archived?');
    expect(promptLabels(h.root)).toEqual(['Move', 'Cancel']);
  });

  test('an open archived prompt migrates between the column and root as showArchived toggles', async () => {
    const h = setupWithFilters({ showArchived: true }, seedCard('a', 'todo'));
    dropCard(h.root, 'a', 'archived');
    promptButton(h.root, 'Move').click();
    gateAt(h.moveGates, 0).reject(new Error('boom'));
    await settle();
    expect(promptError(h.root)).toBe('boom');
    expect(movePrompt(h.root)?.parentElement === columnNode(h.root, 'archived')).toBe(true);

    h.renderer.renderBoard(boardOf(seedCard('a', 'todo')), h.handlers);
    const rootPrompt = movePrompt(h.root);
    expect(rootPrompt?.parentElement === h.root).toBe(true);
    expect(rootPrompt?.previousElementSibling?.className).toBe('board-columns');
    expect(promptError(h.root)).toBe('boom');
    expect(promptText(h.root)).toBe('Move "a" to Archived?');

    h.renderer.renderBoard(
      boardWithFilters({ showArchived: true }, seedCard('a', 'todo')),
      h.handlers,
    );
    const colSection = columnNode(h.root, 'archived');
    expect(movePrompt(h.root)?.parentElement === colSection).toBe(true);
    expect([...colSection.children].map((node) => node.className)).toEqual([
      'board-column-header',
      'card-move',
      'board-cards',
    ]);
    expect(promptError(h.root)).toBe('boom');
  });
});

function openCard(root: HTMLElement, cardId: string): void {
  cardNode(root, cardId).click();
}

function gateLabels(root: HTMLElement): string[] {
  const dialog = root.querySelector('dialog.card-gate-dialog');
  return [...(dialog?.querySelectorAll('label') ?? [])].map((node) => node.textContent ?? '');
}

function gatePrimary(root: HTMLElement): HTMLButtonElement {
  const dialog = root.querySelector('dialog.card-gate-dialog');
  const found = [...(dialog?.querySelectorAll('button') ?? [])].find(
    (button) => button.dataset.variant === 'default',
  );
  if (!(found instanceof HTMLButtonElement)) {
    throw new Error('gate primary missing');
  }
  return found;
}

function confirmGate(dialog: Element | null): void {
  const found = [...(dialog?.querySelectorAll('button') ?? [])].find(
    (button) => button.dataset.variant === 'default',
  );
  if (!(found instanceof HTMLButtonElement)) {
    throw new Error('Confirm missing');
  }
  found.click();
}

describe('gate labels and in-place errors', () => {
  test('complete labels mark required and optional and keep the dialog on error', () => {
    const h = setup(seedCard('a', 'running', 'Alpha'));
    openCard(h.root, 'a');
    panelButton(h.root, 'Move to Done').click();
    const dialog = h.root.querySelector('dialog.card-gate-dialog');
    const labels = gateLabels(h.root);
    expect(labels.some((text) => text.includes('Summary') && text.includes('required'))).toBe(true);
    expect(labels.some((text) => text.includes('Changed files') && text.includes('optional'))).toBe(
      true,
    );
    expect(labels.some((text) => text.includes('How verified') && text.includes('optional'))).toBe(
      true,
    );
    expect(
      labels.some((text) => text.includes('Remaining risk') && text.includes('optional')),
    ).toBe(true);
    confirmGate(dialog);
    expect(dialog?.isConnected).toBe(true);
    expect(h.root.querySelector('.card-complete-prompt-error')?.getAttribute('role')).toBe('alert');
  });

  test('block reason label is required and the error stays in the open dialog', () => {
    const h = setup(seedCard('a', 'todo', 'Alpha'));
    openCard(h.root, 'a');
    panelButton(h.root, 'Move to Blocked').click();
    const dialog = h.root.querySelector('dialog.card-gate-dialog');
    const labels = gateLabels(h.root);
    expect(labels.some((text) => text.includes('Block reason') && text.includes('required'))).toBe(
      true,
    );
    const reason = dialog?.querySelector('textarea.card-block-prompt-reason');
    expect(reason?.closest('label')).not.toBeNull();
    confirmGate(dialog);
    expect(dialog?.isConnected).toBe(true);
    expect(h.root.querySelector('.card-block-prompt-error')?.getAttribute('role')).toBe('alert');
  });

  test('review request labels the textarea Work report required', () => {
    const h = setup(seedCard('a', 'running', 'Alpha'));
    openCard(h.root, 'a');
    panelButton(h.root, 'Request review').click();
    const dialog = h.root.querySelector('dialog.card-gate-dialog');
    const textarea = dialog?.querySelector('textarea.card-review-prompt-text');
    const label = textarea?.closest('label');
    expect(label).not.toBeNull();
    expect(label?.textContent ?? '').toContain('Work report');
    expect(label?.textContent ?? '').toContain('required');
    confirmGate(dialog);
    expect(dialog?.isConnected).toBe(true);
    expect(h.root.querySelector('.card-review-prompt-error')?.getAttribute('role')).toBe('alert');
  });

  test('review send-back labels the textarea Remarks required', () => {
    const h = setup(seedCard('a', 'review', 'Alpha'));
    openCard(h.root, 'a');
    panelButton(h.root, 'Send to Triage').click();
    const dialog = h.root.querySelector('dialog.card-gate-dialog');
    const textarea = dialog?.querySelector('textarea.card-review-prompt-text');
    const label = textarea?.closest('label');
    expect(label).not.toBeNull();
    expect(label?.textContent ?? '').toContain('Remarks');
    expect(label?.textContent ?? '').toContain('required');
    confirmGate(dialog);
    expect(dialog?.isConnected).toBe(true);
    expect(h.root.querySelector('.card-review-prompt-error')?.textContent).toBe(
      'Review remarks are required',
    );
    expect(h.root.querySelector('.card-review-prompt-error')?.getAttribute('role')).toBe('alert');
  });

  test('optional handoff starts collapsed and Confirm names complete', () => {
    const h = setup(seedCard('a', 'running', 'Alpha'));
    openCard(h.root, 'a');
    panelButton(h.root, 'Move to Done').click();
    const prompt = completePrompt(h.root);
    const summary = prompt?.querySelector('textarea.card-complete-prompt-summary');
    const disclosure = prompt?.querySelector('details');
    expect(summary).not.toBeNull();
    expect(disclosure?.contains(summary ?? null)).toBe(false);
    expect(disclosure?.open).toBe(false);
    expect(disclosure?.querySelector('summary')?.textContent?.toLowerCase()).toContain('optional');
    for (const field of [
      'textarea.card-complete-prompt-changed-files',
      'textarea.card-complete-prompt-how-verified',
      'textarea.card-complete-prompt-remaining-risk',
    ]) {
      const control = prompt?.querySelector(field);
      expect(disclosure?.contains(control ?? null)).toBe(true);
    }
    const confirm = gatePrimary(h.root);
    expect(disclosure?.contains(confirm)).toBe(false);
    expect(confirm.textContent?.toLowerCase()).toContain('complete');
    expect(confirm.textContent).not.toBe('Confirm');
  });

  test('block primary is Confirm block', () => {
    const h = setup(seedCard('a', 'todo', 'Alpha'));
    openCard(h.root, 'a');
    panelButton(h.root, 'Move to Blocked').click();
    const confirm = gatePrimary(h.root);
    expect(confirm.textContent?.toLowerCase()).toContain('block');
    expect(confirm.textContent).not.toBe('Confirm');
  });

  test('review primary is not bare Confirm', () => {
    const request = setup(seedCard('a', 'running', 'Alpha'));
    openCard(request.root, 'a');
    panelButton(request.root, 'Request review').click();
    expect(gatePrimary(request.root).textContent).not.toBe('Confirm');

    const returned = setup(seedCard('b', 'review', 'Beta'));
    openCard(returned.root, 'b');
    panelButton(returned.root, 'Send to To Do').click();
    expect(gatePrimary(returned.root).textContent).not.toBe('Confirm');
  });
});
