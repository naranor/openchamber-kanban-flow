import { beforeAll, describe, expect, spyOn, test } from 'bun:test';
import type { JsonValue } from '@openchamber/sdk';
import { stampEventSeqs } from '../src/domain/index.ts';
import { BOARD_STORAGE_KEY, serializeBoardState } from '../src/store/index.ts';
import { createBoardReady } from '../src/ui/boardReady.ts';
import { formatDisplayTime } from '../src/ui/formatTime.ts';
import { SurfaceRenderer } from '../src/ui/surfaceRenderer.ts';
import { errorMessage, installDom, rootWithId, settle, UNUSED_HANDLERS } from './support/dom.ts';
import {
  boardOf,
  boardWithLabel,
  eventsOf,
  fakeHost,
  seedCard,
  seedEvents,
} from './support/host.ts';
import {
  assigneeButton,
  cardNode,
  commentButton,
  commentField,
  completePrompt,
  confirmCompletePrompt,
  eventItems,
  eventSummaries,
  eventsEmptyText,
  eventsSection,
  eventsTitleText,
  eventTimes,
  mountBoard,
  panelButton,
  panelField,
  pickAddParent,
  pickAssignee,
  removeParentButton,
  setField,
  showArchivedSwitch,
} from './support/panel.ts';

beforeAll(installDom);

const ISO_1 = '2026-12-04T09:15:00.000Z';

describe('formatDisplayTime parity', () => {
  test('formats valid ISO via Intl medium/short, keeps invalid strings verbatim, and matches comment/event time elements', () => {
    const expected = new Date(ISO_1).toLocaleString(undefined, {
      dateStyle: 'medium',
      timeStyle: 'short',
    });
    expect(formatDisplayTime(ISO_1)).toBe(expected);
    expect(formatDisplayTime('T1')).toBe('T1');

    const root = rootWithId();
    const renderer = new SurfaceRenderer(root, 'page');
    renderer.setEvents(
      stampEventSeqs(0, [
        { kind: 'card.created', cardId: 'a', columnId: 'todo', timestamp: ISO_1 },
        {
          kind: 'card.moved',
          cardId: 'a',
          fromColumnId: 'todo',
          toColumnId: 'ready',
          timestamp: 'T1',
        },
      ]),
    );
    renderer.renderBoard(
      boardOf(
        seedCard('a', 'ready', 'A', [
          { author: 'Ann', authorKind: 'human', text: 'first', createdAtIso: ISO_1 },
          { author: 'Ann', authorKind: 'human', text: 'second', createdAtIso: 'T1' },
        ]),
      ),
      UNUSED_HANDLERS,
    );
    cardNode(root, 'a').click();

    const commentTimes = [...root.querySelectorAll<HTMLTimeElement>('time.card-comment-time')];
    const evTimes = eventTimes(root);
    expect(commentTimes.map((t) => t.textContent)).toEqual([expected, 'T1']);
    expect(evTimes.map((t) => t.textContent)).toEqual(['T1', expected]);
    expect(evTimes[0]?.getAttribute('datetime')).toBe('T1');
    expect(evTimes[0]?.title).toBe('T1');
    expect(evTimes[1]?.getAttribute('datetime')).toBe(ISO_1);
    expect(evTimes[1]?.title).toBe(ISO_1);
  });
});

describe('card event timeline DOM, summaries, ordering, cache recovery, and multi-surface persistence', () => {
  test('renders empty state, view-only placement, zero controls, plain-text safety, defensive clone, clear/renderError preservation, and all 8 CardEvent variants without timestamp sort', () => {
    const root = rootWithId();
    const renderer = new SurfaceRenderer(root, 'page');
    const parent = seedCard('p', 'todo', 'Parent Card');
    const cardA = seedCard('a', 'todo', 'Card A');
    const cardB = seedCard('b', 'todo', 'Card B');
    renderer.renderBoard(boardOf(parent, cardA, cardB), UNUSED_HANDLERS);
    cardNode(root, 'a').click();

    expect(eventsSection(root)).not.toBeNull();
    expect(eventsTitleText(root)).toBe('Events 0');
    expect(eventsEmptyText(root)).toBe('No events yet');
    expect(
      eventsSection(root)?.querySelectorAll('button, input, select, [role="menu"]'),
    ).toHaveLength(0);

    panelButton(root, 'Edit').click();
    expect(eventsSection(root)).toBeNull();
    panelButton(root, 'Cancel').click();

    // Defensive clone + clear()/renderError() preservation + out-of-order timestamps + orphaned ids + unsafe text
    const mutableFields: Array<'title' | 'description' | 'priority'> = ['title', 'priority'];
    const events = stampEventSeqs(0, [
      { kind: 'board.user_label_set', userLabel: 'Ann', timestamp: '2026-12-04T12:00:00.000Z' },
      {
        kind: 'card.created',
        cardId: 'b',
        columnId: 'todo',
        timestamp: '2026-12-04T11:00:00.000Z',
      },
      {
        kind: 'card.created',
        cardId: 'a',
        columnId: 'todo',
        timestamp: '2026-12-04T10:00:00.000Z',
      },
      {
        kind: 'card.updated',
        cardId: 'a',
        changedFields: mutableFields,
        timestamp: '2026-12-04T09:00:00.000Z',
      },
      { kind: 'card.updated', cardId: 'a', timestamp: '2026-12-04T08:00:00.000Z' },
      {
        kind: 'card.moved',
        cardId: 'a',
        fromColumnId: 'todo',
        toColumnId: 'ready',
        timestamp: '2026-12-04T07:00:00.000Z',
      },
      {
        kind: 'card.moved',
        cardId: 'a',
        fromColumnId: 'ready',
        toColumnId: 'todo',
        cascade: true,
        timestamp: '2026-12-04T06:00:00.000Z',
      },
      {
        kind: 'card.commented',
        cardId: 'a',
        author: '<script>Ann</script>',
        timestamp: '2026-12-04T05:00:00.000Z',
      },
      {
        kind: 'card.assigned',
        cardId: 'a',
        projectId: '<b>proj-1</b>',
        timestamp: '2026-12-04T04:00:00.000Z',
      },
      {
        kind: 'card.assigned',
        cardId: 'a',
        projectId: 'proj-2',
        previousProjectId: '<b>proj-1</b>',
        timestamp: '2026-12-04T03:00:00.000Z',
      },
      {
        kind: 'card.session_started',
        cardId: 'a',
        sessionId: 'ses-1',
        projectId: 'proj-2',
        timestamp: '2026-12-04T02:30:00.000Z',
      },
      {
        kind: 'card.unassigned',
        cardId: 'a',
        previousProjectId: 'proj-2',
        previousSessionId: 'ses-1',
        timestamp: '2026-12-04T02:00:00.000Z',
      },
      {
        kind: 'card.unassigned',
        cardId: 'a',
        previousProjectId: 'proj-2',
        timestamp: '2026-12-04T01:30:00.000Z',
      },
      { kind: 'card.linked', cardId: 'a', parentId: 'p', timestamp: '2026-12-04T01:00:00.000Z' },
      { kind: 'card.unlinked', cardId: 'a', parentId: 'p', timestamp: '2026-12-04T00:30:00.000Z' },
      {
        kind: 'card.unlinked',
        cardId: 'a',
        parentId: '<orphan>',
        timestamp: '2026-12-04T00:15:00.000Z',
      },
      {
        kind: 'card.linked',
        cardId: '<orphan-child>',
        parentId: 'p',
        timestamp: '2026-12-04T00:00:00.000Z',
      },
    ]);
    renderer.setEvents(events);
    mutableFields.push('description');
    events.push({
      kind: 'card.created',
      cardId: 'a',
      columnId: 'todo',
      timestamp: '2026-12-04T13:00:00.000Z',
      seq: 99,
    });
    renderer.clear();
    renderer.renderError('Err', () => undefined);
    renderer.renderBoard(boardOf(parent, cardA, cardB), UNUSED_HANDLERS);
    cardNode(root, 'a').click();

    expect(eventsTitleText(root)).toBe('Events 14');
    expect(eventSummaries(root)).toEqual([
      'Unlinked parent <orphan>',
      'Unlinked parent "Parent Card" (p)',
      'Linked parent "Parent Card" (p)',
      'Unassigned from proj-2',
      'Unassigned from proj-2 (session ses-1)',
      'Started session ses-1 on proj-2',
      'Reassigned from <b>proj-1</b> to proj-2',
      'Assigned to <b>proj-1</b>',
      'Commented by <script>Ann</script>',
      'Auto-moved from Ready to To Do',
      'Moved from To Do to Ready',
      'Edited card',
      'Edited title, priority',
      'Created in To Do',
    ]);
    for (const item of eventItems(root)) {
      expect(item.querySelector('script, b')).toBeNull();
    }

    cardNode(root, 'p').click();
    expect(eventSummaries(root)).toEqual([
      'Linked child <orphan-child>',
      'Unlinked child "Card A" (a)',
      'Linked child "Card A" (a)',
    ]);
  });

  test('cached events survive service reload errors, fresh renderer defaults to [], and Retry recovers', async () => {
    const freshRoot = rootWithId();
    const freshRenderer = new SurfaceRenderer(freshRoot, 'page');
    freshRenderer.renderError('Initial event error', () => undefined);
    freshRenderer.renderBoard(boardOf(seedCard('a', 'todo')), UNUSED_HANDLERS);
    cardNode(freshRoot, 'a').click();
    expect(eventsTitleText(freshRoot)).toBe('Events 0');
    expect(eventsEmptyText(freshRoot)).toBe('No events yet');

    const store = new Map<string, JsonValue>([
      [BOARD_STORAGE_KEY, serializeBoardState(boardOf(seedCard('a', 'todo')))],
    ]);
    seedEvents(store, [{ kind: 'card.created', cardId: 'a', columnId: 'todo', timestamp: ISO_1 }]);
    const fake = fakeHost(store, [], { nowIso: () => ISO_1 });
    const { root, ready } = await mountBoard(fake);

    cardNode(root, 'a').click();
    expect(eventsTitleText(root)).toBe('Events 1');
    expect(eventSummaries(root)).toEqual(['Created in To Do']);

    showArchivedSwitch(root).click();
    await settle();
    expect(eventsTitleText(root)).toBe('Events 1');

    fake.nextServiceRequest(async () => ({
      status: 500,
      body: JSON.stringify({ error: 'Service down' }),
    }));
    await ready(fake.host);
    expect(root.querySelector('.board-columns')).toBeNull();
    expect(errorMessage(root)).toBe('Service down');

    await ready(fake.host);
    expect(root.querySelector('.board-columns')).not.toBeNull();
    cardNode(root, 'a').click();
    expect(eventsTitleText(root)).toBe('Events 1');
  });

  test('both panel and page persist full lifecycle, keep section.card-events stable on setProjects, reload identically, and add zero focus/scroll calls', async () => {
    const store = new Map<string, JsonValue>([
      [
        BOARD_STORAGE_KEY,
        serializeBoardState(
          boardWithLabel(
            'Ann',
            seedCard('c', 'todo', 'Child', undefined, undefined, ['p']),
            seedCard('p', 'todo', 'Parent'),
          ),
        ),
      ],
    ]);
    const projects = [{ id: 'p1', name: 'App', directory: '/app' }];
    const shared = { document: undefined as string | undefined, idCounter: 0 };
    const panelHost = fakeHost(store, projects, { nowIso: () => ISO_1, shared });
    const pageHost = fakeHost(store, projects, { nowIso: () => ISO_1, shared });
    const panelRoot = rootWithId();
    const pageRoot = rootWithId();
    const panelRenderer = new SurfaceRenderer(panelRoot, 'panel');
    const pageRenderer = new SurfaceRenderer(pageRoot, 'page');
    await createBoardReady(panelRenderer, { surface: 'panel' })(panelHost.host);
    await createBoardReady(pageRenderer, { surface: 'page' })(pageHost.host);

    // 1. Create a new card via UI create form and verify card.created appears on card timeline
    panelRoot
      .querySelector<HTMLButtonElement>(
        'section[data-column-id="todo"] .board-column-header button',
      )
      ?.click();
    const createInput = panelRoot.querySelector<HTMLInputElement>('.board-card-form input');
    if (createInput === null) {
      throw new Error('create form title input missing');
    }
    setField(createInput, 'Created Card');
    [...panelRoot.querySelectorAll<HTMLButtonElement>('.board-card-form button')]
      .find((node) => node.textContent === 'Create')
      ?.click();
    await settle();
    cardNode(panelRoot, 'id-1').click();
    expect(eventsTitleText(panelRoot)).toBe('Events 1');
    expect(eventSummaries(panelRoot)).toEqual(['Created in To Do']);

    cardNode(panelRoot, 'c').click();

    panelButton(panelRoot, 'Edit').click();
    setField(panelField(panelRoot, 'Title'), 'Child Edited');
    panelButton(panelRoot, 'Save').click();
    await settle();

    removeParentButton(panelRoot, 'p').click();
    await settle();

    panelButton(panelRoot, 'Move to Done').click();
    expect(completePrompt(panelRoot)).not.toBeNull();
    confirmCompletePrompt(panelRoot);
    await settle();

    setField(commentField(panelRoot, 'Comment'), 'Note 1');
    commentButton(panelRoot, 'Send').click();
    await settle();

    const countBeforeLabel = eventsTitleText(panelRoot);
    commentButton(panelRoot, 'Change name').click();
    setField(commentField(panelRoot, 'Your name'), 'Bob');
    commentButton(panelRoot, 'Save name').click();
    await settle();
    expect(eventsTitleText(panelRoot)).toBe(countBeforeLabel);

    pickAssignee(panelRoot, 'p1');
    await settle();
    assigneeButton(panelRoot, 'Unassign').click();
    await settle();

    pickAddParent(panelRoot, 'p');
    await settle();

    const focusSpy = spyOn(HTMLElement.prototype, 'focus');
    const scrollSpy = spyOn(Element.prototype, 'scrollIntoView');
    try {
      const focusBefore = focusSpy.mock.calls.length;
      const scrollBefore = scrollSpy.mock.calls.length;
      const sectionBeforeProjects = eventsSection(panelRoot);
      panelRenderer.setProjects({
        status: 'ready',
        projects: [{ id: 'p2', name: 'Beta', directory: '/b' }],
      });
      expect(eventsSection(panelRoot)).toBe(sectionBeforeProjects);

      expect(eventSummaries(panelRoot)).toEqual([
        'Linked parent "Parent" (p)',
        'Unassigned from p1',
        'Assigned to p1',
        'Commented by Ann',
        'Moved from To Do to Done',
        'Run ended (completed): Completed',
        'Completed: Completed',
        'Unlinked parent "Parent" (p)',
        'Edited title',
      ]);
      expect(focusSpy.mock.calls.length).toBe(focusBefore);
      expect(scrollSpy.mock.calls.length).toBe(scrollBefore);
    } finally {
      focusSpy.mockRestore();
      scrollSpy.mockRestore();
    }

    // Reload page -> identical rendered timeline (and board.user_label_set persisted in store without showing in card timeline)
    await createBoardReady(pageRenderer, { surface: 'page' })(pageHost.host);
    cardNode(pageRoot, 'c').click();
    expect(eventSummaries(pageRoot)).toEqual(eventSummaries(panelRoot));
    expect(
      eventsOf(pageHost).some(
        (event) => event.kind === 'board.user_label_set' && event.userLabel === 'Bob',
      ),
    ).toBe(true);
  });
});
