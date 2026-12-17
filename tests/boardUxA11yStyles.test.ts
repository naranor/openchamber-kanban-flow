import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';

const css = readFileSync('panel/style.css', 'utf8');

test('detail inset includes header and bulk bar and reuses the living width token', () => {
  expect(css).toContain('#root:has(> .card-detail) > .board-header');
  expect(css).toContain('#root:has(> .card-detail) > .board-bulk-bar');
  expect(css).toContain('margin-inline-end: var(--board-detail-width)');
  expect(css).toContain('--board-detail-width: 26rem');
});

test('empty column copy is not a ::before content string and accent has no hex', () => {
  expect(css).not.toContain("content: 'No cards. Drag one here or press +'");
  expect(css).not.toContain('#3b82f6');
});

test('switcher text is at least 11px', () => {
  expect(css).toMatch(/\.board-switcher \.oc-sdk-btn\s*\{[^}]*font-size:\s*11px/);
});
