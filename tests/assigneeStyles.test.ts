import { describe, expect, test } from 'bun:test';
import { declarationsOf } from './support/panel.ts';

describe('assignee styles', () => {
  const expectations: Array<{ selector: string; required: string[] }> = [
    {
      selector: '.card-assignee',
      required: [
        'display: flex',
        'flex-direction: column',
        'gap: var(--board-gap)',
        'min-width: 0',
        'overflow-wrap: anywhere',
      ],
    },
    {
      selector: '.card-assignee-row',
      required: [
        'display: flex',
        'flex-wrap: wrap',
        'align-items: flex-end',
        'gap: var(--board-gap)',
      ],
    },
    { selector: '.card-assignee-current', required: ['min-width: 0', 'overflow-wrap: anywhere'] },
    { selector: '.card-assignee-status', required: ['min-width: 0', 'overflow-wrap: anywhere'] },
    {
      selector: '.card-assignee-host-error',
      required: ['min-width: 0', 'overflow-wrap: anywhere'],
    },
    { selector: '.card-assignee-error', required: ['min-width: 0', 'overflow-wrap: anywhere'] },
  ];

  for (const { selector, required } of expectations) {
    test(`${selector} has its declarations and no custom property or pixel value`, async () => {
      const css = await Bun.file('panel/style.css').text();
      const body = declarationsOf(css, selector);

      expect(body).not.toBe('');
      for (const declaration of required) {
        expect(body).toContain(declaration);
      }
      expect(body).not.toMatch(/(^|[;{\s])--[\w-]+\s*:/);
      expect(body).not.toContain('px');
    });
  }

  test('existing root padding stays untouched', async () => {
    const css = await Bun.file('panel/style.css').text();
    expect(declarationsOf(css, '#root')).toContain('padding: 12px');
  });
});

describe('assignee source guards', () => {
  test('surfaceRenderer keeps type-only projects import and forbidden APIs/column literals out', async () => {
    const source = await Bun.file('src/ui/surfaceRenderer.ts').text();

    expect(source).toMatch(
      /import type \{[^}]*\bProjectsState\b[^}]*\} from ['"]\.\.\/host\/projects\.ts['"]/,
    );
    expect(source).not.toMatch(/from ['"]\.\.\/host\/index\.ts['"]/);
    for (const forbidden of ['.get(', '.set(', '.delete(', 'saveBoard', 'scrollIntoView']) {
      expect(source).not.toContain(forbidden);
    }
    expect(source).not.toMatch(/blocked|done|archived/);
  });

  test('only src/host/sessions.ts references startSession/openSession/listSessions/onSessions and no src module references listProjects/listWorktrees', async () => {
    const files: string[] = [];
    for await (const path of new Bun.Glob('src/**/*.ts').scan()) {
      files.push(path);
    }
    expect(files.length).toBeGreaterThan(0);

    for (const file of files) {
      const source = await Bun.file(file).text();
      expect(source).not.toMatch(/\b(listProjects|listWorktrees)\b/);
      if (file.replace(/\\/g, '/') !== 'src/host/sessions.ts') {
        expect(source).not.toMatch(/\b(startSession|openSession|listSessions|onSessions)\b/);
      }
    }
  });
});
