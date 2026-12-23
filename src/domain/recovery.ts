export type RepairIdentity = Readonly<{
  boardSlug: string;
  cardId: string;
  claimId: string;
  operationId: string;
}>;

export type ExistingEdge = Readonly<{ childId: string; parentId: string }>;

export type ObservedCard = Readonly<{
  cardId: string;
  columnId: string;
  parentIds: readonly string[];
}>;

export type RepairReceipt = RepairIdentity &
  Readonly<{
    callerSessionId: string;
    createdIds: readonly string[];
    observed: readonly ObservedCard[];
    acceptedInput: string;
  }>;

export type TriageClaimDisposition = 'settled';

export function repairIdentityKey(identity: RepairIdentity): string {
  return [identity.boardSlug, identity.cardId, identity.claimId, identity.operationId].join(
    '\u0000',
  );
}

function eventKey(event: { readonly seq: number }): string {
  const { seq: _seq, ...draft } = event;
  return JSON.stringify(draft);
}

export function remapDeliveredSeqs(
  previous: readonly { readonly seq: number }[],
  next: readonly { readonly seq: number }[],
  delivered: readonly number[] | undefined,
): readonly number[] | undefined {
  if (delivered === undefined) {
    return undefined;
  }
  const oldToNew = new Map<number, number>();
  let nextIndex = 0;
  for (const event of previous) {
    const candidate = next[nextIndex];
    if (candidate !== undefined && eventKey(candidate) === eventKey(event)) {
      oldToNew.set(event.seq, candidate.seq);
      nextIndex += 1;
    }
  }
  const remapped: number[] = [];
  for (const seq of delivered) {
    const mapped = oldToNew.get(seq);
    if (mapped !== undefined) {
      remapped.push(mapped);
    }
  }
  return remapped.length === 0 ? undefined : remapped;
}
