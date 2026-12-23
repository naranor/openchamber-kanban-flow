import { parsePriority, type ColumnId, type GraphIdempotencyPair } from '../domain/index.ts';

export interface ProjectCatalogProject {
  readonly id: string;
  readonly name: string;
  readonly directory: string;
}

export type ProjectCatalogSnapshot =
  | { readonly status: 'unpublished' }
  | { readonly status: 'ready'; readonly projects: readonly ProjectCatalogProject[] }
  | { readonly status: 'unavailable'; readonly message: string };

const PROJECT_CATALOG_UNAVAILABLE = 'Project catalog is unavailable';

export function projectCatalogUnavailableMessage(): string {
  return PROJECT_CATALOG_UNAVAILABLE;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function readProjectCatalogPost(
  body: unknown,
):
  | { readonly kind: 'ready'; readonly projects: readonly ProjectCatalogProject[] }
  | { readonly kind: 'unavailable'; readonly message: string }
  | { readonly kind: 'invalid' } {
  if (!isRecord(body)) {
    return { kind: 'invalid' };
  }
  if (body.unavailable === true) {
    if (typeof body.message !== 'string' || body.message.trim() === '' || 'projects' in body) {
      return { kind: 'invalid' };
    }
    return { kind: 'unavailable', message: body.message };
  }
  if (!Array.isArray(body.projects) || 'unavailable' in body) {
    return { kind: 'invalid' };
  }
  const projects: ProjectCatalogProject[] = [];
  for (const item of body.projects) {
    if (
      !isRecord(item) ||
      typeof item.id !== 'string' ||
      item.id.trim() === '' ||
      typeof item.name !== 'string' ||
      typeof item.directory !== 'string'
    ) {
      return { kind: 'invalid' };
    }
    projects.push({ id: item.id, name: item.name, directory: item.directory });
  }
  return { kind: 'ready', projects };
}

export interface CreateCardAgentFields {
  readonly description?: string;
  readonly priority?: number;
  readonly assigneeProjectId?: string | null;
  readonly agentPlacement?: true;
  readonly worktree?: true;
}

// Type-checks the agent create keys. Throws the domain priority message for a bad integer string.
export function readCreateCardAgentFields(input: Record<string, unknown>): CreateCardAgentFields {
  if ('description' in input && typeof input.description !== 'string') {
    throw new Error('Invalid apply wire');
  }
  if (
    'assigneeProjectId' in input &&
    input.assigneeProjectId !== null &&
    typeof input.assigneeProjectId !== 'string'
  ) {
    throw new Error('Invalid apply wire');
  }
  if ('agentPlacement' in input && input.agentPlacement !== true) {
    throw new Error('Invalid apply wire');
  }
  if ('worktree' in input && input.worktree !== true) {
    throw new Error('Invalid apply wire');
  }
  let priority: number | undefined;
  if ('priority' in input && input.priority !== null) {
    if (typeof input.priority === 'number') {
      priority = input.priority;
    } else if (typeof input.priority === 'string') {
      priority = parsePriority(input.priority);
    } else {
      throw new Error('Invalid apply wire');
    }
  }
  return {
    ...('description' in input ? { description: input.description as string } : {}),
    ...(priority === undefined ? {} : { priority }),
    ...('assigneeProjectId' in input
      ? { assigneeProjectId: input.assigneeProjectId as string | null }
      : {}),
    ...(input.agentPlacement === true ? { agentPlacement: true as const } : {}),
    ...(input.worktree === true ? { worktree: true as const } : {}),
  };
}

export interface GraphNodeWire {
  readonly tempId: string;
  readonly title: string;
  readonly columnId: ColumnId;
  readonly description?: string;
  readonly priority?: number | null;
  readonly assigneeProjectId?: string | null;
  readonly parentTempIds?: readonly string[];
  readonly worktree?: true;
}

function readWorktreeFlag(value: unknown): true {
  if (value !== true) {
    throw new Error('Invalid apply wire');
  }
  return true;
}

function readNodePriority(value: unknown): number | null | undefined {
  if (value === null) {
    return null;
  }
  if (typeof value === 'number') {
    return value;
  }
  if (typeof value === 'string') {
    const parsed = parsePriority(value);
    return parsed === undefined ? null : parsed;
  }
  throw new Error('Invalid apply wire');
}

export function readGraphWire(input: Record<string, unknown>): {
  readonly nodes: readonly GraphNodeWire[];
  readonly idempotencyKey?: string;
} {
  if (hasNestedKey(input, 'id') || hasNestedKey(input, 'nowIso')) {
    throw new Error('Invalid apply wire');
  }
  if (!Array.isArray(input.nodes)) {
    throw new Error('Graph nodes are required');
  }
  if (
    'idempotencyKey' in input &&
    input.idempotencyKey !== null &&
    typeof input.idempotencyKey !== 'string'
  ) {
    throw new Error('Invalid apply wire');
  }
  const nodes: GraphNodeWire[] = [];
  for (const raw of input.nodes) {
    if (
      !isRecord(raw) ||
      typeof raw.tempId !== 'string' ||
      typeof raw.title !== 'string' ||
      typeof raw.columnId !== 'string'
    ) {
      throw new Error('Invalid apply wire');
    }
    if ('description' in raw && typeof raw.description !== 'string') {
      throw new Error('Invalid apply wire');
    }
    if (
      'assigneeProjectId' in raw &&
      raw.assigneeProjectId !== null &&
      typeof raw.assigneeProjectId !== 'string'
    ) {
      throw new Error('Invalid apply wire');
    }
    if ('parentTempIds' in raw && !Array.isArray(raw.parentTempIds)) {
      throw new Error('Invalid apply wire');
    }
    if (
      Array.isArray(raw.parentTempIds) &&
      raw.parentTempIds.some((parentId) => typeof parentId !== 'string')
    ) {
      throw new Error('Invalid apply wire');
    }
    const priority = 'priority' in raw ? readNodePriority(raw.priority) : undefined;
    nodes.push({
      tempId: raw.tempId,
      title: raw.title,
      columnId: raw.columnId as ColumnId,
      ...('description' in raw ? { description: raw.description as string } : {}),
      ...(priority === undefined ? {} : { priority }),
      ...('assigneeProjectId' in raw
        ? { assigneeProjectId: raw.assigneeProjectId as string | null }
        : {}),
      ...(Array.isArray(raw.parentTempIds)
        ? { parentTempIds: raw.parentTempIds as readonly string[] }
        : {}),
      ...('worktree' in raw ? { worktree: readWorktreeFlag(raw.worktree) } : {}),
    });
  }
  const rawKey = input.idempotencyKey;
  const idempotencyKey =
    typeof rawKey === 'string' && rawKey.trim() !== '' ? rawKey.trim() : undefined;
  return { nodes, ...(idempotencyKey === undefined ? {} : { idempotencyKey }) };
}

export function graphReplayLayout(
  boardTasks: readonly { readonly id: string }[],
  keys: Readonly<Record<string, readonly GraphIdempotencyPair[]>> | undefined,
  idempotencyKey: string | undefined,
): readonly GraphIdempotencyPair[] | undefined {
  if (idempotencyKey === undefined || keys === undefined) {
    return undefined;
  }
  const layout = keys[idempotencyKey];
  if (layout === undefined) {
    return undefined;
  }
  const ids = new Set(boardTasks.map((task) => task.id));
  if (layout.some((pair) => !ids.has(pair.cardId))) {
    return undefined;
  }
  return layout.map((pair) => ({ tempId: pair.tempId, cardId: pair.cardId }));
}

export interface EditCardFieldsWire {
  readonly id: string;
  readonly title?: string;
  readonly description?: string;
  readonly priority?: number | null;
  readonly assigneeProjectId?: string | null;
}

export function readEditCardFieldsWire(input: Record<string, unknown>): EditCardFieldsWire {
  if (typeof input.id !== 'string' || input.id.trim() === '') {
    throw new Error('Invalid apply wire');
  }
  const hasTitle = 'title' in input;
  const hasDescription = 'description' in input;
  const hasPriority = 'priority' in input;
  const hasProject = 'assigneeProjectId' in input;
  if (!hasTitle && !hasDescription && !hasPriority && !hasProject) {
    throw new Error('Edit field is required');
  }
  if (hasTitle && typeof input.title !== 'string') {
    throw new Error('Invalid apply wire');
  }
  if (hasDescription && typeof input.description !== 'string') {
    throw new Error('Invalid apply wire');
  }
  if (
    hasProject &&
    input.assigneeProjectId !== null &&
    typeof input.assigneeProjectId !== 'string'
  ) {
    throw new Error('Invalid apply wire');
  }
  let priority: number | null | undefined;
  if (hasPriority) {
    if (input.priority === null) {
      priority = null;
    } else if (typeof input.priority === 'number') {
      priority = input.priority;
    } else if (typeof input.priority === 'string') {
      const parsed = parsePriority(input.priority);
      priority = parsed === undefined ? null : parsed;
    } else {
      throw new Error('Invalid apply wire');
    }
  }
  return {
    id: input.id,
    ...(hasTitle ? { title: input.title as string } : {}),
    ...(hasDescription ? { description: input.description as string } : {}),
    ...(priority === undefined ? {} : { priority }),
    ...(hasProject ? { assigneeProjectId: input.assigneeProjectId as string | null } : {}),
  };
}

function hasNestedKey(value: unknown, keyName: string): boolean {
  if (Array.isArray(value)) {
    return value.some((entry) => hasNestedKey(entry, keyName));
  }
  if (!isRecord(value)) {
    return false;
  }
  return Object.entries(value).some(
    ([key, entry]) => key === keyName || hasNestedKey(entry, keyName),
  );
}

export function cardListItem(card: {
  readonly id: string;
  readonly title: string;
  readonly columnId: string;
  readonly priority?: number;
  readonly assigneeProjectId?: string;
}): Record<string, unknown> {
  return {
    id: card.id,
    title: card.title,
    columnId: card.columnId,
    ...(card.priority === undefined ? {} : { priority: card.priority }),
    ...(card.assigneeProjectId === undefined ? {} : { assigneeProjectId: card.assigneeProjectId }),
  };
}
