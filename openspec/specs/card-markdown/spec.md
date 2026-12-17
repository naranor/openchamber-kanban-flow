# card-markdown Specification

## Purpose

A card description is parsed by a pure Markdown subset parser and drawn as inert DOM; http(s) links open through the host.

## Requirements

### Requirement: Markdown block parsing

The domain MUST export `parseMarkdown(source)` as a pure function that does not touch the DOM, and the types `InlineNode` and `MarkdownBlock`, from `src/domain/index.ts`. `InlineNode` MUST be `{ kind: 'text' | 'code' | 'strong' | 'em'; text: string }` or `{ kind: 'link'; text: string; url: string }`. `MarkdownBlock` MUST be `{ kind: 'heading'; level: 1 | 2 | 3 | 4 | 5 | 6; inline: InlineNode[] }`, `{ kind: 'paragraph'; inline: InlineNode[] }`, `{ kind: 'code'; text: string }`, or `{ kind: 'list'; ordered: boolean; items: InlineNode[][] }`. In the scenarios below a block or node is named by its kind and text, and the text of a heading, paragraph, or item stands for the inline nodes that the inline pass gives for it. `parseMarkdown` MUST split `source` on `\r\n`, `\r`, or `\n`. A blank line is a line that is empty or has only whitespace. A fence line is a line whose text after leading spaces or tabs starts with three backticks, and a longer run also counts. A fence line MUST open a fenced block: the text after the backticks on that line MUST be dropped; every following line up to the next fence line, or to the end of the source, MUST be a code line kept as written, including blank lines and leading whitespace; the code lines MUST be joined with `\n` into the `text` of one `code` block; the closing fence line MUST be consumed whatever follows its backticks. Outside a fence a blank line MUST end the running paragraph or list. A line matching `^#{1,6} ` MUST be a `heading` with that level and the rest of the line after the marker and one space, trimmed, as its inline text. A line matching `^[-*] ` MUST be an item of an unordered `list` and a line matching `^\d+\. ` MUST be an item of an ordered `list`, the item text being the rest after the marker and one space, trimmed. A list MUST continue only while consecutive lines are list lines of the same kind. Any other line MUST join the running `paragraph`, each line trimmed and joined with one space. A heading line, a list line, or a fence line MUST end a running paragraph. A line that starts with seven or more `#` MUST NOT be a heading. Heading and list markers MUST be matched on the raw line, so a marker after leading whitespace is paragraph text. A heading or list item whose rest is empty MUST give an empty inline array.

#### Scenario: Empty heading and item

- **WHEN** the lines are `# ` and `- `
- **THEN** the blocks are a `heading` of level 1 with an empty `inline` array and an unordered `list` with one item that is an empty array

#### Scenario: Marker without a space is text

- **WHEN** the lines are `#` and `-x`
- **THEN** the only block is a `paragraph` with the text `# -x`

#### Scenario: Indented marker is text

- **WHEN** the source is `  # h`
- **THEN** the only block is a `paragraph` with the text `# h`

#### Scenario: A list and a fence end a paragraph

- **WHEN** the lines are `a`, `- b`, `c`, a fence line, `d`, and a closing fence line
- **THEN** the blocks are a `paragraph` `a`, an unordered `list` `b`, a `paragraph` `c`, and a `code` block `d`

#### Scenario: A longer fence closes

- **WHEN** a fence line of three backticks opens, a line `x` follows, and a line of four backticks follows
- **THEN** the only block is a `code` block with the text `x`

#### Scenario: Headings

- **WHEN** the source is `# One` and `###### Six` on two lines
- **THEN** the blocks are a `heading` of level 1 with text `One` and a `heading` of level 6 with text `Six`

#### Scenario: Seven hashes are text

- **WHEN** the source is `####### Seven`
- **THEN** the only block is a `paragraph` with that text

#### Scenario: Paragraph lines are joined

- **WHEN** the source is `a`, `  b  `, a blank line, and `c`
- **THEN** the blocks are a `paragraph` `a b` and a `paragraph` `c`

#### Scenario: Fenced block keeps blank lines

- **WHEN** the source is a line of three backticks followed by `js`, then `x`, a blank line, `  y`, and a closing line of three backticks
- **THEN** the only block is a `code` block whose `text` is `x`, an empty line, and `  y` joined with `\n`, with no `js`

#### Scenario: Unclosed fence

- **WHEN** a fence opens and the source ends before a closing fence
- **THEN** the `code` block holds every remaining line

#### Scenario: Empty fence

- **WHEN** two fence lines follow each other
- **THEN** the only block is a `code` block whose `text` is the empty string

#### Scenario: Lists end correctly

- **WHEN** the lines are `- a`, `- b`, `1. c`, `text`
- **THEN** the blocks are an unordered `list` with items `a` and `b`, an ordered `list` with item `c`, and a `paragraph` `text`

#### Scenario: A heading ends a list

- **WHEN** the lines are `- a`, `# h`, `- b`
- **THEN** the blocks are an unordered `list` `a`, a `heading` `h`, and an unordered `list` `b`

#### Scenario: CRLF

- **WHEN** the source uses `\r\n` between `# a` and `b`
- **THEN** the blocks are a `heading` `a` and a `paragraph` `b`

### Requirement: Markdown inline parsing

The inline pass MUST work on the text of one block after lines are joined, scanning from the left. At each index it MUST apply the first matching rule and otherwise append one character to the running `text` node, and adjacent literal characters MUST merge into one `text` node. The rules, in order, are: (1) `code`: a backtick, the shortest non-empty run without a backtick, then a backtick; (2) `link`: `[t](u)` with `t` non-empty and without `]`, `u` without whitespace and without `)`, the `[` not preceded by `!`, and `u` starting, ignoring case, with `http://` or `https://`; (3) `strong`: `**`, the shortest non-empty `x`, then `**`; (4) `em`: `*`, the shortest non-empty `x` that has no `*`, then `*`; (5) `em` with `_`: the opening `_` is not preceded by a Unicode letter (`\p{L}`) or number (`\p{N}`), `x` is non-empty and may contain `_`, and the closing `_` is the first `_` after the first character of `x` that is not followed by a letter or number. For rules 3 to 5 the first closing marker that the rule allows MUST be the only candidate: when `x` then starts or ends with whitespace the rule MUST NOT match and MUST NOT be retried with a later marker, so `**a **b**` gives the literal text `**a ` followed by `strong` `b`. A rule that has no closing marker, or whose `[t](u)` has no closing `)`, MUST NOT match. `parseInline` of the empty string MUST give an empty array. The contents of `code`, `strong`, `em`, and the link text MUST be plain text. A marker with no match, an image `![a](u)`, an HTML tag, a block quote, a table, a rule, and a link whose scheme is not allowed MUST stay literal text.

#### Scenario: Inline code stops parsing

- **WHEN** the text is `` `**x**` ``
- **THEN** the nodes are one `code` node with text `**x**`

#### Scenario: Strong and em

- **WHEN** the text is `a **b** *c* _d_ e`
- **THEN** the nodes are `text` `a `, `strong` `b`, `text` ` `, `em` `c`, `text` ` `, `em` `d`, and `text` ` e`

#### Scenario: Underscore inside a word

- **WHEN** the text is `snake_case_name`
- **THEN** the only node is `text` `snake_case_name`

#### Scenario: Allowed links

- **WHEN** the text is `[a](https://x.y)` and `[b](HTTP://x.y)` in two runs
- **THEN** each becomes a `link` with that text and URL

#### Scenario: Disallowed links stay text

- **WHEN** the text is `[a](javascript:alert(1))`, `[a](http:foo)`, `[a](ftp://x)`, `[a](/rel)`, or `[a](mailto:me@x.y)`
- **THEN** the only node is `text` with the source unchanged

#### Scenario: Images stay text

- **WHEN** the text is `![a](https://x.y)`
- **THEN** the only node is `text` with the source unchanged

#### Scenario: Link text is plain

- **WHEN** the text is `[**a**](https://x.y)`
- **THEN** the node is a `link` whose text is `**a**`

#### Scenario: Unmatched markers

- **WHEN** the text is `**a`, `*`, or `` ` ``
- **THEN** each is a single `text` node with the source unchanged

#### Scenario: Triple star

- **WHEN** the text is `***x***`
- **THEN** the nodes are `strong` with text `*x` and `text` `*`

#### Scenario: Unclosed link stays text

- **WHEN** the text is `[a](https://x.y`
- **THEN** the only node is `text` with the source unchanged

#### Scenario: Spaced strong is not retried

- **WHEN** the text is `**a **b**`
- **THEN** the nodes are `text` `**a ` and `strong` `b`

#### Scenario: Spaced stars stay text

- **WHEN** the text is `2 * 3 * 4`
- **THEN** the only node is `text` with the source unchanged

#### Scenario: Underscore closes at the first valid marker

- **WHEN** the text is `_a_b_`
- **THEN** the only node is `em` with text `a_b`
- **WHEN** the text is `__a__`
- **THEN** the nodes are `em` with text `_a` and `text` `_`

#### Scenario: HTML stays text

- **WHEN** the text is `<b>x</b>`
- **THEN** the only node is `text` with the source unchanged

### Requirement: Markdown DOM output

`renderMarkdown(parent, source, onOpenUrl)` in `src/ui/markdownView.ts`, where `onOpenUrl` is a function from a URL string to `void`, MUST create one `div.card-markdown`, append it to `parent`, fill it from `parseMarkdown` with `createElement`, `textContent`, and `append`, and return it. An empty or whitespace-only source MUST give a `div.card-markdown` with no child. A `heading` MUST become `h1` to `h6` by level, a `paragraph` a `p`, a `code` block a `pre` that contains a `code`, a `list` a `ul` or `ol` with one `li` per item, inline `code` a `code`, `strong` a `strong`, `em` an `em`, and `text` a text node. A `link` MUST become an `a` whose `href` MUST be set with `setAttribute` to the URL. Because the click listener MUST call `preventDefault` and then `onOpenUrl`, that anchor MUST NOT set `target` to `_blank`. A click on it MUST call `preventDefault` and then `onOpenUrl` once with the URL attribute value, because a sandboxed guest cannot open a link itself. Only the click listener MUST open a link. The file MUST NOT contain `innerHTML`, `outerHTML`, or `insertAdjacentHTML`.

#### Scenario: Elements by block

- **WHEN** the source has a heading, a paragraph with strong, em, code, and a link, a fenced block, a bullet list, and a numbered list
- **THEN** the output has `h1`, `p`, `strong`, `em`, `code`, `a`, `pre > code`, `ul > li`, and `ol > li` elements with the matching text

#### Scenario: Link attributes

- **WHEN** the source is `[a](https://x.y)` and `[b](HTTP://x.y)`
- **THEN** the first `a` has `getAttribute('href')` equal to `https://x.y`, the second has `getAttribute('href')` equal to `HTTP://x.y`, and neither `a` has `target` `_blank`

#### Scenario: Link click opens through the callback

- **WHEN** an `a` produced from `[a](https://x.y)` is clicked
- **THEN** the click event is default-prevented and `onOpenUrl` was called once with `https://x.y`

#### Scenario: Empty source

- **WHEN** the source is `""` or `"  "`
- **THEN** the returned `div.card-markdown` is in `parent` and has no child

#### Scenario: Markup in text is inert

- **WHEN** the source is `<script>alert(1)</script>` or `<img src=x onerror=alert(1)>`
- **THEN** the output has no `script` and no `img` element and shows the source as text

#### Scenario: No HTML injection API

- **WHEN** `src/ui/markdownView.ts` is read
- **THEN** it contains none of `innerHTML`, `outerHTML`, and `insertAdjacentHTML`

### Requirement: Markdown links use theme tokens

Rendered markdown links inside card description and comments MUST use a host `--oc-*` color (for example `--oc-primary` or `--oc-info`) suitable for text on `--oc-elevated` / board backgrounds. They MUST NOT rely solely on the user-agent default blue when that fails contrast on the host theme.

#### Scenario: Description link uses token color

- **WHEN** a card description contains a markdown link and detail is open
- **THEN** the link’s computed color comes from a host `--oc-*` token rule in guest CSS
