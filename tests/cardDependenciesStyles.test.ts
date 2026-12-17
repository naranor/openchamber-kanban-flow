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

describe('card dependency styles and surfaceRenderer purity', () => {
  test('panel/style.css defines dependency rules without custom properties or px tokens and preserves #root padding', () => {
    const css = readFileSync('panel/style.css', 'utf8');
    expect(declarationsOf(css, '#root')).toContain('padding: 12px');

    const selectors = [
      '.card-dependencies',
      '.card-dependencies-parents',
      '.card-dependencies-children',
      '.card-dependencies-add',
      '.card-dependencies-title',
      '.card-dependency-item',
      '.card-dependency-title',
      '.card-dependency-status',
      '.card-dependencies-empty',
      '.card-dependencies-error',
      '.board-card-children',
    ];
    for (const sel of selectors) {
      const decls = declarationsOf(css, sel);
      expect(decls.length).toBeGreaterThan(0);
      expect(decls).not.toMatch(/(^|[;{\s])--[\w-]+\s*:/);
      expect(decls).not.toMatch(/\b\d+(?:\.\d+)?px\b/);
    }
    for (const sel of [
      '.card-dependencies',
      '.card-dependencies-parents',
      '.card-dependencies-children',
      '.card-dependencies-add',
      '.card-dependency-item',
      '.card-dependency-title',
      '.card-dependency-status',
      '.card-dependencies-empty',
      '.card-dependencies-error',
    ]) {
      expect(declarationsOf(css, sel)).toMatch(/(^|[;\s])min-width:\s*0;/);
      expect(declarationsOf(css, sel)).toMatch(/(^|[;\s])overflow-wrap:\s*anywhere;/);
    }
    expect(declarationsOf(css, '.card-dependencies-error')).toMatch(
      /color:\s*var\(--oc-error-text\)/,
    );
    expect(declarationsOf(css, '.board-card-children')).toMatch(
      /font-variant-numeric:\s*tabular-nums/,
    );

    const coarse = extractMediaBlock(css, '@media (pointer: coarse)');
    for (const touchSel of [
      '.card-dependencies-add .oc-sdk-trigger',
      '.card-dependency-item .oc-sdk-btn',
    ]) {
      const decls = declarationsOf(coarse, touchSel);
      expect(decls).toMatch(/min-height:\s*2\.75rem/);
      expect(decls).not.toMatch(/(^|[;{\s])--[\w-]+\s*:/);
      expect(decls).not.toMatch(/\b\d+(?:\.\d+)?px\b/);
    }
  });

  test('src/ui/surfaceRenderer.ts passes dependency source purity checks', () => {
    const src = readFileSync('src/ui/surfaceRenderer.ts', 'utf8');
    for (const forbidden of [
      /blocked|done|archived/,
      /\.get\(/,
      /\.set\(/,
      /\.delete\(/,
      /saveBoard/,
      /scrollIntoView/,
    ]) {
      expect(src).not.toMatch(forbidden);
    }
  });
});
