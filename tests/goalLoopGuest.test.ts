import { beforeAll, describe, expect, test } from 'bun:test';
import { HostRequestError } from '@openchamber/sdk';
import {
  buildGoalJudgePrompt,
  buildGoalJudgeSystemPrompt,
  hashGoalReply,
  runGoalLoop,
} from '../src/ui/goalLoop.ts';
import type { BoardState, TaskCard } from '../src/domain/index.ts';
import { SurfaceRenderer } from '../src/ui/surfaceRenderer.ts';
import { installDom, rootWithId, UNUSED_HANDLERS } from './support/dom.ts';
import { boardOf, fakeHost, seedCard } from './support/host.ts';
import { cardNode, panelButton, panelField } from './support/panel.ts';

beforeAll(installDom);

const REPLY = 'The worker made progress.';

function goalCard(extra: Partial<TaskCard> = {}): TaskCard {
  return {
    ...seedCard('goal', 'running', 'Reach the goal', undefined, 'project', undefined, 'session'),
    description: 'Deliver the requested result.',
    goal: true,
    ...extra,
  };
}

function applyRecorder() {
  const calls: Array<{ type: string; input: Record<string, unknown> }> = [];
  return {
    calls,
    apply: async (type: string, input: Record<string, unknown>): Promise<BoardState> => {
      calls.push({ type, input });
      return boardOf(goalCard());
    },
  };
}

describe('goal loop guest', () => {
  test('uses the locked judge templates and omits output caps', () => {
    const card = goalCard({ goalMoveCount: 2, goalMoveLimit: 3 });
    const system = buildGoalJudgeSystemPrompt();
    expect(system).toContain(
      'Reply with only a JSON object {"verdict":"match"|"continue"|"unreachable","reason":"..."}. No markdown fences. No other keys. No prose.',
    );
    expect(system).toContain('unreachable');
    expect(system).toContain('needs_input');
    expect(system.indexOf('unreachable')).toBeLessThan(system.lastIndexOf('needs_input'));
    const prompt = buildGoalJudgePrompt(card, REPLY);
    expect(prompt).not.toContain('Goal move limit');
    expect(prompt).not.toContain('Goal move count');
    expect(prompt).toContain('unreachable');
    expect(prompt).toContain('needs_input');
    expect(prompt).toBe(
      [
        'Card id: goal',
        'Title: Reach the goal',
        'Description:',
        'Deliver the requested result.',
        'Last worker reply:',
        REPLY,
        '',
        'Decide whether the worker reply meets the goal in the title and description.',
        'unreachable means the goal cannot be met by more work on this card.',
        'needs_input means a human must supply missing information before work can continue. needs_input is not a verdict: choose unreachable and name the missing input in reason.',
      ].join('\n'),
    );
  });

  test('records pending before generate and applies the parsed verdict', async () => {
    const fake = fakeHost();
    fake.nextServiceRequest(async () => ({
      status: 200,
      body: JSON.stringify({ reply: REPLY }),
    }));
    fake.nextGenerate(async (request) => {
      expect(request.prompt).toContain(REPLY);
      expect(request.system).toBe(buildGoalJudgeSystemPrompt());
      expect('maxOutputTokens' in request).toBe(false);
      return { text: '{"verdict":"match","reason":"The goal is met."}' };
    });
    const recorded = applyRecorder();
    await runGoalLoop({
      host: fake.host,
      boardSlug: 'default',
      board: boardOf(goalCard()),
      apply: recorded.apply,
      isSelected: () => true,
    });
    expect(recorded.calls.map((call) => call.type)).toEqual([
      'recordGoalJudgePending',
      'applyGoalJudge',
    ]);
    expect(recorded.calls[0]?.input).toEqual({ cardId: 'goal' });
    expect(recorded.calls[1]?.input).toMatchObject({
      cardId: 'goal',
      verdict: 'match',
      reason: 'The goal is met.',
      replyText: REPLY,
    });
  });

  test('retries continue-failed without generating a new judgment', async () => {
    const fake = fakeHost();
    fake.nextServiceRequest(async () => ({
      status: 200,
      body: JSON.stringify({ reply: REPLY }),
    }));
    const replyHash = await hashGoalReply(REPLY);
    const recorded = applyRecorder();
    await runGoalLoop({
      host: fake.host,
      boardSlug: 'default',
      board: boardOf(goalCard({ goalContinueFailedReplyHash: replyHash })),
      apply: recorded.apply,
      isSelected: () => true,
    });
    expect(recorded.calls).toEqual([
      { type: 'retryGoalContinue', input: { cardId: 'goal', replyText: REPLY } },
    ]);
    expect(fake.generateRequests).toHaveLength(0);
  });

  test('suppresses match, skips empty replies, and clears stale pending', async () => {
    const fake = fakeHost();
    fake.nextServiceRequest(async () => ({
      status: 200,
      body: JSON.stringify({ reply: null }),
    }));
    const recorded = applyRecorder();
    await runGoalLoop({
      host: fake.host,
      boardSlug: 'default',
      board: boardOf(goalCard({ goalJudgeStatus: 'match' })),
      apply: recorded.apply,
      isSelected: () => true,
    });
    expect(recorded.calls).toHaveLength(0);

    const pendingWithoutSession = goalCard({ goalJudgeStatus: 'pending' });
    const { assigneeSessionId: _session, ...pendingCard } = pendingWithoutSession;
    await runGoalLoop({
      host: fake.host,
      boardSlug: 'default',
      board: boardOf(pendingCard),
      apply: recorded.apply,
      isSelected: () => true,
    });
    expect(recorded.calls.at(-1)).toEqual({
      type: 'clearGoalJudgePending',
      input: { cardId: 'goal' },
    });
    expect(fake.generateRequests).toHaveLength(0);
  });

  test('keeps pending on generate failure and abandons late results after selection change', async () => {
    const fake = fakeHost();
    fake.nextServiceRequest(async () => ({
      status: 200,
      body: JSON.stringify({ reply: REPLY }),
    }));
    fake.nextGenerate(async () => {
      throw new HostRequestError('NO_MODEL', 'model unavailable');
    });
    const failed = applyRecorder();
    await runGoalLoop({
      host: fake.host,
      boardSlug: 'default',
      board: boardOf(goalCard()),
      apply: failed.apply,
      isSelected: () => true,
    });
    expect(failed.calls.map((call) => call.type)).toEqual(['recordGoalJudgePending']);

    const lateHost = fakeHost();
    lateHost.nextServiceRequest(async () => ({
      status: 200,
      body: JSON.stringify({ reply: REPLY }),
    }));
    lateHost.nextGenerate(async () => {
      selected = false;
      return { text: '{"verdict":"match","reason":"done"}' };
    });
    const late = applyRecorder();
    let selected = true;
    await runGoalLoop({
      host: lateHost.host,
      boardSlug: 'default',
      board: boardOf(goalCard()),
      apply: late.apply,
      isSelected: () => selected,
    });
    expect(late.calls.map((call) => call.type)).toEqual(['recordGoalJudgePending']);
  });

  test('detail edit exposes goal controls while create remains title-only', () => {
    for (const columnId of ['triage', 'todo', 'ready', 'running', 'blocked', 'review', 'done']) {
      const root = rootWithId();
      const card = seedCard('card', columnId as TaskCard['columnId'], 'Card');
      new SurfaceRenderer(root, 'page').renderBoard(
        boardOf({ ...card, goal: true, goalMoveLimit: 3 }),
        {
          ...UNUSED_HANDLERS,
          onUpdateCard: async () => boardOf(card),
        },
      );
      cardNode(root, 'card').click();
      expect(root.querySelector('.card-detail-goal')?.textContent).toBe('Goal card');
      expect(root.textContent?.includes('Goal: true')).toBe(false);
      panelButton(root, 'Edit').click();
      expect(panelField(root, 'Goal')).not.toBeNull();
      expect(panelField(root, 'Goal move limit')).not.toBeNull();
    }

    const createRoot = rootWithId();
    new SurfaceRenderer(createRoot, 'page').renderBoard(boardOf(), UNUSED_HANDLERS);
    createRoot.querySelector<HTMLButtonElement>('section[data-column-id="todo"] button')?.click();
    expect(createRoot.querySelector('.board-card-form .card-goal')).toBeNull();
    expect(createRoot.querySelectorAll('.board-card-form .oc-sdk-field')).toHaveLength(1);
  });
});
