// Duplicated from the domain export. The plugin bundle cannot import src/domain.
import { CALLER_SESSION_REQUIRED, type WorkerWrite } from './roleGate.ts';
export const ORCHESTRATOR_PROTOCOL = [
  'Orchestrator protocol:',
  'Discover boards with kanban_list without boardSlug. Pass the chosen boardSlug on every other board tool. There is no default board.',
  "Read projects with kanban_projects. A ready card uses the agent's assigneeProjectId when set. When the agent omits the project, the board default project is used if that setting is set. Creating a ready card is rejected when both are unset.",
  'Create linked cards with one kanban_create_graph call. Each node has tempId, title, columnId, and carries description, priority, and assigneeProjectId. Put decisions in the node description. parentTempIds name temp ids in this call or existing card ids. Decide at kanban_create or kanban_create_graph whether the new card needs a separate worktree and pass worktree: true when it does. Omit worktree when no separate copy is needed. A parent card can enter ready only when all of its direct children are done or archived; children do not wait for their parent. Therefore a consumer/assembler must be the parent (or ancestor) of the producer whose deliverable it reads — never make a producer the parent of its consumer, and when order between two cards is uncertain omit the edge between them. Producer cards with no open children use columnId ready; consumer/assembler cards whose children are open must use columnId todo, not ready. Send idempotencyKey; a repeat of that key returns the same ids and creates no cards.',
  'Read any card with kanban_list or kanban_show. Edit description, priority, or project with kanban_edit. Link or unlink existing cards with kanban_link and kanban_unlink.',
  'Read why starts are not happening with kanban_diagnostics. It reports an unset maxConcurrentRunning, a missing project, a future schedule, a blocked card, or a resource wait with its key and holder. Resource contention is not a reason to split work.',
  'A blocked notification is not resolution. Acknowledge an unresolved obstacle with kanban_comment and leave the card Blocked. Use kanban_resolve_blocked only for a deliberate decision on needs_input or dependency. Request recovery with kanban_request_triage. kanban_unblock stays available to a session that is not running a card.',
  'Do not create cards in running, done, or review.',
].join('\n');

interface ToolResult {
  readonly content: string;
}

interface ListenInfo {
  readonly port: number;
  readonly token: string;
}

interface IntakeDeps {
  readonly apply: (
    listen: ListenInfo,
    type: string,
    input: Record<string, unknown>,
    boardSlug: string,
    callerSessionId?: string,
  ) => Promise<ToolResult>;
  readonly serviceRequest: (
    listen: ListenInfo,
    method: 'GET' | 'POST',
    path: string,
    body?: Record<string, unknown>,
  ) => Promise<{ status: number; body: unknown } | ToolResult>;
  readonly withService: (run: (listen: ListenInfo) => Promise<ToolResult>) => Promise<ToolResult>;
  readonly contentOf: (message: string) => ToolResult;
  readonly errorContent: (payload: unknown, fallback: string) => string;
  readonly tool: (
    id: string,
    description: string,
    inputSchema: Record<string, unknown>,
    execute: (args: Record<string, unknown>, sessionId?: string) => Promise<ToolResult>,
    writeOf?: (args: Record<string, unknown>) => WorkerWrite,
  ) => Record<string, unknown>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function boardLines(body: unknown): string {
  if (!isRecord(body) || !Array.isArray(body.boards)) {
    return JSON.stringify(body);
  }
  return body.boards
    .map((board) => {
      const value = board as { slug?: unknown; name?: unknown; archived?: unknown };
      return `${String(value.slug ?? '')} ${String(value.name ?? '')} archived=${String(value.archived === true)}`;
    })
    .join('\n');
}

function cardLines(body: unknown): string {
  if (!isRecord(body) || !Array.isArray(body.cards)) {
    return JSON.stringify(body);
  }
  return body.cards
    .map((card) => {
      const value = card as {
        id?: unknown;
        title?: unknown;
        columnId?: unknown;
        priority?: unknown;
        assigneeProjectId?: unknown;
      };
      const extra = [
        ...(typeof value.priority === 'number'
          ? [`priority=${BigInt(value.priority).toString()}`]
          : []),
        ...(typeof value.assigneeProjectId === 'string'
          ? [`project=${value.assigneeProjectId}`]
          : []),
      ];
      return [
        String(value.id ?? ''),
        String(value.title ?? ''),
        String(value.columnId ?? ''),
        ...extra,
      ].join(' ');
    })
    .join('\n');
}

function projectLines(body: unknown): string {
  if (!isRecord(body) || !Array.isArray(body.projects)) {
    return JSON.stringify(body);
  }
  return body.projects
    .map((project) => {
      const value = project as { id?: unknown; name?: unknown };
      return `${String(value.id ?? '')} ${String(value.name ?? '')}`;
    })
    .join('\n');
}

function graphLines(body: unknown): string {
  if (!isRecord(body) || !Array.isArray(body.graphCards)) {
    return JSON.stringify(body);
  }
  return body.graphCards
    .map((pair) => {
      const value = pair as { tempId?: unknown; cardId?: unknown };
      return `${String(value.tempId ?? '')} ${String(value.cardId ?? '')}`;
    })
    .join('\n');
}

function trimmedKey(args: Record<string, unknown>): string | undefined | 'invalid' {
  if (!('idempotencyKey' in args) || args.idempotencyKey === null) {
    return undefined;
  }
  if (typeof args.idempotencyKey !== 'string') {
    return 'invalid';
  }
  const trimmed = args.idempotencyKey.trim();
  return trimmed === '' ? undefined : trimmed;
}

function readGraphNode(raw: unknown): Record<string, unknown> | 'invalid' {
  if (
    !isRecord(raw) ||
    typeof raw.tempId !== 'string' ||
    typeof raw.title !== 'string' ||
    typeof raw.columnId !== 'string'
  ) {
    return 'invalid';
  }
  if ('description' in raw && raw.description !== null && typeof raw.description !== 'string') {
    return 'invalid';
  }
  if (
    'priority' in raw &&
    raw.priority !== null &&
    typeof raw.priority !== 'number' &&
    typeof raw.priority !== 'string'
  ) {
    return 'invalid';
  }
  if (
    'assigneeProjectId' in raw &&
    raw.assigneeProjectId !== null &&
    typeof raw.assigneeProjectId !== 'string'
  ) {
    return 'invalid';
  }
  if ('parentTempIds' in raw && !Array.isArray(raw.parentTempIds)) {
    return 'invalid';
  }
  if (
    Array.isArray(raw.parentTempIds) &&
    raw.parentTempIds.some((parentId) => typeof parentId !== 'string')
  ) {
    return 'invalid';
  }
  if ('worktree' in raw && raw.worktree !== true) {
    return 'invalid';
  }
  return {
    tempId: raw.tempId,
    title: raw.title,
    columnId: raw.columnId,
    ...('description' in raw && typeof raw.description === 'string'
      ? { description: raw.description }
      : {}),
    ...('priority' in raw ? { priority: raw.priority } : {}),
    ...('assigneeProjectId' in raw && typeof raw.assigneeProjectId === 'string'
      ? { assigneeProjectId: raw.assigneeProjectId }
      : raw.assigneeProjectId === null
        ? { assigneeProjectId: null }
        : {}),
    ...(Array.isArray(raw.parentTempIds) ? { parentTempIds: raw.parentTempIds } : {}),
    ...(raw.worktree === true ? { worktree: true } : {}),
  };
}

function listTool(deps: IntakeDeps): Record<string, unknown> {
  return {
    kanban_list: {
      description: `${ORCHESTRATOR_PROTOCOL}\nList boards, or cards on one board.`,
      input: {
        type: 'object',
        properties: { boardSlug: { type: 'string' } },
      },
      async execute(args: Record<string, unknown> = {}) {
        if ('boardSlug' in args && args.boardSlug !== undefined) {
          if (typeof args.boardSlug !== 'string' || args.boardSlug.trim() === '') {
            return deps.contentOf('boardSlug is required');
          }
        }
        return deps.withService(async (listen) => {
          const path =
            typeof args.boardSlug === 'string'
              ? `/v1/boards/${encodeURIComponent(args.boardSlug.trim())}/cards`
              : '/v1/boards';
          const result = await deps.serviceRequest(listen, 'GET', path);
          if ('content' in result) {
            return result;
          }
          if (result.status < 200 || result.status >= 300) {
            return deps.contentOf(
              deps.errorContent(result.body, `Apply failed: ${String(result.status)}`),
            );
          }
          return deps.contentOf(
            typeof args.boardSlug === 'string' ? cardLines(result.body) : boardLines(result.body),
          );
        });
      },
    },
  };
}

function projectsTool(deps: IntakeDeps): Record<string, unknown> {
  return {
    kanban_projects: {
      description: 'Read the published project catalog.',
      input: { type: 'object', properties: {} },
      async execute() {
        return deps.withService(async (listen) => {
          const result = await deps.serviceRequest(listen, 'GET', '/v1/projects');
          if ('content' in result) {
            return result;
          }
          if (result.status === 503) {
            return deps.contentOf(deps.errorContent(result.body, 'Project catalog is unavailable'));
          }
          if (result.status < 200 || result.status >= 300) {
            return deps.contentOf(
              deps.errorContent(result.body, `Apply failed: ${String(result.status)}`),
            );
          }
          return deps.contentOf(projectLines(result.body));
        });
      },
    },
  };
}

function idleLines(body: unknown): string {
  if (body === null || typeof body !== 'object' || !('reasons' in body)) {
    return 'Invalid apply wire';
  }
  const reasons = (body as { reasons?: unknown }).reasons;
  if (!Array.isArray(reasons)) {
    return 'Invalid apply wire';
  }
  const lines: string[] = [];
  for (const reason of reasons) {
    if (reason === null || typeof reason !== 'object' || !('message' in reason)) {
      return 'Invalid apply wire';
    }
    const message = (reason as { message?: unknown }).message;
    if (typeof message !== 'string') {
      return 'Invalid apply wire';
    }
    const cardId = (reason as { cardId?: unknown }).cardId;
    lines.push(typeof cardId === 'string' ? `${cardId}: ${message}` : message);
  }
  return lines.join('\n');
}

function diagnosticsTool(deps: IntakeDeps): Record<string, unknown> {
  return deps.tool(
    'kanban_diagnostics',
    'Read why the dispatcher is not starting cards.',
    { type: 'object', properties: {} },
    async (args) =>
      deps.withService(async (listen) => {
        const slug = (args.boardSlug as string).trim();
        const result = await deps.serviceRequest(
          listen,
          'GET',
          `/v1/boards/${encodeURIComponent(slug)}/dispatch-idle`,
        );
        if ('content' in result) {
          return result;
        }
        if (result.status < 200 || result.status >= 300) {
          return deps.contentOf(
            deps.errorContent(result.body, `Apply failed: ${String(result.status)}`),
          );
        }
        return deps.contentOf(idleLines(result.body));
      }),
  );
}

function graphTool(deps: IntakeDeps): Record<string, unknown> {
  return deps.tool(
    'kanban_create_graph',
    'Create a linked card graph in one call. Decide whether each node needs a separate worktree and pass worktree: true on that node when it does.',
    {
      type: 'object',
      properties: {
        nodes: { type: 'array' },
        idempotencyKey: { type: 'string' },
      },
      required: ['nodes'],
    },
    async (args, sessionId) => {
      if (!Array.isArray(args.nodes) || args.nodes.length === 0) {
        return deps.contentOf('Graph nodes are required');
      }
      const key = trimmedKey(args);
      if (key === 'invalid') {
        return deps.contentOf('Invalid apply wire');
      }
      const nodes: Record<string, unknown>[] = [];
      for (const raw of args.nodes) {
        const node = readGraphNode(raw);
        if (node === 'invalid') {
          return deps.contentOf('Invalid apply wire');
        }
        nodes.push(node);
      }
      if (sessionId === undefined) {
        return deps.contentOf(CALLER_SESSION_REQUIRED);
      }
      return deps.withService(async (listen) => {
        const result = await deps.serviceRequest(listen, 'POST', '/v1/apply', {
          boardSlug: (args.boardSlug as string).trim(),
          ...(sessionId === undefined ? {} : { callerSessionId: sessionId }),
          command: {
            type: 'createCardGraph',
            input: {
              nodes,
              ...(key === undefined ? {} : { idempotencyKey: key }),
            },
          },
        });
        if ('content' in result) {
          return result;
        }
        if (result.status < 200 || result.status >= 300) {
          return deps.contentOf(
            deps.errorContent(result.body, `Apply failed: ${String(result.status)}`),
          );
        }
        return deps.contentOf(graphLines(result.body));
      });
    },
    (args) => ({
      kind: 'graph',
      nodes: Array.isArray(args.nodes)
        ? args.nodes.flatMap((raw) => {
            if (raw === null || typeof raw !== 'object') {
              return [];
            }
            const record = raw as { tempId?: unknown; parentTempIds?: unknown };
            if (typeof record.tempId !== 'string') {
              return [];
            }
            const parentTempIds = Array.isArray(record.parentTempIds)
              ? record.parentTempIds.filter((id): id is string => typeof id === 'string')
              : [];
            return [{ tempId: record.tempId, parentTempIds }];
          })
        : [],
    }),
  );
}

function editTool(deps: IntakeDeps): Record<string, unknown> {
  return deps.tool(
    'kanban_edit',
    'Edit a card title, description, priority, or project.',
    {
      type: 'object',
      properties: {
        cardId: { type: 'string' },
        title: { type: 'string' },
        description: { type: 'string' },
        priority: { type: 'number' },
        assigneeProjectId: { type: 'string' },
      },
      required: ['cardId'],
    },
    async (args, sessionId) => {
      const cardId = typeof args.cardId === 'string' ? args.cardId : '';
      if (cardId.trim() === '') {
        return deps.contentOf('Invalid apply wire');
      }
      const hasTitle = 'title' in args;
      const hasDescription = 'description' in args;
      const hasPriority = 'priority' in args;
      const hasProject = 'assigneeProjectId' in args;
      if (!hasTitle && !hasDescription && !hasPriority && !hasProject) {
        return deps.contentOf('Edit field is required');
      }
      if (hasTitle && typeof args.title !== 'string') {
        return deps.contentOf('Invalid apply wire');
      }
      if (hasDescription && args.description !== null && typeof args.description !== 'string') {
        return deps.contentOf('Invalid apply wire');
      }
      if (
        hasPriority &&
        args.priority !== null &&
        typeof args.priority !== 'number' &&
        typeof args.priority !== 'string'
      ) {
        return deps.contentOf('Invalid apply wire');
      }
      if (
        hasProject &&
        args.assigneeProjectId !== null &&
        typeof args.assigneeProjectId !== 'string'
      ) {
        return deps.contentOf('Invalid apply wire');
      }
      return deps.withService((listen) =>
        deps.apply(
          listen,
          'editCardFields',
          {
            id: cardId,
            ...(hasTitle ? { title: args.title } : {}),
            ...(hasDescription ? { description: args.description } : {}),
            ...(hasPriority ? { priority: args.priority } : {}),
            ...(hasProject ? { assigneeProjectId: args.assigneeProjectId } : {}),
          },
          args.boardSlug as string,
          sessionId,
        ),
      );
    },
    (args) => ({ kind: 'own', cardId: typeof args.cardId === 'string' ? args.cardId : '' }),
  );
}

function linkTool(
  deps: IntakeDeps,
  id: 'kanban_link' | 'kanban_unlink',
  command: string,
): Record<string, unknown> {
  return deps.tool(
    id,
    id === 'kanban_link'
      ? 'Link an existing card to a parent.'
      : 'Unlink an existing card from a parent.',
    {
      type: 'object',
      properties: {
        childId: { type: 'string' },
        parentId: { type: 'string' },
      },
      required: ['childId', 'parentId'],
    },
    async (args, sessionId) => {
      const childId = typeof args.childId === 'string' ? args.childId.trim() : '';
      const parentId = typeof args.parentId === 'string' ? args.parentId.trim() : '';
      if (childId === '' || parentId === '') {
        return deps.contentOf('Invalid apply wire');
      }
      return deps.withService((listen) =>
        deps.apply(listen, command, { childId, parentId }, args.boardSlug as string, sessionId),
      );
    },
    (args) => ({
      kind: 'link',
      parentId: typeof args.parentId === 'string' ? args.parentId : '',
    }),
  );
}

export function intakeTools(deps: IntakeDeps): Record<string, unknown> {
  return {
    ...listTool(deps),
    ...projectsTool(deps),
    ...diagnosticsTool(deps),
    ...graphTool(deps),
    ...editTool(deps),
    ...linkTool(deps, 'kanban_link', 'linkCardParent'),
    ...linkTool(deps, 'kanban_unlink', 'unlinkCardParent'),
  };
}
