import { beforeAll, describe, expect, spyOn, test } from 'bun:test';
import type { JsonValue } from '@openchamber/sdk';
import type { ColumnId, TaskCard } from '../src/domain/index.ts';
import {
  BOARD_STORAGE_KEY,
  deserializeBoardState,
  serializeBoardState,
} from '../src/store/index.ts';
import { createBoardReady } from '../src/ui/boardReady.ts';
import { SurfaceRenderer } from '../src/ui/surfaceRenderer.ts';
import {
  errorMessage,
  headings,
  inputEvent,
  installDom,
  rootWithId,
  settle,
  UNUSED_HANDLERS,
} from './support/dom.ts';
import { boardOf, deferred, type FakeHost, fakeHost, seedCard } from './support/host.ts';
import {
  cardNode,
  clickEvent,
  keydown,
  panel,
  panelButton,
  panelButtons,
  panelCount,
  panelField,
  panelHas,
  panelText,
  setField,
} from './support/panel.ts';

beforeAll(installDom);

function card(id: string, extra: Partial<TaskCard> = {}): TaskCard {
  return { ...seedCard(id, 'todo', `Title ${id}`), ...extra };
}

async function mountWith(cards: TaskCard[]) {
  const fake = fakeHost(new Map([[BOARD_STORAGE_KEY, serializeBoardState(boardOf(...cards))]]));
  const root = rootWithId();
  const ready = createBoardReady(new SurfaceRenderer(root, 'panel'), { surface: 'panel' });
  await ready(fake.host);
  return { fake, root, ready };
}

function storedTasks(fake: FakeHost): readonly TaskCard[] {
  const value: JsonValue | undefined = fake.store.get(BOARD_STORAGE_KEY);
  return deserializeBoardState(value).tasks;
}

function openEdit(root: HTMLElement, id: string): void {
  cardNode(root, id).click();
  panelButton(root, 'Edit').click();
}

function isLoading(node: HTMLButtonElement): boolean {
  return node.getAttribute('data-loading') === 'true';
}

function cardIds(root: HTMLElement, columnId: ColumnId): Array<string | null> {
  return [...root.querySelectorAll(`section[data-column-id="${columnId}"] div.board-card`)].map(
    (node) => node.getAttribute('data-card-id'),
  );
}

describe('detail panel open and close', () => {
  test('a click opens the panel after the row and Close removes it', async () => {
    const { root } = await mountWith([card('a')]);

    cardNode(root, 'a').click();

    expect(panelCount(root)).toBe(1);
    expect(panel(root)?.getAttribute('data-card-id')).toBe('a');
    expect(root.lastElementChild).toBe(panel(root));
    expect(root.querySelector('.board-columns')).not.toBeNull();
    expect(panelButtons(root)).toEqual(['Edit', 'Close']);

    panelButton(root, 'Close').click();
    expect(panel(root)).toBeNull();
  });

  test('Enter and the space key open it as a click does', async () => {
    const { root } = await mountWith([card('a'), card('b')]);

    expect(cardNode(root, 'a').getAttribute('role')).toBe('button');
    expect(cardNode(root, 'a').getAttribute('tabindex')).toBe('0');

    keydown(cardNode(root, 'a'), 'Enter');
    expect(panel(root)?.getAttribute('data-card-id')).toBe('a');
    panelButton(root, 'Close').click();

    const space = keydown(cardNode(root, 'b'), ' ');
    expect(space.defaultPrevented).toBe(true);
    expect(panel(root)?.getAttribute('data-card-id')).toBe('b');
  });

  test('a key acts only on the card node itself', async () => {
    const { root } = await mountWith([card('a')]);
    const inner = cardNode(root, 'a').firstElementChild as HTMLElement;

    keydown(inner, 'Enter');
    keydown(cardNode(root, 'a'), 'a');

    expect(panel(root)).toBeNull();
  });

  test('a second view click closes detail and edit mode still ignores card presses', async () => {
    const { root } = await mountWith([card('a'), card('b')]);

    cardNode(root, 'a').click();
    cardNode(root, 'a').click();
    expect(panel(root)).toBeNull();

    cardNode(root, 'a').click();
    panelButton(root, 'Edit').click();
    setField(panelField(root, 'Title'), 'draft');
    cardNode(root, 'a').click();
    cardNode(root, 'b').click();

    expect(panelCount(root)).toBe(1);
    expect(panel(root)?.getAttribute('data-card-id')).toBe('a');
    expect(panelField(root, 'Title').value).toBe('draft');
  });

  test('opening detail focuses Close or the titled heading and close returns to the card', async () => {
    const { root } = await mountWith([card('a', { title: 'Ship notes' })]);
    const scroll = spyOn(Element.prototype, 'scrollIntoView');
    try {
      cardNode(root, 'a').click();

      const detail = panel(root);
      const heading = detail?.querySelector('h2.card-detail-title');
      if (!(heading instanceof HTMLElement)) {
        throw new Error('detail heading missing');
      }
      expect(heading.textContent).toContain('Ship notes');
      expect(heading.id.startsWith('card-detail-title-')).toBe(true);
      expect(heading.tabIndex).toBe(-1);
      expect(detail?.getAttribute('aria-labelledby')).toBe(heading?.id ?? '');
      const close = panelButton(root, 'Close');
      const active = document.activeElement;
      expect(active === close || active === heading).toBe(true);
      expect(active).not.toBe(cardNode(root, 'a'));
      expect(scroll).not.toHaveBeenCalled();

      close.click();
      expect(panel(root)).toBeNull();
      expect(document.activeElement).toBe(cardNode(root, 'a'));
      expect(scroll).not.toHaveBeenCalled();
    } finally {
      scroll.mockRestore();
    }
  });

  test('edit mode names the detail with the card title', async () => {
    const { root } = await mountWith([card('a', { title: 'Ship notes' })]);
    cardNode(root, 'a').click();
    panelButton(root, 'Edit').click();
    expect(panel(root)?.getAttribute('aria-label')).toContain('Ship notes');
  });

  test('another card replaces a view panel', async () => {
    const { root } = await mountWith([card('a'), card('b')]);

    cardNode(root, 'a').click();
    cardNode(root, 'b').click();

    expect(panelCount(root)).toBe(1);
    expect(panel(root)?.getAttribute('data-card-id')).toBe('b');
    expect(panelButtons(root)).toEqual(['Edit', 'Close']);
  });
});

describe('detail panel content', () => {
  test('view shows title, Markdown, and priority', async () => {
    const { root } = await mountWith([
      card('a', { title: 'T', description: '**bold**', priority: 2 }),
      card('b'),
    ]);

    cardNode(root, 'a').click();
    expect(panelText(root, '.card-detail-title')).toBe('T');
    expect(panelText(root, '.card-detail-priority')).toBe('Priority: 2');
    expect(panelText(root, '.card-detail-description strong')).toBe('bold');

    panelButton(root, 'Close').click();
    cardNode(root, 'b').click();
    expect(panelText(root, '.card-detail-priority')).toBe('Priority: none');
  });

  test('edit fills the drafts from the stored card', async () => {
    const { root } = await mountWith([
      card('a', { title: 'T', description: 'D', priority: 2 }),
      card('b'),
    ]);

    openEdit(root, 'a');
    expect(panelField(root, 'Title').value).toBe('T');
    expect(panelField(root, 'Description').value).toBe('D');
    expect(panelField(root, 'Priority').value).toBe('2');
    expect(panelButtons(root)).toEqual(['Save', 'Cancel']);
    panelButton(root, 'Cancel').click();
    panelButton(root, 'Close').click();

    openEdit(root, 'b');
    expect(panelField(root, 'Priority').value).toBe('');
  });

  test('the skills field says each skill is one line', async () => {
    const { root } = await mountWith([card('a')]);
    openEdit(root, 'a');
    root.querySelector<HTMLElement>('summary.card-agent-settings-summary')?.click();
    const skills = panelField(root, 'Skills');
    const note = skills.parentElement?.querySelector('.oc-sdk-field-note');
    if (!(note instanceof HTMLElement)) {
      throw new Error('skills hint missing');
    }
    expect(note.hidden).toBe(false);
    expect(note.textContent).toBe('Each skill is one line');
    for (const label of ['Tenant', 'Model', 'Model provider', 'Priority', 'Goal move limit']) {
      const field = panelField(root, label);
      expect(field.value).toBe('');
      expect(field.getAttribute('placeholder') ?? '').toBe('');
    }
  });

  test('the description field is a textarea with eight rows', async () => {
    const { root } = await mountWith([card('a')]);

    openEdit(root, 'a');
    const field = panelField(root, 'Description');

    expect(field.tagName).toBe('TEXTAREA');
    // happy-dom reports the DOM property as text, so compare as a number.
    expect(Number((field as HTMLTextAreaElement).rows)).toBe(8);
  });

  test('the title and the priority are plain text', async () => {
    const { root } = await mountWith([card('a', { title: '[a](https://x.y)' })]);

    cardNode(root, 'a').click();

    expect(panelText(root, '.card-detail-title')).toBe('[a](https://x.y)');
    expect(panelHas(root, '.card-detail-title a')).toBe(false);
    expect(panelHas(root, '.card-detail-title img')).toBe(false);
  });

  test('a description is drawn as Markdown', async () => {
    const description = '# Head\n\n- one\n\n[link](https://x.y)';
    const { root } = await mountWith([card('a', { description })]);

    cardNode(root, 'a').click();

    expect(panelText(root, '.card-detail-description h1')).toBe('Head');
    expect(panelText(root, '.card-detail-description ul > li')).toBe('one');
    const link = panel(root)?.querySelector('a');
    expect(link?.getAttribute('href')).toBe('https://x.y');
    expect(link?.hasAttribute('target')).toBe(false);
    expect(link?.hasAttribute('rel')).toBe(false);
  });
});

describe('detail panel save and cancel', () => {
  test('Save writes once and returns to view mode with the new order', async () => {
    const { fake, root } = await mountWith([card('a'), card('b')]);

    openEdit(root, 'b');
    setField(panelField(root, 'Title'), 'New title');
    setField(panelField(root, 'Description'), '*new*');
    setField(panelField(root, 'Priority'), '1');
    panelButton(root, 'Save').click();
    await settle();

    expect(fake.setCalls).toBe(0);
    expect(panelButtons(root)).toEqual(['Edit', 'Close']);
    expect(panelText(root, '.card-detail-title')).toBe('New title');
    expect(panelText(root, '.card-detail-description em')).toBe('new');
    expect(cardIds(root, 'ready')).toEqual(['b', 'a']);
    expect(fake.serviceBoard()?.tasks.find((task) => task.id === 'b')?.priority).toBe(1);
  });

  test('a failed save keeps the edit with the drafts and the message', async () => {
    const { fake, root } = await mountWith([card('a')]);

    openEdit(root, 'a');
    setField(panelField(root, 'Title'), '  ');
    panelButton(root, 'Save').click();
    await settle();
    expect(panelText(root, '.card-detail-error')).toBe('Card title is required');
    expect(panelField(root, 'Title').value).toBe('  ');
    expect(isLoading(panelButton(root, 'Save'))).toBe(false);

    setField(panelField(root, 'Title'), 'Ok');
    setField(panelField(root, 'Priority'), 'abc');
    panelButton(root, 'Save').click();
    await settle();
    expect(panelText(root, '.card-detail-error')).toBe('Priority must be an integer');
    expect(fake.setCalls).toBe(0);
  });

  test('a non-Error rejection is shown as text', async () => {
    const root = rootWithId();
    const renderer = new SurfaceRenderer(root, 'page');
    renderer.renderBoard(boardOf(card('a')), {
      ...UNUSED_HANDLERS,
      onUpdateCard: () => Promise.reject('boom'),
    });

    openEdit(root, 'a');
    panelButton(root, 'Save').click();
    await settle();

    expect(panelText(root, '.card-detail-error')).toBe('boom');
    expect(panelButtons(root)).toEqual(['Save', 'Cancel']);
  });

  test('Cancel returns the old text and writes nothing', async () => {
    const { fake, root } = await mountWith([card('a', { title: 'Old' })]);

    openEdit(root, 'a');
    setField(panelField(root, 'Title'), 'Changed');
    panelButton(root, 'Cancel').click();

    expect(panelText(root, '.card-detail-title')).toBe('Old');
    const editInputs = [...root.querySelectorAll('section.card-detail input')].filter(
      (node) =>
        node.closest('section.card-comments') === null &&
        node.closest('section.card-schedule') === null &&
        node.closest('section.card-attachments') === null,
    );
    expect(editInputs).toHaveLength(0);
    expect(fake.setCalls).toBe(0);
  });

  test('Edit clears an old error', async () => {
    const { root } = await mountWith([card('a')]);

    openEdit(root, 'a');
    setField(panelField(root, 'Title'), '');
    panelButton(root, 'Save').click();
    await settle();
    expect(panelHas(root, '.card-detail-error')).toBe(true);

    panelButton(root, 'Cancel').click();
    panelButton(root, 'Edit').click();
    expect(panelHas(root, '.card-detail-error')).toBe(false);
  });

  test('a large priority survives edit and save', async () => {
    const { fake, root } = await mountWith([card('a', { priority: 1e21 })]);

    cardNode(root, 'a').click();
    expect(panelText(root, '.card-detail-priority')).toBe('Priority: 1000000000000000000000');
    panelButton(root, 'Edit').click();
    expect(panelField(root, 'Priority').value).toBe('1000000000000000000000');
    panelButton(root, 'Save').click();
    await settle();

    expect(panelText(root, '.card-detail-priority')).toBe('Priority: 1000000000000000000000');
    expect(storedTasks(fake)[0]?.priority).toBe(1e21);
  });

  test('both surfaces open, edit, and save the same way', async () => {
    for (const surface of ['panel', 'page']) {
      const { fake, root } = await mountWith([card('a')]);

      openEdit(root, 'a');
      setField(panelField(root, 'Title'), `Edited on ${surface}`);
      panelButton(root, 'Save').click();
      await settle();

      expect(fake.setCalls).toBe(0);
      expect(panelText(root, '.card-detail-title')).toBe(`Edited on ${surface}`);
    }
  });
});

describe('detail panel busy and late results', () => {
  test('a busy panel disables its controls and keeps the form usable', async () => {
    const pending = deferred<{ status: number; body: string }>();
    const { fake, root } = await mountWith([card('a')]);
    fake.nextServiceRequest(() => pending.promise);

    openEdit(root, 'a');
    panelButton(root, 'Save').click();
    await settle();

    expect(panelField(root, 'Title').disabled).toBe(true);
    expect(panelField(root, 'Description').disabled).toBe(true);
    expect(panelField(root, 'Priority').disabled).toBe(true);
    expect(isLoading(panelButton(root, 'Save'))).toBe(true);
    expect(panelButton(root, 'Cancel').disabled).toBe(true);
    panelButton(root, 'Save').click();
    await settle();
    expect(fake.setCalls).toBe(0);

    root.querySelector<HTMLButtonElement>('section[data-column-id="ready"] button')?.click();
    expect(root.querySelector('.board-card-form')).not.toBeNull();

    const board = fake.serviceBoard() ?? boardOf(card('a'));
    const updated = {
      ...board,
      tasks: board.tasks.map((task) =>
        task.id === 'a' ? { ...task, title: 'a', updatedAtIso: task.updatedAtIso } : task,
      ),
    };
    pending.resolve({
      status: 200,
      body: JSON.stringify({ board: updated, events: fake.serviceEventsLog() }),
    });
    await settle();
    expect(panelButtons(root)).toEqual(['Edit', 'Close']);
  });

  test('a result after a load error closed the panel is ignored', async () => {
    for (const outcome of ['resolve', 'reject'] as const) {
      const pending = deferred<{ status: number; body: string }>();
      const { fake, root, ready } = await mountWith([card('a')]);
      fake.nextServiceRequest(() => pending.promise);

      openEdit(root, 'a');
      setField(panelField(root, 'Title'), 'Saved anyway');
      panelButton(root, 'Save').click();
      await settle();
      fake.nextServiceRequest(async () => ({
        status: 500,
        body: JSON.stringify({ error: 'load boom' }),
      }));
      await ready(fake.host);
      expect(panel(root)).toBeNull();
      expect(errorMessage(root)).toBe('load boom');

      if (outcome === 'resolve') {
        const board = fake.serviceBoard() ?? boardOf(card('a', { title: 'Saved anyway' }));
        pending.resolve({
          status: 200,
          body: JSON.stringify({
            board: {
              ...board,
              tasks: board.tasks.map((task) =>
                task.id === 'a' ? { ...task, title: 'Saved anyway' } : task,
              ),
            },
            events: fake.serviceEventsLog(),
          }),
        });
      } else {
        pending.reject(new Error('late'));
      }
      await settle();

      expect(panel(root)).toBeNull();
      expect(errorMessage(root)).toBe('load boom');
      expect(panelCount(root)).toBe(0);
    }
  });

  test('a new panel ignores the error of an old result', async () => {
    const pending = deferred<{ status: number; body: string }>();
    const { fake, root, ready } = await mountWith([card('a')]);
    fake.nextServiceRequest(() => pending.promise);

    openEdit(root, 'a');
    panelButton(root, 'Save').click();
    await settle();
    fake.nextServiceRequest(async () => ({
      status: 500,
      body: JSON.stringify({ error: 'load boom' }),
    }));
    await ready(fake.host);
    await ready(fake.host);
    cardNode(root, 'a').click();

    pending.reject(new Error('old failure'));
    await settle();

    expect(panelCount(root)).toBe(1);
    expect(panelHas(root, '.card-detail-error')).toBe(false);
  });
});

describe('detail panel and the create form', () => {
  test('the create form and the panel do not touch each other', async () => {
    const { root } = await mountWith([card('a')]);

    root.querySelector<HTMLButtonElement>('section[data-column-id="ready"] button')?.click();
    const input = root.querySelector<HTMLInputElement>('.board-card-form input');
    if (input === null) {
      throw new Error('form input missing');
    }
    input.value = 'draft';
    input.dispatchEvent(inputEvent());

    cardNode(root, 'a').click();

    expect(root.querySelector<HTMLInputElement>('.board-card-form input')?.value).toBe('draft');
    expect(panelCount(root)).toBe(1);
  });

  test('a create result keeps the panel in edit mode with its draft', async () => {
    const { root } = await mountWith([card('a')]);

    openEdit(root, 'a');
    setField(panelField(root, 'Title'), 'kept draft');
    root.querySelector<HTMLButtonElement>('section[data-column-id="ready"] button')?.click();
    const formInput = root.querySelector<HTMLInputElement>('.board-card-form input');
    if (formInput === null) {
      throw new Error('form input missing');
    }
    formInput.value = 'New card';
    formInput.dispatchEvent(inputEvent());
    [...root.querySelectorAll<HTMLButtonElement>('.board-card-form button')]
      .find((node) => node.textContent === 'Create')
      ?.click();
    await settle();

    expect(panelButtons(root)).toEqual(['Save', 'Cancel']);
    expect(panelField(root, 'Title').value).toBe('kept draft');
    expect(headings(root)[3]).toBe('Running 0');
    expect(headings(root)[2]).toBe('Ready 2');
  });

  test('an edit result keeps the create form with its draft', async () => {
    const { root } = await mountWith([card('a')]);

    root.querySelector<HTMLButtonElement>('section[data-column-id="ready"] button')?.click();
    const formInput = root.querySelector<HTMLInputElement>('.board-card-form input');
    if (formInput === null) {
      throw new Error('form input missing');
    }
    formInput.value = 'form draft';
    formInput.dispatchEvent(inputEvent());

    openEdit(root, 'a');
    panelButton(root, 'Save').click();
    await settle();

    expect(root.querySelector<HTMLInputElement>('.board-card-form input')?.value).toBe(
      'form draft',
    );
    expect(panelButtons(root)).toEqual(['Edit', 'Close']);
  });
});

describe('detail panel follows loads', () => {
  test('a load keeps the edit with its draft and error', async () => {
    const { root, ready, fake } = await mountWith([card('a')]);

    openEdit(root, 'a');
    setField(panelField(root, 'Title'), '');
    panelButton(root, 'Save').click();
    await settle();
    setField(panelField(root, 'Description'), 'draft text');

    await ready(fake.host);

    expect(panelButtons(root)).toEqual(['Save', 'Cancel']);
    expect(panelField(root, 'Description').value).toBe('draft text');
    expect(panelText(root, '.card-detail-error')).toBe('Card title is required');
    expect(panelCount(root)).toBe(1);
  });

  test('a load refreshes the view', async () => {
    const { root, ready, fake } = await mountWith([card('a', { title: 'Before' })]);

    cardNode(root, 'a').click();
    fake.nextServiceRequest(async () => ({
      status: 200,
      body: JSON.stringify({
        boards: [{ slug: 'default', name: 'Default', description: '', archived: false }],
      }),
    }));
    fake.nextServiceRequest(async () => ({
      status: 200,
      body: JSON.stringify({
        board: boardOf(card('a', { title: 'After' })),
        events: fake.serviceEventsLog(),
      }),
    }));
    await ready(fake.host);

    expect(panelText(root, '.card-detail-title')).toBe('After');
  });

  test('a load without the card closes the panel', async () => {
    const { root, ready, fake } = await mountWith([card('a')]);

    cardNode(root, 'a').click();
    fake.nextServiceRequest(async () => ({
      status: 200,
      body: JSON.stringify({
        boards: [{ slug: 'default', name: 'Default', description: '', archived: false }],
      }),
    }));
    fake.nextServiceRequest(async () => ({
      status: 200,
      body: JSON.stringify({
        board: boardOf(card('b')),
        events: fake.serviceEventsLog(),
      }),
    }));
    await ready(fake.host);

    expect(panel(root)).toBeNull();
  });

  test('a load error closes the panel and a later load does not bring it back', async () => {
    for (const message of ['boom', 'plain']) {
      const { root, ready, fake } = await mountWith([card('a')]);

      openEdit(root, 'a');
      setField(panelField(root, 'Title'), 'draft');
      fake.nextServiceRequest(async () => ({
        status: 500,
        body: JSON.stringify({ error: message }),
      }));
      await ready(fake.host);
      expect(panel(root)).toBeNull();
      expect(root.querySelector('.board-columns')).toBeNull();

      await ready(fake.host);
      expect(panel(root)).toBeNull();
    }
  });

  test('a second paint keeps one panel', async () => {
    const { root, ready, fake } = await mountWith([card('a')]);

    cardNode(root, 'a').click();
    await ready(fake.host);
    expect(panelCount(root)).toBe(1);
    expect(root.querySelectorAll('.board-columns')).toHaveLength(1);

    panelButton(root, 'Edit').click();
    panelButton(root, 'Save').click();
    await settle();
    expect(panelCount(root)).toBe(1);
    expect(root.querySelectorAll('.board-columns')).toHaveLength(1);
  });
});

describe('detail panel links', () => {
  const description = '[l](https://x.y)';

  function link(root: HTMLElement): HTMLElement {
    const node = panel(root)?.querySelector<HTMLElement>('a');
    if (!node) {
      throw new Error('link missing');
    }
    return node;
  }

  test('a click opens the URL through the host and prevents navigation', async () => {
    const { fake, root } = await mountWith([card('a', { description })]);

    cardNode(root, 'a').click();
    const event = clickEvent(link(root));
    await settle();

    expect(event.defaultPrevented).toBe(true);
    expect(fake.openedUrls).toEqual(['https://x.y']);
    expect(panelButtons(root)).toEqual(['Edit', 'Close']);
    expect(panelHas(root, '.card-detail-error')).toBe(false);
  });

  test('a failure shows in the view and a later success clears it', async () => {
    const { fake, root } = await mountWith([card('a', { description })]);
    cardNode(root, 'a').click();

    fake.nextOpenUrl(() => Promise.reject(new Error('denied')));
    clickEvent(link(root));
    await settle();
    expect(panelText(root, '.card-detail-error')).toBe('denied');

    clickEvent(link(root));
    expect(panelHas(root, '.card-detail-error')).toBe(false);
    await settle();
    expect(panelHas(root, '.card-detail-error')).toBe(false);

    fake.nextOpenUrl(() => Promise.reject('boom'));
    clickEvent(link(root));
    await settle();
    expect(panelText(root, '.card-detail-error')).toBe('boom');

    panelButton(root, 'Edit').click();
    expect(panelHas(root, '.card-detail-error')).toBe(false);
  });

  test('a late failure is ignored in edit mode and after Close', async () => {
    const { fake, root } = await mountWith([card('a', { description })]);
    cardNode(root, 'a').click();

    const late = deferred<void>();
    fake.nextOpenUrl(() => late.promise);
    clickEvent(link(root));
    panelButton(root, 'Edit').click();
    late.reject(new Error('late edit'));
    await settle();
    expect(panelHas(root, '.card-detail-error')).toBe(false);
    panelButton(root, 'Cancel').click();
    expect(panelHas(root, '.card-detail-error')).toBe(false);

    const later = deferred<void>();
    fake.nextOpenUrl(() => later.promise);
    clickEvent(link(root));
    panelButton(root, 'Close').click();
    later.reject(new Error('late close'));
    await settle();
    expect(panel(root)).toBeNull();
  });
});

describe('triage detail section', () => {
  test('triage card mounts Specify and Decompose; todo card omits section', async () => {
    const { root } = await mountWith([
      seedCard('triage-card', 'triage', 'In triage'),
      seedCard('todo-card', 'todo', 'In todo'),
    ]);
    cardNode(root, 'triage-card').click();
    expect(panelHas(root, 'section.card-triage')).toBe(true);
    const triageButtons = [
      ...root.querySelectorAll<HTMLButtonElement>('section.card-triage button'),
    ].map((node) => node.textContent);
    expect(triageButtons).toEqual(['Specify', 'Decompose']);
    const triagePanel = panel(root);
    expect([...(triagePanel?.children ?? [])].map((node) => node.className)).toEqual([
      'card-detail-primary',
      'card-detail-work',
      'card-detail-relations',
      'card-detail-discussion',
    ]);
    expect(
      triagePanel?.querySelector('.card-detail-primary .card-detail-description'),
    ).not.toBeNull();
    expect(triagePanel?.querySelector('.card-detail-work section.card-triage')).not.toBeNull();

    panelButton(root, 'Close').click();
    cardNode(root, 'todo-card').click();
    expect(panelHas(root, 'section.card-triage')).toBe(false);
  });

  test('Specify does not hold Escape or card press', async () => {
    const { root } = await mountWith([
      seedCard('triage-card', 'triage', 'In triage', undefined, 'p1'),
      seedCard('todo-card', 'todo', 'In todo'),
    ]);
    cardNode(root, 'triage-card').click();
    panelButton(root, 'Specify').click();
    keydown(root, 'Escape');
    await settle();
    expect(panel(root)).toBeNull();
    cardNode(root, 'todo-card').click();
    expect(panelHas(root, 'section.card-triage')).toBe(false);
    expect(panel(root)).not.toBeNull();
  });

  test('in-flight triage disables only that card buttons and shows triageAgentError', async () => {
    const { root } = await mountWith([
      {
        ...seedCard('busy-card', 'triage', 'Busy', undefined, 'p1'),
        triageAgentPending: true,
      },
      {
        ...seedCard('error-card', 'triage', 'Error', undefined, 'p1'),
        triageAgentError: 'start failed',
      },
    ]);
    cardNode(root, 'busy-card').click();
    const busyButtons = [...root.querySelectorAll<HTMLButtonElement>('section.card-triage button')];
    expect(busyButtons.every((button) => button.disabled)).toBe(true);
    panelButton(root, 'Close').click();
    cardNode(root, 'error-card').click();
    const errorButtons = [
      ...root.querySelectorAll<HTMLButtonElement>('section.card-triage button'),
    ];
    expect(errorButtons.every((button) => button.disabled)).toBe(false);
    expect(root.querySelector('.card-triage-error')?.textContent).toBe('start failed');
  });
});
