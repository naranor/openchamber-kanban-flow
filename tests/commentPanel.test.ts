import { beforeAll, describe, expect, spyOn, test } from 'bun:test';
import { GUEST_STORAGE_VALUE_BYTES } from '@openchamber/sdk';
import { type BoardState, type CardComment, createEmptyBoard } from '../src/domain/index.ts';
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
  boardWithLabel,
  counterDeps,
  type Deferred,
  deferred,
  fakeHost,
  seedCard,
} from './support/host.ts';
import {
  addParentTrigger,
  cardNode,
  columnNode,
  commentButton,
  commentButtons,
  commentField,
  commentSection,
  declarationsOf,
  dragEvent,
  dragStub,
  mountBoard,
  panel,
  panelButton,
  panelButtons,
  panelField,
  pickAddParent,
  removeParentButton,
  sessionSection,
  setField,
} from './support/panel.ts';

beforeAll(installDom);

interface Harness {
  readonly root: HTMLElement;
  readonly renderer: SurfaceRenderer;
  readonly handlers: BoardHandlers;
  readonly commentCalls: Array<{ cardId: string; text: string }>;
  readonly labelCalls: string[];
  readonly linkCalls: Array<{ childId: string; parentId: string }>;
  readonly unlinkCalls: Array<{ childId: string; parentId: string }>;
  readonly commentGates: Array<Deferred<BoardState>>;
  readonly labelGates: Array<Deferred<BoardState>>;
  readonly linkGates: Array<Deferred<BoardState>>;
  readonly unlinkGates: Array<Deferred<BoardState>>;
  readonly createGates: Array<Deferred<BoardState>>;
  readonly editGates: Array<Deferred<BoardState>>;
  readonly moveGates: Array<Deferred<BoardState>>;
}

function setup(board: BoardState): Harness {
  const root = rootWithId();
  const renderer = new SurfaceRenderer(root, 'page');
  const commentCalls: Harness['commentCalls'] = [];
  const labelCalls: string[] = [];
  const linkCalls: Harness['linkCalls'] = [];
  const unlinkCalls: Harness['unlinkCalls'] = [];
  const commentGates: Harness['commentGates'] = [];
  const labelGates: Harness['labelGates'] = [];
  const linkGates: Harness['linkGates'] = [];
  const unlinkGates: Harness['unlinkGates'] = [];
  const createGates: Harness['createGates'] = [];
  const editGates: Harness['editGates'] = [];
  const moveGates: Harness['moveGates'] = [];
  const hold = (gates: Array<Deferred<BoardState>>): Promise<BoardState> => {
    const gate = deferred<BoardState>();
    gates.push(gate);
    return gate.promise;
  };
  const handlers: BoardHandlers = {
    ...UNUSED_HANDLERS,
    onCreateCard: () => hold(createGates),
    onUpdateCard: () => hold(editGates),
    onMoveCard: () => hold(moveGates),
    onAddComment: (cardId, text) => {
      commentCalls.push({ cardId, text });
      return hold(commentGates);
    },
    onSetUserLabel: (label) => {
      labelCalls.push(label);
      return hold(labelGates);
    },
    onLinkCardParent: (childId, parentId) => {
      linkCalls.push({ childId, parentId });
      return hold(linkGates);
    },
    onUnlinkCardParent: (childId, parentId) => {
      unlinkCalls.push({ childId, parentId });
      return hold(unlinkGates);
    },
  };
  renderer.renderBoard(board, handlers);
  return {
    root,
    renderer,
    handlers,
    commentCalls,
    labelCalls,
    linkCalls,
    unlinkCalls,
    commentGates,
    labelGates,
    linkGates,
    unlinkGates,
    createGates,
    editGates,
    moveGates,
  };
}

function gateAt(gates: Array<Deferred<BoardState>>, index: number): Deferred<BoardState> {
  const gate = gates[index];
  if (gate === undefined) {
    throw new Error(`gate ${String(index)} missing`);
  }
  return gate;
}

function isLoading(button: HTMLButtonElement): boolean {
  return button.getAttribute('data-loading') === 'true';
}

describe('comment feed layout and plain text rendering', () => {
  test('empty board paints filter bar and seven plus buttons only without comment controls', () => {
    const h = setup(createEmptyBoard());

    expect(
      [...h.root.querySelectorAll('.board-column-header button')].map((node) => node.textContent),
    ).toEqual(Array.from({ length: 7 }, () => '+'));
    expect(
      [...h.root.querySelectorAll('section.board-filters button')].map((node) => node.textContent),
    ).toEqual([
      '',
      'Loading projects...',
      'All tenants',
      'Clear filters',
      'Show archived',
      'Cancel',
      'Apply autonomy profile',
      'Save dispatcher settings',
    ]);
    expect(h.root.querySelectorAll('nav.board-switcher button')).toHaveLength(7);
    expect(commentSection(h.root)).toBeNull();
    expect(h.root.textContent?.toLowerCase().includes('comment')).toBe(false);
  });

  test('section appears after card-detail-move with empty state and Comment textarea rows=3', () => {
    const h = setup(boardWithLabel('Ann', seedCard('a', 'todo')));

    cardNode(h.root, 'a').click();

    const detail = panel(h.root);
    const children = [...(detail?.children ?? [])].map((node) => node.className);
    expect(children).toEqual([
      'card-detail-primary',
      'card-detail-work',
      'card-detail-relations',
      'card-detail-discussion',
    ]);
    expect(
      [...(detail?.querySelector('.card-detail-primary')?.children ?? [])].map(
        (node) => node.className,
      ),
    ).toEqual([
      'card-detail-title',
      'card-detail-priority',
      'card-detail-description',
      'card-detail-actions',
      'card-detail-move',
    ]);
    expect(
      [...(detail?.querySelector('.card-detail-work')?.children ?? [])].map(
        (node) => node.className,
      ),
    ).toEqual(['card-assignee', 'card-schedule']);
    expect(
      [...(detail?.querySelector('.card-detail-relations')?.children ?? [])].map(
        (node) => node.className,
      ),
    ).toEqual(['card-dependencies']);
    expect(
      [...(detail?.querySelector('.card-detail-discussion')?.children ?? [])].map(
        (node) => node.className,
      ),
    ).toEqual(['card-attachments', 'card-comments', 'card-events']);
    expect(sessionSection(h.root)).toBeNull();

    const readyHarness = setup(
      boardWithLabel('Ann', seedCard('r', 'ready', 'Ready', undefined, 'p1')),
    );
    cardNode(readyHarness.root, 'r').click();
    expect([...(panel(readyHarness.root)?.children ?? [])].map((node) => node.className)).toEqual([
      'card-detail-primary',
      'card-detail-work',
      'card-detail-relations',
      'card-detail-discussion',
    ]);
    expect(
      [...(panel(readyHarness.root)?.querySelector('.card-detail-work')?.children ?? [])].map(
        (node) => node.className,
      ),
    ).toEqual(['card-assignee', 'card-session', 'card-schedule']);
    panelButton(readyHarness.root, 'Edit').click();
    expect(sessionSection(readyHarness.root)).toBeNull();
    const commentsEl = commentSection(h.root);
    expect([...(commentsEl?.children ?? [])].map((node) => node.className)).toEqual([
      'card-comments-title',
      'card-comment-list',
      'card-comment-as',
      'card-comment-compose',
    ]);
    expect(
      [...(commentsEl?.querySelector('.card-comment-compose')?.children ?? [])].map(
        (node) => node.className,
      ),
    ).toEqual(['oc-sdk oc-sdk-field', 'card-comment-actions']);
    expect(commentsEl?.querySelector('.card-comments-title')?.textContent).toBe('Comments 0');
    expect(commentsEl?.querySelector('.card-comment-list .card-comment-empty')?.textContent).toBe(
      'No comments yet',
    );
    const field = commentField(h.root, 'Comment');
    expect(field.tagName).toBe('TEXTAREA');
    expect(Number((field as HTMLTextAreaElement).rows)).toBe(3);
  });

  test('renders comments in order with plain-text escaping and ISO time element without authorKind', () => {
    const comments: CardComment[] = [
      { author: 'Ann', authorKind: 'human', text: '<b>x</b>', createdAtIso: 'T1' },
      { author: '<i>Bob</i>', authorKind: 'human', text: 'second', createdAtIso: 'T2' },
    ];
    const h = setup(boardWithLabel('Ann', seedCard('a', 'todo', 'Title a', comments)));

    cardNode(h.root, 'a').click();

    const section = commentSection(h.root);
    expect(section?.querySelector('.card-comments-title')?.textContent).toBe('Comments 2');
    const items = [...(section?.querySelectorAll('.card-comment') ?? [])];
    expect(items).toHaveLength(2);
    expect(items[0]?.querySelector('.card-comment-author')?.textContent).toBe('Ann');
    const time0 = items[0]?.querySelector('time.card-comment-time');
    expect(time0?.getAttribute('datetime')).toBe('T1');
    expect(time0?.textContent).toBe('T1');
    expect(items[0]?.querySelector('.card-comment-text')?.textContent).toBe('<b>x</b>');
    expect(items[0]?.querySelector('b')).toBeNull();

    expect(items[1]?.querySelector('.card-comment-author')?.textContent).toBe('<i>Bob</i>');
    expect(items[1]?.querySelector('i')).toBeNull();
    expect(items[1]?.querySelector('.card-comment-text')?.textContent).toBe('second');
    expect(section?.textContent).not.toContain('human');
  });
});

describe('name form, composer, and errors', () => {
  test('comment and name errors are alerts described by their fields', async () => {
    const commentFake = fakeHost(
      new Map([
        [BOARD_STORAGE_KEY, serializeBoardState(boardWithLabel('Ann', seedCard('a', 'todo')))],
      ]),
    );
    const commentMounted = await mountBoard(commentFake, counterDeps());
    cardNode(commentMounted.root, 'a').click();
    setField(commentField(commentMounted.root, 'Comment'), '   ');
    commentButton(commentMounted.root, 'Send').click();
    await settle();
    const commentError = commentMounted.root.querySelector<HTMLElement>('div.card-comment-error');
    const commentInput = commentField(commentMounted.root, 'Comment');
    expect(commentError?.textContent).toBe('Comment text is required');
    expect(commentError?.getAttribute('role')).toBe('alert');
    expect(commentInput.getAttribute('aria-invalid')).toBe('true');
    expect(commentInput.getAttribute('aria-describedby')).toBe(commentError?.id ?? '');

    const nameFake = fakeHost(
      new Map([[BOARD_STORAGE_KEY, serializeBoardState(boardOf(seedCard('b', 'todo')))]]),
    );
    const nameMounted = await mountBoard(nameFake, counterDeps());
    cardNode(nameMounted.root, 'b').click();
    setField(commentField(nameMounted.root, 'Your name'), '   ');
    commentButton(nameMounted.root, 'Save name').click();
    await settle();
    const nameError = nameMounted.root.querySelector<HTMLElement>('div.card-comment-name-error');
    const nameInput = commentField(nameMounted.root, 'Your name');
    expect(nameError?.textContent).toBe('User label is required');
    expect(nameError?.getAttribute('role')).toBe('alert');
    expect(nameInput.getAttribute('aria-invalid')).toBe('true');
    expect(nameInput.getAttribute('aria-describedby')).toBe(nameError?.id ?? '');
  });

  test('unset label shows name form without Cancel, shows domain error, then transitions to composer', async () => {
    const fake = fakeHost(
      new Map([[BOARD_STORAGE_KEY, serializeBoardState(boardOf(seedCard('a', 'todo')))]]),
    );
    const { root } = await mountBoard(fake, counterDeps());

    cardNode(root, 'a').click();

    expect([...(commentSection(root)?.children ?? [])].map((node) => node.className)).toEqual([
      'card-comments-title',
      'card-comment-list',
      'card-comment-name',
    ]);
    expect(commentButtons(root)).toEqual(['Save name']);
    expect(() => commentField(root, 'Comment')).toThrow();
    expect(commentField(root, 'Your name').value).toBe('');

    const nameFieldBefore = commentField(root, 'Your name');
    setField(nameFieldBefore, '   ');
    expect(commentField(root, 'Your name')).toBe(nameFieldBefore);
    commentButton(root, 'Save name').click();
    await settle();
    expect(
      [...(commentSection(root)?.querySelector('.card-comment-name')?.children ?? [])].map(
        (node) => node.className,
      ),
    ).toEqual(['oc-sdk oc-sdk-field', 'card-comment-name-error', 'card-comment-name-actions']);
    expect(commentSection(root)?.querySelector('div.card-comment-name-error')?.textContent).toBe(
      'User label is required',
    );
    expect(fake.setCalls).toBe(0);

    setField(commentField(root, 'Your name'), 'Ann');
    commentButton(root, 'Save name').click();
    await settle();

    expect(fake.setCalls).toBe(0);
    expect(commentSection(root)?.querySelector('span.card-comment-as-text')?.textContent).toBe(
      'Commenting as Ann',
    );
    expect(commentButtons(root)).toEqual(['Change name', 'Send']);
    expect(commentField(root, 'Comment').value).toBe('');
  });

  test('name save shows busy state and handles Error and non-Error rejections', async () => {
    for (const testCase of [
      { reason: new Error('boom'), expected: 'boom' },
      { reason: 7, expected: '7' },
    ]) {
      const h = setup(boardWithLabel('Ann', seedCard('a', 'todo')));
      cardNode(h.root, 'a').click();
      commentButton(h.root, 'Change name').click();
      setField(commentField(h.root, 'Your name'), 'Bob');

      commentButton(h.root, 'Save name').click();
      commentButton(h.root, 'Save name').click();

      expect(h.labelCalls).toEqual(['Bob']);
      expect(commentField(h.root, 'Your name').disabled).toBe(true);
      expect(isLoading(commentButton(h.root, 'Save name'))).toBe(true);
      expect(commentButton(h.root, 'Cancel').disabled).toBe(true);

      gateAt(h.labelGates, 0).reject(testCase.reason);
      await settle();

      expect(
        commentSection(h.root)?.querySelector('div.card-comment-name-error')?.textContent,
      ).toBe(testCase.expected);
      expect(commentField(h.root, 'Your name').value).toBe('Bob');
      expect(isLoading(commentButton(h.root, 'Save name'))).toBe(false);
    }
  });

  test('send comment disables controls while busy, clears draft on resolve, and shows errors on reject', async () => {
    const h = setup(boardWithLabel('Ann', seedCard('a', 'todo')));
    cardNode(h.root, 'a').click();
    const commentFieldBefore = commentField(h.root, 'Comment');
    setField(commentFieldBefore, 'Hi');
    expect(commentField(h.root, 'Comment')).toBe(commentFieldBefore);

    commentButton(h.root, 'Send').click();
    commentButton(h.root, 'Send').click();

    expect(h.commentCalls).toEqual([{ cardId: 'a', text: 'Hi' }]);
    expect(isLoading(commentButton(h.root, 'Send'))).toBe(true);
    expect(commentField(h.root, 'Comment').disabled).toBe(true);
    expect(commentButton(h.root, 'Change name').disabled).toBe(true);

    const nextBoard = boardWithLabel(
      'Ann',
      seedCard('a', 'todo', 'a', [
        { author: 'Ann', authorKind: 'human', text: 'Hi', createdAtIso: 'T1' },
      ]),
    );
    gateAt(h.commentGates, 0).resolve(nextBoard);
    await settle();

    expect(commentField(h.root, 'Comment').value).toBe('');
    expect(isLoading(commentButton(h.root, 'Send'))).toBe(false);
    expect(commentSection(h.root)?.querySelector('.card-comment-text')?.textContent).toBe('Hi');

    for (const testCase of [
      { reason: new Error('boom'), expected: 'boom' },
      { reason: 7, expected: '7' },
    ]) {
      const rejectHarness = setup(boardWithLabel('Ann', seedCard('a', 'todo')));
      cardNode(rejectHarness.root, 'a').click();
      setField(commentField(rejectHarness.root, 'Comment'), 'Draft text');
      commentButton(rejectHarness.root, 'Send').click();
      gateAt(rejectHarness.commentGates, 0).reject(testCase.reason);
      await settle();

      expect(
        commentSection(rejectHarness.root)?.querySelector('div.card-comment-error')?.textContent,
      ).toBe(testCase.expected);
      expect(commentField(rejectHarness.root, 'Comment').value).toBe('Draft text');
      expect(isLoading(commentButton(rejectHarness.root, 'Send'))).toBe(false);
    }
  });

  test('blank comment draft, stale card/label errors, and oversize board show domain errors in UI', async () => {
    const fake = fakeHost(
      new Map([
        [BOARD_STORAGE_KEY, serializeBoardState(boardWithLabel('Ann', seedCard('a', 'todo')))],
      ]),
    );
    const { root } = await mountBoard(fake, counterDeps());
    cardNode(root, 'a').click();

    setField(commentField(root, 'Comment'), '   ');
    commentButton(root, 'Send').click();
    await settle();
    expect(
      [...(commentSection(root)?.querySelector('.card-comment-compose')?.children ?? [])].map(
        (node) => node.className,
      ),
    ).toEqual(['oc-sdk oc-sdk-field', 'card-comment-error', 'card-comment-actions']);
    expect(commentSection(root)?.querySelector('div.card-comment-error')?.textContent).toBe(
      'Comment text is required',
    );
    expect(isLoading(commentButton(root, 'Send'))).toBe(false);
    expect(fake.setCalls).toBe(0);

    setField(commentField(root, 'Comment'), 'Keep me');
    fake.nextServiceRequest(async () => ({
      status: 400,
      body: JSON.stringify({ error: 'User label is not set' }),
    }));
    commentButton(root, 'Send').click();
    await settle();
    expect(commentSection(root)?.querySelector('div.card-comment-error')?.textContent).toBe(
      'User label is not set',
    );
    expect(isLoading(commentButton(root, 'Send'))).toBe(false);
    expect(commentField(root, 'Comment').value).toBe('Keep me');

    fake.nextServiceRequest(async () => ({
      status: 404,
      body: JSON.stringify({ error: 'Card not found: a' }),
    }));
    commentButton(root, 'Send').click();
    await settle();
    expect(commentSection(root)?.querySelector('div.card-comment-error')?.textContent).toBe(
      'Card not found: a',
    );
    expect(isLoading(commentButton(root, 'Send'))).toBe(false);
    expect(commentField(root, 'Comment').value).toBe('Keep me');

    setField(commentField(root, 'Comment'), 'z'.repeat(GUEST_STORAGE_VALUE_BYTES));
    commentButton(root, 'Send').click();
    await settle();
    expect(commentSection(root)?.querySelector('div.card-comment-error')).toBeNull();
    expect(fake.setCalls).toBe(0);
    expect(isLoading(commentButton(root, 'Send'))).toBe(false);
    expect(fake.serviceBoard()?.tasks[0]?.comments?.at(-1)?.text.length).toBe(
      GUEST_STORAGE_VALUE_BYTES,
    );
  });

  test('gone panel still repaints on resolve, and reopening before settle is not busy', async () => {
    const h = setup(boardWithLabel('Ann', seedCard('a', 'todo')));
    cardNode(h.root, 'a').click();
    setField(commentField(h.root, 'Comment'), 'Hello');
    commentButton(h.root, 'Send').click();
    panelButton(h.root, 'Close').click();

    cardNode(h.root, 'a').click();
    expect(isLoading(commentButton(h.root, 'Send'))).toBe(false);

    panelButton(h.root, 'Close').click();
    gateAt(h.commentGates, 0).resolve(
      boardWithLabel(
        'Ann',
        seedCard('a', 'todo', 'a', [
          { author: 'Ann', authorKind: 'human', text: 'Hello', createdAtIso: 'T1' },
        ]),
      ),
    );
    await settle();

    expect(panel(h.root)).toBeNull();
    cardNode(h.root, 'a').click();
    expect(commentSection(h.root)?.querySelector('.card-comment-text')?.textContent).toBe('Hello');
    expect(commentSection(h.root)?.querySelector('div.card-comment-error')).toBeNull();
    expect(commentField(h.root, 'Comment').value).toBe('');
  });

  test('stale caption writes stored label and refreshes caption on resolve', async () => {
    const fake = fakeHost(
      new Map([
        [BOARD_STORAGE_KEY, serializeBoardState(boardWithLabel('A', seedCard('a', 'todo')))],
      ]),
    );
    const { root } = await mountBoard(fake, counterDeps());
    cardNode(root, 'a').click();
    expect(commentSection(root)?.querySelector('.card-comment-as-text')?.textContent).toBe(
      'Commenting as A',
    );

    commentButton(root, 'Change name').click();
    setField(commentField(root, 'Your name'), 'B');
    commentButton(root, 'Save name').click();
    await settle();
    setField(commentField(root, 'Comment'), 'Hi');
    commentButton(root, 'Send').click();
    await settle();

    expect(commentSection(root)?.querySelector('.card-comment-author')?.textContent).toBe('B');
    expect(commentSection(root)?.querySelector('.card-comment-as-text')?.textContent).toBe(
      'Commenting as B',
    );
  });

  test('Change name, Cancel, and Save name update composer without changing past comment authors', async () => {
    const fake = fakeHost(
      new Map([
        [
          BOARD_STORAGE_KEY,
          serializeBoardState(
            boardWithLabel(
              'Ann',
              seedCard('a', 'todo', 'a', [
                { author: 'Ann', authorKind: 'human', text: 'Old', createdAtIso: 'T0' },
              ]),
            ),
          ),
        ],
      ]),
    );
    const { root } = await mountBoard(fake, counterDeps());
    cardNode(root, 'a').click();

    commentButton(root, 'Change name').click();
    expect(commentField(root, 'Your name').value).toBe('Ann');
    expect(commentButtons(root)).toEqual(['Save name', 'Cancel']);

    setField(commentField(root, 'Your name'), 'Temporary');
    commentButton(root, 'Cancel').click();
    expect(commentSection(root)?.querySelector('.card-comment-as-text')?.textContent).toBe(
      'Commenting as Ann',
    );
    expect(commentSection(root)?.querySelector('div.card-comment-name-error')).toBeNull();

    commentButton(root, 'Change name').click();
    setField(commentField(root, 'Your name'), 'Bob');
    commentButton(root, 'Save name').click();
    await settle();

    expect(commentSection(root)?.querySelector('.card-comment-as-text')?.textContent).toBe(
      'Commenting as Bob',
    );
    expect(commentSection(root)?.querySelector('.card-comment-author')?.textContent).toBe('Ann');
  });
});

describe('cross-pane behavior, drafts, and reset rules', () => {
  test('Edit during busy Send or Save name preserves edit draft and shows comment/name errors after Cancel', async () => {
    const h1 = setup(boardWithLabel('Ann', seedCard('a', 'todo')));
    cardNode(h1.root, 'a').click();
    setField(commentField(h1.root, 'Comment'), 'Hi');
    commentButton(h1.root, 'Send').click();
    panelButton(h1.root, 'Edit').click();
    expect(panelButtons(h1.root)).toEqual(['Save', 'Cancel']);
    expect(commentSection(h1.root)).toBeNull();

    gateAt(h1.commentGates, 0).reject(new Error('send fail'));
    await settle();
    expect(panelButtons(h1.root)).toEqual(['Save', 'Cancel']);
    panelButton(h1.root, 'Cancel').click();
    expect(commentSection(h1.root)?.querySelector('div.card-comment-error')?.textContent).toBe(
      'send fail',
    );

    const h2 = setup(boardWithLabel('Ann', seedCard('a', 'todo')));
    cardNode(h2.root, 'a').click();
    setField(commentField(h2.root, 'Comment'), 'Hi');
    commentButton(h2.root, 'Send').click();
    panelButton(h2.root, 'Edit').click();
    setField(panelField(h2.root, 'Title'), 'Draft');
    gateAt(h2.commentGates, 0).resolve(
      boardWithLabel(
        'Ann',
        seedCard('a', 'todo', 'a', [
          { author: 'Ann', authorKind: 'human', text: 'Hi', createdAtIso: 'T1' },
        ]),
      ),
    );
    await settle();
    expect(panelField(h2.root, 'Title').value).toBe('Draft');
    panelButton(h2.root, 'Cancel').click();
    expect(commentSection(h2.root)?.querySelector('.card-comment-text')?.textContent).toBe('Hi');

    const h3 = setup(boardOf(seedCard('a', 'todo')));
    cardNode(h3.root, 'a').click();
    setField(commentField(h3.root, 'Your name'), 'Bob');
    commentButton(h3.root, 'Save name').click();
    panelButton(h3.root, 'Edit').click();
    expect(panelButtons(h3.root)).toEqual(['Save', 'Cancel']);
    gateAt(h3.labelGates, 0).reject(new Error('name fail'));
    await settle();
    panelButton(h3.root, 'Cancel').click();
    expect(commentSection(h3.root)?.querySelector('div.card-comment-name-error')?.textContent).toBe(
      'name fail',
    );
  });

  test('Edit clears only detail.error and keeps commentError and nameError across edit mode', async () => {
    // Pass 1: preserve commentError in composer across Edit -> Save fail -> Cancel -> Edit -> Cancel.
    const hComment = setup(boardWithLabel('Ann', seedCard('a', 'todo')));
    cardNode(hComment.root, 'a').click();
    commentButton(hComment.root, 'Send').click();
    gateAt(hComment.commentGates, 0).reject(new Error('Comment text is required'));
    await settle();

    panelButton(hComment.root, 'Edit').click();
    setField(panelField(hComment.root, 'Title'), '');
    panelButton(hComment.root, 'Save').click();
    gateAt(hComment.editGates, 0).reject(new Error('Card title is required'));
    await settle();
    expect(panel(hComment.root)?.querySelector('.card-detail-error')?.textContent).toBe(
      'Card title is required',
    );

    panelButton(hComment.root, 'Cancel').click();
    expect(
      commentSection(hComment.root)?.querySelector('div.card-comment-error')?.textContent,
    ).toBe('Comment text is required');
    panelButton(hComment.root, 'Edit').click();
    expect(panel(hComment.root)?.querySelector('.card-detail-error')).toBeNull();
    panelButton(hComment.root, 'Cancel').click();
    expect(
      commentSection(hComment.root)?.querySelector('div.card-comment-error')?.textContent,
    ).toBe('Comment text is required');

    // Pass 2: preserve nameError in name form across Edit -> Cancel.
    const hName = setup(boardWithLabel('Ann', seedCard('a', 'todo')));
    cardNode(hName.root, 'a').click();
    commentButton(hName.root, 'Change name').click();
    setField(commentField(hName.root, 'Your name'), '  ');
    commentButton(hName.root, 'Save name').click();
    gateAt(hName.labelGates, 0).reject(new Error('User label is required'));
    await settle();

    panelButton(hName.root, 'Edit').click();
    setField(panelField(hName.root, 'Title'), '');
    panelButton(hName.root, 'Save').click();
    gateAt(hName.editGates, 0).reject(new Error('Card title is required'));
    await settle();

    panelButton(hName.root, 'Cancel').click();
    expect(
      commentSection(hName.root)?.querySelector('div.card-comment-name-error')?.textContent,
    ).toBe('User label is required');
    panelButton(hName.root, 'Edit').click();
    expect(panel(hName.root)?.querySelector('.card-detail-error')).toBeNull();
    panelButton(hName.root, 'Cancel').click();
    expect(
      commentSection(hName.root)?.querySelector('div.card-comment-name-error')?.textContent,
    ).toBe('User label is required');
  });

  test('busy Send does not block create form, Edit, Close, Move to, drag, and keeps form + prompt on resolve', async () => {
    const h = setup(boardWithLabel('Ann', seedCard('a', 'todo'), seedCard('b', 'todo')));
    columnNode(h.root, 'todo')
      .querySelector<HTMLButtonElement>('.board-column-header button')
      ?.click();
    const formInput = h.root.querySelector<HTMLInputElement>('.board-card-form input');
    if (formInput === null) {
      throw new Error('form input missing');
    }
    formInput.value = 'new';
    formInput.dispatchEvent(inputEvent());
    cardNode(h.root, 'a').click();
    panelButton(h.root, 'Move to Done').click();
    setField(commentField(h.root, 'Comment'), 'Hi');

    commentButton(h.root, 'Send').click();

    expect(
      [...h.root.querySelectorAll<HTMLButtonElement>('.board-card-form button')].every(
        (node) => !node.disabled,
      ),
    ).toBe(true);
    expect(panelButton(h.root, 'Edit').disabled).toBe(false);
    expect(panelButton(h.root, 'Close').disabled).toBe(false);
    expect(panelButton(h.root, 'Move to Ready').disabled).toBe(false);

    const stub = dragStub();
    cardNode(h.root, 'b').dispatchEvent(dragEvent('dragstart', stub));
    const overEvent = dragEvent('dragover', stub);
    columnNode(h.root, 'ready').dispatchEvent(overEvent);
    expect(overEvent.defaultPrevented).toBe(true);

    gateAt(h.commentGates, 0).resolve(
      boardWithLabel(
        'Ann',
        seedCard('a', 'todo', 'a', [
          { author: 'Ann', authorKind: 'human', text: 'Hi', createdAtIso: 'T1' },
        ]),
        seedCard('b', 'todo'),
      ),
    );
    await settle();

    expect(h.root.querySelector<HTMLInputElement>('.board-card-form input')?.value).toBe('new');
    expect(h.root.querySelector('.card-complete-prompt-title')?.textContent).toBe(
      'Complete card: a',
    );

    commentButton(h.root, 'Change name').click();
    setField(commentField(h.root, 'Your name'), 'Bob');
    commentButton(h.root, 'Save name').click();
    gateAt(h.labelGates, 0).resolve(
      boardWithLabel('Bob', seedCard('a', 'todo'), seedCard('b', 'todo')),
    );
    await settle();

    expect(h.root.querySelector('.card-complete-prompt-title')?.textContent).toBe(
      'Complete card: a',
    );
  });

  test('busy Send and Save name do not block Add parent or dependency Remove controls', async () => {
    const h = setup(
      boardWithLabel(
        'Ann',
        seedCard('a', 'todo', 'A', undefined, undefined, ['b']),
        seedCard('b', 'done', 'B'),
        seedCard('c', 'todo', 'C'),
      ),
    );
    cardNode(h.root, 'a').click();
    setField(commentField(h.root, 'Comment'), 'Hi');
    commentButton(h.root, 'Send').click();

    expect(addParentTrigger(h.root).disabled).toBe(false);
    expect(removeParentButton(h.root, 'b').disabled).toBe(false);
    pickAddParent(h.root, 'c');
    expect(h.linkCalls).toEqual([{ childId: 'a', parentId: 'c' }]);
    gateAt(h.linkGates, 0).reject(new Error('link boom'));
    await settle();

    removeParentButton(h.root, 'b').click();
    expect(h.unlinkCalls).toEqual([{ childId: 'a', parentId: 'b' }]);
    gateAt(h.unlinkGates, 0).reject(new Error('unlink boom'));
    await settle();

    gateAt(h.commentGates, 0).reject(new Error('send done'));
    await settle();

    commentButton(h.root, 'Change name').click();
    setField(commentField(h.root, 'Your name'), 'Bob');
    commentButton(h.root, 'Save name').click();
    expect(addParentTrigger(h.root).disabled).toBe(false);
    expect(removeParentButton(h.root, 'b').disabled).toBe(false);
    pickAddParent(h.root, 'c');
    expect(h.linkCalls).toHaveLength(2);
    gateAt(h.linkGates, 1).reject(new Error('link boom 2'));
    await settle();
    gateAt(h.labelGates, 0).reject(new Error('label done'));
    await settle();
  });

  test('card press holds panel for drafts/busy/editing and switches when empty or only error', async () => {
    const h = setup(boardWithLabel('Ann', seedCard('a', 'todo'), seedCard('b', 'todo')));
    cardNode(h.root, 'a').click();

    // Whitespace draft holds panel.
    setField(commentField(h.root, 'Comment'), '   ');
    cardNode(h.root, 'b').click();
    expect(panel(h.root)?.getAttribute('data-card-id')).toBe('a');

    // Empty comment draft + error alone does not hold panel.
    setField(commentField(h.root, 'Comment'), '');
    commentButton(h.root, 'Send').click();
    gateAt(h.commentGates, 0).reject(new Error('err'));
    await settle();
    cardNode(h.root, 'b').click();
    expect(panel(h.root)?.getAttribute('data-card-id')).toBe('b');

    // Busy Send with prior commentError: Close drops draft, error, and busy flag.
    cardNode(h.root, 'a').click();
    setField(commentField(h.root, 'Comment'), 'ErrDraft');
    commentButton(h.root, 'Send').click();
    gateAt(h.commentGates, 1).reject(new Error('send err'));
    await settle();
    expect(commentSection(h.root)?.querySelector('div.card-comment-error')?.textContent).toBe(
      'send err',
    );
    commentButton(h.root, 'Send').click();
    cardNode(h.root, 'b').click();
    expect(panel(h.root)?.getAttribute('data-card-id')).toBe('a');

    panelButton(h.root, 'Close').click();
    cardNode(h.root, 'a').click();
    expect(commentField(h.root, 'Comment').value).toBe('');
    expect(commentSection(h.root)?.querySelector('div.card-comment-error')).toBeNull();
    expect(isLoading(commentButton(h.root, 'Send'))).toBe(false);

    // nameEditing with nameDraft, nameError, and busy Save name: Close drops all of them.
    commentButton(h.root, 'Change name').click();
    setField(commentField(h.root, 'Your name'), '');
    cardNode(h.root, 'b').click();
    expect(panel(h.root)?.getAttribute('data-card-id')).toBe('a');

    setField(commentField(h.root, 'Your name'), 'Tmp');
    commentButton(h.root, 'Save name').click();
    gateAt(h.labelGates, 0).reject(new Error('name err'));
    await settle();
    expect(commentSection(h.root)?.querySelector('div.card-comment-name-error')?.textContent).toBe(
      'name err',
    );
    commentButton(h.root, 'Save name').click();
    // nameBusy holds panel on card press until Close drops all drafts, errors, and busy flags.
    cardNode(h.root, 'b').click();
    expect(panel(h.root)?.getAttribute('data-card-id')).toBe('a');
    panelButton(h.root, 'Close').click();

    cardNode(h.root, 'a').click();
    expect(commentButtons(h.root)).toEqual(['Change name', 'Send']);
    expect(commentSection(h.root)?.querySelector('div.card-comment-name-error')).toBeNull();
    expect(isLoading(commentButton(h.root, 'Send'))).toBe(false);

    // Unset userLabel: empty nameDraft switches on card press; non-empty nameDraft holds panel.
    const hUnset = setup(boardOf(seedCard('a', 'todo'), seedCard('b', 'todo')));
    cardNode(hUnset.root, 'a').click();
    cardNode(hUnset.root, 'b').click();
    expect(panel(hUnset.root)?.getAttribute('data-card-id')).toBe('b');

    setField(commentField(hUnset.root, 'Your name'), 'Bo');
    cardNode(hUnset.root, 'a').click();
    expect(panel(hUnset.root)?.getAttribute('data-card-id')).toBe('b');

    // nameBusy on unset label also holds panel on card press.
    commentButton(hUnset.root, 'Save name').click();
    cardNode(hUnset.root, 'a').click();
    expect(panel(hUnset.root)?.getAttribute('data-card-id')).toBe('b');
  });

  test('renderBoard preserves commentBusy, commentError, nameEditing, nameError, and shown nameDraft', async () => {
    const h = setup(boardWithLabel('Ann', seedCard('a', 'todo')));
    cardNode(h.root, 'a').click();
    setField(commentField(h.root, 'Comment'), 'Draft');
    commentButton(h.root, 'Send').click();
    h.renderer.renderBoard(
      boardWithLabel('Ann', seedCard('a', 'todo', 'Updated title')),
      h.handlers,
    );
    expect(panel(h.root)?.querySelector('.card-detail-title')?.textContent).toBe('Updated title');
    expect(isLoading(commentButton(h.root, 'Send'))).toBe(true);
    expect(commentField(h.root, 'Comment').value).toBe('Draft');

    const hErr = setup(boardWithLabel('Ann', seedCard('a', 'todo')));
    cardNode(hErr.root, 'a').click();
    commentButton(hErr.root, 'Send').click();
    gateAt(hErr.commentGates, 0).reject(new Error('keep error'));
    await settle();
    hErr.renderer.renderBoard(
      boardWithLabel('Ann', seedCard('a', 'todo', 'Renamed')),
      hErr.handlers,
    );
    expect(panel(hErr.root)?.querySelector('.card-detail-title')?.textContent).toBe('Renamed');
    expect(commentSection(hErr.root)?.querySelector('div.card-comment-error')?.textContent).toBe(
      'keep error',
    );

    const hName = setup(boardWithLabel('Ann', seedCard('a', 'todo')));
    cardNode(hName.root, 'a').click();
    commentButton(hName.root, 'Change name').click();
    setField(commentField(hName.root, 'Your name'), 'Bob');
    commentButton(hName.root, 'Save name').click();
    gateAt(hName.labelGates, 0).reject(new Error('keep name error'));
    await settle();
    hName.renderer.renderBoard(
      boardWithLabel('Ann', seedCard('a', 'todo', 'Renamed')),
      hName.handlers,
    );
    expect(panel(hName.root)?.querySelector('.card-detail-title')?.textContent).toBe('Renamed');
    expect(commentButtons(hName.root)).toEqual(['Save name', 'Cancel']);
    expect(commentField(hName.root, 'Your name').value).toBe('Bob');
    expect(
      commentSection(hName.root)?.querySelector('div.card-comment-name-error')?.textContent,
    ).toBe('keep name error');
  });

  test('hidden comment draft when userLabel is removed holds panel and returns after Save name', async () => {
    const h = setup(boardWithLabel('Ann', seedCard('a', 'todo'), seedCard('b', 'todo')));
    cardNode(h.root, 'a').click();
    setField(commentField(h.root, 'Comment'), 'Hi');

    h.renderer.renderBoard(boardOf(seedCard('a', 'todo'), seedCard('b', 'todo')), h.handlers);
    expect(commentButtons(h.root)).toEqual(['Save name']);

    cardNode(h.root, 'b').click();
    expect(panel(h.root)?.getAttribute('data-card-id')).toBe('a');

    setField(commentField(h.root, 'Your name'), 'Ann');
    commentButton(h.root, 'Save name').click();
    gateAt(h.labelGates, 0).resolve(
      boardWithLabel('Ann', seedCard('a', 'todo'), seedCard('b', 'todo')),
    );
    await settle();
    expect(commentField(h.root, 'Comment').value).toBe('Hi');
  });

  test('paint-time reset clears hidden nameDraft and nameError when another load sets userLabel', async () => {
    const h = setup(boardOf(seedCard('a', 'todo'), seedCard('b', 'todo')));
    cardNode(h.root, 'a').click();
    setField(commentField(h.root, 'Your name'), 'Bo');

    h.renderer.renderBoard(
      boardWithLabel('Ann', seedCard('a', 'todo'), seedCard('b', 'todo')),
      h.handlers,
    );
    expect(commentSection(h.root)?.querySelector('.card-comment-as-text')?.textContent).toBe(
      'Commenting as Ann',
    );
    cardNode(h.root, 'b').click();
    expect(panel(h.root)?.getAttribute('data-card-id')).toBe('b');

    // Busy Save name keeps form painted until settle, and if it rejects after label arrived, resets error & draft.
    const hBusy = setup(boardOf(seedCard('a', 'todo'), seedCard('b', 'todo')));
    cardNode(hBusy.root, 'a').click();
    setField(commentField(hBusy.root, 'Your name'), 'Bo');
    commentButton(hBusy.root, 'Save name').click();
    hBusy.renderer.renderBoard(
      boardWithLabel('Ann', seedCard('a', 'todo'), seedCard('b', 'todo')),
      hBusy.handlers,
    );
    expect(commentButtons(hBusy.root)).toEqual(['Save name', 'Cancel']);
    expect(commentButton(hBusy.root, 'Cancel').disabled).toBe(true);

    gateAt(hBusy.labelGates, 0).reject(new Error('late error'));
    await settle();
    expect(commentSection(hBusy.root)?.querySelector('.card-comment-as-text')?.textContent).toBe(
      'Commenting as Ann',
    );
    expect(commentSection(hBusy.root)?.querySelector('div.card-comment-name-error')).toBeNull();
    cardNode(hBusy.root, 'b').click();
    expect(panel(hBusy.root)?.getAttribute('data-card-id')).toBe('b');
  });

  test('commentDraft, nameDraft, and nameEditing survive Edit then Cancel', () => {
    const h = setup(boardWithLabel('Ann', seedCard('a', 'todo')));
    cardNode(h.root, 'a').click();
    setField(commentField(h.root, 'Comment'), 'Hi');

    panelButton(h.root, 'Edit').click();
    expect(commentSection(h.root)).toBeNull();
    panelButton(h.root, 'Cancel').click();
    expect(commentField(h.root, 'Comment').value).toBe('Hi');

    commentButton(h.root, 'Change name').click();
    setField(commentField(h.root, 'Your name'), 'Bob');
    panelButton(h.root, 'Edit').click();
    expect(commentSection(h.root)).toBeNull();
    panelButton(h.root, 'Cancel').click();
    expect(commentField(h.root, 'Your name').value).toBe('Bob');
  });

  test('load removing card or load error drops drafts and busy send or save name resolves over error screen', async () => {
    const h1 = setup(boardWithLabel('Ann', seedCard('a', 'todo')));
    cardNode(h1.root, 'a').click();
    setField(commentField(h1.root, 'Comment'), 'Hi');
    h1.renderer.renderBoard(boardWithLabel('Ann'), h1.handlers);
    expect(panel(h1.root)).toBeNull();
    h1.renderer.renderBoard(boardWithLabel('Ann', seedCard('a', 'todo')), h1.handlers);
    expect(panel(h1.root)).toBeNull();

    for (const fail of [
      (r: SurfaceRenderer) => r.renderError('load boom', NO_RETRY),
      (r: SurfaceRenderer) => r.clear(),
    ]) {
      const hSend = setup(boardWithLabel('Ann', seedCard('a', 'todo')));
      cardNode(hSend.root, 'a').click();
      setField(commentField(hSend.root, 'Comment'), 'Hi');
      commentButton(hSend.root, 'Send').click();
      fail(hSend.renderer);
      expect(panel(hSend.root)).toBeNull();

      gateAt(hSend.commentGates, 0).resolve(boardWithLabel('Ann', seedCard('a', 'todo')));
      await settle();
      expect(hSend.root.querySelector('.board-columns')).not.toBeNull();
      expect(panel(hSend.root)).toBeNull();

      const hName = setup(boardOf(seedCard('a', 'todo')));
      cardNode(hName.root, 'a').click();
      setField(commentField(hName.root, 'Your name'), 'Ann');
      commentButton(hName.root, 'Save name').click();
      fail(hName.renderer);
      expect(panel(hName.root)).toBeNull();

      gateAt(hName.labelGates, 0).resolve(boardWithLabel('Ann', seedCard('a', 'todo')));
      await settle();
      expect(hName.root.querySelector('.board-columns')).not.toBeNull();
      expect(panel(hName.root)).toBeNull();
    }
  });
});

describe('both surfaces, comment source safety, no focus/scroll, and styles', () => {
  test('both surfaces paint comments identically', async () => {
    for (const entryPath of ['src/panel.ts', 'src/page.ts']) {
      const source = await Bun.file(entryPath).text();
      expect(source).toContain('createBoardReady');
      expect(source).toContain('SurfaceRenderer');
    }

    const store = new Map([
      [BOARD_STORAGE_KEY, serializeBoardState(boardOf(seedCard('a', 'todo')))],
    ]);
    const shared = { document: undefined as string | undefined, idCounter: 0 };
    const panelHost = fakeHost(store, [], { shared });
    const pageHost = fakeHost(store, [], { shared });
    const panelMounted = await mountBoard(panelHost, counterDeps());

    cardNode(panelMounted.root, 'a').click();
    setField(commentField(panelMounted.root, 'Your name'), 'PanelUser');
    commentButton(panelMounted.root, 'Save name').click();
    await settle();
    setField(commentField(panelMounted.root, 'Comment'), 'Note from panel');
    commentButton(panelMounted.root, 'Send').click();
    await settle();

    // Second surface reads the shared store, changes label, and appends its comment.
    const pageMounted = await mountBoard(pageHost, counterDeps());
    cardNode(pageMounted.root, 'a').click();
    commentButton(pageMounted.root, 'Change name').click();
    setField(commentField(pageMounted.root, 'Your name'), 'PageUser');
    commentButton(pageMounted.root, 'Save name').click();
    await settle();
    setField(commentField(pageMounted.root, 'Comment'), 'Note from page');
    commentButton(pageMounted.root, 'Send').click();
    await settle();

    expect(panelHost.setCalls).toBe(0);
    expect(pageHost.setCalls).toBe(0);
    expect(pageHost.serviceBoard()?.userLabel).toBe('PageUser');
    expect(pageHost.serviceBoard()?.tasks[0]?.comments?.map((comment) => comment.text)).toEqual([
      'Note from panel',
      'Note from page',
    ]);

    // Re-mounting the first surface yields identical comment feed DOM on the final stored board.
    const reloadedPanel = await mountBoard(fakeHost(store, [], { shared }), counterDeps());
    cardNode(reloadedPanel.root, 'a').click();
    expect(commentSection(reloadedPanel.root)?.innerHTML).toBe(
      commentSection(pageMounted.root)?.innerHTML,
    );
    expect(
      commentSection(pageMounted.root)?.querySelector('.card-comment-as-text')?.textContent,
    ).toBe('Commenting as PageUser');
    const stored = deserializeBoardState(store.get(BOARD_STORAGE_KEY));
    expect(stored.tasks[0]?.comments?.map((item) => item.text)).toEqual([
      'Note from panel',
      'Note from page',
    ]);
  });

  test('surfaceRenderer.ts contains no match for case-sensitive /blocked|done|archived/', async () => {
    const source = await Bun.file('src/ui/surfaceRenderer.ts').text();
    expect(source).not.toMatch(/blocked|done|archived/);
  });

  test('comment painting, Send, and Save name make no focus or scrollIntoView call', async () => {
    const h = setup(boardOf(seedCard('a', 'todo')));
    cardNode(h.root, 'a').click();
    const focusSpy = spyOn(HTMLElement.prototype, 'focus');
    const scrollSpy = spyOn(Element.prototype, 'scrollIntoView');
    try {
      setField(commentField(h.root, 'Your name'), 'Ann');
      commentButton(h.root, 'Save name').click();
      gateAt(h.labelGates, 0).resolve(boardWithLabel('Ann', seedCard('a', 'todo')));
      await settle();
      setField(commentField(h.root, 'Comment'), 'Hi');
      commentButton(h.root, 'Send').click();
      gateAt(h.commentGates, 0).resolve(
        boardWithLabel(
          'Ann',
          seedCard('a', 'todo', 'a', [
            { author: 'Ann', authorKind: 'human', text: 'Hi', createdAtIso: 'T1' },
          ]),
        ),
      );
      await settle();

      expect(focusSpy).not.toHaveBeenCalled();
      expect(scrollSpy).not.toHaveBeenCalled();
    } finally {
      focusSpy.mockRestore();
      scrollSpy.mockRestore();
    }
  });

  const styleExpectations: Array<{ selector: string; required: string[] }> = [
    {
      selector: '.card-comments',
      required: [
        'display: flex',
        'flex-direction: column',
        'gap: var(--board-gap)',
        'min-width: 0',
        'overflow-wrap: anywhere',
      ],
    },
    {
      selector: '.card-comment-list',
      required: ['display: flex', 'flex-direction: column', 'gap: var(--board-gap)'],
    },
    {
      selector: '.card-comment',
      required: [
        'display: flex',
        'flex-direction: column',
        'gap: var(--board-gap)',
        'min-width: 0',
        'overflow-wrap: anywhere',
      ],
    },
    {
      selector: '.card-comment-name',
      required: ['display: flex', 'flex-direction: column', 'gap: var(--board-gap)'],
    },
    {
      selector: '.card-comment-compose',
      required: ['display: flex', 'flex-direction: column', 'gap: var(--board-gap)'],
    },
    {
      selector: '.card-comment-as',
      required: ['display: flex', 'flex-wrap: wrap', 'gap: var(--board-gap)'],
    },
    {
      selector: '.card-comment-name-actions',
      required: ['display: flex', 'flex-wrap: wrap', 'gap: var(--board-gap)'],
    },
    {
      selector: '.card-comment-actions',
      required: ['display: flex', 'flex-wrap: wrap', 'gap: var(--board-gap)'],
    },
    {
      selector: '.card-comment-text',
      required: ['white-space: pre-wrap', 'min-width: 0', 'overflow-wrap: anywhere'],
    },
    {
      selector: '.card-comment-author',
      required: ['min-width: 0', 'overflow-wrap: anywhere'],
    },
    {
      selector: '.card-comment-time',
      required: ['min-width: 0', 'overflow-wrap: anywhere'],
    },
    {
      selector: '.card-comment-as-text',
      required: ['min-width: 0', 'overflow-wrap: anywhere'],
    },
    {
      selector: '.card-comment-error',
      required: ['min-width: 0', 'overflow-wrap: anywhere'],
    },
    {
      selector: '.card-comment-name-error',
      required: ['min-width: 0', 'overflow-wrap: anywhere'],
    },
  ];

  for (const { selector, required } of styleExpectations) {
    test(`${selector} has its declarations and no custom property definition or px`, async () => {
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
