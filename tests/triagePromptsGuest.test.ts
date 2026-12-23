import { beforeAll, describe, expect, test } from 'bun:test';
import type { GuestProject } from '@openchamber/sdk';
import { BOARD_STORAGE_KEY, serializeBoardState } from '../src/store/index.ts';
import { installDom, settle } from './support/dom.ts';
import { boardOf, counterDeps, fakeHost, seedCard } from './support/host.ts';
import { cardNode, mountBoard, panelButton } from './support/panel.ts';

beforeAll(installDom);

const P1: GuestProject = { id: 'p1', name: 'App', directory: '/app' };

describe('triage prompt guest wiring', () => {
  test('Specify posts /v1/triage/run and does not generate', async () => {
    const card = {
      ...seedCard('triage-card', 'triage', 'Add export', undefined, 'p1'),
      description: '',
    };
    const fake = fakeHost(new Map([[BOARD_STORAGE_KEY, serializeBoardState(boardOf(card))]]), [P1]);
    const { root } = await mountBoard(fake, { ...counterDeps() });
    cardNode(root, 'triage-card').click();
    panelButton(root, 'Specify').click();
    await settle();
    await settle();
    expect(fake.generateRequests).toHaveLength(0);
    const run = fake.serviceRequests.find((request) => request.path === '/v1/triage/run');
    expect(run?.method).toBe('POST');
    expect(JSON.parse(run?.body ?? '{}')).toEqual({
      boardSlug: 'default',
      cardId: 'triage-card',
      mode: 'specify',
    });
  });

  test('Decompose posts /v1/triage/run and does not generate', async () => {
    const card = {
      ...seedCard('triage-card', 'triage', 'Add export', undefined, 'p1'),
      description: '',
    };
    const fake = fakeHost(new Map([[BOARD_STORAGE_KEY, serializeBoardState(boardOf(card))]]), [P1]);
    const { root } = await mountBoard(fake, { ...counterDeps() });
    cardNode(root, 'triage-card').click();
    panelButton(root, 'Decompose').click();
    await settle();
    await settle();
    expect(fake.generateRequests).toHaveLength(0);
    const run = fake.serviceRequests.find((request) => request.path === '/v1/triage/run');
    expect(run?.method).toBe('POST');
    expect(JSON.parse(run?.body ?? '{}')).toEqual({
      boardSlug: 'default',
      cardId: 'triage-card',
      mode: 'decompose',
    });
  });

  test('Specify reload keeps detail open and Escape still closes it', async () => {
    const card = seedCard('triage-card', 'triage', 'Add export', undefined, 'p1');
    const fake = fakeHost(new Map([[BOARD_STORAGE_KEY, serializeBoardState(boardOf(card))]]), [P1]);
    const { root } = await mountBoard(fake, { ...counterDeps() });
    cardNode(root, 'triage-card').click();
    panelButton(root, 'Specify').click();
    await settle();
    await settle();
    fake.emitServiceEvent('kanban-flow.board-changed', { at: '2026-12-23T12:00:00.000Z' });
    await settle();
    await settle();
    expect(root.querySelector('section.card-detail')).not.toBeNull();
    expect(fake.generateRequests).toHaveLength(0);
    root.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(root.querySelector('section.card-detail')).toBeNull();
  });
});
