# Forward awaiting question to lead Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Origin-ход лида получает текст вопроса из `question-asked`, не записывая `blockReason`.

**Architecture:** Сервис собирает `questionText` только из `content.ask` и передаёт его в `blockAwaitingInput`. Поле живёт на `card.awaiting_input`, не на карточке. `planOriginCatalog` дописывает `Question: <questionText>`, если поле есть. Тело render-страницы, `lastReply` и чужая БД не читаются.

**Tech Stack:** Strict TypeScript, Bun, `bun:test`, Biome, OpenSpec SuperSpec.

## Global Constraints

- Follow [proposal](proposal.md), [design](design.md), and delta specs in this change.
- Apply only after `/opsx:apply`, on a feature branch. Do not commit unless the user asks. Do not stage dotpaths.
- TDD: failing assertion first, then the smallest code change. Use `bun test` and `bun run check`.
- No new defaults, fallbacks, or limits. Oversized origin prompts stay unsent under living `GUEST_ATTACH_TEXT_MAX`.
- Do not write `blockReason` for awaiting input. Do not change `kanban_show`, list, diagnostics, or UI.
- Parent Ready only when every direct child is Done or Archived. Child start ignores parent status.
- Temporary files go only in `tmp/`.

---

## Task 1: Domain stores question text on the event

**Contract:** [waiting-input-session-resume](specs/waiting-input-session-resume/spec.md)

**Files:**
- Modify: `src/domain/board.ts`
- Modify: `src/domain/events.ts`
- Modify: `tests/awaitingInputCommands.test.ts`

**Interfaces:**
- Consumes: living `blockAwaitingInput(board, { id, kind, nowIso })`
- Produces: `BlockAwaitingInputInput.questionText?: string`; `card.awaiting_input.questionText?: string`

- [ ] **Step 1: Write the failing domain test**

In `tests/awaitingInputCommands.test.ts`:

```ts
test('question text stays on the event and off the card', () => {
  const result = applyBoardCommand(
    boardOf(runningCard()),
    {
      type: 'blockAwaitingInput',
      input: { id: 'c', kind: 'question', nowIso: T1, questionText: 'Need a port map' },
    },
    0,
  );
  const card = result.board.tasks[0];
  expect(card?.blockReason).toBeUndefined();
  expect(card?.awaitingInput).toBe('question');
  const asked = result.events.find((event) => event.kind === 'card.awaiting_input');
  expect(asked).toEqual({
    kind: 'card.awaiting_input',
    cardId: 'c',
    awaitingInput: 'question',
    timestamp: T1,
    questionText: 'Need a port map',
    seq: 2,
  });
});

test('question text on permission is refused', () => {
  expect(() =>
    blockAwaitingInput(boardOf(runningCard()), {
      id: 'c',
      kind: 'permission',
      nowIso: T1,
      questionText: 'Need a port map',
    }),
  ).toThrow('Question text is only allowed for question');
});
```

- [ ] **Step 2: Run the test and confirm it fails**

Run: `bun test tests/awaitingInputCommands.test.ts`
Expected: FAIL because `questionText` is not on the input or event.

- [ ] **Step 3: Implement the domain and event**

Add `readonly questionText?: string` to `BlockAwaitingInputInput`. After the session check, throw `Question text is only allowed for question` when `questionText !== undefined && input.kind !== 'question'`, and `Question text is required` when it is present and `(typeof questionText !== 'string' || questionText.trim() === '')`. Do not copy it onto the card. In `applyBoardCommand` for `blockAwaitingInput`, spread `questionText` onto the event only when the input carried it.

- [ ] **Step 4: Re-run the domain test**

Run: `bun test tests/awaitingInputCommands.test.ts`
Expected: PASS

## Task 2: Event log round-trip

**Contract:** [waiting-input-session-resume](specs/waiting-input-session-resume/spec.md)

**Files:**
- Modify: `src/store/boardRepository.ts`
- Modify: `tests/awaitingInputCommands.test.ts`
- Import `deserializeEventLog` from `src/store/index.ts` in that test file

- [ ] **Step 1: Write the failing store test**

```ts
test('awaiting input question text round-trips and blank text is skipped', () => {
  const kept = deserializeEventLog({
    events: [
      {
        kind: 'card.awaiting_input',
        cardId: 'c',
        awaitingInput: 'question',
        timestamp: T1,
        questionText: 'Need a port map',
        seq: 1,
      },
    ],
  });
  expect(kept[0]).toMatchObject({ questionText: 'Need a port map' });
  const skipped = deserializeEventLog({
    events: [
      {
        kind: 'card.awaiting_input',
        cardId: 'c',
        awaitingInput: 'permission',
        timestamp: T1,
        questionText: 'Need a port map',
        seq: 1,
      },
      {
        kind: 'card.moved',
        cardId: 'c',
        fromColumnId: 'running',
        toColumnId: 'blocked',
        timestamp: T1,
        seq: 2,
      },
    ],
  });
  expect(skipped.map((event) => event.kind)).toEqual(['card.moved']);
});
```

- [ ] **Step 2: Run it and confirm FAIL**

Run: `bun test tests/awaitingInputCommands.test.ts`
Expected: FAIL because parse drops `questionText` and does not skip the bad permission event.

- [ ] **Step 3: Parse and serialize the field**

In `parseBoardEventDraft` for `card.awaiting_input`, if `questionText` is absent, keep the current object. If present, require `awaitingInput === 'question'` and `requireNonBlankString(raw.questionText)`. In the `card.awaiting_input` case of `serializeEventLog`, emit `questionText` only when it is set. A blank value or a non-question kind stays malformed: `deserializeEventLog` drops that event and keeps the others.

- [ ] **Step 4: Re-run the store test**

Run: `bun test tests/awaitingInputCommands.test.ts`
Expected: PASS

## Task 3: Build question text from the ask event

**Contract:** [waiting-input-session-resume](specs/waiting-input-session-resume/spec.md)

**Files:**
- Modify: `src/service/sessionEvents.ts`
- Modify: `tests/sessionEvents.test.ts`
- Modify: `tests/serviceSessionEvents.test.ts`
- Modify: `tests/support/sessionEvents.ts` only if a content helper is needed
- Leave `src/service/app.ts` unchanged: the ask path already writes through `commandsForPlan`, and poller `blockWaitingSession` must keep calling `blockAwaitingInput` without `questionText`

**Interfaces:**
- Produces: `questionTextFromAsk(content: unknown): string | undefined`
- `planSessionEvent` for `question-asked` returns `{ kind: 'await-input', awaitingInput: 'question', questionText?: string }`

- [ ] **Step 1: Write the failing planner tests**

```ts
test('form ask becomes question text', () => {
  expect(
    plan('question-asked', {
      type: 'question-asked',
      sessionTitle: null,
      ask: {
        kind: 'form',
        id: 'frm-1',
        title: 'Pick a path',
        fields: [
          {
            key: 'decision',
            type: 'string',
            title: 'Decision',
            description: 'Choose one',
            required: true,
            options: [
              { value: 'a', label: 'A' },
              { value: 'b', label: 'B' },
            ],
          },
        ],
      },
    }),
  ).toEqual({
    kind: 'await-input',
    awaitingInput: 'question',
    questionText: 'Pick a path\nDecision\nChoose one\nA\nB',
  });
});

test('page ask keeps the host title', () => {
  expect(
    plan('question-asked', {
      type: 'question-asked',
      sessionTitle: null,
      ask: { kind: 'page', id: 'page-1', title: 'Page' },
    }),
  ).toEqual({ kind: 'await-input', awaitingInput: 'question', questionText: 'Page' });
});
```

- [ ] **Step 2: Run and confirm FAIL**

Run: `bun test tests/sessionEvents.test.ts`
Expected: FAIL because the plan has no `questionText`.

- [ ] **Step 3: Implement extraction and command wiring**

Add `questionTextFromAsk`. Call it only for `question-asked`. Put the result on the await-input plan only when the string is non-blank. The existing `plan('question-asked', undefined)` assertion must stay `{ kind: 'await-input', awaitingInput: 'question' }` with no `questionText` key. `commandForPlan` passes `questionText` into `blockAwaitingInput` only when the plan has it. The failed auto-answer path already uses `commandsForPlan`, so it picks the same command. Permission and unknown stay without the field. Do not call `sessions.lastReply`.

- [ ] **Step 4: Add a service test and run both files**

In `tests/serviceSessionEvents.test.ts`, post `question-asked` with page content title `Page` for a running subscribed card and assert the stored event `questionText` is `Page` and the card has no `blockReason`. Also post the same without content and assert the event omits `questionText`.

Run: `bun test tests/sessionEvents.test.ts tests/serviceSessionEvents.test.ts`
Expected: PASS

## Task 4: Origin prompt includes the question

**Contract:** [board-service](specs/board-service/spec.md)

**Files:**
- Modify: `src/service/originDelivery.ts`
- Modify: `tests/originDelivery.test.ts`

- [ ] **Step 1: Write the failing origin tests**

```ts
test('awaiting question sends the stored question text', () => {
  const child = {
    ...seedCard('child', 'blocked'),
    parentIds: ['root'],
    originSessionId: 'origin-1',
    blockType: 'needs_input' as const,
    awaitingInput: 'question' as const,
    assigneeSessionId: 'ses-1',
  };
  const board = {
    ...subscribedRoot('root'),
    tasks: [
      ...subscribedRoot('root').tasks.map((task) => ({ ...task, columnId: 'todo' as const })),
      child,
    ],
  };
  const events = stampEventSeqs(0, [
    {
      kind: 'card.awaiting_input',
      cardId: 'child',
      awaitingInput: 'question',
      timestamp: NOW_ISO,
      questionText: 'Need a port map',
    },
  ]);
  const planned = planOriginCatalog(catalogOf(board, events), DATA_DIR);
  expect(planned.turns).toEqual([
    {
      sessionId: 'origin-1',
      prompt:
        'Kanban card child is blocked.\nReason: awaiting input (question)\nQuestion: Need a port map',
    },
  ]);
});
```

Add a second test with the same event and no `questionText`; expect the current two-line prompt.

- [ ] **Step 2: Run and confirm FAIL**

Run: `bun test tests/originDelivery.test.ts`
Expected: FAIL because the prompt has no `Question:` line.

- [ ] **Step 3: Append the question line**

Change `blockedPrompt` or the awaiting-input branch so a present `event.questionText` appends `\nQuestion: ${event.questionText}` before `bounded`. Keep the existing max-length drop.

- [ ] **Step 4: Re-run origin tests**

Run: `bun test tests/originDelivery.test.ts`
Expected: PASS

## Task 5: Full check

- [ ] **Step 1: Run the suite**

Run: `bun test`
Expected: 0 fail

- [ ] **Step 2: Run the quality gate and rebuild the service bundle**

Run: `bun run check`
Expected: exit 0, `service/main.js` updated if the service sources changed.
