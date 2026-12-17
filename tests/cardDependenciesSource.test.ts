import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';

describe('card dependencies source purity', () => {
  test('src/ui/cardDependencies.ts avoids surfaceRenderer imports, domain status names, storage calls, clocks, focus, scroll, and session APIs', () => {
    const source = readFileSync('src/ui/cardDependencies.ts', 'utf8');

    expect(source).not.toMatch(/surfaceRenderer/);
    for (const forbidden of [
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
      /randomUUID/,
      /toISOString/,
    ]) {
      expect(source).not.toMatch(forbidden);
    }
  });

  test('src/ui/surfaceRenderer.ts keeps the detail-open focus( calls', () => {
    const source = readFileSync('src/ui/surfaceRenderer.ts', 'utf8');
    expect(source.split('focus(').length - 1).toBe(4);
  });
});
