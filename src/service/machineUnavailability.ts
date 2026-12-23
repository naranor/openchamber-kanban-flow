import { ServiceHostError } from '@openchamber/sdk';

export const QUOTA_EXHAUSTED_TYPE = 'quota_exhausted';
export const TRANSPORT_UNAVAILABLE_TYPE = 'transport_unavailable';

export type MachineUnavailability = 'quota' | 'transport';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function classifyExplicitType(type: string): MachineUnavailability | undefined {
  if (type === QUOTA_EXHAUSTED_TYPE) return 'quota';
  if (type === TRANSPORT_UNAVAILABLE_TYPE) return 'transport';
  return undefined;
}

// Turn failures classify only from the explicit error type, never from message text.
export function classifyTurnUnavailability(content: unknown): MachineUnavailability | undefined {
  if (!isRecord(content) || !isRecord(content.error)) return undefined;
  if (typeof content.error.type !== 'string') return undefined;
  return classifyExplicitType(content.error.type.trim());
}

// Host start failures keep SDK codes. Status 0 is transport down; other HTTP answers stay ordinary.
export function classifyHostStartUnavailability(
  reason: unknown,
): MachineUnavailability | undefined {
  if (!(reason instanceof ServiceHostError)) return undefined;
  const typed = classifyExplicitType(reason.code);
  if (typed !== undefined) return typed;
  if (reason.code === 'HOST_UNAVAILABLE' && reason.status === 0) return 'transport';
  return undefined;
}
