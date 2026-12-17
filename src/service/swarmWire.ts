import type { BoardCommand, CreateCardInput } from '../domain/index.ts';

export type SwarmWorkerWire = {
  readonly title: string;
  readonly assigneeProjectId: string;
};

export type SwarmRoleWire = {
  readonly title: string;
  readonly assigneeProjectId: string;
};

export type ApplySwarmTemplateWire = {
  readonly rootTitle: string;
  readonly rootDescription: string;
  readonly workers: readonly SwarmWorkerWire[];
  readonly verifier: SwarmRoleWire;
  readonly assembler: SwarmRoleWire;
  readonly tenant?: string | null;
};

function requireNonBlankTitle(title: string): string {
  const trimmed = title.trim();
  if (trimmed === '') {
    throw new Error('Card title is required');
  }
  return trimmed;
}

function requireProjectId(projectId: string): string {
  if (projectId.trim() === '') {
    throw new Error('Project id is required');
  }
  return projectId;
}

function tenantFields(
  tenant: string | null | undefined,
): Pick<CreateCardInput, 'tenant'> | Record<string, never> {
  if (tenant === undefined) {
    return {};
  }
  return { tenant };
}

export function expandApplySwarmTemplate(
  input: ApplySwarmTemplateWire,
  nowIso: string,
  newId: () => string,
): BoardCommand[] {
  const rootTitle = requireNonBlankTitle(input.rootTitle);
  if (!Array.isArray(input.workers) || input.workers.length < 1) {
    throw new Error('Swarm workers are required');
  }
  const rootDescription = typeof input.rootDescription === 'string' ? input.rootDescription : '';
  const rootId = newId();
  const commands: BoardCommand[] = [
    {
      type: 'createCard',
      input: {
        id: rootId,
        title: rootTitle,
        columnId: 'done',
        nowIso,
        ...tenantFields(input.tenant),
      },
    },
    {
      type: 'updateCard',
      input: {
        id: rootId,
        title: rootTitle,
        description: rootDescription,
        priorityText: '',
        nowIso,
      },
    },
  ];
  const workerIds: string[] = [];
  for (const worker of input.workers) {
    const title = requireNonBlankTitle(worker.title);
    const assigneeProjectId = requireProjectId(worker.assigneeProjectId);
    const workerId = newId();
    workerIds.push(workerId);
    commands.push({
      type: 'createCard',
      input: {
        id: workerId,
        title,
        columnId: 'ready',
        nowIso,
        parentIds: [rootId],
        ...tenantFields(input.tenant),
      },
    });
    commands.push({
      type: 'setCardAssignee',
      input: { id: workerId, projectId: assigneeProjectId, nowIso },
    });
  }
  const verifierTitle = requireNonBlankTitle(input.verifier.title);
  const verifierProjectId = requireProjectId(input.verifier.assigneeProjectId);
  const verifierId = newId();
  commands.push({
    type: 'createCard',
    input: {
      id: verifierId,
      title: verifierTitle,
      columnId: 'todo',
      nowIso,
      parentIds: [...workerIds],
      ...tenantFields(input.tenant),
    },
  });
  commands.push({
    type: 'setCardAssignee',
    input: { id: verifierId, projectId: verifierProjectId, nowIso },
  });
  const assemblerTitle = requireNonBlankTitle(input.assembler.title);
  const assemblerProjectId = requireProjectId(input.assembler.assigneeProjectId);
  const assemblerId = newId();
  commands.push({
    type: 'createCard',
    input: {
      id: assemblerId,
      title: assemblerTitle,
      columnId: 'todo',
      nowIso,
      parentIds: [verifierId],
      ...tenantFields(input.tenant),
    },
  });
  commands.push({
    type: 'setCardAssignee',
    input: { id: assemblerId, projectId: assemblerProjectId, nowIso },
  });
  commands.push({
    type: 'recordSwarmTemplateApplied',
    input: {
      rootId,
      workerIds,
      verifierId,
      assemblerId,
      nowIso,
    },
  });
  return commands;
}

export function parseApplySwarmTemplateWire(
  input: Record<string, unknown>,
): ApplySwarmTemplateWire {
  if (typeof input.rootTitle !== 'string' || typeof input.rootDescription !== 'string') {
    throw new Error('Invalid apply wire');
  }
  if (!Array.isArray(input.workers)) {
    throw new Error('Invalid apply wire');
  }
  if (!isRecord(input.verifier) || !isRecord(input.assembler)) {
    throw new Error('Invalid apply wire');
  }
  if (
    typeof input.verifier.title !== 'string' ||
    typeof input.verifier.assigneeProjectId !== 'string'
  ) {
    throw new Error('Invalid apply wire');
  }
  if (
    typeof input.assembler.title !== 'string' ||
    typeof input.assembler.assigneeProjectId !== 'string'
  ) {
    throw new Error('Invalid apply wire');
  }
  const workers: SwarmWorkerWire[] = [];
  for (const entry of input.workers) {
    if (
      !isRecord(entry) ||
      typeof entry.title !== 'string' ||
      typeof entry.assigneeProjectId !== 'string'
    ) {
      throw new Error('Invalid apply wire');
    }
    workers.push({ title: entry.title, assigneeProjectId: entry.assigneeProjectId });
  }
  const wire: ApplySwarmTemplateWire = {
    rootTitle: input.rootTitle,
    rootDescription: input.rootDescription,
    workers,
    verifier: {
      title: input.verifier.title,
      assigneeProjectId: input.verifier.assigneeProjectId,
    },
    assembler: {
      title: input.assembler.title,
      assigneeProjectId: input.assembler.assigneeProjectId,
    },
  };
  if ('tenant' in input) {
    if (input.tenant !== null && typeof input.tenant !== 'string') {
      throw new Error('Invalid apply wire');
    }
    return { ...wire, tenant: input.tenant as string | null };
  }
  return wire;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
