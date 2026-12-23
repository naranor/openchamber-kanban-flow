import { describe, expect, test } from 'bun:test';
import {
  GUEST_ATTACH_ID_MAX,
  GUEST_ATTACH_TEXT_MAX,
  GUEST_ATTACH_TITLE_MAX,
  GUEST_ATTACH_URL_MAX,
  type GuestWorktree,
  HostRequestError,
} from '@openchamber/sdk';
import * as hostBarrel from '../src/host/index.ts';
import {
  buildCardSessionUrl,
  HOST_IDENTITY_MAX,
  openHostSession,
  SESSION_PROVIDER_ID,
  type StartedHostSession,
  type StartSessionInput,
  startHostSession,
  validateStartSessionInput,
} from '../src/host/index.ts';
import { fakeHost } from './support/host.ts';

function validInput(overrides: Partial<StartSessionInput> = {}): StartSessionInput {
  return {
    providerId: SESSION_PROVIDER_ID,
    id: 'c1',
    title: 'Implement card',
    url: 'kanban-flow://card/c1',
    text: 'Title: Implement card\nCard: c1',
    projectId: 'proj-1',
    ...overrides,
  };
}

describe('host session adapter exports, constants, and buildCardSessionUrl', () => {
  test('exports expected API and SESSION_PROVIDER_ID matches package.json openchamber.id', async () => {
    expect(SESSION_PROVIDER_ID).toBe('kanban-flow');
    expect(HOST_IDENTITY_MAX).toBe(1024);
    expect(hostBarrel.SESSION_PROVIDER_ID).toBe('kanban-flow');
    expect(hostBarrel.HOST_IDENTITY_MAX).toBe(1024);
    expect(typeof hostBarrel.buildCardSessionUrl).toBe('function');
    expect(typeof hostBarrel.validateStartSessionInput).toBe('function');
    expect(typeof hostBarrel.startHostSession).toBe('function');
    expect(typeof hostBarrel.openHostSession).toBe('function');

    const pkg = (await Bun.file('package.json').json()) as {
      openchamber: { id: string };
    };
    expect(SESSION_PROVIDER_ID).toBe(pkg.openchamber.id);
  });

  test('buildCardSessionUrl trims, encodes, and handles blank ids', () => {
    expect(buildCardSessionUrl('c/1 a')).toBe('kanban-flow://card/c%2F1%20a');
    expect(buildCardSessionUrl('  c1  ')).toBe('kanban-flow://card/c1');
    expect(buildCardSessionUrl('')).toBe('kanban-flow://card/');
    expect(buildCardSessionUrl('   ')).toBe('kanban-flow://card/');
  });
});

describe('validateStartSessionInput and SDK bounds', () => {
  test('enforces exact check order and bounds before calling host, preserving untrimmed projectId', async () => {
    const fake = fakeHost();

    for (const badProvider of ['', '   ', 'Kanban-flow', '1kanban', 'bad_provider']) {
      await expect(
        startHostSession(fake.host, validInput({ providerId: badProvider })),
      ).rejects.toThrow('Invalid session provider id');
    }

    expect(() => validateStartSessionInput(validInput({ id: '   ' }))).toThrow(
      'Card id is required to start session',
    );
    expect(() =>
      validateStartSessionInput(validInput({ id: 'a'.repeat(GUEST_ATTACH_ID_MAX + 1) })),
    ).toThrow(
      `Card id exceeds OpenChamber limit (${GUEST_ATTACH_ID_MAX + 1} / ${GUEST_ATTACH_ID_MAX} chars)`,
    );

    expect(() => validateStartSessionInput(validInput({ title: '  \n ' }))).toThrow(
      'Card title is required to start session',
    );
    expect(() =>
      validateStartSessionInput(validInput({ title: 'a'.repeat(GUEST_ATTACH_TITLE_MAX + 1) })),
    ).toThrow(
      `Card title exceeds OpenChamber limit (${GUEST_ATTACH_TITLE_MAX + 1} / ${GUEST_ATTACH_TITLE_MAX} chars)`,
    );

    expect(() => validateStartSessionInput(validInput({ url: '  ' }))).toThrow(
      'Session url is required',
    );
    expect(() =>
      validateStartSessionInput(validInput({ url: 'u'.repeat(GUEST_ATTACH_URL_MAX + 1) })),
    ).toThrow(
      `Session url exceeds OpenChamber limit (${GUEST_ATTACH_URL_MAX + 1} / ${GUEST_ATTACH_URL_MAX} chars)`,
    );

    expect(() => validateStartSessionInput(validInput({ projectId: '   ' }))).toThrow(
      'Project id is required',
    );
    // Raw projectId length (not trimmed) is enforced against HOST_IDENTITY_MAX.
    expect(() =>
      validateStartSessionInput(validInput({ projectId: ` ${'p'.repeat(HOST_IDENTITY_MAX)} ` })),
    ).toThrow(`Project id exceeds OpenChamber limit (${HOST_IDENTITY_MAX} chars)`);

    expect(() => validateStartSessionInput(validInput({ text: '\t\n' }))).toThrow(
      'Prompt text is required',
    );
    expect(() =>
      validateStartSessionInput(validInput({ text: 't'.repeat(GUEST_ATTACH_TEXT_MAX + 1) })),
    ).toThrow(
      `Prompt exceeds OpenChamber limit (${GUEST_ATTACH_TEXT_MAX + 1} / ${GUEST_ATTACH_TEXT_MAX} chars)`,
    );

    //Precedence check: earlier check wins when multiple fields are invalid.
    expect(() =>
      validateStartSessionInput(
        validInput({ providerId: 'Bad', id: '', title: '', url: '', projectId: '', text: '' }),
      ),
    ).toThrow('Invalid session provider id');

    expect(fake.startSessionCalls).toBe(0);

    // Padded valid fields at exact max length pass cleanly and projectId stays untrimmed.
    const exact = validateStartSessionInput({
      providerId: `  ${SESSION_PROVIDER_ID}  `,
      id: ` ${'i'.repeat(GUEST_ATTACH_ID_MAX)} `,
      title: ` ${'t'.repeat(GUEST_ATTACH_TITLE_MAX)} `,
      url: ` ${'u'.repeat(GUEST_ATTACH_URL_MAX)} `,
      projectId: ' p1 ',
      text: ` ${'x'.repeat(GUEST_ATTACH_TEXT_MAX)} `,
    });
    expect(exact).toEqual({
      providerId: SESSION_PROVIDER_ID,
      id: 'i'.repeat(GUEST_ATTACH_ID_MAX),
      title: 't'.repeat(GUEST_ATTACH_TITLE_MAX),
      url: 'u'.repeat(GUEST_ATTACH_URL_MAX),
      projectId: ' p1 ',
      text: 'x'.repeat(GUEST_ATTACH_TEXT_MAX),
      navigation: 'preserve',
    });
  });
});

describe('startHostSession and openHostSession', () => {
  test('calls host.startSession once and handles sent, warnings, blank sessionId, partial failures, and rejections', async () => {
    const fake = fakeHost();

    fake.nextStartSession(async () => ({ sessionId: 'ses-1', sent: 'sent', linked: true }));
    const ok: StartedHostSession = await startHostSession(fake.host, validInput());
    expect(ok).toEqual({ sessionId: 'ses-1' });
    expect('worktree' in ok).toBe(false);
    expect('warning' in ok).toBe(false);
    expect(fake.startSessionCalls).toBe(1);
    expect(fake.startSessionRequests[0]).toEqual({
      providerId: SESSION_PROVIDER_ID,
      id: 'c1',
      title: 'Implement card',
      url: 'kanban-flow://card/c1',
      text: 'Title: Implement card\nCard: c1',
      projectId: 'proj-1',
      navigation: 'preserve',
    });

    const wt: GuestWorktree = {
      directory: '/wt/c1',
      name: 'wt-c1',
      branch: 'feat-c1',
      status: 'ready',
    };
    fake.nextStartSession(async () => ({
      sessionId: 'ses-2',
      sent: 'no-model',
      linked: false,
      worktree: wt,
    }));
    const warned = await startHostSession(fake.host, validInput());
    expect(warned).toEqual({
      sessionId: 'ses-2',
      worktree: wt,
      warning: 'Session ses-2 created (initial prompt no-model; card link failed)',
    });

    fake.nextStartSession(async () => ({ sessionId: 'ses-3', sent: 'failed' }));
    const sentFailed = await startHostSession(fake.host, validInput());
    expect(sentFailed.warning).toBe('Session ses-3 created (initial prompt failed)');

    fake.nextStartSession(async () => ({ sessionId: '   ', sent: 'sent', linked: true }));
    await expect(startHostSession(fake.host, validInput())).rejects.toThrow(
      'Host returned an empty session id',
    );
    fake.nextStartSession(async () => ({
      sessionId: 42 as unknown as string,
      sent: 'sent',
      linked: true,
    }));
    await expect(startHostSession(fake.host, validInput())).rejects.toThrow(
      'Host returned an empty session id',
    );

    fake.nextStartSession(async () => ({
      sessionId: null,
      sent: 'skipped',
      directory: '/wt/a',
      worktree: { directory: '/wt/a', name: 'a', branch: 'feat-a', status: 'ready' },
      failure: 'bootstrap-failed',
    }));
    await expect(startHostSession(fake.host, validInput())).rejects.toThrow(
      'Worktree bootstrap failed; worktree retained at /wt/a (branch feat-a). Inspect before starting again.',
    );

    fake.nextStartSession(async () => ({
      sessionId: null,
      sent: 'skipped',
      directory: '/wt/b',
      worktree: { directory: '/wt/b', name: 'b', branch: '', status: 'ready' },
      failure: 'session-create-failed',
    }));
    await expect(startHostSession(fake.host, validInput())).rejects.toThrow(
      'Session creation failed; worktree retained at /wt/b. Inspect before starting again.',
    );

    fake.nextStartSession(async () => ({
      sessionId: null,
      sent: 'skipped',
      directory: '/wt/c',
      worktree: { directory: '/wt/c', name: 'c', branch: ' feat-c ', status: 'ready' },
      failure: 'bootstrap-failed',
    }));
    await expect(startHostSession(fake.host, validInput())).rejects.toThrow(
      'Worktree bootstrap failed; worktree retained at /wt/c (branch  feat-c ). Inspect before starting again.',
    );

    // Rejections propagate unchanged without retries.
    fake.nextStartSession(async () => {
      throw new HostRequestError('HOST_TIMEOUT', 'host.startSession failed');
    });
    const beforeRej = fake.startSessionCalls;
    await expect(startHostSession(fake.host, validInput())).rejects.toThrow(
      'host.startSession failed',
    );
    expect(fake.startSessionCalls).toBe(beforeRej + 1);

    fake.nextStartSession(async () => {
      throw 'boom';
    });
    await expect(startHostSession(fake.host, validInput())).rejects.toBe('boom');
  });

  test('openHostSession validates bounds before calling host once with zero retry', async () => {
    const fake = fakeHost();
    await expect(openHostSession(fake.host, '   ')).rejects.toThrow('Session id is required');
    await expect(openHostSession(fake.host, 'x'.repeat(HOST_IDENTITY_MAX + 1))).rejects.toThrow(
      `Session id exceeds OpenChamber limit (${HOST_IDENTITY_MAX} chars)`,
    );
    expect(fake.openSessionCalls).toBe(0);

    await openHostSession(fake.host, 'ses-1');
    await openHostSession(fake.host, 'x'.repeat(HOST_IDENTITY_MAX));
    expect(fake.openSessionIds).toEqual(['ses-1', 'x'.repeat(HOST_IDENTITY_MAX)]);
    expect(fake.openSessionCalls).toBe(2);

    fake.nextOpenSession(async () => {
      throw new Error('open failed');
    });
    await expect(openHostSession(fake.host, 'ses-2')).rejects.toThrow('open failed');
    expect(fake.openSessionCalls).toBe(3);
  });

  test('forwards an explicit worktree request and an existing directory', () => {
    expect(validateStartSessionInput(validInput({ worktree: true })).worktree).toBe(true);
    expect(
      validateStartSessionInput(validInput({ worktree: { kind: 'existing', directory: '/wt/c1' } }))
        .worktree,
    ).toEqual({ kind: 'existing', directory: '/wt/c1' });
  });
});
