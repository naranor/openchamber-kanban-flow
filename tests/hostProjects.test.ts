import { describe, expect, test } from 'bun:test';
import {
  type GuestProject,
  type GuestProjectsSnapshot,
  type HostClient,
  HostRequestError,
} from '@openchamber/sdk';
import {
  PROJECTS_LOAD_ERROR_MESSAGE,
  type ProjectsState,
  subscribeHostProjects,
} from '../src/host/index.ts';
import { deferred } from './support/host.ts';

function project(id: string, name = `Name ${id}`, directory = `/dir/${id}`): GuestProject {
  return { id, name, directory };
}

describe('host project subscription adapter', () => {
  test('barrel exports PROJECTS_LOAD_ERROR_MESSAGE and subscribeHostProjects', () => {
    expect(PROJECTS_LOAD_ERROR_MESSAGE).toBe('Failed to load projects');
    expect(typeof subscribeHostProjects).toBe('function');
  });

  test('skips synthetic loading when host.onProjects emits ready synchronously', async () => {
    const states: ProjectsState[] = [];
    const p1 = project('p1', 'App', '/app');
    let unsubscribes = 0;
    const host = {
      onProjects: async (listener: (snapshot: GuestProjectsSnapshot) => void) => {
        listener({ kind: 'projects', state: 'ready', projects: [p1] });
        return () => {
          unsubscribes += 1;
        };
      },
    } as unknown as HostClient;

    const cancel = subscribeHostProjects(host, (state) => {
      states.push(state);
    });
    await Promise.resolve();

    expect(states).toEqual([
      { status: 'ready', projects: [{ id: 'p1', name: 'App', directory: '/app' }] },
    ]);
    cancel();
    expect(unsubscribes).toBe(1);
  });

  test('async registration emits loading then maps loading, ready, and error snapshots with defensive cloning', async () => {
    const states: ProjectsState[] = [];
    const reg = deferred<() => void>();
    let emit: (snapshot: GuestProjectsSnapshot) => void = () => undefined;
    const host = {
      onProjects: (listener: (snapshot: GuestProjectsSnapshot) => void) => {
        emit = listener;
        return reg.promise;
      },
    } as unknown as HostClient;

    const cancel = subscribeHostProjects(host, (state) => {
      states.push(state);
    });

    expect(states).toEqual([{ status: 'loading', projects: [] }]);

    const input: GuestProject[] = [project('p1', 'One', '/one')];
    emit({ kind: 'projects', state: 'loading', projects: input });
    const first = input[0];
    if (first !== undefined) {
      first.name = 'Mutated';
    }
    input.push(project('p2'));
    emit({ kind: 'projects', state: 'ready', projects: [project('p1', 'Alpha', '/alpha')] });
    emit({ kind: 'projects', state: 'error', projects: [project('p1', 'Alpha', '/alpha')] });
    reg.resolve(() => undefined);
    await Promise.resolve();

    expect(states).toEqual([
      { status: 'loading', projects: [] },
      { status: 'loading', projects: [{ id: 'p1', name: 'One', directory: '/one' }] },
      { status: 'ready', projects: [{ id: 'p1', name: 'Alpha', directory: '/alpha' }] },
      {
        status: 'error',
        projects: [{ id: 'p1', name: 'Alpha', directory: '/alpha' }],
        message: 'Failed to load projects',
      },
    ]);
    cancel();
  });

  test('sync throw emits single error without loading and does not retry', () => {
    const states: ProjectsState[] = [];
    let calls = 0;
    const host = {
      onProjects: () => {
        calls += 1;
        throw new Error('NOT_GRANTED');
      },
    } as unknown as HostClient;

    const cancel = subscribeHostProjects(host, (state) => {
      states.push(state);
    });

    expect(calls).toBe(1);
    expect(states).toEqual([{ status: 'error', projects: [], message: 'NOT_GRANTED' }]);
    cancel();
  });

  test('async rejections emit loading then error with empty projects and do not retry', async () => {
    for (const reason of [
      new HostRequestError('NOT_GRANTED', 'denied'),
      new Error('failed'),
      'plain string',
    ]) {
      const states: ProjectsState[] = [];
      let calls = 0;
      const reg = deferred<() => void>();
      const host = {
        onProjects: () => {
          calls += 1;
          return reg.promise;
        },
      } as unknown as HostClient;

      subscribeHostProjects(host, (state) => {
        states.push(state);
      });
      reg.reject(reason);
      await Promise.resolve();
      await Promise.resolve();

      expect(calls).toBe(1);
      expect(states).toEqual([
        { status: 'loading', projects: [] },
        {
          status: 'error',
          projects: [],
          message: reason instanceof Error ? reason.message : String(reason),
        },
      ]);
    }
  });

  test('rejection after ready snapshot clears retained projects, ignores later snapshots, and cancel calls no unsubscribe', async () => {
    const states: ProjectsState[] = [];
    const reg = deferred<() => void>();
    let emit: (snapshot: GuestProjectsSnapshot) => void = () => undefined;
    const host = {
      onProjects: (listener: (snapshot: GuestProjectsSnapshot) => void) => {
        emit = listener;
        return reg.promise;
      },
    } as unknown as HostClient;

    const cancel = subscribeHostProjects(host, (state) => {
      states.push(state);
    });
    emit({ kind: 'projects', state: 'ready', projects: [project('p1', 'App', '/app')] });
    reg.reject(new Error('x'));
    await Promise.resolve();
    await Promise.resolve();
    emit({ kind: 'projects', state: 'ready', projects: [project('p2', 'Beta', '/beta')] });
    cancel();

    expect(states).toEqual([
      { status: 'loading', projects: [] },
      { status: 'ready', projects: [{ id: 'p1', name: 'App', directory: '/app' }] },
      { status: 'error', projects: [], message: 'x' },
    ]);
  });

  test('cancelling before resolve unsubscribes immediately on resolve and ignores later events', async () => {
    const states: ProjectsState[] = [];
    const reg = deferred<() => void>();
    let emit: (snapshot: GuestProjectsSnapshot) => void = () => undefined;
    let unsubscribes = 0;
    const host = {
      onProjects: (listener: (snapshot: GuestProjectsSnapshot) => void) => {
        emit = listener;
        return reg.promise;
      },
    } as unknown as HostClient;

    const cancel = subscribeHostProjects(host, (state) => {
      states.push(state);
    });
    cancel();
    cancel();
    reg.resolve(() => {
      unsubscribes += 1;
    });
    await Promise.resolve();
    emit({ kind: 'projects', state: 'ready', projects: [project('p1')] });

    expect(unsubscribes).toBe(1);
    expect(states).toEqual([{ status: 'loading', projects: [] }]);
  });

  test('cancelling before reject suppresses late rejection error', async () => {
    const states: ProjectsState[] = [];
    const reg = deferred<() => void>();
    const host = {
      onProjects: () => reg.promise,
    } as unknown as HostClient;

    const cancel = subscribeHostProjects(host, (state) => {
      states.push(state);
    });
    cancel();
    reg.reject(new Error('late'));
    await Promise.resolve();
    await Promise.resolve();

    expect(states).toEqual([{ status: 'loading', projects: [] }]);
  });

  test('double cancel after resolve calls host unsubscribe once and ignores later snapshots', async () => {
    const states: ProjectsState[] = [];
    let emit: (snapshot: GuestProjectsSnapshot) => void = () => undefined;
    let unsubscribes = 0;
    const host = {
      onProjects: async (listener: (snapshot: GuestProjectsSnapshot) => void) => {
        emit = listener;
        return () => {
          unsubscribes += 1;
        };
      },
    } as unknown as HostClient;

    const cancel = subscribeHostProjects(host, (state) => {
      states.push(state);
    });
    await Promise.resolve();
    cancel();
    cancel();
    emit({ kind: 'projects', state: 'ready', projects: [project('p1')] });

    expect(unsubscribes).toBe(1);
    expect(states).toEqual([{ status: 'loading', projects: [] }]);
  });

  test('source uses no typeof host.onProjects guard and missing method emits single error without loading', async () => {
    const source = await Bun.file('src/host/projects.ts').text();
    expect(source).not.toContain('typeof host.onProjects');

    const states: ProjectsState[] = [];
    subscribeHostProjects({} as unknown as HostClient, (state) => {
      states.push(state);
    });

    expect(states).toHaveLength(1);
    expect(states[0]?.status).toBe('error');
    expect(states[0]?.projects).toEqual([]);
    if (states[0]?.status === 'error') {
      expect(states[0].message.length).toBeGreaterThan(0);
    }
  });
});
