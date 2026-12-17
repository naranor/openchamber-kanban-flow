// Pure Markdown subset parser: no DOM, no SDK. See specs/card-markdown for the grammar.

export type InlineNode =
  | { readonly kind: 'text' | 'code' | 'strong' | 'em'; readonly text: string }
  | { readonly kind: 'link'; readonly text: string; readonly url: string };

export type MarkdownBlock =
  | {
      readonly kind: 'heading';
      readonly level: 1 | 2 | 3 | 4 | 5 | 6;
      readonly inline: readonly InlineNode[];
    }
  | { readonly kind: 'paragraph'; readonly inline: readonly InlineNode[] }
  | { readonly kind: 'code'; readonly text: string }
  | {
      readonly kind: 'list';
      readonly ordered: boolean;
      readonly items: readonly (readonly InlineNode[])[];
    };

const LINE_BREAK = /\r\n|\r|\n/;
const FENCE_LINE = /^[ \t]*```/;
const HEADING_LINE = /^(#{1,6}) (.*)$/;
const BULLET_LINE = /^[-*] (.*)$/;
const ORDERED_LINE = /^\d+\. (.*)$/;
const WORD_CHAR = /[\p{L}\p{N}]/u;
const HTTP_URL = /^https?:\/\//i;
const WHITESPACE = /\s/;
const HEADING_LEVELS = [1, 2, 3, 4, 5, 6] as const;

interface InlineMatch {
  readonly node: InlineNode;
  readonly next: number;
}

type InlineRule = (chars: readonly string[], index: number) => InlineMatch | undefined;

function isWordChar(char: string | undefined): boolean {
  return char !== undefined && WORD_CHAR.test(char);
}

function hasEdgeSpace(chars: readonly string[]): boolean {
  const first = chars[0];
  const last = chars[chars.length - 1];
  return (
    (first !== undefined && WHITESPACE.test(first)) || (last !== undefined && WHITESPACE.test(last))
  );
}

function findStarPair(chars: readonly string[], from: number): number {
  for (let k = from; k < chars.length - 1; k += 1) {
    if (chars[k] === '*' && chars[k + 1] === '*') {
      return k;
    }
  }
  return -1;
}

function findUnderscoreClose(chars: readonly string[], from: number): number {
  for (let k = from; k < chars.length; k += 1) {
    if (chars[k] === '_' && !isWordChar(chars[k + 1])) {
      return k;
    }
  }
  return -1;
}

const codeRule: InlineRule = (chars, index) => {
  if (chars[index] !== '`') {
    return undefined;
  }
  const close = chars.indexOf('`', index + 1);
  if (close <= index + 1) {
    return undefined;
  }
  return { node: { kind: 'code', text: chars.slice(index + 1, close).join('') }, next: close + 1 };
};

const linkRule: InlineRule = (chars, index) => {
  if (chars[index] !== '[' || chars[index - 1] === '!') {
    return undefined;
  }
  const close = chars.indexOf(']', index + 1);
  if (close <= index + 1 || chars[close + 1] !== '(') {
    return undefined;
  }
  const end = chars.indexOf(')', close + 2);
  if (end <= close + 2) {
    return undefined;
  }
  const url = chars.slice(close + 2, end).join('');
  if (WHITESPACE.test(url) || !HTTP_URL.test(url)) {
    return undefined;
  }
  return {
    node: { kind: 'link', text: chars.slice(index + 1, close).join(''), url },
    next: end + 1,
  };
};

const strongRule: InlineRule = (chars, index) => {
  if (chars[index] !== '*' || chars[index + 1] !== '*') {
    return undefined;
  }
  const close = findStarPair(chars, index + 3);
  if (close === -1) {
    return undefined;
  }
  const inner = chars.slice(index + 2, close);
  if (hasEdgeSpace(inner)) {
    return undefined;
  }
  return { node: { kind: 'strong', text: inner.join('') }, next: close + 2 };
};

const starEmRule: InlineRule = (chars, index) => {
  if (chars[index] !== '*') {
    return undefined;
  }
  const close = chars.indexOf('*', index + 1);
  if (close <= index + 1) {
    return undefined;
  }
  const inner = chars.slice(index + 1, close);
  if (hasEdgeSpace(inner)) {
    return undefined;
  }
  return { node: { kind: 'em', text: inner.join('') }, next: close + 1 };
};

const underscoreEmRule: InlineRule = (chars, index) => {
  if (chars[index] !== '_' || isWordChar(chars[index - 1])) {
    return undefined;
  }
  const close = findUnderscoreClose(chars, index + 2);
  if (close === -1) {
    return undefined;
  }
  const inner = chars.slice(index + 1, close);
  if (hasEdgeSpace(inner)) {
    return undefined;
  }
  return { node: { kind: 'em', text: inner.join('') }, next: close + 1 };
};

const INLINE_RULES: readonly InlineRule[] = [
  codeRule,
  linkRule,
  strongRule,
  starEmRule,
  underscoreEmRule,
];

function matchAt(chars: readonly string[], index: number): InlineMatch | undefined {
  for (const rule of INLINE_RULES) {
    const match = rule(chars, index);
    if (match !== undefined) {
      return match;
    }
  }
  return undefined;
}

function parseInline(text: string): InlineNode[] {
  const chars = Array.from(text);
  const nodes: InlineNode[] = [];
  let literal = '';
  let index = 0;
  while (index < chars.length) {
    const match = matchAt(chars, index);
    if (match === undefined) {
      literal += chars[index] ?? '';
      index += 1;
      continue;
    }
    if (literal !== '') {
      nodes.push({ kind: 'text', text: literal });
      literal = '';
    }
    nodes.push(match.node);
    index = match.next;
  }
  if (literal !== '') {
    nodes.push({ kind: 'text', text: literal });
  }
  return nodes;
}

interface OpenList {
  readonly ordered: boolean;
  readonly items: InlineNode[][];
}

interface ParseState {
  readonly blocks: MarkdownBlock[];
  paragraph: string[];
  list: OpenList | null;
  fence: string[] | null;
}

function flushParagraph(state: ParseState): void {
  if (state.paragraph.length > 0) {
    const joined = state.paragraph.map((line) => line.trim()).join(' ');
    state.blocks.push({ kind: 'paragraph', inline: parseInline(joined) });
    state.paragraph = [];
  }
}

function flushList(state: ParseState): void {
  if (state.list !== null) {
    state.blocks.push({ kind: 'list', ordered: state.list.ordered, items: state.list.items });
    state.list = null;
  }
}

function flushAll(state: ParseState): void {
  flushParagraph(state);
  flushList(state);
}

function listItemOf(line: string): { ordered: boolean; text: string } | undefined {
  const bullet = BULLET_LINE.exec(line);
  if (bullet !== null) {
    return { ordered: false, text: bullet[1] ?? '' };
  }
  const ordered = ORDERED_LINE.exec(line);
  if (ordered !== null) {
    return { ordered: true, text: ordered[1] ?? '' };
  }
  return undefined;
}

function pushHeading(state: ParseState, match: RegExpExecArray): boolean {
  const level = HEADING_LEVELS[(match[1] ?? '').length - 1];
  if (level === undefined) {
    return false;
  }
  flushAll(state);
  state.blocks.push({ kind: 'heading', level, inline: parseInline((match[2] ?? '').trim()) });
  return true;
}

function pushListItem(state: ParseState, item: { ordered: boolean; text: string }): void {
  flushParagraph(state);
  if (state.list !== null && state.list.ordered !== item.ordered) {
    flushList(state);
  }
  state.list ??= { ordered: item.ordered, items: [] };
  state.list.items.push(parseInline(item.text.trim()));
}

function pushFenceLine(state: ParseState, fence: string[], line: string): void {
  if (FENCE_LINE.test(line)) {
    state.blocks.push({ kind: 'code', text: fence.join('\n') });
    state.fence = null;
    return;
  }
  fence.push(line);
}

function pushLine(state: ParseState, line: string): void {
  if (state.fence !== null) {
    pushFenceLine(state, state.fence, line);
    return;
  }
  if (FENCE_LINE.test(line)) {
    flushAll(state);
    state.fence = [];
    return;
  }
  if (line.trim() === '') {
    flushAll(state);
    return;
  }
  const heading = HEADING_LINE.exec(line);
  if (heading !== null && pushHeading(state, heading)) {
    return;
  }
  const item = listItemOf(line);
  if (item !== undefined) {
    pushListItem(state, item);
    return;
  }
  flushList(state);
  state.paragraph.push(line);
}

export function parseMarkdown(source: string): MarkdownBlock[] {
  const state: ParseState = { blocks: [], paragraph: [], list: null, fence: null };
  for (const line of source.split(LINE_BREAK)) {
    pushLine(state, line);
  }
  if (state.fence !== null) {
    state.blocks.push({ kind: 'code', text: state.fence.join('\n') });
  }
  flushAll(state);
  return state.blocks;
}
