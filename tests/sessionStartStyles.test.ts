import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { declarationsOf } from './support/panel.ts';

function extractMediaBlock(css: string, header: string): string {
  const start = css.indexOf(header);
  if (start === -1) {
    return '';
  }
  const brace = css.indexOf('{', start);
  if (brace === -1) {
    return '';
  }
  let depth = 0;
  for (let i = brace; i < css.length; i += 1) {
    if (css[i] === '{') depth += 1;
    if (css[i] === '}') {
      depth -= 1;
      if (depth === 0) return css.slice(brace + 1, i);
    }
  }
  return '';
}

describe('session start CSS rules and source purity guards', () => {
  test('panel/style.css defines .card-session* rules cleanly without px, custom properties, or pre-selector comments', () => {
    const css = readFileSync('panel/style.css', 'utf8');
    expect(declarationsOf(css, '#root')).toContain('padding: 12px');
    expect(css).not.toMatch(/\/\*[\s\S]*?\*\/\s*\.card-session/);

    const selectors = [
      '.card-session',
      '.card-session-row',
      '.card-session-id',
      '.card-session-note',
      '.card-session-error',
    ];
    for (const sel of selectors) {
      const decls = declarationsOf(css, sel);
      expect(decls.length).toBeGreaterThan(0);
      expect(decls).not.toMatch(/(^|[;{\s])--[\w-]+\s*:/);
      expect(decls).not.toMatch(/\b\d+(?:\.\d+)?px\b/);
    }

    const containerDecls = declarationsOf(css, '.card-session');
    expect(containerDecls).toMatch(/display:\s*flex/);
    expect(containerDecls).toMatch(/flex-direction:\s*column/);
    expect(containerDecls).toMatch(/gap:\s*var\(--board-gap\)/);
    expect(containerDecls).toMatch(/(^|[;\s])min-width:\s*0;/);
    expect(containerDecls).toMatch(/(^|[;\s])overflow-wrap:\s*anywhere;/);

    const rowDecls = declarationsOf(css, '.card-session-row');
    expect(rowDecls).toMatch(/display:\s*flex/);
    expect(rowDecls).toMatch(/flex-wrap:\s*wrap/);
    expect(rowDecls).toMatch(/align-items:\s*center/);
    expect(rowDecls).toMatch(/gap:\s*var\(--board-gap\)/);

    for (const sel of ['.card-session-id', '.card-session-note']) {
      const decls = declarationsOf(css, sel);
      expect(decls).toMatch(/color:\s*var\(--oc-muted\)/);
      expect(decls).toMatch(/font-size:\s*0\.8125rem/);
      expect(decls).toMatch(/(^|[;\s])min-width:\s*0;/);
      expect(decls).toMatch(/(^|[;\s])overflow-wrap:\s*anywhere;/);
    }

    const errorDecls = declarationsOf(css, '.card-session-error');
    expect(errorDecls).toMatch(/color:\s*var\(--oc-error-text\)/);
    expect(errorDecls).toMatch(/(^|[;\s])min-width:\s*0;/);
    expect(errorDecls).toMatch(/(^|[;\s])overflow-wrap:\s*anywhere;/);

    const coarse = extractMediaBlock(css, '@media (pointer: coarse)');
    const coarseRules = [...coarse.matchAll(/([^{}]+)\{([^{}]*)\}/g)];
    expect(coarseRules.length).toBeGreaterThanOrEqual(2);
    const secondRule = coarseRules[1];
    expect(secondRule?.[1]).not.toMatch(/\/\*[\s\S]*?\*\/\s*\.card-session/);
    const secondSelectors = (secondRule?.[1] ?? '').split(',').map((part) => part.trim());
    expect(secondSelectors).toContain('.card-session-row .oc-sdk-btn');
    const secondBody = secondRule?.[2] ?? '';
    expect(secondBody).toMatch(/min-height:\s*2\.75rem/);
    expect(
      declarationsOf(coarse, ".card-detail-actions .oc-sdk-btn[data-variant='default']"),
    ).toMatch(/min-height:\s*2\.75rem/);
    expect(secondBody).not.toMatch(/(^|[;{\s])--[\w-]+\s*:/);
    expect(secondBody).not.toMatch(/\b\d+(?:\.\d+)?px\b/);
  });

  test('UI and orchestration modules preserve structural purity boundaries', () => {
    const renderer = readFileSync('src/ui/surfaceRenderer.ts', 'utf8');
    expect(renderer.split('focus(').length - 1).toBe(4);
    for (const forbidden of [
      /blocked|done|archived/,
      /\.get\(/,
      /\.set\(/,
      /\.delete\(/,
      /saveBoard/,
      /scrollIntoView/,
      /\b(startSession|openSession|listProjects|listWorktrees|listSessions|onSessions)\b/,
      /\.\.\/host\/sessions/,
    ]) {
      expect(renderer).not.toMatch(forbidden);
    }

    const deps = readFileSync('src/ui/cardDependencies.ts', 'utf8');
    expect(deps.split('focus(').length - 1).toBe(0);
    for (const forbidden of [
      /blocked|done|archived/,
      /\.get\(/,
      /\.set\(/,
      /\.delete\(/,
      /saveBoard/,
      /scrollIntoView/,
      /\b(startSession|openSession|listProjects|listWorktrees|listSessions|onSessions)\b/,
    ]) {
      expect(deps).not.toMatch(forbidden);
    }

    const columnLiteralGuard = /blocked|done|archived/;
    const cardUiForbidden = [
      /surfaceRenderer/,
      /host\/index/,
      columnLiteralGuard,
      /\.get\(/,
      /\.set\(/,
      /\.delete\(/,
      /saveBoard/,
      /focus\(/,
      /scrollIntoView/,
      /\b(startSession|openSession|listProjects|listWorktrees|listSessions|onSessions)\b/,
    ];
    for (const file of ['src/ui/formatTime.ts']) {
      const src = readFileSync(file, 'utf8');
      for (const forbidden of cardUiForbidden) {
        expect(src).not.toMatch(forbidden);
      }
    }
    const cardEventsForbidden = cardUiForbidden.filter(
      (pattern) => !(pattern instanceof RegExp && pattern.source === columnLiteralGuard.source),
    );
    const cardEventsSrc = readFileSync('src/ui/cardEvents.ts', 'utf8');
    for (const forbidden of cardEventsForbidden) {
      expect(cardEventsSrc).not.toMatch(forbidden);
    }

    const boardReady = readFileSync('src/ui/boardReady.ts', 'utf8');
    expect(boardReady.split('saveBoard(').length - 1).toBe(0);
    expect(boardReady).toContain('../host/sessions.ts');
    expect(boardReady).toContain('../host/projects.ts');
    expect(boardReady).not.toContain('../host/index.ts');
    expect(boardReady).not.toMatch(
      /\b(startSession|openSession|listProjects|listWorktrees|listSessions|onSessions)\b/,
    );
  });
});
