import { beforeAll, describe, expect, test } from 'bun:test';
import type { GuestProject } from '@openchamber/sdk';
import type { TaskCard } from '../src/domain/index.ts';
import { BOARD_STORAGE_KEY, serializeBoardState } from '../src/store/index.ts';
import { SurfaceRenderer } from '../src/ui/surfaceRenderer.ts';
import { installDom, rootWithId, settle, UNUSED_HANDLERS } from './support/dom.ts';
import { boardOf, counterDeps, fakeHost, seedCard } from './support/host.ts';
import {
  cardNode,
  mountBoard,
  panelButton,
  panelField,
  sessionButton,
  sessionErrorText,
  sessionNotes,
  setField,
} from './support/panel.ts';

beforeAll(installDom);

const P1: GuestProject = { id: 'p1', name: 'App', directory: '/app' };
const PANEL_ISO = '2026-12-05T11:00:00.000Z';

function withPin(card: TaskCard, pin: Partial<TaskCard>): TaskCard {
  return { ...card, ...pin };
}

describe('runtime pin panel', () => {
  test('detail shows pin fields; clear sends null; create form title-only', async () => {
    const root = rootWithId();
    const renderer = new SurfaceRenderer(root, 'page');
    const edits: unknown[] = [];
    renderer.renderBoard(
      boardOf(
        withPin(seedCard('a', 'todo', 'A'), {
          skills: ['s1'],
          model: 'm1',
          modelProvider: 'p1',
        }),
      ),
      {
        ...UNUSED_HANDLERS,
        onUpdateCard: async (_id, input) => {
          edits.push(input);
          return boardOf(seedCard('a', 'todo', 'A'));
        },
      },
    );
    cardNode(root, 'a').click();
    expect(root.querySelector('.card-detail-skills')?.textContent).toBe('Skills: s1');
    expect(root.querySelector('.card-detail-model')?.textContent).toBe('Model: m1');
    expect(root.querySelector('.card-detail-model-provider')?.textContent).toBe(
      'Model provider: p1',
    );
    panelButton(root, 'Edit').click();
    setField(panelField(root, 'Skills'), '');
    setField(panelField(root, 'Model'), '');
    setField(panelField(root, 'Model provider'), '');
    panelButton(root, 'Save').click();
    await settle();
    expect(edits[0]).toMatchObject({ skills: null, model: null, modelProvider: null });

    const formRoot = rootWithId();
    new SurfaceRenderer(formRoot, 'page').renderBoard(boardOf(), UNUSED_HANDLERS);
    formRoot.querySelector<HTMLButtonElement>('section[data-column-id="todo"] button')?.click();
    const labels = [...formRoot.querySelectorAll('.board-card-form .oc-sdk-field-label')].map(
      (node) => node.textContent,
    );
    expect(labels).toEqual(['Title']);
  });

  test('unpinned Start uses guest startSession; skills-only and model pin use session/start', async () => {
    const unpinned = fakeHost(
      new Map([
        [
          BOARD_STORAGE_KEY,
          serializeBoardState(boardOf(seedCard('u', 'ready', 'U', undefined, 'p1'))),
        ],
      ]),
      [P1],
    );
    const mountedU = await mountBoard(unpinned, { ...counterDeps(), nowIso: () => PANEL_ISO });
    cardNode(mountedU.root, 'u').click();
    sessionButton(mountedU.root, 'Start').click();
    await settle();
    expect(unpinned.startSessionCalls).toBe(1);
    expect(unpinned.serviceRequests.some((r) => r.path === '/v1/session/start')).toBe(false);
    expect(unpinned.serviceBoard()?.tasks[0]?.columnId).toBe('running');
    // Default fake host returns sent:'sent' and linked:true → no warning parts.
    expect(sessionNotes(mountedU.root)).toEqual([]);
    expect(unpinned.startSessionRequests[0]?.worktree).toBeUndefined();

    const skillsOnly = fakeHost(
      new Map([
        [
          BOARD_STORAGE_KEY,
          serializeBoardState(
            boardOf(withPin(seedCard('s', 'ready', 'S', undefined, 'p1'), { skills: ['alpha'] })),
          ),
        ],
      ]),
      [P1],
    );
    const mountedS = await mountBoard(skillsOnly, { ...counterDeps(), nowIso: () => PANEL_ISO });
    cardNode(mountedS.root, 's').click();
    sessionButton(mountedS.root, 'Start').click();
    await settle();
    expect(skillsOnly.startSessionCalls).toBe(0);
    const startReq = skillsOnly.serviceRequests.find((r) => r.path === '/v1/session/start');
    expect(startReq?.method).toBe('POST');
    expect(JSON.parse(startReq?.body ?? '{}')).toEqual({ boardSlug: 'default', cardId: 's' });
    expect(skillsOnly.serviceSessionStarts[0]?.prompt.startsWith('Skills:\n- alpha\n\n')).toBe(
      true,
    );
    expect(skillsOnly.serviceSessionStarts[0]?.model).toBeUndefined();
    expect(sessionNotes(mountedS.root).some((n) => n.includes('created'))).toBe(false);
    expect(skillsOnly.serviceBoard()?.tasks[0]?.columnId).toBe('running');

    const modelPin = fakeHost(
      new Map([
        [
          BOARD_STORAGE_KEY,
          serializeBoardState(
            boardOf(
              withPin(seedCard('m', 'ready', 'M', undefined, 'p1'), {
                model: 'opus',
                modelProvider: 'anthropic',
              }),
            ),
          ),
        ],
      ]),
      [P1],
    );
    const mountedM = await mountBoard(modelPin, { ...counterDeps(), nowIso: () => PANEL_ISO });
    cardNode(mountedM.root, 'm').click();
    sessionButton(mountedM.root, 'Start').click();
    await settle();
    expect(modelPin.startSessionCalls).toBe(0);
    expect(modelPin.serviceSessionStarts[0]?.model).toBe('anthropic/opus');
    expect(modelPin.serviceBoard()?.tasks[0]?.columnId).toBe('running');
  });

  test('pinned Phase 2 fail stays ready; Phase 3 orphan names sessionId', async () => {
    const failHost = fakeHost(
      new Map([
        [
          BOARD_STORAGE_KEY,
          serializeBoardState(
            boardOf(withPin(seedCard('f2', 'ready', 'F2', undefined, 'p1'), { model: 'm' })),
          ),
        ],
      ]),
      [P1],
    );
    const mountedFail = await mountBoard(failHost, { ...counterDeps(), nowIso: () => PANEL_ISO });
    const original = failHost.host.serviceRequest.bind(failHost.host);
    (failHost.host as { serviceRequest: typeof original }).serviceRequest = async (request) => {
      if (request.path === '/v1/session/start') {
        return { status: 400, body: JSON.stringify({ error: 'unknown skill' }) };
      }
      return original(request);
    };
    cardNode(mountedFail.root, 'f2').click();
    sessionButton(mountedFail.root, 'Start').click();
    await settle();
    expect(sessionErrorText(mountedFail.root)).toContain('unknown skill');
    expect(failHost.serviceBoard()?.tasks[0]?.columnId).toBe('ready');
    expect(failHost.serviceBoard()?.tasks[0]?.assigneeSessionId).toBeUndefined();
    expect(failHost.startSessionCalls).toBe(0);

    const orphanHost = fakeHost(
      new Map([
        [
          BOARD_STORAGE_KEY,
          serializeBoardState(
            boardOf(withPin(seedCard('o', 'ready', 'O', undefined, 'p1'), { skills: ['y'] })),
          ),
        ],
      ]),
      [P1],
    );
    const mountedOrphan = await mountBoard(orphanHost, {
      ...counterDeps(),
      nowIso: () => PANEL_ISO,
    });
    const orig = orphanHost.host.serviceRequest.bind(orphanHost.host);
    (orphanHost.host as { serviceRequest: typeof orig }).serviceRequest = async (request) => {
      if (request.path === '/v1/apply' && request.body !== undefined) {
        const body = JSON.parse(request.body) as { command?: { type?: string } };
        if (body.command?.type === 'startCardSession') {
          return { status: 400, body: JSON.stringify({ error: 'apply boom' }) };
        }
      }
      return orig(request);
    };
    cardNode(mountedOrphan.root, 'o').click();
    sessionButton(mountedOrphan.root, 'Start').click();
    await settle();
    expect(sessionErrorText(mountedOrphan.root)).toContain('svc-ses-1');
    expect(sessionErrorText(mountedOrphan.root)).toContain('apply boom');
  });

  test('running edit of pin does not call session start', async () => {
    const root = rootWithId();
    const renderer = new SurfaceRenderer(root, 'page');
    let updated = false;
    renderer.renderBoard(
      boardOf(
        withPin(seedCard('r', 'running', 'R', undefined, 'p1', undefined, 'ses-1'), {
          skills: ['old'],
        }),
      ),
      {
        ...UNUSED_HANDLERS,
        onUpdateCard: async (_id, input) => {
          updated = true;
          expect(input.skills).toEqual(['new']);
          return boardOf(
            withPin(seedCard('r', 'running', 'R', undefined, 'p1', undefined, 'ses-1'), {
              skills: ['new'],
            }),
          );
        },
        onStartCardSession: async () => {
          throw new Error('should not start');
        },
      },
    );
    cardNode(root, 'r').click();
    panelButton(root, 'Edit').click();
    setField(panelField(root, 'Skills'), 'new');
    panelButton(root, 'Save').click();
    await settle();
    expect(updated).toBe(true);
  });
});
