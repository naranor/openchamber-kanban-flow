import { describe, expect, test } from 'bun:test';
import type { GuestProject } from '@openchamber/sdk';
import type { TaskCard } from '../src/domain/board.ts';
import {
  buildDecomposeSystemPrompt,
  buildSpecifySystemPrompt,
  buildTriageUserPrompt,
  parseDecomposeModelText,
  parseSpecifyModelText,
} from '../src/domain/triageGuest.ts';
import { seedCard } from './support/host.ts';

function card(title: string, description: string): TaskCard {
  return { ...seedCard('c1', 'triage', title), description };
}

describe('triage guest parse', () => {
  test('parseSpecifyModelText accepts empty description', () => {
    const parsed = parseSpecifyModelText('{"title":"Only","description":""}');
    expect(parsed).toEqual({ title: 'Only', description: '' });
  });

  test('duplicate tempId rejects before wire build', () => {
    expect(() =>
      parseDecomposeModelText(
        JSON.stringify({
          kind: 'decompose',
          children: [
            { tempId: 'a', title: 'One' },
            { tempId: 'a', title: 'Two' },
          ],
          links: [{ childTempId: 'a', parentCardId: 'p1' }],
        }),
        'p1',
        [],
      ),
    ).toThrow('Duplicate tempId in decompose children');
  });
});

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
    expect(text).toContain('Preserve the deliverable type');
    expect(text).toContain('Assumption:');
    expect(text).toContain('language of the idea');
    expect(text).toContain('{"title":"...","description":"..."}');
    expect(text).toContain('Card id: c1');
    expect(text).toContain('Card title: Add export');
    expect(text).toContain('Card description: ');
  });

  test('specify prompt does not paste the card body twice', () => {
    const description = 'Unique body that must appear once';
    const text = buildSpecifySystemPrompt(card('Add export', description));
    const headings = ['## Goal', '## Scope', '## Out of scope', '## Acceptance criteria'];
    const positions = headings.map((heading) => text.indexOf(heading));
    expect([...positions].sort((left, right) => left - right)).toEqual(positions);
    expect(text.indexOf(description)).toBeGreaterThanOrEqual(0);
    expect(text.indexOf(description, text.indexOf(description) + description.length)).toBe(-1);
  });

  test('decompose system prompt teaches links, fallback and shapes', () => {
    const text = buildDecomposeSystemPrompt(card('Ship v2', 'Big'), []);
    expect(text).toContain('cannot be finished until all of its children are finished');
    expect(text).toContain('Do not create a dummy child');
    expect(text).toContain('Do not recreate the same blocked work');
    expect(text).toContain('Preserve the deliverable type of the parent');
    expect(text).toContain('Build a child hierarchy');
    expect(text).toContain('may run in parallel');
    expect(text).toContain('Ready only when those children are Done or Archived');
    expect(text).toContain('"kind":"specify"');
    expect(text).toContain('{"childTempId":"<tempId>","parentCardId":"<card id>"}');
    expect(text).toContain('{"childTempId":"<tempId of A>","parentTempId":"<tempId of B>"}');
    expect(text).toContain('producer A is child, consumer B is parent');
    expect(text).toContain(
      'Never make a producer card the parent of a card that reads its deliverable',
    );
    expect(text).toContain('"parent":{}');
    expect(text).toContain('Card id: c1');
    expect(text.toLowerCase()).toContain('child workers will not see the parent session context');
    expect(text).toContain('parallel gathers c1 and c2');
  });

  test('decompose system prompt lists project names', () => {
    const projects: GuestProject[] = [
      { id: 'p1', name: 'Alpha', directory: '/alpha' },
      { id: 'p2', name: 'Beta', directory: '/beta' },
    ];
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
