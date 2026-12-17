import { beforeAll, describe, expect, test } from 'bun:test';
import type { GuestProject } from '@openchamber/sdk';
import { BOARD_STORAGE_KEY, serializeBoardState } from '../src/store/index.ts';
import { installDom, settle } from './support/dom.ts';
import { boardOf, counterDeps, fakeHost, seedCard } from './support/host.ts';
import { cardNode, mountBoard, panelButton } from './support/panel.ts';

beforeAll(installDom);

const P1: GuestProject = { id: 'p1', name: 'App', directory: '/app' };

describe('triage prompt guest wiring', () => {
  test('Specify sends non-empty user prompt and dedicated system prompt', async () => {
    const card = { ...seedCard('triage-card', 'triage', 'Add export'), description: '' };
    const fake = fakeHost(new Map([[BOARD_STORAGE_KEY, serializeBoardState(boardOf(card))]]), [P1]);
    fake.nextGenerate(() => Promise.resolve({ text: '{"title":"Add export","description":""}' }));
    const { root } = await mountBoard(fake, { ...counterDeps() });
    cardNode(root, 'triage-card').click();
    panelButton(root, 'Specify').click();
    await settle();
    await settle();
    const request = fake.generateRequests[0];
    expect(request?.prompt).toBe('Title: Add export\nDescription: ');
    expect(request?.system).toContain('## Acceptance criteria');
    expect(request?.system).toContain('Card id: triage-card');
  });

  test('Decompose sends same user prompt and lists ready projects', async () => {
    const card = { ...seedCard('triage-card', 'triage', 'Add export'), description: '' };
    const fake = fakeHost(new Map([[BOARD_STORAGE_KEY, serializeBoardState(boardOf(card))]]), [P1]);
    fake.nextGenerate(() =>
      Promise.resolve({
        text: '{"kind":"specify","title":"Add export","description":""}',
      }),
    );
    const { root } = await mountBoard(fake, { ...counterDeps() });
    cardNode(root, 'triage-card').click();
    panelButton(root, 'Decompose').click();
    await settle();
    await settle();
    const request = fake.generateRequests[0];
    expect(request?.prompt).toBe('Title: Add export\nDescription: ');
    expect(request?.system).toContain('Available projects');
    expect(request?.system).toContain('- App');
    expect(request?.system).toContain('Card id: triage-card');
  });
});
