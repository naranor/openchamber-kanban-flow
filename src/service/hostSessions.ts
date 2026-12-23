import {
  GUEST_ATTACH_ID_MAX,
  GUEST_ATTACH_TEXT_MAX,
  GUEST_ATTACH_TITLE_MAX,
  type ServiceHost,
  ServiceHostError,
} from '@openchamber/sdk';

export type ServiceSessionStartInput = {
  readonly prompt: string;
  readonly projectId: string;
  readonly title: string;
  readonly model?: string;
  readonly directory?: string;
};

export type ServiceSessionStarted = {
  readonly sessionId: string;
  readonly directory: string | null;
};

export type StartServiceSession = (
  input: ServiceSessionStartInput,
) => Promise<ServiceSessionStarted>;

export type ServiceSessionControl = {
  readonly lastReply: (sessionId: string) => Promise<string | null>;
  readonly send: (sessionId: string, prompt: string) => Promise<void>;
  readonly stop: (sessionId: string) => Promise<void>;
  readonly answerPermission?: (
    sessionId: string,
    requestId: string,
    decision: 'allow' | 'deny',
    message?: string,
  ) => Promise<void>;
  readonly answerForm?: (sessionId: string, formId: string, message: string) => Promise<void>;
};

export function createHostSessionControl(host: ServiceHost): ServiceSessionControl {
  return {
    lastReply: async (sessionId) => (await host.sessions.lastReply(sessionId)).reply,
    send: async (sessionId, prompt) => {
      await host.sessions.send(sessionId, prompt);
    },
    stop: async (sessionId) => {
      await host.sessions.stop(sessionId);
    },
    answerPermission: async (sessionId, requestId, decision, message) => {
      await host.sessions.answerPermission(sessionId, requestId, {
        decision,
        ...(message === undefined ? {} : { message }),
      });
    },
    answerForm: async (sessionId, formId, message) => {
      await host.sessions.answerForm(sessionId, formId, null, message);
    },
  };
}

// Separate from `ServiceSessionControl` so existing session-control fakes stay unchanged.
export type ServiceSessionStatus = 'idle' | 'busy' | 'waiting';

export type ServiceSessionStatusPort = {
  readonly status: (sessionId: string) => Promise<ServiceSessionStatus>;
};

export function createHostSessionStatus(host: ServiceHost): ServiceSessionStatusPort {
  return { status: async (sessionId) => (await host.sessions.status(sessionId)).status };
}

// Host reports the session is gone. Other failures, including status 0, are not gone.
export function isSessionGone(reason: unknown): boolean {
  return reason instanceof ServiceHostError && reason.status === 404;
}

const SERVICE_MODEL_MAX = 256;

// Enforce the same guest text bounds used by HostClient Start before calling the service host.
export function assertGuestStartBounds(input: ServiceSessionStartInput): void {
  const title = input.title.trim();
  if (title.length === 0) {
    throw new Error('Card title is required to start session');
  }
  if (title.length > GUEST_ATTACH_TITLE_MAX) {
    throw new Error(
      `Card title exceeds OpenChamber limit (${title.length} / ${GUEST_ATTACH_TITLE_MAX} chars)`,
    );
  }
  if (input.projectId.trim().length === 0) {
    throw new Error('Project id is required');
  }
  if (input.projectId.length > GUEST_ATTACH_ID_MAX) {
    throw new Error(`Project id exceeds OpenChamber limit (${GUEST_ATTACH_ID_MAX} chars)`);
  }
  const prompt = input.prompt.trim();
  if (prompt.length === 0) {
    throw new Error('Prompt text is required');
  }
  if (prompt.length > GUEST_ATTACH_TEXT_MAX) {
    throw new Error(
      `Prompt exceeds OpenChamber limit (${prompt.length} / ${GUEST_ATTACH_TEXT_MAX} chars)`,
    );
  }
  if (input.model !== undefined) {
    const model = input.model.trim();
    if (model.length === 0) {
      throw new Error('Model is required when set');
    }
    if (model.length > SERVICE_MODEL_MAX) {
      throw new Error(
        `Model exceeds OpenChamber limit (${model.length} / ${SERVICE_MODEL_MAX} chars)`,
      );
    }
  }
}

export function createHostSessionStarter(host: ServiceHost): StartServiceSession {
  return async (input) => {
    assertGuestStartBounds(input);
    const model =
      input.model === undefined
        ? undefined
        : input.model.trim().length === 0
          ? undefined
          : input.model.trim();
    if (input.directory !== undefined && input.directory.trim() === '') {
      throw new Error('Worktree directory is required');
    }
    const directory = input.directory;
    const started = await host.sessions.start({
      prompt: input.prompt.trim(),
      projectId: input.projectId,
      title: input.title.trim(),
      ...(model === undefined ? {} : { model }),
      ...(directory === undefined ? {} : { directory }),
    });
    return { sessionId: started.sessionId, directory: started.directory };
  };
}
