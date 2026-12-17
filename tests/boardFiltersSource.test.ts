import { describe, expect, test } from 'bun:test';

const FORBIDDEN_HOST_APIS = [
  '.get(',
  '.set(',
  '.delete(',
  'saveBoard',
  'focus(',
  'scrollIntoView',
  'startSession',
  'openSession',
  'listProjects',
  'listWorktrees',
  'listSessions',
  'onSessions',
];

const FORBIDDEN_SURFACE_IO = [
  '.get(',
  '.set(',
  '.delete(',
  'saveBoard',
  'focus(',
  'scrollIntoView',
];

describe('board filters source safety', () => {
  test('boardFilters.ts stays pure UI with type-only ProjectsState import and no host or focus side effects', async () => {
    const source = await Bun.file('src/ui/boardFilters.ts').text();

    expect(source).not.toContain('surfaceRenderer');
    expect(source).toMatch(
      /import type \{[^}]*\bProjectsState\b[^}]*\} from ['"]\.\.\/host\/projects\.ts['"]/,
    );
    expect(source).not.toMatch(/from ['"]\.\.\/host\/index\.ts['"]/);
    for (const forbidden of FORBIDDEN_HOST_APIS) {
      expect(source).not.toContain(forbidden);
    }
  });

  test('surfaceRenderer.ts imports columnTitle and moveNeedsConfirmation from domain', async () => {
    const source = await Bun.file('src/ui/surfaceRenderer.ts').text();
    const importClause =
      source.match(/import\s*\{[\s\S]*?\}\s*from\s*['"]\.\.\/domain\/index\.ts['"]/)?.[0] ?? '';

    expect(importClause).toContain('columnTitle');
    expect(importClause).toContain('moveNeedsConfirmation');
  });

  test('panel.ts and page.ts contain no storage, saveBoard, focus, or scrollIntoView calls', async () => {
    for (const path of ['src/panel.ts', 'src/page.ts']) {
      const source = await Bun.file(path).text();
      for (const forbidden of FORBIDDEN_SURFACE_IO) {
        expect(source).not.toContain(forbidden);
      }
    }
  });
});
