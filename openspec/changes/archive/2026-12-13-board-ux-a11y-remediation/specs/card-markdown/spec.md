## MODIFIED Requirements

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
