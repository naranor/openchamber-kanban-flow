import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { declarationsOf } from './support/panel.ts';

describe('card event timeline CSS rules and existing module purity', () => {
  test('panel/style.css defines .card-event* rules with CSS variables and no px or custom-property definitions', () => {
    const css = readFileSync('panel/style.css', 'utf8');
    expect(declarationsOf(css, '#root')).toContain('padding: 12px');

    const selectors = [
      '.card-events',
      '.card-events-title',
      '.card-event-list',
      '.card-event',
      '.card-event-summary',
      '.card-event-time',
      '.card-event-empty',
    ];
    for (const sel of selectors) {
      const decls = declarationsOf(css, sel);
      expect(decls.length).toBeGreaterThan(0);
      expect(decls).not.toMatch(/(^|[;{\s])--[\w-]+\s*:/);
      expect(decls).not.toMatch(/\b\d+(?:\.\d+)?px\b/);
    }
    for (const sel of ['.card-events', '.card-event-list', '.card-event']) {
      const decls = declarationsOf(css, sel);
      expect(decls).toMatch(/display:\s*flex/);
      expect(decls).toMatch(/flex-direction:\s*column/);
      expect(decls).toMatch(/gap:\s*var\(--board-gap\)/);
    }
    const titleDecls = declarationsOf(css, '.card-events-title');
    expect(titleDecls).toMatch(/font-size:\s*0\.8125rem/);
    expect(titleDecls).toMatch(/font-weight:\s*600/);

    const itemDecls = declarationsOf(css, '.card-event');
    expect(itemDecls).toMatch(/padding-block-end:\s*0\.5rem/);
    expect(itemDecls).toMatch(/border-block-end:\s*thin solid var\(--oc-border\)/);

    for (const sel of ['.card-event-time', '.card-event-empty']) {
      const decls = declarationsOf(css, sel);
      expect(decls).toMatch(/color:\s*var\(--oc-muted\)/);
      expect(decls).toMatch(/font-size:\s*0\.75rem/);
    }
    for (const sel of [
      '.card-events',
      '.card-event',
      '.card-event-summary',
      '.card-event-time',
      '.card-event-empty',
    ]) {
      const decls = declarationsOf(css, sel);
      expect(decls).toMatch(/(^|[;\s])min-width:\s*0;/);
      expect(decls).toMatch(/(^|[;\s])overflow-wrap:\s*anywhere;/);
    }
  });

  // Characterization checks (green on arrival; CSS tests above provide the red gate)
  test('existing surface modules stay free of forbidden tokens and storage.delete', () => {
    const renderer = readFileSync('src/ui/surfaceRenderer.ts', 'utf8');
    for (const forbidden of [
      /blocked|done|archived/,
      /\.get\(/,
      /\.set\(/,
      /\.delete\(/,
      /saveBoard/,
      /scrollIntoView/,
    ]) {
      expect(renderer).not.toMatch(forbidden);
    }
    expect(readFileSync('src/store/boardRepository.ts', 'utf8')).toContain('storage.delete');
    for (const path of ['src/ui/boardReady.ts', 'src/panel.ts', 'src/page.ts']) {
      expect(readFileSync(path, 'utf8')).not.toContain('storage.delete');
    }
  });
});
