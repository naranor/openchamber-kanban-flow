import { describe, expect, test } from 'bun:test';
import { declarationsOf } from './support/panel.ts';

describe('board filter styles', () => {
  const expectations: Array<{ selector: string; required: string[] }> = [
    {
      selector: '.board-filters',
      required: [
        'display: flex',
        'flex-direction: column',
        'gap: var(--board-gap)',
        'margin-top: var(--board-gap)',
        'margin-bottom: var(--board-gap)',
        'min-width: 0',
      ],
    },
    {
      selector: '.board-filters-controls',
      required: [
        'display: grid',
        'var(--board-filter-select-width)',
        'align-items: center',
        'column-gap: var(--board-gap)',
        'width: 100%',
        'min-width: 0',
      ],
    },
    {
      selector: '.board-filters-assignee',
      required: ['grid-column: 2', 'width: var(--board-filter-select-width)', 'min-width: 0'],
    },
    {
      selector: '.board-filters-tenant',
      required: ['grid-column: 3', 'width: var(--board-filter-select-width)', 'min-width: 0'],
    },
    {
      selector: '.board-filters-search',
      required: ['grid-column: 1', 'min-width: 0', 'width: 100%'],
    },
    {
      selector: '.board-settings-show-archived',
      required: ['display: flex', 'align-items: center', 'min-width: 0'],
    },
    {
      selector: '.board-filters-assignee-current',
      required: ['min-width: 0', 'overflow-wrap: anywhere'],
    },
    {
      selector: '.board-filters-status',
      required: ['min-width: 0', 'overflow-wrap: anywhere'],
    },
    {
      selector: '.board-filters-host-error',
      required: ['min-width: 0', 'overflow-wrap: anywhere', 'color: var(--oc-error-text)'],
    },
    {
      selector: '.board-filters-error',
      required: [
        'min-width: 0',
        'overflow-wrap: anywhere',
        'white-space: pre-line',
        'color: var(--oc-error-text)',
      ],
    },
    {
      selector: '.board-columns + .card-move',
      required: ['margin-top: var(--board-gap)'],
    },
    {
      selector: '#root:has(> .card-detail) > .board-filters',
      required: ['margin-inline-end: var(--board-detail-width)'],
    },
    {
      selector: '#root:has(> .card-detail) > .board-columns',
      required: ['margin-inline-end: var(--board-detail-width)'],
    },
    {
      selector: '#root:has(> .card-detail) > .card-move',
      required: ['margin-inline-end: var(--board-detail-width)'],
    },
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

describe('surfaceRenderer filter purity baseline', () => {
  test('surfaceRenderer keeps column literals and forbidden storage/scroll APIs out', async () => {
    const source = await Bun.file('src/ui/surfaceRenderer.ts').text();

    for (const forbidden of ['.get(', '.set(', '.delete(', 'saveBoard', 'scrollIntoView']) {
      expect(source).not.toContain(forbidden);
    }
    expect(source).not.toMatch(/blocked|done|archived/);
  });
});
