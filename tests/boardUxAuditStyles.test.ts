import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { declarationsOf } from './support/panel.ts';

const css = readFileSync('panel/style.css', 'utf8');

/** Flat declaration blocks, including rules nested in @media. */
function flatRuleBodies(source: string): string[] {
  const bodies: string[] = [];
  let index = 0;
  while (index < source.length) {
    const open = source.indexOf('{', index);
    if (open === -1) {
      break;
    }
    let depth = 1;
    let cursor = open + 1;
    while (cursor < source.length && depth > 0) {
      if (source[cursor] === '{') {
        depth += 1;
      } else if (source[cursor] === '}') {
        depth -= 1;
      }
      cursor += 1;
    }
    const body = source.slice(open + 1, cursor - 1);
    if (!body.includes('{')) {
      bodies.push(body);
    }
    index = open + 1;
  }
  return bodies;
}

function pairsSolidFill(body: string, fillToken: string, textToken: string): boolean {
  const solidFill = new RegExp(`background(?:-color)?:\\s*var\\(${fillToken}\\)`).test(body);
  const text = new RegExp(`color:\\s*var\\(${textToken}\\)`).test(body);
  return solidFill && text;
}

test('solid primary fill is not paired with primary-text', () => {
  const paired = flatRuleBodies(css).filter((body) =>
    pairsSolidFill(body, '--oc-primary', '--oc-primary-text'),
  );
  expect(paired).toEqual([]);
});

test('solid error fill is not paired with error-text', () => {
  const paired = flatRuleBodies(css).filter((body) =>
    pairsSolidFill(body, '--oc-error', '--oc-error-text'),
  );
  expect(paired).toEqual([]);
});

test('stylesheet does not reference oc-danger or oc-muted-fg', () => {
  expect(css).not.toContain('--oc-danger');
  expect(css).not.toContain('--oc-muted-fg');
});

test('drop-target empty uses primary accent, not primary-text', () => {
  const decls = declarationsOf(css, '.board-column.is-drop-target .board-column-empty');
  expect(decls).toMatch(/color:\s*var\(--oc-primary\)\s*;/);
  expect(decls).not.toMatch(/color:\s*var\(--oc-primary-text\)/);
});

test('ghost buttons keep a resting border or raised surface', () => {
  const decls = declarationsOf(css, ".board-chrome-dialog .oc-sdk-btn[data-variant='ghost']");
  expect(decls.length).toBeGreaterThan(0);
  const borderToken = /border(?:-color)?:\s*(?:thin\s+solid\s+)?var\(--oc-[\w-]+\)/.test(decls);
  const raised = /background(?:-color)?:\s*var\(--oc-(?:elevated|muted-surface|bg)\)/.test(decls);
  expect(borderToken || raised).toBe(true);
  expect(decls).not.toMatch(/border-color:\s*transparent/);
});

test('markdown links use a host color token', () => {
  const decls = declarationsOf(css, '.card-markdown a');
  expect(decls).toMatch(/color:\s*var\(--oc-(?:primary|info)\)/);
});

test('native schedule, file, and select controls follow the host color scheme', () => {
  expect(css).toMatch(/color-scheme:\s*light dark/);
  const schedule = declarationsOf(css, '.card-schedule-input');
  expect(schedule).toMatch(/background(?:-color)?:\s*var\(--oc-elevated\)/);
  expect(schedule).toMatch(/color:\s*var\(--oc-elevated-fg\)/);
  const picker = declarationsOf(css, 'select.board-picker');
  expect(picker).toMatch(/background(?:-color)?:\s*var\(--oc-elevated\)/);
  expect(picker).toMatch(/color:\s*var\(--oc-elevated-fg\)/);
});

test('dispatcher note uses muted and attachment errors use error-text', () => {
  expect(declarationsOf(css, '.board-dispatcher-settings-note')).toMatch(
    /color:\s*var\(--oc-muted\)\s*;/,
  );
  expect(declarationsOf(css, '.card-attachments-error')).toMatch(
    /color:\s*var\(--oc-error-text\)\s*;/,
  );
});
