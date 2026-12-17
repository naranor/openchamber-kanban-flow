import { beforeAll, describe, expect, test } from 'bun:test';
import { renderMarkdown } from '../src/ui/markdownView.ts';
import { installDom, rootWithId } from './support/dom.ts';
import { clickEvent } from './support/panel.ts';

beforeAll(installDom);

const NO_OPEN = () => undefined;
const FENCE = '```';

function render(source: string, onOpenUrl: (url: string) => void = NO_OPEN): HTMLElement {
  return renderMarkdown(rootWithId(), source, onOpenUrl);
}

describe('renderMarkdown', () => {
  test('draws the blocks as elements with the matching text', () => {
    const source = [
      '# Head',
      '',
      'text **strong** *em* `code` [link](https://x.y)',
      '',
      FENCE,
      'let a = 1;',
      FENCE,
      '',
      '- one',
      '- two',
      '',
      '1. first',
    ].join('\n');

    const output = render(source);

    expect(output.className).toBe('card-markdown');
    expect(output.querySelector('h1')?.textContent).toBe('Head');
    expect(output.querySelector('p strong')?.textContent).toBe('strong');
    expect(output.querySelector('p em')?.textContent).toBe('em');
    expect(output.querySelector('p code')?.textContent).toBe('code');
    expect(output.querySelector('p a')?.textContent).toBe('link');
    expect(output.querySelector('pre > code')?.textContent).toBe('let a = 1;');
    expect([...output.querySelectorAll('ul > li')].map((node) => node.textContent)).toEqual([
      'one',
      'two',
    ]);
    expect(output.querySelector('ol > li')?.textContent).toBe('first');
  });

  test('sets the link attributes with setAttribute values', () => {
    const output = render('[a](https://x.y) and [b](HTTP://x.y)');
    const anchors = output.querySelectorAll('a');

    expect(anchors[0]?.getAttribute('href')).toBe('https://x.y');
    expect(anchors[0]?.hasAttribute('target')).toBe(false);
    expect(anchors[0]?.hasAttribute('rel')).toBe(false);
    expect(anchors[1]?.getAttribute('href')).toBe('HTTP://x.y');
  });

  test('a link click is default-prevented and opens through the callback', () => {
    const opened: string[] = [];
    const output = render('[a](https://x.y)', (url) => opened.push(url));
    const anchor = output.querySelector('a');
    if (anchor === null) {
      throw new Error('anchor missing');
    }

    const event = clickEvent(anchor);

    expect(event.defaultPrevented).toBe(true);
    expect(opened).toEqual(['https://x.y']);
  });

  test('an empty source gives an empty container in the parent', () => {
    for (const source of ['', '  ']) {
      const parent = rootWithId();
      const output = renderMarkdown(parent, source, NO_OPEN);

      expect(output.parentElement).toBe(parent);
      expect(output.childNodes).toHaveLength(0);
    }
  });

  test('markup in the text stays inert', () => {
    for (const source of ['<script>alert(1)</script>', '<img src=x onerror=alert(1)>']) {
      const output = render(source);

      expect(output.querySelector('script')).toBeNull();
      expect(output.querySelector('img')).toBeNull();
      expect(output.textContent).toBe(source);
    }
  });

  test('the view file has no HTML injection API', async () => {
    const source = await Bun.file('src/ui/markdownView.ts').text();
    for (const api of ['innerHTML', 'outerHTML', 'insertAdjacentHTML']) {
      expect(source.includes(api)).toBe(false);
    }
  });
});
