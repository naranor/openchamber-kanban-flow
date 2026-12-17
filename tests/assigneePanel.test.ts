import { beforeAll, describe, expect, test } from 'bun:test';
import { type BoardState, createEmptyBoard } from '../src/domain/index.ts';
import type { ProjectsState } from '../src/host/projects.ts';
import { SurfaceRenderer } from '../src/ui/surfaceRenderer.ts';
import { installDom, rootWithId, UNUSED_HANDLERS } from './support/dom.ts';
import { boardOf, boardWithLabel, seedCard } from './support/host.ts';
import {
  assigneeButtons,
  assigneeOptionLabels,
  assigneeSection,
  assigneeTrigger,
  assigneeTriggerText,
  cardNode,
  openAssignee,
  panel,
  panelButton,
  sessionSection,
} from './support/panel.ts';

beforeAll(installDom);

function setup(board: BoardState, projects?: ProjectsState) {
  const root = rootWithId();
  const renderer = new SurfaceRenderer(root, 'page');
  if (projects !== undefined) {
    renderer.setProjects(projects);
  }
  renderer.renderBoard(board, UNUSED_HANDLERS);
  return { root, renderer };
}

describe('assignee static UI paint', () => {
  test('empty board paints filter bar and seven plus buttons only and a board card shows title and assignee name', () => {
    const empty = setup(createEmptyBoard(), {
      status: 'ready',
      projects: [{ id: 'p1', name: 'App', directory: '/app' }],
    });
    expect(
      [...empty.root.querySelectorAll('.board-column-header button')].map(
        (node) => node.textContent,
      ),
    ).toEqual(Array.from({ length: 7 }, () => '+'));
    expect(
      [...empty.root.querySelectorAll('section.board-filters button')].map(
        (node) => node.textContent,
      ),
    ).toEqual([
      '',
      'All projects',
      'All tenants',
      'Clear filters',
      'Show archived',
      'Cancel',
      'Apply autonomy profile',
      'Save dispatcher settings',
    ]);
    expect(empty.root.querySelectorAll('nav.board-switcher button')).toHaveLength(7);
    expect(assigneeSection(empty.root)).toBeNull();

    const populated = setup(boardOf(seedCard('a', 'todo', 'Alpha', undefined, 'p1')), {
      status: 'ready',
      projects: [{ id: 'p1', name: 'App', directory: '/app' }],
    });
    const populatedCard = cardNode(populated.root, 'a');
    expect(populatedCard.querySelector('.oc-sdk-text')?.textContent).toBe('Alpha');
    expect(populatedCard.querySelector('.board-card-assignee')?.textContent).toBe('App');
    expect(populatedCard.querySelector('select')).toBeNull();
  });

  test('renders section.card-assignee after description in view mode and omits it in edit mode', () => {
    const { root } = setup(boardWithLabel('Ann', seedCard('a', 'todo')), {
      status: 'ready',
      projects: [{ id: 'p1', name: 'App', directory: '/app' }],
    });

    cardNode(root, 'a').click();
    expect([...(panel(root)?.children ?? [])].map((node) => node.className)).toEqual([
      'card-detail-primary',
      'card-detail-work',
      'card-detail-relations',
      'card-detail-discussion',
    ]);
    expect(panel(root)?.querySelector('.card-detail-work .card-assignee')).not.toBeNull();
    expect(panel(root)?.querySelector('.card-detail-primary .card-detail-actions')).not.toBeNull();

    panelButton(root, 'Edit').click();
    expect(assigneeSection(root)).toBeNull();
    expect(sessionSection(root)).toBeNull();

    const readyMount = setup(boardWithLabel('Ann', seedCard('r', 'ready', 'R', undefined, 'p1')), {
      status: 'ready',
      projects: [{ id: 'p1', name: 'App', directory: '/app' }],
    });
    cardNode(readyMount.root, 'r').click();
    expect([...(panel(readyMount.root)?.children ?? [])].map((node) => node.className)).toEqual([
      'card-detail-primary',
      'card-detail-work',
      'card-detail-relations',
      'card-detail-discussion',
    ]);
    expect(
      [...(panel(readyMount.root)?.querySelector('.card-detail-work')?.children ?? [])].map(
        (node) => node.className,
      ),
    ).toEqual(['card-assignee', 'card-session', 'card-schedule']);
    panelButton(readyMount.root, 'Edit').click();
    expect(sessionSection(readyMount.root)).toBeNull();
  });

  test('displays all five select placeholders, disabled states, current id note, and Unassign visibility', () => {
    const p1 = { id: 'p1', name: 'App', directory: '/app' };

    // 1. Default/loading empty -> Loading projects..., disabled
    const loadingEmpty = setup(boardOf(seedCard('a', 'todo')));
    cardNode(loadingEmpty.root, 'a').click();
    expect(assigneeTriggerText(loadingEmpty.root)).toBe('Loading projects...');
    expect(assigneeTrigger(loadingEmpty.root).disabled).toBe(true);
    expect(assigneeButtons(loadingEmpty.root)).toEqual([]);
    expect(assigneeSection(loadingEmpty.root)?.querySelector('.card-assignee-current')).toBeNull();

    // 2. Error empty -> Projects unavailable + host error note, disabled
    const errorEmpty = setup(boardOf(seedCard('a', 'todo')), {
      status: 'error',
      projects: [],
      message: 'Failed to load projects',
    });
    cardNode(errorEmpty.root, 'a').click();
    expect(assigneeTriggerText(errorEmpty.root)).toBe('Projects unavailable');
    expect(assigneeTrigger(errorEmpty.root).disabled).toBe(true);
    expect(
      assigneeSection(errorEmpty.root)?.querySelector('.card-assignee-host-error')?.textContent,
    ).toBe('Failed to load projects');

    // 3. Ready empty -> No projects available, disabled
    const readyEmpty = setup(boardOf(seedCard('a', 'todo')), { status: 'ready', projects: [] });
    cardNode(readyEmpty.root, 'a').click();
    expect(assigneeTriggerText(readyEmpty.root)).toBe('No projects available');
    expect(assigneeTrigger(readyEmpty.root).disabled).toBe(true);

    // 4. Ready with options, unassigned -> Unassigned, enabled, no Unassign
    const readyUnassigned = setup(boardOf(seedCard('a', 'todo')), {
      status: 'ready',
      projects: [p1],
    });
    cardNode(readyUnassigned.root, 'a').click();
    expect(assigneeTriggerText(readyUnassigned.root)).toBe('Unassigned');
    expect(assigneeTrigger(readyUnassigned.root).disabled).toBe(false);
    expect(assigneeButtons(readyUnassigned.root)).toEqual([]);

    // 5. Ready with options, missing stored id -> Select project, current note + Unassign
    const readyMissing = setup(boardOf(seedCard('a', 'todo', 'a', undefined, 'missing-id')), {
      status: 'ready',
      projects: [p1],
    });
    cardNode(readyMissing.root, 'a').click();
    expect(assigneeTriggerText(readyMissing.root)).toBe('Select project');
    expect(assigneeTrigger(readyMissing.root).disabled).toBe(false);
    expect(
      assigneeSection(readyMissing.root)?.querySelector('.card-assignee-current')?.textContent,
    ).toBe('Assigned project: missing-id');
    expect(assigneeButtons(readyMissing.root)).toEqual(['Unassign']);

    // 6. Ready with matching id -> App, Unassign visible, no card-assignee-current
    const readyMatched = setup(boardOf(seedCard('a', 'todo', 'a', undefined, 'p1')), {
      status: 'ready',
      projects: [p1],
    });
    cardNode(readyMatched.root, 'a').click();
    expect(assigneeTriggerText(readyMatched.root)).toBe('App');
    expect(assigneeTrigger(readyMatched.root).disabled).toBe(false);
    expect(assigneeSection(readyMatched.root)?.querySelector('.card-assignee-current')).toBeNull();
    expect(assigneeButtons(readyMatched.root)).toEqual(['Unassign']);
  });

  test('retains non-empty options while loading or error alongside status/host-error notes', () => {
    const p1 = { id: 'p1', name: 'App', directory: '/app' };

    const loadingRetained = setup(boardOf(seedCard('a', 'todo')), {
      status: 'loading',
      projects: [p1],
    });
    cardNode(loadingRetained.root, 'a').click();
    expect(assigneeTrigger(loadingRetained.root).disabled).toBe(false);
    expect(
      assigneeSection(loadingRetained.root)?.querySelector('.card-assignee-status')?.textContent,
    ).toBe('Loading projects...');
    openAssignee(loadingRetained.root);
    expect(assigneeOptionLabels(loadingRetained.root)).toEqual(['App']);

    const errorRetained = setup(boardOf(seedCard('a', 'todo')), {
      status: 'error',
      projects: [p1],
      message: 'Failed to load projects',
    });
    cardNode(errorRetained.root, 'a').click();
    expect(assigneeTrigger(errorRetained.root).disabled).toBe(false);
    expect(
      assigneeSection(errorRetained.root)?.querySelector('.card-assignee-host-error')?.textContent,
    ).toBe('Failed to load projects');
    openAssignee(errorRetained.root);
    expect(assigneeOptionLabels(errorRetained.root)).toEqual(['App']);
  });

  test('renders empty project name and duplicate project ids verbatim', () => {
    const emptyName = setup(boardOf(seedCard('a', 'todo')), {
      status: 'ready',
      projects: [{ id: 'empty', name: '', directory: '/d' }],
    });
    cardNode(emptyName.root, 'a').click();
    openAssignee(emptyName.root);
    expect(assigneeOptionLabels(emptyName.root)).toEqual(['']);

    const duplicateIds = setup(boardOf(seedCard('a', 'todo')), {
      status: 'ready',
      projects: [
        { id: 'dup', name: 'First', directory: '/1' },
        { id: 'dup', name: 'Second', directory: '/2' },
      ],
    });
    cardNode(duplicateIds.root, 'a').click();
    openAssignee(duplicateIds.root);
    expect(assigneeOptionLabels(duplicateIds.root)).toEqual(['First', 'Second']);
  });
});
