import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';

describe('board persistence source purity and manifest invariants', () => {
  test('src/ui/cardEvents.ts and src/ui/formatTime.ts stay decoupled and pure', () => {
    const forbidden = [
      /surfaceRenderer/,
      /host\/index/,
      /blocked|done|archived/,
      /\.get\(/,
      /\.set\(/,
      /\.delete\(/,
      /saveBoard/,
      /focus\(/,
      /scrollIntoView/,
      /startSession/,
      /openSession/,
      /listProjects/,
      /listWorktrees/,
      /listSessions/,
      /onSessions/,
    ];
    const columnLiteralGuard = /blocked|done|archived/;
    for (const file of ['src/ui/formatTime.ts']) {
      const src = readFileSync(file, 'utf8');
      for (const pattern of forbidden) {
        expect(src).not.toMatch(pattern);
      }
    }
    const cardEventsForbidden = forbidden.filter(
      (pattern) => !(pattern instanceof RegExp && pattern.source === columnLiteralGuard.source),
    );
    const cardEventsSrc = readFileSync('src/ui/cardEvents.ts', 'utf8');
    for (const pattern of cardEventsForbidden) {
      expect(cardEventsSrc).not.toMatch(pattern);
    }
  });

  // Characterization checks (updated for kanban-10 prompt capability)
  test('src/ui/surfaceRenderer.ts retains detail focus( calls and package.json capabilities stay ["sessions", "prompt", "model"]', () => {
    const renderer = readFileSync('src/ui/surfaceRenderer.ts', 'utf8');
    expect(renderer.split('focus(').length - 1).toBe(4);
    const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as {
      openchamber: { contributes: { capabilities: string[] } };
    };
    expect(pkg.openchamber.contributes.capabilities).toEqual(['sessions', 'prompt', 'model']);
    expect(readFileSync('panel/style.css', 'utf8')).toContain('.board-filters-auto-decompose');
    expect(readFileSync('panel/style.css', 'utf8')).toContain('.board-dispatcher-settings');
  });
});
