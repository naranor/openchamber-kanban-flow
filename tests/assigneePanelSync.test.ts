import { beforeAll, describe, expect, spyOn, test } from 'bun:test';
import type { GuestProject } from '@openchamber/sdk';
import type { BoardState } from '../src/domain/index.ts';
import type { ProjectsState } from '../src/host/projects.ts';
import { type BoardHandlers, SurfaceRenderer } from '../src/ui/surfaceRenderer.ts';
import {
  errorMessage,
  installDom,
  NO_RETRY,
  rootWithId,
  settle,
  UNUSED_HANDLERS,
} from './support/dom.ts';
import { boardOf, boardWithLabel, deferred, seedCard } from './support/host.ts';
import {
  assigneeButton,
  assigneeOptionLabels,
  assigneeSection,
  assigneeTrigger,
  assigneeTriggerText,
  cardNode,
  commentField,
  openAssignee,
  panel,
  panelButton,
  pickAssignee,
  setField,
} from './support/panel.ts';

beforeAll(installDom);

const P1: GuestProject = { id: 'p1', name: 'App', directory: '/app' };
const P2: GuestProject = { id: 'p2', name: 'Docs', directory: '/docs' };

function normalizeSelectIds(html: string | undefined): string {
  if (html === undefined) {
    throw new Error('missing outerHTML');
  }
  return html.replace(/oc-sdk-select-\d+/g, 'oc-sdk-select-N');
}

describe('assignee panel in-place sync, disposal, and focus/scroll safety', () => {
  test('equal ProjectsState causes zero DOM mutations via MutationObserver, with positive control on change', async () => {
    const root = rootWithId();
    const renderer = new SurfaceRenderer(root, 'page');
    renderer.setProjects({ status: 'ready', projects: [P1] });
    renderer.renderBoard(boardOf(seedCard('a', 'todo')), UNUSED_HANDLERS);
    cardNode(root, 'a').click();

    const seen: MutationRecord[] = [];
    const observer = new window.MutationObserver((batch) => {
      seen.push(...batch);
    });
    const drain = () => [...seen.splice(0), ...observer.takeRecords()];
    try {
      observer.observe(root, {
        subtree: true,
        childList: true,
        attributes: true,
        characterData: true,
      });
      renderer.setProjects({ status: 'ready', projects: [{ ...P1 }] });
      await settle();
      expect(drain()).toHaveLength(0);

      renderer.setProjects({ status: 'error', projects: [P1], message: 'Host down' });
      await settle();
      expect(drain().length).toBeGreaterThan(0);

      renderer.setProjects({ status: 'error', projects: [{ ...P1 }], message: 'Host down' });
      await settle();
      expect(drain()).toHaveLength(0);

      renderer.setProjects({ status: 'ready', projects: [P1, P2] });
      await settle();
      expect(drain().length).toBeGreaterThan(0);
    } finally {
      observer.disconnect();
    }
  });

  test('setProjects defensively clones projects so external mutations cannot alias renderer state', () => {
    const root = rootWithId();
    const renderer = new SurfaceRenderer(root, 'page');
    const mutable: GuestProject = { id: 'p1', name: 'App', directory: '/app' };
    const list = [mutable];
    renderer.setProjects({ status: 'ready', projects: list });

    mutable.id = 'hacked';
    mutable.name = 'Mutated';
    mutable.directory = '/mutated';
    list.push({ id: 'p2', name: 'Extra', directory: '/extra' });

    renderer.renderBoard(boardOf(seedCard('a', 'todo', 'A', undefined, 'p1')), UNUSED_HANDLERS);
    cardNode(root, 'a').click();
    expect(assigneeTriggerText(root)).toBe('App');
    openAssignee(root);
    expect(assigneeOptionLabels(root)).toEqual(['App']);
  });

  test('pre-paint and post-clear/renderError setProjects mount nothing while pre-paint feeds first render', () => {
    const root = rootWithId();
    const renderer = new SurfaceRenderer(root, 'page');
    renderer.setProjects({ status: 'ready', projects: [P1] });
    expect(root.innerHTML).toBe('');

    renderer.renderBoard(boardOf(seedCard('a', 'todo')), UNUSED_HANDLERS);
    cardNode(root, 'a').click();
    expect(assigneeTriggerText(root)).toBe('Unassigned');
    openAssignee(root);
    expect(assigneeOptionLabels(root)).toEqual(['App']);

    renderer.clear();
    renderer.setProjects({ status: 'ready', projects: [P2] });
    expect(root.innerHTML).toBe('');
    expect(assigneeSection(root)).toBeNull();

    renderer.renderError('load failed', NO_RETRY);
    renderer.setProjects({ status: 'ready', projects: [P1, P2] });
    expect(panel(root)).toBeNull();
    expect(errorMessage(root)).toBe('load failed');

    renderer.renderBoard(boardOf(seedCard('a', 'todo')), UNUSED_HANDLERS);
    cardNode(root, 'a').click();
    openAssignee(root);
    expect(assigneeOptionLabels(root)).toEqual(['App', 'Docs']);
  });

  test('loading [] -> ready [p1] clears unknown banner, updates trigger, keeps Unassign, comment draft, and open popup', () => {
    const root = rootWithId();
    const renderer = new SurfaceRenderer(root, 'page');
    renderer.renderBoard(
      boardWithLabel('Ann', seedCard('a', 'todo', 'A', undefined, 'p1')),
      UNUSED_HANDLERS,
    );
    cardNode(root, 'a').click();

    expect(assigneeTrigger(root).disabled).toBe(true);
    expect(assigneeTriggerText(root)).toBe('Loading projects...');
    expect(assigneeSection(root)?.querySelector('.card-assignee-current')?.textContent).toBe(
      'Assigned project: p1',
    );
    expect(assigneeButton(root, 'Unassign').disabled).toBe(false);

    const input = commentField(root, 'Comment');
    setField(input, 'draft');

    renderer.setProjects({ status: 'ready', projects: [P1] });
    expect(assigneeSection(root)?.querySelector('.card-assignee-current') === null).toBe(true);
    expect(assigneeTrigger(root).disabled).toBe(false);
    expect(assigneeTriggerText(root)).toBe('App');
    expect(assigneeButton(root, 'Unassign').disabled).toBe(false);
    expect(commentField(root, 'Comment')).toBe(input);
    expect(input.value).toBe('draft');

    openAssignee(root);
    expect(assigneeSection(root)?.querySelector('.oc-sdk-popup') !== null).toBe(true);
    renderer.setProjects({ status: 'ready', projects: [P1, P2] });
    expect(assigneeSection(root)?.querySelector('.oc-sdk-popup') !== null).toBe(true);
    expect(assigneeOptionLabels(root)).toEqual(['App', 'Docs']);
    expect(commentField(root, 'Comment')).toBe(input);
    expect(input.value).toBe('draft');
  });

  test('disabling an open popup removes .oc-sdk-popup and preserves Unassign after select in row', () => {
    const root = rootWithId();
    const renderer = new SurfaceRenderer(root, 'page');
    renderer.setProjects({ status: 'ready', projects: [P1] });
    renderer.renderBoard(boardOf(seedCard('a', 'todo', 'A', undefined, 'p1')), UNUSED_HANDLERS);
    cardNode(root, 'a').click();

    openAssignee(root);
    expect(assigneeSection(root)?.querySelector('.oc-sdk-popup') !== null).toBe(true);

    renderer.setProjects({ status: 'ready', projects: [] });
    const section = assigneeSection(root);
    expect(section !== null).toBe(true);
    expect(section?.querySelector('.oc-sdk-popup') === null).toBe(true);
    expect(assigneeTrigger(root).disabled).toBe(true);
    expect(assigneeTriggerText(root)).toBe('No projects available');
    expect(section?.querySelector('.card-assignee-current')?.textContent).toBe(
      'Assigned project: p1',
    );

    const row = section?.querySelector('.card-assignee-row');
    expect(row).not.toBeNull();
    const children = [...(row?.children ?? [])];
    expect(children).toHaveLength(2);
    expect(children[0]?.classList.contains('oc-sdk-select')).toBe(true);
    expect(children[1]).toBe(assigneeButton(root, 'Unassign'));
  });

  test('in-place sync matches full paint outerHTML for every never-opened-popup transition', () => {
    const cases: Array<{
      readonly card: ReturnType<typeof seedCard>;
      readonly from: ProjectsState;
      readonly to: ProjectsState;
    }> = [
      {
        card: seedCard('a', 'todo', 'A', undefined, 'p1'),
        from: { status: 'loading', projects: [] },
        to: { status: 'ready', projects: [P1] },
      },
      {
        card: seedCard('a', 'todo', 'A', undefined, 'p1'),
        from: { status: 'ready', projects: [P1] },
        to: { status: 'ready', projects: [P1, P2] },
      },
      {
        card: seedCard('a', 'todo', 'A', undefined, 'p1'),
        from: { status: 'ready', projects: [P1] },
        to: { status: 'error', projects: [P1], message: 'Failed to load projects' },
      },
      {
        card: seedCard('a', 'todo', 'A', undefined, 'p1'),
        from: { status: 'ready', projects: [P1] },
        to: { status: 'ready', projects: [] },
      },
      {
        card: seedCard('a', 'todo', 'A'),
        from: { status: 'loading', projects: [] },
        to: { status: 'ready', projects: [] },
      },
    ];

    for (const item of cases) {
      const syncRoot = rootWithId();
      const syncRenderer = new SurfaceRenderer(syncRoot, 'page');
      syncRenderer.setProjects(item.from);
      syncRenderer.renderBoard(boardOf(item.card), UNUSED_HANDLERS);
      cardNode(syncRoot, 'a').click();
      syncRenderer.setProjects(item.to);

      const freshRoot = rootWithId();
      const freshRenderer = new SurfaceRenderer(freshRoot, 'page');
      freshRenderer.setProjects(item.to);
      freshRenderer.renderBoard(boardOf(item.card), UNUSED_HANDLERS);
      cardNode(freshRoot, 'a').click();

      expect(normalizeSelectIds(assigneeSection(syncRoot)?.outerHTML)).toBe(
        normalizeSelectIds(assigneeSection(freshRoot)?.outerHTML),
      );
    }
  });

  test('disposes selectHandle once on every teardown path and balances window resize/scroll listeners', () => {
    const addSpy = spyOn(window, 'addEventListener');
    const removeSpy = spyOn(window, 'removeEventListener');
    try {
      const watchFocusoutRemoval = (selectEl: Element | null) => {
        if (selectEl === null) {
          throw new Error('missing .oc-sdk-select');
        }
        let focusoutRemovals = 0;
        const original = selectEl.removeEventListener.bind(selectEl);
        selectEl.removeEventListener = ((
          type: string,
          listener: EventListenerOrEventListenerObject,
          options?: boolean | EventListenerOptions,
        ) => {
          if (type === 'focusout') {
            focusoutRemovals += 1;
          }
          return original(type, listener, options);
        }) as typeof selectEl.removeEventListener;
        return () => ({ focusoutRemovals, connected: selectEl.isConnected });
      };

      const root = rootWithId();
      const renderer = new SurfaceRenderer(root, 'page');
      renderer.setProjects({ status: 'ready', projects: [P1] });
      const board = boardOf(seedCard('a', 'todo'));

      // 1) renderBoard teardown
      renderer.renderBoard(board, UNUSED_HANDLERS);
      cardNode(root, 'a').click();
      const checkRenderBoard = watchFocusoutRemoval(
        assigneeSection(root)?.querySelector('.oc-sdk-select') ?? null,
      );
      openAssignee(root);
      renderer.renderBoard(board, UNUSED_HANDLERS);
      expect(checkRenderBoard()).toEqual({ focusoutRemovals: 1, connected: false });

      // 2) Edit mode teardown
      const checkEdit = watchFocusoutRemoval(
        assigneeSection(root)?.querySelector('.oc-sdk-select') ?? null,
      );
      openAssignee(root);
      panelButton(root, 'Edit').click();
      expect(checkEdit()).toEqual({ focusoutRemovals: 1, connected: false });
      panelButton(root, 'Cancel').click();

      // 3) Close teardown
      const checkClose = watchFocusoutRemoval(
        assigneeSection(root)?.querySelector('.oc-sdk-select') ?? null,
      );
      openAssignee(root);
      panelButton(root, 'Close').click();
      expect(checkClose()).toEqual({ focusoutRemovals: 1, connected: false });

      // 4) renderError teardown
      cardNode(root, 'a').click();
      const checkError = watchFocusoutRemoval(
        assigneeSection(root)?.querySelector('.oc-sdk-select') ?? null,
      );
      openAssignee(root);
      renderer.renderError('err', NO_RETRY);
      expect(checkError()).toEqual({ focusoutRemovals: 1, connected: false });

      // 5) clear teardown
      renderer.renderBoard(board, UNUSED_HANDLERS);
      cardNode(root, 'a').click();
      const checkClear = watchFocusoutRemoval(
        assigneeSection(root)?.querySelector('.oc-sdk-select') ?? null,
      );
      openAssignee(root);
      renderer.clear();
      expect(checkClear()).toEqual({ focusoutRemovals: 1, connected: false });

      // 6) syncAssigneeView popup-disable remount teardown
      renderer.renderBoard(board, UNUSED_HANDLERS);
      cardNode(root, 'a').click();
      const checkSyncDisable = watchFocusoutRemoval(
        assigneeSection(root)?.querySelector('.oc-sdk-select') ?? null,
      );
      openAssignee(root);
      renderer.setProjects({ status: 'ready', projects: [] });
      expect(checkSyncDisable()).toEqual({ focusoutRemovals: 1, connected: false });

      renderer.clear();

      const addedResize = addSpy.mock.calls.filter(([t]) => t === 'resize').length;
      const removedResize = removeSpy.mock.calls.filter(([t]) => t === 'resize').length;
      const addedScroll = addSpy.mock.calls.filter(([t]) => t === 'scroll').length;
      const removedScroll = removeSpy.mock.calls.filter(([t]) => t === 'scroll').length;
      expect(addedResize).toBeGreaterThan(0);
      expect(removedResize).toBe(addedResize);
      expect(addedScroll).toBeGreaterThan(0);
      expect(removedScroll).toBe(addedScroll);
    } finally {
      addSpy.mockRestore();
      removeSpy.mockRestore();
    }
  });

  test('never calls focus or scrollIntoView and preserves activeElement during paint, sync, Unassign, and assign lifecycle', async () => {
    const focusSpy = spyOn(HTMLElement.prototype, 'focus');
    const scrollSpy = spyOn(Element.prototype, 'scrollIntoView');
    try {
      const root = rootWithId();
      const anchor = document.createElement('button');
      anchor.textContent = 'anchor';
      document.body.append(anchor);
      anchor.focus();
      focusSpy.mockClear();
      scrollSpy.mockClear();
      expect(document.activeElement).toBe(anchor);

      const assignGate = deferred<BoardState>();
      const clearGate = deferred<BoardState>();
      let focusAtAssign = -1;
      let scrollAtAssign = -1;
      const handlers: BoardHandlers = {
        ...UNUSED_HANDLERS,
        onSetCardAssignee: () => {
          focusAtAssign = focusSpy.mock.calls.length;
          scrollAtAssign = scrollSpy.mock.calls.length;
          return assignGate.promise;
        },
        onClearCardAssignee: () => clearGate.promise,
      };

      const renderer = new SurfaceRenderer(root, 'page');
      renderer.setProjects({ status: 'ready', projects: [P1] });
      renderer.renderBoard(boardOf(seedCard('a', 'todo')), handlers);
      cardNode(root, 'a').click();
      expect(focusSpy).toHaveBeenCalledTimes(1);
      expect(scrollSpy).toHaveBeenCalledTimes(0);
      anchor.focus();
      focusSpy.mockClear();
      scrollSpy.mockClear();
      renderer.setProjects({ status: 'ready', projects: [P1, P2] });
      expect(focusSpy).toHaveBeenCalledTimes(0);
      expect(scrollSpy).toHaveBeenCalledTimes(0);
      expect(document.activeElement).toBe(anchor);

      // Open popup (SDK calls focus() during user open), then clear spies before sync disables it
      openAssignee(root);
      focusSpy.mockClear();
      scrollSpy.mockClear();
      renderer.setProjects({ status: 'ready', projects: [] });
      expect(focusSpy).toHaveBeenCalledTimes(0);
      expect(scrollSpy).toHaveBeenCalledTimes(0);
      expect(assigneeSection(root)?.contains(document.activeElement)).toBe(false);

      // Restore options and pick P1; snapshot at onChange time must not grow on busy paint or resolve
      renderer.setProjects({ status: 'ready', projects: [P1, P2] });
      focusSpy.mockClear();
      scrollSpy.mockClear();
      pickAssignee(root, 'p1');
      expect(focusAtAssign).toBeGreaterThanOrEqual(0);
      const activeAtAssign = document.activeElement;
      expect(focusSpy.mock.calls.length).toBe(focusAtAssign);
      expect(scrollSpy.mock.calls.length).toBe(scrollAtAssign);

      assignGate.resolve(boardOf(seedCard('a', 'todo', 'A', undefined, 'p1')));
      await settle();
      expect(focusSpy.mock.calls.length).toBe(focusAtAssign);
      expect(scrollSpy.mock.calls.length).toBe(scrollAtAssign);
      expect(document.activeElement).toBe(activeAtAssign);

      // Unassign click + busy paint + resolve make zero focus/scrollIntoView calls
      anchor.focus();
      focusSpy.mockClear();
      scrollSpy.mockClear();
      assigneeButton(root, 'Unassign').click();
      expect(focusSpy).toHaveBeenCalledTimes(0);
      expect(scrollSpy).toHaveBeenCalledTimes(0);
      expect(document.activeElement).toBe(anchor);

      clearGate.resolve(boardOf(seedCard('a', 'todo')));
      await settle();
      expect(focusSpy).toHaveBeenCalledTimes(0);
      expect(scrollSpy).toHaveBeenCalledTimes(0);
      expect(document.activeElement).toBe(anchor);
    } finally {
      focusSpy.mockRestore();
      scrollSpy.mockRestore();
    }
  });
});
