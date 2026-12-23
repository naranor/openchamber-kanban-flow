import type { GuestProject } from '@openchamber/sdk';
import type { TaskCard } from './board.ts';

export interface SpecifyParseResult {
  readonly title: string;
  readonly description: string;
}

const SPECIFY_SECTION_HEADINGS = [
  '## Goal',
  '## Scope',
  '## Out of scope',
  '## Acceptance criteria',
] as const;

const SPECIFY_INSTRUCTIONS: readonly string[] = [
  'You turn a raw task idea into a ready-to-work task card for a Kanban board.',
  'The idea is often only a short title, sometimes with a rough description.',
  '',
  'Produce:',
  '- title: a short, specific, imperative task title on one line, without a trailing period.',
  '- description: markdown with exactly these sections, in this order:',
  ...SPECIFY_SECTION_HEADINGS.map((heading) => `  ${heading}`),
  '',
  'Rules:',
  '- Restate the idea. Do not invent requirements, technologies, files, deadlines or numbers that the idea does not imply.',
  '- Preserve the deliverable type. A report, research, or text outcome stays that outcome. Do not turn it into building software, a scraper, CLI, API, or app unless the idea explicitly asks for code or a product.',
  '- Goal: one or two sentences with the outcome and why it matters.',
  '- Scope: bullet list of what must be done. If the idea is thin, keep it short and add lines starting with "Assumption:" for every guess you had to make.',
  '- Out of scope: bullet list of what this task does not cover. Write "None stated." when nothing follows from the idea.',
  '- Acceptance criteria: bullet list of conditions that can each be checked with yes or no.',
  '- Keep every detail already present in the card description; do not drop or contradict it.',
  '- Write title and description in the language of the idea.',
  '- Respond with raw JSON only, without markdown fences or commentary: {"title":"...","description":"..."}',
];

const DECOMPOSE_INSTRUCTIONS: readonly string[] = [
  'You split a task into child tasks for a Kanban board, or confirm that it is already a single piece of work. If the card returned after a block, use the prior reason and results. Do not recreate the same blocked work under another title. Do not create a dummy child just to leave Triage.',
  '',
  'Definitions:',
  '- A parent card cannot be finished until all of its children are finished.',
  '- The card below is the parent. Every child you create is a child of it.',
  '',
  'Decide:',
  '1. If the task is one piece of work that can be done and verified in one go, do not split it. Answer with kind "specify" and a refined title and description.',
  '2. Otherwise answer with kind "decompose".',
  '',
  'Decompose rules:',
  '- Create the fewest children that together cover the whole task. Each child must be small and verifiable on its own. Do not pad the list and do not create a child that only restates the parent.',
  '- Preserve the deliverable type of the parent. Children must produce the same kind of result the parent asks for. If the parent asks for a report or facts from sources, split into gathering those sources and writing the report — not into building a program that would do it later. Software children (code, tests, PR, service) only when the parent explicitly asks for software.',
  '- Do not invent a stack, files, APIs, or a repository when the idea does not ask for them.',
  '- Build a child hierarchy, not only a flat list. Siblings under the same parent are one level and may run in parallel. Nested children are sub-work of that parent: the parent becomes Ready only when those children are Done or Archived. Child cards do not wait for their parent to be Ready.',
  '- Every child has: tempId (a short unique string such as "c1"), title (imperative, specific), description (what to do and how to tell it is done), and optionally projectName.',
  '- Link every child to this triage card: {"childTempId":"<tempId>","parentCardId":"<card id>"}.',
  '- To nest child A under mid-level child B, also emit {"childTempId":"<tempId of A>","parentTempId":"<tempId of B>"}. Use that when B consumes, assembles, or finishes only after A’s result (producer A is child, consumer B is parent). Never make a producer card the parent of a card that reads its deliverable — that deadlocks the producer from entering Ready. Do not link independent parallel siblings to each other; if order is uncertain, omit the link between them. Nested links must not form a cycle.',
  '- Child workers will not see the parent session context. Write every child so it can be done from its own title and description alone.',
  '- Example: parallel gathers c1 and c2 under the triage card; synthesis c3 under the triage card with gathers nested under it — link c1 and c2 with parentCardId, link c3 with parentCardId, and also {"childTempId":"c1","parentTempId":"c3"} and {"childTempId":"c2","parentTempId":"c3"}.',
  '- Write titles and descriptions in the language of the idea.',
];

function cardBlock(card: TaskCard): string[] {
  return [
    `Card id: ${card.id}`,
    `Card title: ${card.title}`,
    `Card description: ${card.description}`,
  ];
}

function projectLines(projects: readonly GuestProject[]): string[] {
  if (projects.length === 0) {
    return ['No projects are available; omit projectName.'];
  }
  return [
    'Available projects. projectName must be exactly one of these names, or omitted:',
    ...projects.map((project) => `- ${project.name}`),
  ];
}

export function buildTriageUserPrompt(card: TaskCard): string {
  return [`Title: ${card.title}`, `Description: ${card.description}`].join('\n');
}

export function buildSpecifySystemPrompt(card: TaskCard): string {
  return [...SPECIFY_INSTRUCTIONS, '', ...cardBlock(card)].join('\n');
}

export function buildDecomposeSystemPrompt(
  card: TaskCard,
  projects: readonly GuestProject[],
): string {
  return [
    ...DECOMPOSE_INSTRUCTIONS,
    ...projectLines(projects),
    '',
    'Respond with raw JSON only, without markdown fences or commentary, in one of two shapes:',
    '{"kind":"specify","title":"...","description":"..."}',
    '{"kind":"decompose","parent":{},"children":[{"tempId":"c1","title":"...","description":"...","projectName":"..."}],"links":[{"childTempId":"c1","parentCardId":"<card id>"}]}',
    '',
    ...cardBlock(card),
  ].join('\n');
}

export function parseSpecifyModelText(text: string): SpecifyParseResult {
  const parsed: unknown = JSON.parse(text.trim());
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error('Invalid specify JSON');
  }
  const record = parsed as Record<string, unknown>;
  if (typeof record.title !== 'string' || typeof record.description !== 'string') {
    throw new Error('Invalid specify JSON');
  }
  if (record.title.trim() === '') {
    throw new Error('Card title is required');
  }
  return { title: record.title, description: record.description };
}

type DecomposeChildModel = {
  readonly tempId: string;
  readonly title: string;
  readonly description?: string;
  readonly projectName?: string;
};

type DecomposeLinkModel = {
  readonly childTempId: string;
  readonly parentTempId?: string;
  readonly parentCardId?: string;
};

export type DecomposeWireChild = {
  readonly title: string;
  readonly description?: string;
  readonly assigneeProjectId?: string;
};

export type DecomposeWireLink = {
  readonly childIndex: number;
  readonly parentCardId?: string;
  readonly parentChildIndex?: number;
};

export function parseDecomposeModelText(
  text: string,
  parentCardId: string,
  projects: readonly GuestProject[],
):
  | {
      readonly kind: 'specify';
      readonly title: string;
      readonly description: string;
    }
  | {
      readonly kind: 'decompose';
      readonly children: readonly DecomposeWireChild[];
      readonly links: readonly DecomposeWireLink[];
    } {
  const parsed: unknown = JSON.parse(text.trim());
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error('Invalid decompose JSON');
  }
  const record = parsed as Record<string, unknown>;
  if (record.kind === 'specify') {
    const specify = parseSpecifyModelText(
      JSON.stringify({ title: record.title, description: record.description }),
    );
    return { kind: 'specify', ...specify };
  }
  if (
    record.kind !== 'decompose' ||
    !Array.isArray(record.children) ||
    !Array.isArray(record.links)
  ) {
    throw new Error('Invalid decompose JSON');
  }
  const tempToIndex = new Map<string, number>();
  const childrenWire: DecomposeWireChild[] = [];
  for (let index = 0; index < record.children.length; index += 1) {
    const child = record.children[index];
    if (typeof child !== 'object' || child === null || Array.isArray(child)) {
      throw new Error('Invalid decompose child');
    }
    const childRecord = child as DecomposeChildModel & Record<string, unknown>;
    const tempId = childRecord.tempId;
    const title = childRecord.title;
    if (typeof tempId !== 'string' || tempId.trim() === '') {
      throw new Error('Duplicate tempId in decompose children');
    }
    if (tempToIndex.has(tempId)) {
      throw new Error('Duplicate tempId in decompose children');
    }
    if (typeof title !== 'string' || title.trim() === '') {
      throw new Error('Card title is required');
    }
    tempToIndex.set(tempId, index);
    const description =
      typeof childRecord.description === 'string' ? childRecord.description : undefined;
    let assigneeProjectId: string | undefined;
    if (typeof childRecord.projectName === 'string' && childRecord.projectName.trim() !== '') {
      assigneeProjectId = resolveProjectName(childRecord.projectName, projects);
    }
    childrenWire.push({
      title,
      ...(description === undefined ? {} : { description }),
      ...(assigneeProjectId === undefined ? {} : { assigneeProjectId }),
    });
  }
  const linksWire: DecomposeWireLink[] = [];
  for (const link of record.links as DecomposeLinkModel[]) {
    if (typeof link !== 'object' || link === null) {
      throw new Error('Invalid decompose link');
    }
    const childTempId = link.childTempId;
    if (typeof childTempId !== 'string' || !tempToIndex.has(childTempId)) {
      throw new Error('Unknown tempId in decompose link');
    }
    const childIndex = tempToIndex.get(childTempId) as number;
    const parentTempId = link.parentTempId;
    const parentCardIdWire = link.parentCardId;
    if (parentTempId !== undefined && parentCardIdWire !== undefined) {
      throw new Error('Invalid decompose link endpoint');
    }
    if (parentTempId === undefined && parentCardIdWire === undefined) {
      throw new Error('Invalid decompose link endpoint');
    }
    if (parentCardIdWire !== undefined) {
      if (parentCardIdWire !== parentCardId) {
        throw new Error('Invalid decompose parent card id');
      }
      linksWire.push({ childIndex, parentCardId: parentCardIdWire });
    } else if (parentTempId !== undefined) {
      if (!tempToIndex.has(parentTempId)) {
        throw new Error('Unknown tempId in decompose link');
      }
      const parentChildIndex = tempToIndex.get(parentTempId);
      if (parentChildIndex === undefined) {
        throw new Error('Unknown tempId in decompose link');
      }
      linksWire.push({ childIndex, parentChildIndex });
    }
  }
  return { kind: 'decompose', children: childrenWire, links: linksWire };
}

export function resolveProjectName(name: string, projects: readonly GuestProject[]): string {
  const trimmed = name.trim();
  const matches = projects.filter((project) => project.name === trimmed);
  if (matches.length !== 1) {
    throw new Error(`Ambiguous project name: ${trimmed}`);
  }
  return matches[0]?.id ?? '';
}
