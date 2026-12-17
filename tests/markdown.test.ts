import { describe, expect, test } from 'bun:test';
import { type InlineNode, type MarkdownBlock, parseMarkdown } from '../src/domain/index.ts';

function text(value: string): InlineNode {
  return { kind: 'text', text: value };
}

function lines(...items: string[]): string {
  return items.join('\n');
}

const FENCE = '```';

describe('parseMarkdown blocks', () => {
  test('headings', () => {
    expect(parseMarkdown(lines('# One', '###### Six'))).toEqual([
      { kind: 'heading', level: 1, inline: [text('One')] },
      { kind: 'heading', level: 6, inline: [text('Six')] },
    ]);
  });

  test('seven hashes are text', () => {
    expect(parseMarkdown('####### Seven')).toEqual([
      { kind: 'paragraph', inline: [text('####### Seven')] },
    ]);
  });

  test('empty heading and item', () => {
    expect(parseMarkdown(lines('# ', '- '))).toEqual([
      { kind: 'heading', level: 1, inline: [] },
      { kind: 'list', ordered: false, items: [[]] },
    ]);
  });

  test('marker without a space is text', () => {
    expect(parseMarkdown(lines('#', '-x'))).toEqual([
      { kind: 'paragraph', inline: [text('# -x')] },
    ]);
  });

  test('indented marker is text', () => {
    expect(parseMarkdown('  # h')).toEqual([{ kind: 'paragraph', inline: [text('# h')] }]);
  });

  test('paragraph lines are joined', () => {
    expect(parseMarkdown(lines('a', '  b  ', '', 'c'))).toEqual([
      { kind: 'paragraph', inline: [text('a b')] },
      { kind: 'paragraph', inline: [text('c')] },
    ]);
  });

  test('fenced block keeps blank lines and drops the info string', () => {
    const source = lines(`${FENCE}js`, 'x', '', '  y', FENCE);
    expect(parseMarkdown(source)).toEqual([{ kind: 'code', text: 'x\n\n  y' }]);
  });

  test('unclosed fence runs to the end', () => {
    expect(parseMarkdown(lines(FENCE, 'a', 'b'))).toEqual([{ kind: 'code', text: 'a\nb' }]);
  });

  test('empty fence', () => {
    expect(parseMarkdown(lines(FENCE, FENCE))).toEqual([{ kind: 'code', text: '' }]);
  });

  test('a longer fence closes', () => {
    expect(parseMarkdown(lines(FENCE, 'x', '````'))).toEqual([{ kind: 'code', text: 'x' }]);
  });

  test('lists end correctly', () => {
    expect(parseMarkdown(lines('- a', '* b', '1. c', 'text'))).toEqual([
      { kind: 'list', ordered: false, items: [[text('a')], [text('b')]] },
      { kind: 'list', ordered: true, items: [[text('c')]] },
      { kind: 'paragraph', inline: [text('text')] },
    ]);
  });

  test('a heading ends a list', () => {
    expect(parseMarkdown(lines('- a', '# h', '- b'))).toEqual([
      { kind: 'list', ordered: false, items: [[text('a')]] },
      { kind: 'heading', level: 1, inline: [text('h')] },
      { kind: 'list', ordered: false, items: [[text('b')]] },
    ]);
  });

  test('a list and a fence end a paragraph', () => {
    expect(parseMarkdown(lines('a', '- b', 'c', FENCE, 'd', FENCE))).toEqual([
      { kind: 'paragraph', inline: [text('a')] },
      { kind: 'list', ordered: false, items: [[text('b')]] },
      { kind: 'paragraph', inline: [text('c')] },
      { kind: 'code', text: 'd' },
    ]);
  });

  test('CRLF and lone CR split lines', () => {
    const expected: MarkdownBlock[] = [
      { kind: 'heading', level: 1, inline: [text('a')] },
      { kind: 'paragraph', inline: [text('b')] },
    ];
    expect(parseMarkdown('# a\r\nb')).toEqual(expected);
    expect(parseMarkdown('# a\rb')).toEqual(expected);
  });

  test('empty source gives no block', () => {
    expect(parseMarkdown('')).toEqual([]);
  });

  test('the parser file has no DOM and no SDK', async () => {
    const source = await Bun.file('src/domain/markdown.ts').text();
    for (const word of ['document', 'window', '@openchamber']) {
      expect(source.includes(word)).toBe(false);
    }
  });
});

function inline(source: string): readonly InlineNode[] {
  const block = parseMarkdown(source)[0];
  if (block === undefined || block.kind !== 'paragraph') {
    throw new Error('expected a paragraph');
  }
  return block.inline;
}

describe('parseMarkdown inline', () => {
  test('inline code stops parsing', () => {
    expect(inline('`**x**`')).toEqual([{ kind: 'code', text: '**x**' }]);
  });

  test('strong and em', () => {
    expect(inline('a **b** *c* _d_ e')).toEqual([
      text('a '),
      { kind: 'strong', text: 'b' },
      text(' '),
      { kind: 'em', text: 'c' },
      text(' '),
      { kind: 'em', text: 'd' },
      text(' e'),
    ]);
  });

  test('underscore inside a word', () => {
    expect(inline('snake_case_name')).toEqual([text('snake_case_name')]);
  });

  test('underscore closes at the first valid marker', () => {
    expect(inline('_a_b_')).toEqual([{ kind: 'em', text: 'a_b' }]);
    expect(inline('__a__')).toEqual([{ kind: 'em', text: '_a' }, text('_')]);
  });

  test('allowed links', () => {
    expect(inline('[a](https://x.y)')).toEqual([{ kind: 'link', text: 'a', url: 'https://x.y' }]);
    expect(inline('[b](HTTP://x.y)')).toEqual([{ kind: 'link', text: 'b', url: 'HTTP://x.y' }]);
  });

  test('disallowed links stay text', () => {
    for (const source of [
      '[a](javascript:alert(1))',
      '[a](http:foo)',
      '[a](ftp://x)',
      '[a](/rel)',
      '[a](mailto:me@x.y)',
    ]) {
      expect(inline(source)).toEqual([text(source)]);
    }
  });

  test('unclosed link stays text', () => {
    expect(inline('[a](https://x.y')).toEqual([text('[a](https://x.y')]);
  });

  test('spaced strong is not retried', () => {
    expect(inline('**a **b**')).toEqual([text('**a '), { kind: 'strong', text: 'b' }]);
  });

  test('images stay text', () => {
    expect(inline('![a](https://x.y)')).toEqual([text('![a](https://x.y)')]);
  });

  test('link text is plain', () => {
    expect(inline('[**a**](https://x.y)')).toEqual([
      { kind: 'link', text: '**a**', url: 'https://x.y' },
    ]);
  });

  test('unmatched markers', () => {
    for (const source of ['**a', '*', '`']) {
      expect(inline(source)).toEqual([text(source)]);
    }
  });

  test('triple star', () => {
    expect(inline('***x***')).toEqual([{ kind: 'strong', text: '*x' }, text('*')]);
  });

  test('spaced stars stay text', () => {
    expect(inline('2 * 3 * 4')).toEqual([text('2 * 3 * 4')]);
  });

  test('HTML stays text', () => {
    expect(inline('<b>x</b>')).toEqual([text('<b>x</b>')]);
  });
});
