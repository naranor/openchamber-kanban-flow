import {
  GUEST_ATTACH_ID_MAX,
  GUEST_ATTACH_TEXT_MAX,
  GUEST_ATTACH_TITLE_MAX,
  GUEST_ATTACH_URL_MAX,
  type GuestSessionsSnapshot,
  type GuestWorktree,
  type HostClient,
  type StartSessionRequest,
} from '@openchamber/sdk';

const PROVIDER_ID_PATTERN = /^[a-z][a-z0-9-]*$/;

export const SESSION_PROVIDER_ID = 'kanban-flow';
// Upper bound matching OpenChamber host identity transport cap before postMessage.
export const HOST_IDENTITY_MAX = 1024;

export type StartSessionInput = {
  readonly providerId: string;
  readonly id: string;
  readonly title: string;
  readonly url: string;
  readonly text: string;
  readonly projectId: string;
  readonly worktree?: boolean | { readonly kind: 'existing'; readonly directory: string };
};

export type StartedHostSession = {
  readonly sessionId: string;
  readonly worktree?: GuestWorktree;
  readonly warning?: string;
};

export function buildCardSessionUrl(cardId: string): string {
  return `${SESSION_PROVIDER_ID}://card/${encodeURIComponent(cardId.trim())}`;
}

export function validateStartSessionInput(input: StartSessionInput): StartSessionRequest {
  const providerId = input.providerId.trim();
  if (!PROVIDER_ID_PATTERN.test(providerId)) {
    throw new Error('Invalid session provider id');
  }

  const id = input.id.trim();
  if (id.length === 0) {
    throw new Error('Card id is required to start session');
  }
  if (id.length > GUEST_ATTACH_ID_MAX) {
    throw new Error(
      `Card id exceeds OpenChamber limit (${id.length} / ${GUEST_ATTACH_ID_MAX} chars)`,
    );
  }

  const title = input.title.trim();
  if (title.length === 0) {
    throw new Error('Card title is required to start session');
  }
  if (title.length > GUEST_ATTACH_TITLE_MAX) {
    throw new Error(
      `Card title exceeds OpenChamber limit (${title.length} / ${GUEST_ATTACH_TITLE_MAX} chars)`,
    );
  }

  const url = input.url.trim();
  if (url.length === 0) {
    throw new Error('Session url is required');
  }
  if (url.length > GUEST_ATTACH_URL_MAX) {
    throw new Error(
      `Session url exceeds OpenChamber limit (${url.length} / ${GUEST_ATTACH_URL_MAX} chars)`,
    );
  }

  // Keep projectId untrimmed so exact project identity survives round-trip while rejecting blank ids.
  if (input.projectId.trim().length === 0) {
    throw new Error('Project id is required');
  }
  if (input.projectId.length > HOST_IDENTITY_MAX) {
    throw new Error(`Project id exceeds OpenChamber limit (${HOST_IDENTITY_MAX} chars)`);
  }

  const text = input.text.trim();
  if (text.length === 0) {
    throw new Error('Prompt text is required');
  }
  if (text.length > GUEST_ATTACH_TEXT_MAX) {
    throw new Error(
      `Prompt exceeds OpenChamber limit (${text.length} / ${GUEST_ATTACH_TEXT_MAX} chars)`,
    );
  }

  return {
    providerId,
    id,
    title,
    url,
    text,
    projectId: input.projectId,
    ...(input.worktree === undefined ? {} : { worktree: input.worktree }),
    navigation: 'preserve',
  };
}

export async function startHostSession(
  host: HostClient,
  input: StartSessionInput,
): Promise<StartedHostSession> {
  const request = validateStartSessionInput(input);
  const result = await host.startSession(request);

  if (result.sessionId === null) {
    const prefix =
      result.failure === 'bootstrap-failed'
        ? 'Worktree bootstrap failed'
        : 'Session creation failed';
    const branch =
      result.worktree !== undefined && result.worktree.branch.length > 0
        ? ` (branch ${result.worktree.branch})`
        : '';
    const retained =
      result.directory.trim() === '' ? '' : `; worktree retained at ${result.directory}${branch}`;
    throw new Error(`${prefix}${retained}. Inspect before starting again.`);
  }

  if (typeof result.sessionId !== 'string' || result.sessionId.trim() === '') {
    throw new Error('Host returned an empty session id');
  }

  const parts: string[] = [];
  if (result.sent !== 'sent') {
    parts.push(`initial prompt ${result.sent}`);
  }
  if (result.linked === false) {
    parts.push('card link failed');
  }
  const warning =
    parts.length > 0 ? `Session ${result.sessionId} created (${parts.join('; ')})` : undefined;

  return {
    sessionId: result.sessionId,
    ...(result.worktree !== undefined ? { worktree: result.worktree } : {}),
    ...(warning !== undefined ? { warning } : {}),
  };
}

export async function openHostSession(host: HostClient, sessionId: string): Promise<void> {
  if (sessionId.trim().length === 0) {
    throw new Error('Session id is required');
  }
  if (sessionId.length > HOST_IDENTITY_MAX) {
    throw new Error(`Session id exceeds OpenChamber limit (${HOST_IDENTITY_MAX} chars)`);
  }
  await host.openSession(sessionId);
}

export type SessionsSnapshotListener = (snapshot: GuestSessionsSnapshot) => void;

/**
 * One-shot listSessions, then onSessions push. No timers.
 * Returns unsubscribe that tears down the push subscription.
 */
export async function subscribeHostSessions(
  host: HostClient,
  projectId: string,
  listener: SessionsSnapshotListener,
): Promise<() => void> {
  if (projectId.trim().length === 0) {
    throw new Error('Project id is required');
  }
  if (projectId.length > HOST_IDENTITY_MAX) {
    throw new Error(`Project id exceeds OpenChamber limit (${HOST_IDENTITY_MAX} chars)`);
  }
  const initial = await host.listSessions(projectId);
  listener(initial);
  return host.onSessions(projectId, listener);
}
