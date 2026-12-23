import {
  applyBoardCommandChain,
  type BoardCommand,
  type BoardState,
  childCardsOf,
  type ColumnId,
  formatPriority,
  isClosedColumn,
  type TaskCard,
} from '../domain/index.ts';
import type { ExistingEdge } from '../domain/recovery.ts';
import type { RepairChildLink } from '../domain/triageRepair.ts';

export function priorityTextOf(card: TaskCard): string {
  return card.priority === undefined ? '' : formatPriority(card.priority);
}

function requireCard(board: BoardState, cardId: string): TaskCard {
  const card = board.tasks.find((task) => task.id === cardId);
  if (card === undefined) {
    throw new Error(`Card not found: ${cardId}`);
  }
  return card;
}

export function requireTriageCard(board: BoardState, cardId: string): TaskCard {
  const card = requireCard(board, cardId);
  if (card.columnId !== 'triage') {
    throw new Error(`Card is not in triage: ${cardId}`);
  }
  return card;
}

export function expandSpecifyTriageCard(
  board: BoardState,
  cardId: string,
  title: string,
  description: string,
  nowIso: string,
): BoardCommand[] {
  const card = requireTriageCard(board, cardId);
  if (title.trim() === '') {
    throw new Error('Card title is required');
  }
  const priorityText = priorityTextOf(card);
  // Stay in triage so the same agent turn can call decompose next.
  // leaveTriageToTodo runs only from decompose (or an explicit guest leave/move).
  return [
    {
      type: 'updateCard',
      input: { id: cardId, title, description, priorityText, nowIso },
    },
    { type: 'recordTriageSpecified', input: { id: cardId, nowIso } },
  ];
}

type DecomposeChildWire = {
  readonly title: string;
  readonly description?: string;
  readonly assigneeProjectId?: string;
};

type DecomposeLinkWire = {
  readonly childIndex: number;
  readonly parentCardId?: string;
  readonly parentChildIndex?: number;
};

function hasParentEndpoint(link: DecomposeLinkWire): boolean {
  return link.parentCardId !== undefined || link.parentChildIndex !== undefined;
}

function validateDecomposeLinks(
  cardId: string,
  childCount: number,
  links: readonly DecomposeLinkWire[],
): void {
  if (links.length === 0) {
    throw new Error('Decompose links are required');
  }
  const linkedToParent = new Set<number>();
  for (const link of links) {
    if (
      !Number.isInteger(link.childIndex) ||
      link.childIndex < 0 ||
      link.childIndex >= childCount
    ) {
      throw new Error('Invalid decompose child index');
    }
    const parentCardIdPresent = link.parentCardId !== undefined;
    const parentChildPresent = link.parentChildIndex !== undefined;
    if (parentCardIdPresent === parentChildPresent) {
      throw new Error('Invalid decompose link endpoint');
    }
    if (parentCardIdPresent && link.parentCardId !== cardId) {
      throw new Error('Invalid decompose parent card id');
    }
    if (
      parentChildPresent &&
      (!Number.isInteger(link.parentChildIndex) ||
        link.parentChildIndex < 0 ||
        link.parentChildIndex >= childCount)
    ) {
      throw new Error('Invalid decompose parent child index');
    }
    if (!hasParentEndpoint(link)) {
      throw new Error('Invalid decompose link endpoint');
    }
    if (parentCardIdPresent && link.parentCardId === cardId) {
      linkedToParent.add(link.childIndex);
    }
  }
  for (let index = 0; index < childCount; index += 1) {
    if (!linkedToParent.has(index)) {
      throw new Error('Each decompose child must link to the triage parent');
    }
  }
}

export function expandDecomposeTriageCard(
  board: BoardState,
  cardId: string,
  parent: { readonly title?: string; readonly description?: string } | undefined,
  children: readonly DecomposeChildWire[],
  links: readonly DecomposeLinkWire[],
  nowIso: string,
  newId: () => string,
): BoardCommand[] {
  const card = requireTriageCard(board, cardId);
  if (children.length === 0) {
    throw new Error('Decompose children are required');
  }
  validateDecomposeLinks(cardId, children.length, links);

  const commands: BoardCommand[] = [];
  const priorityText = priorityTextOf(card);

  if (parent !== undefined) {
    const parentTitle = parent.title === undefined ? card.title : parent.title;
    const parentDescription =
      parent.description === undefined ? card.description : parent.description;
    if (parent.title !== undefined || parent.description !== undefined) {
      commands.push({
        type: 'updateCard',
        input: {
          id: cardId,
          title: parentTitle,
          description: parentDescription,
          priorityText,
          nowIso,
        },
      });
    }
  }

  const createdChildIds: string[] = [];
  for (const child of children) {
    const childId = newId();
    createdChildIds.push(childId);
    commands.push({
      type: 'createCard',
      input: { id: childId, title: child.title, columnId: 'todo' as ColumnId, nowIso },
    });
    const childDescription = child.description?.trim() ?? '';
    if (childDescription !== '') {
      commands.push({
        type: 'updateCard',
        input: {
          id: childId,
          title: child.title.trim(),
          description: childDescription,
          priorityText: '',
          nowIso,
        },
      });
    }
    const explicitAssignee =
      child.assigneeProjectId !== undefined && child.assigneeProjectId.trim() !== ''
        ? child.assigneeProjectId
        : undefined;
    const inheritedAssignee =
      explicitAssignee === undefined &&
      card.assigneeProjectId !== undefined &&
      card.assigneeProjectId.trim() !== ''
        ? card.assigneeProjectId
        : undefined;
    const assigneeProjectId = explicitAssignee ?? inheritedAssignee;
    if (assigneeProjectId !== undefined) {
      commands.push({
        type: 'setCardAssignee',
        input: { id: childId, projectId: assigneeProjectId, nowIso },
      });
    }
  }

  for (const link of links) {
    const childId = createdChildIds[link.childIndex];
    if (childId === undefined) {
      throw new Error('Invalid decompose child index');
    }
    let parentId = cardId;
    if (link.parentChildIndex !== undefined) {
      const resolved = createdChildIds[link.parentChildIndex];
      if (resolved === undefined) {
        throw new Error('Invalid decompose parent child index');
      }
      parentId = resolved;
    }
    commands.push({
      type: 'linkCardParent',
      input: { childId, parentId, nowIso },
    });
  }

  commands.push({
    type: 'setTriageDecomposedMarker',
    input: { id: cardId, childIds: createdChildIds, nowIso },
  });
  for (let index = 0; index < createdChildIds.length; index += 1) {
    const childId = createdChildIds[index];
    if (childId === undefined) {
      continue;
    }
    const directChildIds: string[] = [];
    for (const link of links) {
      if (link.parentChildIndex !== index) {
        continue;
      }
      const directId = createdChildIds[link.childIndex];
      if (directId !== undefined) {
        directChildIds.push(directId);
      }
    }
    if (directChildIds.length === 0) {
      continue;
    }
    commands.push({
      type: 'setTriageDecomposedMarker',
      input: { id: childId, childIds: directChildIds, nowIso },
    });
  }
  for (let index = 0; index < createdChildIds.length; index += 1) {
    const childId = createdChildIds[index];
    const parentsAnotherChild = links.some((link) => link.parentChildIndex === index);
    if (parentsAnotherChild || childId === undefined) {
      continue;
    }
    commands.push({
      type: 'moveCard',
      input: { id: childId, columnId: 'ready', nowIso },
    });
  }
  commands.push({
    type: 'recordTriageSpecified',
    input: { id: cardId, nowIso },
  });
  commands.push({ type: 'leaveTriageToTodo', input: { id: cardId, nowIso } });
  commands.push({
    type: 'recordTriageDecomposed',
    input: { id: cardId, childIds: createdChildIds, nowIso },
  });
  return commands;
}

export type RepairChildWire = Readonly<{
  title: string;
  description?: string;
  assigneeProjectId?: string;
  inputs: string;
  deliverable: string;
  verification: string;
}>;

function requiredText(value: string, label: string): string {
  if (value.trim() === '') {
    throw new Error(`${label} is required`);
  }
  return value.trim();
}

function isStructuralCopy(board: BoardState, child: RepairChildWire): boolean {
  const deliverable = child.deliverable.trim().toLowerCase();
  return board.tasks.some((task) => {
    const title = task.title.trim().toLowerCase();
    const description = task.description.trim().toLowerCase();
    return title === deliverable || description === deliverable;
  });
}

export function expandRepairTriageCard(
  board: BoardState,
  cardId: string,
  brief: { readonly title?: string; readonly description?: string } | undefined,
  evidence: string | undefined,
  remove: readonly ExistingEdge[],
  add: readonly ExistingEdge[],
  children: readonly RepairChildWire[],
  childLinks: readonly RepairChildLink[],
  nowIso: string,
  newId: () => string,
): BoardCommand[] {
  const card = requireTriageCard(board, cardId);
  const returning =
    card.blockReason !== undefined ||
    card.blockOccurrenceId !== undefined ||
    card.triageDecomposedChildIds !== undefined;
  if (returning && (evidence === undefined || evidence.trim() === '')) {
    throw new Error('Repair evidence is required');
  }
  for (const child of children) {
    requiredText(child.title, 'Card title');
    requiredText(child.inputs, 'Repair child inputs');
    requiredText(child.deliverable, 'Repair child deliverable');
    requiredText(child.verification, 'Repair child verification');
    if (isStructuralCopy(board, child)) {
      throw new Error('Repair child repeats an existing assignment');
    }
  }
  const commands: BoardCommand[] = [];
  const title = brief?.title ?? card.title;
  const description = brief?.description ?? card.description;
  if (brief?.title !== undefined || brief?.description !== undefined) {
    commands.push({
      type: 'updateCard',
      input: {
        id: cardId,
        title,
        description,
        priorityText: priorityTextOf(card),
        nowIso,
      },
    });
  }
  const childIds = children.map(() => newId());
  commands.push({
    type: 'applyGraphRepair',
    input: {
      remove,
      add,
      children: children.map((child) => ({
        title: child.title,
        ...(child.description === undefined ? {} : { description: child.description }),
        ...(child.assigneeProjectId === undefined
          ? {}
          : { assigneeProjectId: child.assigneeProjectId }),
      })),
      childLinks,
      childIds,
      nowIso,
    },
  });
  if (card.triageSpecified !== true) {
    commands.push({ type: 'recordTriageSpecified', input: { id: cardId, nowIso } });
  }
  commands.push({ type: 'leaveTriageToTodo', input: { id: cardId, nowIso } });
  const afterLeave = applyBoardCommandChain(board, commands, 0).board;
  return [...commands, ...promoteRepairedCardIfClear(afterLeave, cardId, nowIso)];
}

export function promoteRepairedCardIfClear(
  board: BoardState,
  cardId: string,
  nowIso: string,
): BoardCommand[] {
  const card = board.tasks.find((task) => task.id === cardId);
  if (card === undefined || card.columnId !== 'todo') {
    return [];
  }
  const openChildren = childCardsOf(board, cardId).filter(
    (child) => !isClosedColumn(child.columnId),
  );
  if (openChildren.length > 0) {
    return [];
  }
  return [{ type: 'moveCard', input: { id: cardId, columnId: 'ready', nowIso } }];
}
