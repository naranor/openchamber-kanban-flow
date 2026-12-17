import { type InlineNode, type MarkdownBlock, parseMarkdown } from '../domain/index.ts';

type OpenUrl = (url: string) => void;

function inlineElement(tag: string, text: string): HTMLElement {
  const element = document.createElement(tag);
  element.textContent = text;
  return element;
}

function linkElement(node: { text: string; url: string }, onOpenUrl: OpenUrl): HTMLElement {
  const anchor = inlineElement('a', node.text);
  anchor.setAttribute('href', node.url);
  // A sandboxed guest cannot open a link itself, so the click goes to the host.
  anchor.addEventListener('click', (event) => {
    event.preventDefault();
    onOpenUrl(node.url);
  });
  return anchor;
}

function inlineNode(node: InlineNode, onOpenUrl: OpenUrl): Node {
  switch (node.kind) {
    case 'text':
      return document.createTextNode(node.text);
    case 'code':
      return inlineElement('code', node.text);
    case 'strong':
      return inlineElement('strong', node.text);
    case 'em':
      return inlineElement('em', node.text);
    case 'link':
      return linkElement(node, onOpenUrl);
  }
}

function appendInline(parent: HTMLElement, nodes: readonly InlineNode[], onOpenUrl: OpenUrl): void {
  for (const node of nodes) {
    parent.append(inlineNode(node, onOpenUrl));
  }
}

function blockElement(block: MarkdownBlock, onOpenUrl: OpenUrl): HTMLElement {
  switch (block.kind) {
    case 'heading': {
      const heading = document.createElement(`h${String(block.level)}`);
      appendInline(heading, block.inline, onOpenUrl);
      return heading;
    }
    case 'paragraph': {
      const paragraph = document.createElement('p');
      appendInline(paragraph, block.inline, onOpenUrl);
      return paragraph;
    }
    case 'code': {
      const pre = document.createElement('pre');
      pre.append(inlineElement('code', block.text));
      return pre;
    }
    case 'list': {
      const list = document.createElement(block.ordered ? 'ol' : 'ul');
      for (const item of block.items) {
        const entry = document.createElement('li');
        appendInline(entry, item, onOpenUrl);
        list.append(entry);
      }
      return list;
    }
  }
}

// Builds DOM nodes from the parsed blocks; text never goes through HTML parsing.
export function renderMarkdown(
  parent: HTMLElement,
  source: string,
  onOpenUrl: OpenUrl,
): HTMLElement {
  const root = document.createElement('div');
  root.className = 'card-markdown';
  parent.append(root);
  for (const block of parseMarkdown(source)) {
    root.append(blockElement(block, onOpenUrl));
  }
  return root;
}
