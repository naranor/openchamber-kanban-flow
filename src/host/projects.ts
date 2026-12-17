import type { GuestProject, GuestProjectsSnapshot, HostClient } from '@openchamber/sdk';

export const PROJECTS_LOAD_ERROR_MESSAGE = 'Failed to load projects';

export type ProjectsState =
  | { readonly status: 'loading'; readonly projects: readonly GuestProject[] }
  | { readonly status: 'ready'; readonly projects: readonly GuestProject[] }
  | {
      readonly status: 'error';
      readonly projects: readonly GuestProject[];
      readonly message: string;
    };

function messageOf(reason: unknown): string {
  return reason instanceof Error ? reason.message : String(reason);
}

function cloneProjects(projects: readonly GuestProject[]): readonly GuestProject[] {
  return projects.map((project) => ({
    id: project.id,
    name: project.name,
    directory: project.directory,
  }));
}

function toProjectsState(snapshot: GuestProjectsSnapshot): ProjectsState {
  const projects = cloneProjects(snapshot.projects);
  switch (snapshot.state) {
    case 'loading':
      return { status: 'loading', projects };
    case 'ready':
      return { status: 'ready', projects };
    case 'error':
      return { status: 'error', projects, message: PROJECTS_LOAD_ERROR_MESSAGE };
  }
}

// Subscribes to live host project snapshots; registration runs without retrying on failure.
export function subscribeHostProjects(
  host: HostClient,
  onState: (state: ProjectsState) => void,
): () => void {
  let active = true;
  let received = false;
  let stop: (() => void) | undefined;

  const fail = (reason: unknown): void => {
    if (!active) {
      return;
    }
    active = false;
    onState({ status: 'error', projects: [], message: messageOf(reason) });
  };

  try {
    const pending = host.onProjects((snapshot) => {
      if (!active) {
        return;
      }
      received = true;
      onState(toProjectsState(snapshot));
    });
    if (!received && active) {
      onState({ status: 'loading', projects: [] });
    }
    pending.then((unsubscribe) => {
      if (!active) {
        unsubscribe();
        return;
      }
      stop = unsubscribe;
    }, fail);
  } catch (reason) {
    fail(reason);
  }

  return () => {
    if (!active) {
      return;
    }
    active = false;
    const unsubscribe = stop;
    stop = undefined;
    unsubscribe?.();
  };
}
