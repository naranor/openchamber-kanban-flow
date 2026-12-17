import { SESSION_EVENTS_WIRE_VERSION } from '@openchamber/sdk';

interface EventOptions {
  readonly content?: unknown;
  readonly parentId?: string | null;
  readonly directory?: string | null;
}

// Builds a host session-event body that the SDK parser accepts.
export function eventOf(
  type: string,
  sessionId: string,
  options: EventOptions = {},
): Record<string, unknown> {
  return {
    v: SESSION_EVENTS_WIRE_VERSION,
    requestId: `req-${sessionId}`,
    event: {
      id: `evt-${sessionId}-${type}`,
      type,
      at: 1_700_000_000_000,
      session: { id: sessionId, parentId: options.parentId ?? null },
      project: { directory: options.directory ?? null },
      linked: [],
    },
    ...(options.content === undefined ? {} : { content: options.content }),
  };
}

export function finishedContent(reply: string): Record<string, unknown> {
  return { type: 'turn-finished', sessionTitle: null, reply, replyTruncated: false };
}

export function failedContent(errorType: string, message: string): Record<string, unknown> {
  return { type: 'turn-failed', sessionTitle: null, error: { type: errorType, message } };
}
