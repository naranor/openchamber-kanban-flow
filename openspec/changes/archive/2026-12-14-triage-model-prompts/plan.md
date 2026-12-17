# Triage model prompts Implementation Plan

> **For agentic workers:** Use superpowers:subagent-driven-development
> to implement this plan task-by-task.

**Goal:** Give «Specify» and «Decompose» dedicated instruction prompts and a never-empty user prompt.

**Architecture:** Pure prompt builders in `src/domain/triageGuest.ts` (no DOM, no SDK calls); `src/ui/boardReady.ts` only calls them. Parsers, wire commands and service stay unchanged. Specs: `specs/triage-orchestration/spec.md`. Design: `design.md`.

**Tech Stack:** TypeScript strict, Bun (`bun:test`), Biome.

**Rules:** Code comments in English. No `maxOutputTokens`, no retries, no limits. Do not weaken Biome/TS config. Do not commit unless the user asks.

---

## Task 1: Prompt builders (tasks.md 1.1–1.4)

Files: `src/domain/triageGuest.ts`, `tests/triageGuest.test.ts`.

- [ ] **Step 1 (RED):** In `tests/triageGuest.test.ts` import `buildDecomposeSystemPrompt`, `buildSpecifySystemPrompt`, `buildTriageUserPrompt` and the `TaskCard` type. Add a helper `card(title, description)` returning a minimal `TaskCard` (copy the shape used in `tests/triageDomain.test.ts`). Add tests:

```ts
describe('triage prompts', () => {
  test('user prompt is never empty and carries title and description lines', () => {
    const prompt = buildTriageUserPrompt(card('Add export', ''));
    expect(prompt).toBe('Title: Add export\nDescription: ');
  });

  test('specify system prompt carries sections, rules, json shape and card', () => {
    const text = buildSpecifySystemPrompt(card('Add export', ''));
    const headings = ['## Goal', '## Scope', '## Out of scope', '## Acceptance criteria'];
    const positions = headings.map((heading) => text.indexOf(heading));
    expect(positions.every((position) => position >= 0)).toBe(true);
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
    expect(text).toContain('Do not invent');
    expect(text).toContain('Assumption:');
    expect(text).toContain('language of the idea');
    expect(text).toContain('{"title":"...","description":"..."}');
    expect(text).toContain('Card id: c1');
    expect(text).toContain('Card title: Add export');
    expect(text).toContain('Card description: ');
  });

  test('decompose system prompt teaches links, fallback and shapes', () => {
    const text = buildDecomposeSystemPrompt(card('Ship v2', 'Big'), []);
    expect(text).toContain('cannot be finished until all of its children are finished');
    expect(text).toContain('"kind":"specify"');
    expect(text).toContain('{"childTempId":"<tempId>","parentCardId":"c1"}');
    expect(text).toContain('{"childTempId":"<tempId of A>","parentTempId":"<tempId of B>"}');
    expect(text).toContain('"parent":{}');
    expect(text).toContain('Card id: c1');
  });

  test('decompose system prompt lists project names', () => {
    const projects = [
      { id: 'p1', name: 'Alpha' },
      { id: 'p2', name: 'Beta' },
    ] as GuestProject[];
    const text = buildDecomposeSystemPrompt(card('T', 'D'), projects);
    expect(text).toContain('- Alpha');
    expect(text).toContain('- Beta');
    expect(text).toContain('exactly one of these names');
  });

  test('decompose system prompt forbids projectName without projects', () => {
    const text = buildDecomposeSystemPrompt(card('T', 'D'), []);
    expect(text).toContain('No projects are available; omit projectName.');
  });
});
```

Use the card id `c1` in the helper. Cast the project list the way sibling tests build `GuestProject` fixtures (grep `GuestProject` in `tests/` and reuse the fixture shape).

- [ ] **Step 2:** Run `bun test tests/triageGuest.test.ts`; expect the new tests to FAIL (missing exports / old text).

- [ ] **Step 3 (GREEN):** In `src/domain/triageGuest.ts` replace the two builders and add the user prompt builder. Keep the parsers untouched.

```ts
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
  '- Goal: one or two sentences with the outcome and why it matters.',
  '- Scope: bullet list of what must be done. If the idea is thin, keep it short and add lines starting with "Assumption:" for every guess you had to make.',
  '- Out of scope: bullet list of what this task does not cover. Write "None stated." when nothing follows from the idea.',
  '- Acceptance criteria: bullet list of conditions that can each be checked with yes or no.',
  '- Keep every detail already present in the card description; do not drop or contradict it.',
  '- Write title and description in the language of the idea.',
  '- Respond with raw JSON only, without markdown fences or commentary: {"title":"...","description":"..."}',
];

const DECOMPOSE_INSTRUCTIONS: readonly string[] = [
  'You split a task into child tasks for a Kanban board, or confirm that it is already a single piece of work.',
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
  '- Every child has: tempId (a short unique string such as "c1"), title (imperative, specific), description (what to do and how to tell it is done), and optionally projectName.',
  '- Link every child to the parent: {"childTempId":"<tempId>","parentCardId":"<card id>"}.',
  '- If child B can only start after child A is finished, make A a child of B: {"childTempId":"<tempId of A>","parentTempId":"<tempId of B>"}. Add only real dependencies; independent children are not linked to each other. Dependencies must not form a cycle.',
  '- Write titles and descriptions in the language of the idea.',
];
```

Builders:

```ts
function cardBlock(card: TaskCard): string[] {
  return [
    `Card id: ${card.id}`,
    `Card title: ${card.title}`,
    `Card description: ${card.description}`,
  ];
}

export function buildTriageUserPrompt(card: TaskCard): string {
  return [`Title: ${card.title}`, `Description: ${card.description}`].join('\n');
}

export function buildSpecifySystemPrompt(card: TaskCard): string {
  return [...SPECIFY_INSTRUCTIONS, '', ...cardBlock(card)].join('\n');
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
```

Adjust the decompose test strings in Step 1 to match exactly what the builder emits (the plan text is the source of truth: `{"childTempId":"<tempId>","parentCardId":"<card id>"}` appears with the literal `<card id>`, so assert on `"parentCardId":"<card id>"` and on the card block `Card id: c1` separately). Make the test and the builder agree before running.

- [ ] **Step 4:** Run `bun test tests/triageGuest.test.ts`; expect PASS.
- [ ] **Step 5:** Run `bun run typecheck` and `bun run lint`; fix findings by refactoring (no ignore comments).
- [ ] **Commit point:** only if the user asks.

## Task 2: Guest wiring (tasks.md 2.1–2.2)

Files: `src/ui/boardReady.ts`, new test `tests/triagePromptsGuest.test.ts`.

- [ ] **Step 1 (RED):** Create `tests/triagePromptsGuest.test.ts` modeled on `tests/sessionStartPanel.test.ts` (real `createBoardReady` through `mountBoard(fake, …)`), seeding a `triage` card with title `Add export` and description `""` in board storage via `serializeBoardState`, with `fakeHost(new Map([[BOARD_STORAGE_KEY, …]]), [P1])` and `fake.nextGenerate(() => Promise.resolve({ text: '{"title":"Add export","description":""}' }))`. Click the card, click `Specify` (`panelButton(root, 'Specify')`), `await settle()`. Assert:

```ts
const request = fake.generateRequests[0];
expect(request?.prompt).toBe('Title: Add export\nDescription: ');
expect(request?.system).toContain('## Acceptance criteria');
expect(request?.system).toContain('Card id: triage-card');
```

Add a second test for `Decompose` with projects ready (`fakeHost(..., [P1])` where `P1` is the project fixture used in `sessionStartPanel.test.ts`): reply `{"kind":"specify","title":"Add export","description":""}`; assert `request.prompt` equals the same string and `request.system` contains `Available projects` and the project name. The service apply after generate may fail in the fake (no service step queued); the assertions only read `generateRequests`, so queue a `nextServiceRequest` step only if the failure leaks an unhandled rejection (follow how the sibling tests handle it).

- [ ] **Step 2:** Run `bun test tests/triagePromptsGuest.test.ts`; expect FAIL (`prompt` is `""`, old system text).

- [ ] **Step 3 (GREEN):** In `src/ui/boardReady.ts`:
  - import `buildTriageUserPrompt` next to `buildDecomposeSystemPrompt` / `buildSpecifySystemPrompt`;
  - in `onTriageSpecify` change to `prompt: buildTriageUserPrompt(card), system: buildSpecifySystemPrompt(card)`;
  - in `onTriageDecompose` change to `prompt: buildTriageUserPrompt(card), system: buildDecomposeSystemPrompt(card, latestProjects.projects)` (the ready gate above already narrows `latestProjects`).

- [ ] **Step 4:** Run `bun test tests/triagePromptsGuest.test.ts tests/triageGuest.test.ts`; expect PASS.
- [ ] **Commit point:** only if the user asks.

## Task 3: Verify and build (tasks.md 3.1–3.3)

- [ ] **Step 1:** `bun run check` (lint, typecheck, tests, build, manifest). Expect exit 0.
- [ ] **Step 2:** Confirm `panel/main.js` and `panel/page.js` changed and contain `## Acceptance criteria`.
- [ ] **Step 3:** Report that the manual check in OpenChamber (3.3) is left to the user: Specify on a title-only card moves it to `To Do` with the four sections; Decompose on a multi-step task creates linked children.
- [ ] **Commit point:** only if the user asks.
