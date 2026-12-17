import { beforeAll, describe, expect, test } from 'bun:test';
import type { ColumnId, TaskCard } from '../src/domain/index.ts';
import {
  BOARD_STORAGE_KEY,
  deserializeBoardState,
  serializeBoardState,
} from '../src/store/index.ts';
import { inputEvent, installDom, settle } from './support/dom.ts';
import {
  boardOf,
  counterDeps,
  deferred,
  type FakeHost,
  fakeHost,
  seedCard,
} from './support/host.ts';
import {
  addParentTrigger,
  addParentTriggerText,
  assigneeButtons,
  assigneeSection,
  cardNode,
  completePrompt,
  dependencySection,
  mountBoard,
  moveButtons,
  movePrompt,
  moveTrigger,
  panel,
  panelAllButtons,
  panelButton,
  panelButtons,
  removeParentButton,
} from './support/panel.ts';

beforeAll(installDom);

const ALL_MOVE_LABELS = [
  'Move to Triage',
  'Move to Ready',
  'Move to Running',
  'Move to Blocked',
  'Move to Review',
  'Move to Done',
  'Move to Archived',
];

async function mountWith(...tasks: TaskCard[]) {
  const fake = fakeHost(new Map([[BOARD_STORAGE_KEY, serializeBoardState(boardOf(...tasks))]]));
  const { root } = await mountBoard(fake, counterDeps());
  return { fake, root };
}

function storedColumn(fake: FakeHost, id: string): ColumnId | undefined {
  return deserializeBoardState(fake.store.get(BOARD_STORAGE_KEY)).tasks.find(
    (task) => task.id === id,
  )?.columnId;
}

describe('move buttons', () => {
  test('a card in To Do shows one move select that lists the other seven columns', async () => {
    const { root } = await mountWith(seedCard('a', 'todo'));

    cardNode(root, 'a').click();

    expect(panelButtons(root)).toEqual(['Edit', 'Close']);
    expect(panelAllButtons(root)).toEqual([
      'Edit',
      'Close',
      'Choose column',
      'Save schedule',
      'Clear schedule',
    ]);
    expect(moveTrigger(root).disabled).toBe(false);
    expect(moveButtons(root)).toEqual(ALL_MOVE_LABELS);
  });

  test('an assigned card keeps the three panel buttons and shows Unassign', async () => {
    const { root } = await mountWith(seedCard('a', 'todo', 'a', undefined, 'p1'));

    cardNode(root, 'a').click();
    expect(panelAllButtons(root)).toEqual([
      'Edit',
      'Close',
      'Choose column',
      'Save schedule',
      'Clear schedule',
    ]);
    expect(assigneeButtons(root)).toEqual(['Unassign']);

    panelButton(root, 'Edit').click();
    expect(panelAllButtons(root)).toEqual(['Save', 'Cancel']);
    expect(assigneeSection(root)).toBeNull();
  });

  test('a card with a linked parent keeps the three panel buttons and renders dependency controls', async () => {
    const { root } = await mountWith(
      seedCard('a', 'todo', 'a', undefined, undefined, ['b']),
      seedCard('b', 'todo'),
    );

    cardNode(root, 'a').click();
    expect(panelAllButtons(root)).toEqual([
      'Edit',
      'Close',
      'Choose column',
      'Save schedule',
      'Clear schedule',
    ]);
    expect(dependencySection(root)).not.toBeNull();
    expect(removeParentButton(root, 'b').textContent).toBe('Remove');
    expect(addParentTriggerText(root)).toBe('No other cards');
    expect(addParentTrigger(root).disabled).toBe(true);
  });

  test('a direct press writes at once and paints no prompt', async () => {
    const { fake, root } = await mountWith(seedCard('a', 'todo'));
    cardNode(root, 'a').click();

    panelButton(root, 'Move to Ready').click();
    expect(movePrompt(root)).toBeNull();
    await settle();

    expect(fake.setCalls).toBe(0);
    expect(storedColumn(fake, 'a')).toBe('ready');
  });

  test('a confirmed press asks in the target column and writes nothing', async () => {
    const { fake, root } = await mountWith(seedCard('a', 'todo'));
    cardNode(root, 'a').click();
    const readsBefore = fake.getKeys.length;

    panelButton(root, 'Move to Done').click();
    await settle();

    // `onMoveCard` was not called: the command would have read the board.
    expect(fake.getKeys).toHaveLength(readsBefore);
    expect(fake.setCalls).toBe(0);
    expect(root.querySelector('.card-complete-prompt')).not.toBeNull();
  });

  test('the buttons follow the card and the panel stays after the row', async () => {
    const { root } = await mountWith(seedCard('a', 'todo'));
    cardNode(root, 'a').click();

    panelButton(root, 'Move to Ready').click();
    await settle();

    expect(panelButtons(root)).toEqual(['Edit', 'Close']);
    expect(moveButtons(root)).toEqual([
      'Move to Triage',
      'Move to To Do',
      'Move to Running',
      'Move to Blocked',
      'Move to Review',
      'Move to Done',
      'Move to Archived',
    ]);
    expect(root.lastElementChild).toBe(panel(root));
  });

  test('edit mode paints no move buttons', async () => {
    const { root } = await mountWith(seedCard('a', 'todo'));
    cardNode(root, 'a').click();

    panelButton(root, 'Edit').click();

    expect(root.querySelector('div.card-detail-move')).toBeNull();
    expect(panelAllButtons(root)).toEqual(['Save', 'Cancel']);
  });

  test('the move select is disabled while a direct move is busy', async () => {
    const { fake, root } = await mountWith(seedCard('a', 'todo'));
    cardNode(root, 'a').click();
    const gate = deferred<{ status: number; body: string }>();
    fake.nextServiceRequest(() => gate.promise);

    panelButton(root, 'Move to Ready').click();
    await settle();

    expect(movePrompt(root)).toBeNull();
    expect(moveTrigger(root).disabled).toBe(true);

    const board = fake.serviceBoard() ?? boardOf(seedCard('a', 'ready'));
    gate.resolve({
      status: 200,
      body: JSON.stringify({
        board: {
          ...board,
          tasks: board.tasks.map((task) =>
            task.id === 'a' ? { ...task, columnId: 'ready' } : task,
          ),
        },
        events: fake.serviceEventsLog(),
      }),
    });
    await settle();
    expect(moveTrigger(root).disabled).toBe(false);
  });

  test('the move select is disabled while a confirmed move is busy', async () => {
    const { fake, root } = await mountWith(seedCard('a', 'todo'));
    cardNode(root, 'a').click();
    const gate = deferred<{ status: number; body: string }>();
    fake.nextServiceRequest(() => gate.promise);
    panelButton(root, 'Move to Done').click();

    const summary = completePrompt(root)?.querySelector<HTMLTextAreaElement>(
      'textarea.card-complete-prompt-summary',
    );
    if (summary === null || summary === undefined) {
      throw new Error('complete summary missing');
    }
    summary.value = 'Shipped';
    summary.dispatchEvent(inputEvent());
    const confirm = [
      ...(completePrompt(root)?.querySelectorAll<HTMLButtonElement>('button') ?? []),
    ].find((node) => node.textContent === 'Confirm complete');
    confirm?.click();
    await settle();

    expect(moveTrigger(root).disabled).toBe(true);

    const board = fake.serviceBoard() ?? boardOf(seedCard('a', 'done'));
    gate.resolve({
      status: 200,
      body: JSON.stringify({
        board: {
          ...board,
          tasks: board.tasks.map((task) =>
            task.id === 'a' ? { ...task, columnId: 'done' } : task,
          ),
        },
        events: fake.serviceEventsLog(),
      }),
    });
    await settle();
    expect(moveTrigger(root).disabled).toBe(false);
  });
});

describe('move styles', () => {
  // Joins the bodies of every rule whose selector list contains the selector.
  function declarationsOf(css: string, selector: string): string {
    const bodies: string[] = [];
    for (const rule of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const selectors = (rule[1] ?? '').split(',').map((part) => part.trim());
      if (selectors.includes(selector)) {
        bodies.push(rule[2] ?? '');
      }
    }
    return bodies.join('\n');
  }

  const expectations: Array<{ selector: string; required: string[] }> = [
    {
      selector: '.card-move',
      required: [
        'display: flex',
        'flex-direction: column',
        'gap: var(--board-gap)',
        'min-width: 0',
        'overflow-wrap: anywhere',
      ],
    },
    {
      selector: '.card-move-actions',
      required: ['display: flex', 'flex-wrap: wrap', 'gap: var(--board-gap)'],
    },
    {
      selector: '.card-detail-move',
      required: ['display: flex', 'flex-wrap: wrap', 'gap: var(--board-gap)'],
    },
    { selector: '.card-move-text', required: ['min-width: 0', 'overflow-wrap: anywhere'] },
    { selector: '.card-move-error', required: ['min-width: 0', 'overflow-wrap: anywhere'] },
  ];

  for (const { selector, required } of expectations) {
    test(`${selector} has its declarations and no custom property or pixel value`, async () => {
      const css = await Bun.file('panel/style.css').text();
      const body = declarationsOf(css, selector);

      expect(body).not.toBe('');
      for (const declaration of required) {
        expect(body).toContain(declaration);
      }
      expect(body).not.toMatch(/(^|[;{\s])--[\w-]+\s*:/);
      expect(body).not.toContain('px');
    });
  }

  test('the existing root padding is untouched', async () => {
    const css = await Bun.file('panel/style.css').text();

    expect(declarationsOf(css, '#root')).toContain('padding: 12px');
  });
});
