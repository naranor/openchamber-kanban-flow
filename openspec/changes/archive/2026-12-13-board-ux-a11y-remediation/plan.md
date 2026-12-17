# Board UX A11y Remediation Implementation Plan

> **For agentic workers:** Use superpowers:subagent-driven-development to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the guest board keep open chrome and drafts across `paint()`, meet WCAG A for dialogs and fields, and replace the named `window.confirm` / `window.alert` paths with chrome dialogs, without changing domain or host contracts.

**Architecture:** Park open chrome nodes (`data-chrome-overlay`) so `removeBoardBody` does not destroy them, and keep drafts on `SurfaceRenderer` (gates already do; lifecycle, swarm, and bulk panels join them). One `showModal()` per open cycle; later paints reattach the same dialog and patch errors in place. A single guest helper, `openChromeConfirm`, owns destructive and archive confirms. Panel vs page chrome is an explicit constructor argument, not a fallback. Filter mount order becomes header → filters → switcher → columns by appending filters instead of prepending them.

**Tech Stack:** TypeScript strict, Bun, `@openchamber/sdk/ui`, `panel/style.css`, `bun:test`

## Global Constraints

- Guest UI only. Do not change `src/domain/`, `src/service/`, `src/plugin/`, persistence, or host command contracts.
- Do not invent numeric defaults, timeouts, retry caps, priority whitelists, or replacement colors. Empty dispatcher fields stay null / omitted. Empty skills stay an empty field.
- Colors come from existing `--oc-*` tokens only. `panel/style.css` must not contain `#3b82f6`.
- Living refuse strings stay exact: `Start and dispatcher own running`, `Use card detail to request or move to review`, `Cannot complete multiple cards with the same summary`, `Block reason is required`, `Summary required for <title>`, `Hidden by filters`.
- Keep existing selectors: `card-complete-prompt`, `card-block-prompt`, `card-review-prompt`, `card-complete-prompt-error`, `card-block-prompt-error`, `card-review-prompt-error`, `card-comment-error`, `card-comment-name-error`, `board-filters-error`, `dialog.board-chrome-dialog`.
- `clear()` and `renderError()` still drop overlays. Switching `selectedBoardSlug` abandons open swarm and create/rename without writing.
- Detail focus and swarm step focus must not call `scrollIntoView`. The review prompt path must not call `focus()` or `scrollIntoView`.
- `window.confirm` in `paintHotspotFileActions` (`Create card for file`) is out of scope. Do not route it through the confirm helper.
- Brainstorm “Auto-decompose one-line consequence” has no delta requirement. Do not add that copy.
- English code comments. Do not weaken Biome or TypeScript. Do not commit dotfiles.
- Commits are optional and only if the operator asks. No step below requires a commit.

## File structure

- Create `src/ui/chromeConfirm.ts` — confirm dialog helper (title, body, names, Cancel, primary). No product defaults inside the helper.
- Modify `src/ui/surfaceRenderer.ts` — overlay park, gate dialog naming, busy Cancel generation, detail focus, repeat-click close, checkbox shell, lifecycle confirm/errors, attachment confirm, panel chrome, empty column node.
- Modify `src/ui/bulkCardRunner.ts` — bar hierarchy, omitted columns, inline alerts, chrome confirms, panel drafts on the glue object.
- Modify `src/ui/bulkCardActions.ts` — only if a shared class constant is needed. Do not change refuse strings.
- Modify `src/ui/boardFilters.ts` — append filters (caller order), `role="alert"` on filter errors, settings Cancel discards drafts, do not remount dispatcher on search sync.
- Modify `src/ui/boardDispatcherSettings.ts` — empty=unset `helper`, human labels in parse errors, in-place `update`.
- Modify `src/ui/swarmTemplateForm.ts` — renderer-owned draft/step, focus first control after Next/Back, named dialog, alert on error.
- Modify `src/ui/markdownView.ts` — drop `target="_blank"` (and the matching `rel` that exists only to justify that target).
- Modify `src/panel.ts` and `src/page.ts` — pass `'panel'` / `'page'` into `SurfaceRenderer`.
- Modify `panel/style.css` — detail inset, empty-column element, switcher 11px, accent token, destructive + coarse primary targets.
- Extend guest tests listed in each task. Add `tests/chromeConfirm.test.ts`, `tests/boardLifecycleGuest.test.ts`, and `tests/boardUxA11yStyles.test.ts`.

---

### Task 1: Overlay integrity and shared chrome helpers

Maps `tasks.md` §1 (1.1–1.4).

**Files:**
- Create: `src/ui/chromeConfirm.ts`
- Create: `tests/chromeConfirm.test.ts`
- Modify: `src/ui/surfaceRenderer.ts` (`removeBoardBody`, `paint`, `mountGateDialog`, `paintGatePrompts`, `cancelComplete`, `cancelBlock`, `cancelReview`, `submitComplete`, `submitBlock`, `submitReview`, `openLifecycleForm`, `mountSwarmTemplateControl` call)
- Modify: `src/ui/swarmTemplateForm.ts`
- Modify: `src/ui/boardFilters.ts` (`mountBoardFilters` dialog heading only; mount order is Task 3)
- Modify: `panel/style.css` (destructive token rule only)
- Test: `tests/chromeConfirm.test.ts`, `tests/movePrompt.test.ts`, `tests/swarmTemplateGuest.test.ts`

**Interfaces:**
- Consumes: existing `CompleteState` / `BlockState` / `ReviewState` on `SurfaceRenderer` (`completeId`, `blockId`, `reviewId`, drafts, `busy`, `error`).
- Produces:
  - `openChromeConfirm(root: HTMLElement, request: ChromeConfirmRequest): Promise<boolean>`
  - `ChromeConfirmRequest = { title: string; body: string; names: readonly string[]; confirmLabel: string; destructive: boolean }`
  - Overlay marker attribute `data-chrome-overlay` on live dialogs/panels.
  - Renderer fields `lifecycleForm`, `swarmUi`, `overlayPark` used by Tasks 2–3.

- [ ] **Step 1.1: Write the failing confirm-helper test**

Create `tests/chromeConfirm.test.ts`:

```ts
import { beforeAll, describe, expect, test } from 'bun:test';
import { openChromeConfirm } from '../src/ui/chromeConfirm.ts';
import { installDom, rootWithId } from './support/dom.ts';

beforeAll(installDom);

describe('openChromeConfirm', () => {
  test('names the dialog, lists names, and resolves false on Cancel', async () => {
    const root = rootWithId();
    const pending = openChromeConfirm(root, {
      title: 'Delete cards',
      body: 'Deletion cannot be undone.',
      names: ['Alpha', 'Beta'],
      confirmLabel: 'Delete',
      destructive: true,
    });
    const dialog = root.querySelector('dialog.board-chrome-dialog');
    const heading = dialog?.querySelector('h2');
    expect(dialog?.getAttribute('aria-labelledby')).toBe(heading?.id ?? 'missing');
    expect(heading?.textContent).toBe('Delete cards');
    expect(dialog?.textContent).toContain('Deletion cannot be undone.');
    expect(
      [...(dialog?.querySelectorAll('.board-confirm-names li') ?? [])].map((node) => node.textContent),
    ).toEqual(['Alpha', 'Beta']);
    const confirm = [...(dialog?.querySelectorAll('button') ?? [])].find(
      (button) => button.textContent === 'Delete',
    );
    expect(confirm?.dataset.variant).toBe('destructive');
    [...(dialog?.querySelectorAll('button') ?? [])]
      .find((button) => button.textContent === 'Cancel')
      ?.click();
    expect(await pending).toBe(false);
    expect(root.querySelector('dialog.board-chrome-dialog')).toBeNull();
  });

  test('resolves true only from the primary button', async () => {
    const root = rootWithId();
    const pending = openChromeConfirm(root, {
      title: 'Archive board',
      body: 'This board can be restored later.',
      names: [],
      confirmLabel: 'Archive',
      destructive: false,
    });
    const dialog = root.querySelector('dialog');
    expect(dialog?.querySelector('.board-confirm-names')).toBeNull();
    [...(dialog?.querySelectorAll('button') ?? [])]
      .find((button) => button.textContent === 'Archive')
      ?.click();
    expect(await pending).toBe(true);
  });
});
```

- [ ] **Step 1.2: Run the test to verify it fails**

Run: `bun test tests/chromeConfirm.test.ts`

Expected: FAIL, cannot resolve `../src/ui/chromeConfirm.ts`.

- [ ] **Step 1.3: Implement the confirm helper**

Create `src/ui/chromeConfirm.ts`. Secondary label is the spec word `Cancel`. No default title, body, or confirm label.

```ts
export type ChromeConfirmRequest = {
  readonly title: string;
  readonly body: string;
  readonly names: readonly string[];
  readonly confirmLabel: string;
  readonly destructive: boolean;
};

let confirmSeq = 0;

export function openChromeConfirm(
  root: HTMLElement,
  request: ChromeConfirmRequest,
): Promise<boolean> {
  confirmSeq += 1;
  const titleId = `board-confirm-title-${String(confirmSeq)}`;
  const dialog = document.createElement('dialog');
  dialog.className = 'board-chrome-dialog board-confirm-dialog';
  dialog.setAttribute('data-chrome-overlay', '');
  dialog.setAttribute('aria-labelledby', titleId);
  const heading = document.createElement('h2');
  heading.id = titleId;
  heading.className = 'board-chrome-dialog-title';
  heading.textContent = request.title;
  const body = document.createElement('p');
  body.className = 'board-confirm-body';
  body.textContent = request.body;
  dialog.append(heading, body);
  if (request.names.length > 0) {
    const list = document.createElement('ul');
    list.className = 'board-confirm-names';
    for (const name of request.names) {
      const item = document.createElement('li');
      item.textContent = name;
      list.append(item);
    }
    dialog.append(list);
  }
  const actions = document.createElement('div');
  actions.className = 'board-chrome-dialog-actions';
  const confirm = document.createElement('button');
  confirm.type = 'button';
  confirm.className = 'oc-sdk oc-sdk-btn';
  confirm.dataset.variant = request.destructive ? 'destructive' : 'default';
  confirm.textContent = request.confirmLabel;
  const cancel = document.createElement('button');
  cancel.type = 'button';
  cancel.className = 'oc-sdk oc-sdk-btn';
  cancel.dataset.variant = 'ghost';
  cancel.textContent = 'Cancel';
  actions.append(confirm, cancel);
  dialog.append(actions);
  root.append(dialog);
  return new Promise((resolve) => {
    const finish = (accepted: boolean): void => {
      dialog.close();
      dialog.remove();
      resolve(accepted);
    };
    confirm.addEventListener('click', () => finish(true));
    cancel.addEventListener('click', () => finish(false));
    dialog.addEventListener('cancel', (event) => {
      event.preventDefault();
      finish(false);
    });
    dialog.showModal();
  });
}
```

In `panel/style.css`, next to the existing `data-variant='default'` chrome rule, add a destructive rule that uses only tokens already in this file (`--oc-error`, `--oc-error-text`):

```css
.board-chrome-dialog .oc-sdk-btn[data-variant='destructive'],
.board-bulk-bar .oc-sdk-btn[data-variant='destructive'] {
  background: var(--oc-error);
  color: var(--oc-error-text);
  border-color: var(--oc-error);
}
```

- [ ] **Step 1.4: Run the confirm test to verify it passes**

Run: `bun test tests/chromeConfirm.test.ts`

Expected: PASS.

- [ ] **Step 1.5: Write failing tests for overlay survival and dialog names**

`setup` in `tests/movePrompt.test.ts` takes only cards. Open the complete prompt with `dropCard(h.root, 'a', 'done')`. Hold the apply with the existing `completeGates` / `gateAt` helpers. Dispatch `inputEvent()` from `tests/support/dom.ts`.

```ts
test('complete draft and dialog node survive an unrelated paint', async () => {
  const h = setup(seedCard('a', 'todo', 'Alpha'));
  dropCard(h.root, 'a', 'done');
  const dialog = h.root.querySelector('dialog.card-gate-dialog');
  const summary = dialog?.querySelector<HTMLTextAreaElement>('textarea.card-complete-prompt-summary');
  if (summary === undefined || summary === null || dialog === null) {
    throw new Error('complete dialog missing');
  }
  summary.value = 'shipped';
  summary.dispatchEvent(inputEvent());
  h.renderer.renderBoard(boardOf(seedCard('a', 'todo', 'Alpha')), h.handlers);
  await settle();
  const again = h.root.querySelector('dialog.card-gate-dialog');
  expect(again).toBe(dialog);
  expect(
    again?.querySelector<HTMLTextAreaElement>('textarea.card-complete-prompt-summary')?.value,
  ).toBe('shipped');
});

test('gate dialog exposes h2 labelled by the card title and Cancel stays enabled while busy', async () => {
  const h = setup(seedCard('a', 'todo', 'Alpha'));
  dropCard(h.root, 'a', 'done');
  const dialog = h.root.querySelector('dialog.board-chrome-dialog.card-gate-dialog');
  const heading = dialog?.querySelector('h2');
  expect(dialog?.getAttribute('aria-labelledby')).toBe(heading?.id ?? 'missing');
  expect(heading?.textContent).toContain('Alpha');
  const summary = dialog?.querySelector<HTMLTextAreaElement>('textarea.card-complete-prompt-summary');
  if (summary === undefined || summary === null) {
    throw new Error('summary missing');
  }
  summary.value = 'shipped';
  summary.dispatchEvent(inputEvent());
  completePromptButton(h.root, 'Confirm').click();
  const cancel = completePromptButton(h.root, 'Cancel');
  expect(cancel.disabled).toBe(false);
  cancel.click();
  expect(h.root.querySelector('dialog.card-gate-dialog')).toBeNull();
  gateAt(h.completeGates, 0).resolve(boardOf(seedCard('a', 'done', 'Alpha')));
  await settle();
  expect(h.root.querySelector('dialog.card-gate-dialog')).toBeNull();
});
```

`completePromptButton` already exists in that file. Do not change domain fixtures.

In `tests/swarmTemplateGuest.test.ts`, add a SurfaceRenderer case (the file today calls `mountSwarmTemplateControl` directly). `paintBoardHeader` returns immediately when `boards.length === 0`, so call `setBoards` first:

```ts
test('swarm draft survives an unrelated paint and the dialog is named', async () => {
  const root = rootWithId();
  const renderer = new SurfaceRenderer(root);
  renderer.setBoards(
    [{ slug: 'ops', name: 'Ops', description: '', archived: false }],
    'ops',
    {},
  );
  renderer.renderBoard(boardOf(), UNUSED_HANDLERS);
  root.querySelector<HTMLButtonElement>('.swarm-template-toggle')?.click();
  await settle();
  const dialog = root.querySelector('dialog.swarm-template-dialog');
  const heading = dialog?.querySelector('h2');
  expect(dialog?.getAttribute('aria-labelledby')).toBe(heading?.id ?? 'missing');
  const title = dialog?.querySelector<HTMLInputElement>('[aria-label="Root title"]');
  if (title === undefined || title === null || dialog === null) {
    throw new Error('swarm title missing');
  }
  title.value = 'Keep me';
  title.dispatchEvent(inputEvent());
  renderer.renderBoard(boardOf(), UNUSED_HANDLERS);
  await settle();
  const again = root.querySelector('dialog.swarm-template-dialog');
  expect(again).toBe(dialog);
  expect(again?.querySelector<HTMLInputElement>('[aria-label="Root title"]')?.value).toBe('Keep me');
});
```

Import `SurfaceRenderer`, `boardOf`, and `UNUSED_HANDLERS` in that file. The existing direct `mountSwarmTemplateControl(root, onSubmit)` call must pass the new required state argument from Step 1.7 in the same task, or this file will not compile.

- [ ] **Step 1.6: Run the new tests to verify they fail**

Run: `bun test tests/movePrompt.test.ts tests/swarmTemplateGuest.test.ts`

Expected: FAIL. Today `removeBoardBody` deletes `dialog.card-gate-dialog`, Cancel is `disabled` while `busy`, and the gate title is a `div` whose text is `Complete card` with no card title. Swarm state lives only inside `mountSwarmTemplateControl`.

- [ ] **Step 1.7: Park overlays and keep drafts on the renderer**

In `SurfaceRenderer`, add:

```ts
private overlayPark: HTMLElement | null = null;
private lifecycleForm: {
  mode: 'create' | 'rename';
  slug: string;
  name: string;
  description: string;
  error?: string;
} | null = null;
private swarmUi: {
  draft: SwarmTemplateDraft;
  step: number;
  error: string;
  busy: boolean;
} | null = null;
```

Import `SwarmTemplateDraft` / `emptySwarmDraft` from `./swarmTemplateForm.ts`.

`parkActiveOverlays()` moves every `[data-chrome-overlay]` under `this.root` into a hidden `div.board-overlay-park` that is not in the remove list. Call it at the start of `removeBoardBody`. Remove `dialog.card-gate-dialog` from the `removeBoardBody` selector. Do not remove `.board-overlay-park`.

`clear()` and `renderError()` (via `clear()`) remove parked nodes and set `lifecycleForm` and `swarmUi` to null.

`setBoards`: when `selectedBoardSlug` changes, set `lifecycleForm` and `swarmUi` to null and remove parked `dialog.board-lifecycle-dialog` and `section.swarm-template` without calling create/rename/apply.

`paintGatePrompts`: if a parked or live `dialog.card-gate-dialog` exists and `complete` / `block` / `review` is non-null, reappend that same node and do not call `showModal()` again. Sync textarea values from renderer state. If the subject card is gone, the existing `paint()` nulling of those states must `close()` and `remove()` the dialog. First open still calls `showModal()` once.

`mountGateDialog`: set `data-chrome-overlay`, build an `h2.board-chrome-dialog-title` with a unique id, set `dialog.aria-labelledby` to that id. Heading text includes the card title from `state.tasks` (`Complete card: ${title}`, `Block card: ${title}`, `Request review: ${title}` or `Request changes: ${title}`). Keep the existing prompt class names on the inner nodes (`card-complete-prompt-title` may move onto the `h2`).

`cancel` listener on the gate dialog calls the dismiss callback even when `busy` (still `preventDefault` so the dialog does not close twice). `cancelComplete` / `cancelBlock` / `cancelReview` clear the state even when `busy` so the captured id no longer matches. Success handlers of `submitComplete`, `submitBlock`, and `submitReview` return before `renderBoard` when the id does not match. Cancel `mountButton` omits `disabled: *.busy`. Confirm stays `disabled` while `busy`.

`handleEscape`: the branches that bail out when `complete.busy` or `block.busy` must call the same cancel used by the button, including while busy. Do not add `focus()` on the review path.

Change `mountSwarmTemplateControl` to `(parent, onSubmit, ui)` where `ui` is `{ draft: SwarmTemplateDraft; step: number; error: string; busy: boolean }`. The function writes those fields; it does not keep a private draft. Update the existing call in `tests/swarmTemplateGuest.test.ts` to pass `{ draft: emptySwarmDraft(), step: 0, error: '', busy: false }`. Tag `dialog.swarm-template-dialog` with `data-chrome-overlay` and `aria-labelledby` → its existing `h2`. `paintBoardHeader` reappends a parked `section.swarm-template` instead of constructing a second one. Opening the toggle sets `swarmUi` from `emptySwarmDraft()` only when it was null.

`openLifecycleForm` stores `lifecycleForm` and tags `dialog.board-lifecycle-dialog` with `data-chrome-overlay` plus `aria-labelledby` → its `h2`. Input events write slug, name, and description into `lifecycleForm`. `paintBoardHeader` reappends a parked lifecycle dialog and refills inputs from `lifecycleForm`.

Settings dialog in `mountBoardFilters`: set `aria-labelledby` on `dialog.board-settings-dialog` to the existing `h2` id. Give that `h2` an id `board-settings-title`. Tag it `data-chrome-overlay`. Filters section is already kept across paint; do not dispose it in `removeBoardBody`.

Restore dialog (`board-restore`): same `h2` + `aria-labelledby` treatment when it is built.

- [ ] **Step 1.8: Run overlay and name tests**

Run: `bun test tests/movePrompt.test.ts tests/swarmTemplateGuest.test.ts tests/chromeConfirm.test.ts`

Expected: PASS for the new cases. Fix any existing assertion that the complete title is exactly `Complete card` by expecting `Complete card: <stored title>` in that same run (`tests/movePrompt.test.ts`, `tests/commentPanel.test.ts`, `tests/cardDependenciesPanel.test.ts`).

- [ ] **Step 1.9: Write failing tests for alert association**

In `tests/movePrompt.test.ts`, submit a complete prompt with a blank summary (or reject `onCompleteCard`) and expect `.card-complete-prompt-error` to have `role="alert"`, the summary textarea `aria-invalid="true"`, and `aria-describedby` equal to that error node’s id.

In `tests/swarmTemplateGuest.test.ts`, reject `onApplySwarmTemplate` and expect `.swarm-template-error` to have `role="alert"`.

Dispatcher field association is finished in Task 3 when the human label lands. This step only covers gate and swarm alerts.

- [ ] **Step 1.10: Run the alert tests to verify they fail**

Run: `bun test tests/movePrompt.test.ts tests/swarmTemplateGuest.test.ts`

Expected: FAIL because error nodes have no `role` and fields have no `aria-invalid`.

- [ ] **Step 1.11: Associate gate and swarm errors**

When `complete.error` / `block.error` / `review.error` is set, the existing error element gets `role="alert"` and an id. The invalid control gets `aria-invalid="true"` and `aria-describedby` pointing at that id. Patch the open dialog in place: do not `replaceChildren` on a dialog that is already open; update the error node and the field attributes. Swarm `errorEl` gets `role="alert"` whenever its text is non-empty. Do not call `window.alert`.

- [ ] **Step 1.12: Checkpoint**

Run: `bun test tests/chromeConfirm.test.ts tests/movePrompt.test.ts tests/swarmTemplateGuest.test.ts`

Expected: PASS.

Optional commit only if the operator asks. Do not commit dotfiles.

---

### Task 2: Gates, review, bulk, and destructive flows

Maps `tasks.md` §2 (2.1–2.4).

**Files:**
- Modify: `src/ui/surfaceRenderer.ts` (`paintCompletePrompt`, `paintBlockPrompt`, `paintReviewPrompt`, archive click, attachment Remove, lifecycle submit)
- Modify: `src/ui/bulkCardRunner.ts`
- Modify: `src/ui/surfaceRenderer.ts` `paintBulkBar` glue
- Create: `tests/boardLifecycleGuest.test.ts`
- Test: `tests/movePrompt.test.ts`, `tests/bulkCardActionsPanel.test.ts`, `tests/bulkCardActions.test.ts`, `tests/boardLifecycleGuest.test.ts`

**Interfaces:**
- Consumes: `openChromeConfirm` from Task 1; parked gate dialogs; `lifecycleForm`.
- Produces on `BulkRunnerGlue`:
  - `alert: string | undefined`
  - `setAlert(message: string | undefined): void`
  - `panel: BulkPanelDraft | null`
  - `setPanel(panel: BulkPanelDraft | null): void`
  - `BulkPanelDraft = { kind: 'status' } | { kind: 'project'; projectId: string } | { kind: 'complete'; summaries: Readonly<Record<string, string>> } | { kind: 'block'; blockType: BlockType; reason: string }`

- [ ] **Step 2.1: Write failing tests for gate labels and in-place errors**

Extend `tests/movePrompt.test.ts`:

```ts
test('complete labels mark required and optional and keep the dialog on error', () => {
  const h = setup(seedCard('a', 'running', 'Alpha'));
  panelButton(h.root, 'Move to Done').click();
  const dialog = h.root.querySelector('dialog.card-gate-dialog');
  const labels = [...(dialog?.querySelectorAll('label') ?? [])].map((node) => node.textContent ?? '');
  expect(labels.some((text) => text.includes('Summary') && text.includes('required'))).toBe(true);
  expect(labels.some((text) => text.includes('Changed files') && text.includes('optional'))).toBe(true);
  expect(labels.some((text) => text.includes('How verified') && text.includes('optional'))).toBe(true);
  expect(labels.some((text) => text.includes('Remaining risk') && text.includes('optional'))).toBe(true);
  panelButton(h.root, 'Confirm').click();
  expect(dialog?.isConnected).toBe(true);
  expect(h.root.querySelector('.card-complete-prompt-error')?.getAttribute('role')).toBe('alert');
});
```

Add the same shape for block (`Reason` + `required`, `.card-block-prompt-error`) and review (`Review summary` + `required` on request, `Return reason` + `required` on return, `.card-review-prompt-error`). A placeholder or `aria-label` alone must not be the only label: assert a visible `label` element. Do not assert `focus()` or `scrollIntoView` were called.

- [ ] **Step 2.2: Run the gate-label tests to verify they fail**

Run: `bun test tests/movePrompt.test.ts`

Expected: FAIL. Current labels are `Summary`, `Changed files`, `How verified`, `Remaining risk`, `Block reason`. Review has no visible label.

- [ ] **Step 2.3: Implement gate label and in-place error text**

In `paintCompletePrompt`, set visible label text to `Summary (required)`, `Changed files (optional)`, `How verified (optional)`, `Remaining risk (optional)`. Keep textarea classes `card-complete-prompt-summary`, `card-complete-prompt-changed-files`, `card-complete-prompt-how-verified`, `card-complete-prompt-remaining-risk`. Blank-summary failure still sets `complete.error` to the living string and syncs `.card-complete-prompt-error` inside the open dialog.

In `paintBlockPrompt`, visible reason label text includes `Reason` and `required` (`Block reason (required)`). Keep class `card-block-prompt-reason`. Type select stays `mountSelect` with label `Block type`.

In `paintReviewPrompt`, wrap the textarea in a visible `label` whose text is `Review summary (required)` or `Return reason (required)`. Keep class `card-review-prompt-text`. Do not call `focus()` or `scrollIntoView`.

Confirm stays unavailable while `busy`. Cancel stays enabled (Task 1).

- [ ] **Step 2.4: Run gate tests**

Run: `bun test tests/movePrompt.test.ts`

Expected: PASS.

- [ ] **Step 2.5: Write failing bulk bar, chooser, and inline-alert tests**

Extend `tests/bulkCardActionsPanel.test.ts`. After Select cards and checking a card:

```ts
const labels = [...root.querySelectorAll(`.${BULK_BAR_CLASS} button`)].map(
  (button) => button.textContent,
);
expect(labels).toContain('Clear selection');
expect(labels).not.toContain('Done');
const change = [...root.querySelectorAll<HTMLButtonElement>(`.${BULK_BAR_CLASS} button`)].find(
  (button) => button.textContent === 'Change status',
);
expect(change?.dataset.variant).toBe('default');
const remove = [...root.querySelectorAll<HTMLButtonElement>(`.${BULK_BAR_CLASS} button`)].find(
  (button) => button.textContent === 'Delete',
);
expect(remove?.dataset.variant).toBe('destructive');
expect(
  [...root.querySelectorAll<HTMLButtonElement>(`.${BULK_BAR_CLASS} button`)].find(
    (button) => button.textContent === 'Archive',
  )?.dataset.variant,
).toBe('ghost');
```

Open Change status and expect the select options to exclude `Running` and `Review`. Spy `window.alert` and confirm bulk complete with a blank summary for a card titled `Alpha`: the panel shows `role="alert"` text `Summary required for Alpha`, and `window.alert` was not called. A second complete that reuses a summary shows `Cannot complete multiple cards with the same summary`. A blank block reason shows `Block reason is required`.

Call the status apply path with column id `review` (export a test seam only if the chooser can no longer select it: add `applyBulkStatusForTests` is forbidden). Instead, keep `applyBulkStatus` private and cover the refuse by temporarily invoking it through a selected option that is not in the list is impossible. Add this unit-level check in `tests/bulkCardActions.test.ts` only if it already imports `bulkStatusRefuseWholeAction`: expect `bulkStatusRefuseWholeAction('review')` to stay `Use card detail to request or move to review`. The UI test asserts the option is absent. If a test can set the select value to `review` by script and dispatch `change`, do that and expect zero `onMoveCard` calls plus an alert node with that exact string and no `window.alert`.

- [ ] **Step 2.6: Run bulk tests to verify they fail**

Run: `bun test tests/bulkCardActionsPanel.test.ts`

Expected: FAIL. The bar says `Done`, every action is `default`, the select lists Running and Review, validation calls `window.alert`.

- [ ] **Step 2.7: Implement bulk hierarchy, omitted columns, and inline alerts**

In `paintBulkBar`, rename the exit button to `Clear selection` with variant `ghost`. `Change status` stays `default`. `Archive` and `Change project` become `ghost`. `Delete` uses `destructive`. Extend `bulkActionButton`’s variant union to `'default' | 'ghost' | 'destructive'`.

In `promptBulkStatus`, skip `BOARD_COLUMNS` entries whose `id` is `running` or `review`. Keep `bulkStatusRefuseWholeAction`. When it returns a string, set `glue.alert` and `glue.repaint()` instead of `window.alert`. Render `glue.alert` as `div.board-bulk-alert` with `role="alert"` on the bar or the open panel.

In `promptBulkComplete` / `promptBulkBlock`, replace `window.alert` with the same alert node inside the panel. Do not clear the panel on validation failure. Write summary and reason drafts into `glue.panel` on input.

Store `panel` on the renderer. Tag `.board-bulk-panel` with `data-chrome-overlay`. `removeBoardBody` must park it (Task 1 helper). `paintBulkBar` reappends the parked panel and copies draft strings back into the textareas from `glue.panel`. `clear()` sets `panel` and `alert` to null.

Add `alert` and `panel` fields to the object in `SurfaceRenderer.paintBulkBar`.

- [ ] **Step 2.8: Run bulk bar tests**

Run: `bun test tests/bulkCardActionsPanel.test.ts tests/bulkCardActions.test.ts`

Expected: PASS.

- [ ] **Step 2.9: Write failing chrome-confirm tests for delete, archive, and attachment**

In `tests/bulkCardActionsPanel.test.ts`, with frozen titles `Alpha` and `Beta`:

- Delete opens `dialog.board-confirm-dialog` listing both titles and containing `cannot be undone`. Cancel calls no `onDeleteCard`. Confirm calls `onDeleteCard` for each id. `window.confirm` is not called.
- Archive opens a confirm whose body contains both titles and `can be restored`. The primary button’s `dataset.variant` is `default`, not `destructive`. Cancel calls no `onMoveCard`.

There is no guest test for board archive or attachment remove. Create `tests/boardLifecycleGuest.test.ts` in this step. Step 2.12 appends the create/rename cases to the same file.

Board archive, in that file:

```ts
test('archive board confirms in chrome and Cancel does not archive', async () => {
  const root = rootWithId();
  const renderer = new SurfaceRenderer(root);
  let archived = 0;
  renderer.setBoards(
    [{ slug: 'ops', name: 'Ops', description: '', archived: false }],
    'ops',
    { onArchiveBoard: () => { archived += 1; return Promise.resolve(); } },
  );
  renderer.renderBoard(boardOf(), UNUSED_HANDLERS);
  root.querySelector<HTMLButtonElement>('button.board-archive')?.click();
  await settle();
  const dialog = root.querySelector('dialog.board-confirm-dialog');
  expect(dialog?.textContent).toContain('Ops');
  expect(dialog?.textContent).toContain('can be restored later');
  const primary = [...(dialog?.querySelectorAll('button') ?? [])].find(
    (button) => button.textContent === 'Archive',
  );
  expect(primary?.dataset.variant).not.toBe('destructive');
  [...(dialog?.querySelectorAll('button') ?? [])]
    .find((button) => button.textContent === 'Cancel')
    ?.click();
  await settle();
  expect(archived).toBe(0);
});
```

Attachment remove, same file. `seedCard` has no attachment argument; spread one on:

```ts
const card = {
  ...seedCard('a', 'todo', 'Alpha'),
  attachments: [{ id: 'att-1', name: 'note.txt', relativePath: 'attachments/att-1', byteLength: 4 }],
};
```

Open detail, click Remove, expect the confirm body to contain `note.txt`. Cancel leaves `onRemoveCardAttachment` at 0 calls. Confirm calls it with `('a', 'att-1')`. Spy `window.confirm` and expect 0 calls for both flows. `onRemoveCardAttachment` must be set on the handlers passed to `renderBoard`, or the Remove button is not painted.

- [ ] **Step 2.10: Run confirm-flow tests to verify they fail**

Run: `bun test tests/bulkCardActionsPanel.test.ts`

Expected: FAIL because those paths still call `window.confirm`.

- [ ] **Step 2.11: Route the four confirms through `openChromeConfirm`**

`runBulkDelete`:

```ts
const titles = targets.map((cardId) => cardTitle(glue.state, cardId));
const accepted = await openChromeConfirm(glue.root, {
  title: 'Delete cards',
  body: 'Deletion cannot be undone.',
  names: titles,
  confirmLabel: 'Delete',
  destructive: true,
});
if (!accepted) {
  glue.setFrozenTargets(null);
  return;
}
```

`runBulkArchive`: same shape with title `Archive cards`, body `Archived cards can be restored.`, `confirmLabel: 'Archive'`, `destructive: false`, `names` the frozen titles.

Board archive click in `paintBoardHeader`: `openChromeConfirm` with title `Archive board`, body `Archive board "${selected.name}"? This can be restored later.`, `names: []`, `confirmLabel: 'Archive'`, `destructive: false`. On true, call `this.lifecycle.onArchiveBoard`.

Attachment Remove: title `Remove attachment`, body that includes `item.name`, `names: []`, `confirmLabel: 'Remove'`, `destructive: false`. On true, run the existing apply. Leave the hotspot `window.confirm` untouched.

- [ ] **Step 2.12: Write failing lifecycle reject and draft-survival tests**

Append to `tests/boardLifecycleGuest.test.ts` from Step 2.9. No existing guest test calls `setBoards`. Use `installDom`, `rootWithId`, `UNUSED_HANDLERS`, `boardOf`, `seedCard`, `settle`, `inputEvent`.

```ts
test('rejected create stays open with the slug draft and an alert', async () => {
  const root = rootWithId();
  const renderer = new SurfaceRenderer(root);
  renderer.setBoards(
    [{ slug: 'default', name: 'Default', description: '', archived: false }],
    'default',
    { onCreateBoard: () => Promise.reject(new Error('Slug is required')) },
  );
  renderer.renderBoard(boardOf(), UNUSED_HANDLERS);
  root.querySelector<HTMLButtonElement>('button.board-create')?.click();
  const dialog = root.querySelector('dialog.board-lifecycle-dialog');
  const slug = dialog?.querySelector<HTMLInputElement>('input[name="slug"]');
  if (slug === undefined || slug === null) {
    throw new Error('slug missing');
  }
  slug.value = 'ops';
  slug.dispatchEvent(inputEvent());
  dialog?.querySelector('form')?.dispatchEvent(new window.Event('submit', { cancelable: true }));
  await settle();
  expect(dialog?.isConnected).toBe(true);
  expect(slug.value).toBe('ops');
  const alert = dialog?.querySelector('[role="alert"]');
  expect(alert?.textContent).toBe('Slug is required');
  expect(slug.getAttribute('aria-invalid')).toBe('true');
  expect(slug.getAttribute('aria-describedby')).toBe(alert?.id ?? 'missing');
});
```

Add a rename case: `onRenameBoard` rejects, the name input keeps the typed draft, the dialog stays, and an in-dialog alert is shown. Then `renderBoard` again on the same slug and expect that same dialog still connected with the same name value. Do not call `window.alert`. `button.board-rename` exists only when the selected slug is not `default`, so select a board whose slug is `ops`.

- [ ] **Step 2.13: Run lifecycle tests to verify they fail**

Run: `bun test tests/boardLifecycleGuest.test.ts`

Expected: FAIL. Submit uses `.then(() => dialog.close())` and has no rejection path. Archive and attachment Remove still call `window.confirm`.

- [ ] **Step 2.14: Keep lifecycle errors in the dialog**

In `openLifecycleForm` submit handler, on rejection set `lifecycleForm.error` to `messageOf(reason)`, leave the dialog open, and render `p.board-lifecycle-error` with `role="alert"`. If the message includes `Slug`, set `aria-invalid` and `aria-describedby` on the slug input. If it includes `Name`, do the same for the name input. On success, close the dialog and set `lifecycleForm` to null, as today. Do not close on rejection.

- [ ] **Step 2.15: Checkpoint**

Run: `bun test tests/movePrompt.test.ts tests/bulkCardActionsPanel.test.ts tests/bulkCardActions.test.ts tests/chromeConfirm.test.ts tests/boardLifecycleGuest.test.ts`

Expected: PASS.

Optional commit only if the operator asks.

---

### Task 3: Detail focus, selection, filters, dispatcher clarify

Maps `tasks.md` §3 (3.1–3.4).

**Files:**
- Modify: `src/ui/surfaceRenderer.ts` (`openDetail`, `paintDetail`, `paintDetailView`, `paintCard`, `paintCommentComposer`, name field, Skills `mountTextField`)
- Modify: `src/ui/boardFilters.ts` (`mountBoardFilters`, `syncBoardFilters`, `paintFilterNotes`, `appendSettingsCancel`)
- Modify: `src/ui/boardDispatcherSettings.ts`
- Modify: `src/ui/swarmTemplateForm.ts` (`paintStep` callers)
- Modify: `src/ui/surfaceRenderer.ts` `submitDispatcherSettings` and filter callbacks
- Test: `tests/cardDetail.test.ts`, `tests/sessionStartPanel.test.ts`, `tests/bulkCardActionsPanel.test.ts`, `tests/boardFiltersPanel.test.ts`, `tests/dispatcherUi.test.ts`, `tests/commentPanel.test.ts`, `tests/swarmTemplateGuest.test.ts`

**Interfaces:**
- Consumes: parked dialogs and `swarmUi.step` from Task 1; `parseDispatcherSettingsDrafts` labels.
- Produces: `BoardFiltersUi` unchanged except settings close calls `onDiscardDispatcherDrafts(): void` added to `BoardFiltersCallbacks`. Renderer implements it by setting `dispatcherSettingsDrafts` to `undefined` and bumping `dispatcherSaveGeneration`.

- [ ] **Step 3.1: Write failing detail focus, repeat-click, and checkbox tests**

In `tests/cardDetail.test.ts` (or `tests/sessionStartPanel.test.ts` if that is where card click is harnessed): open a card and expect `document.activeElement` to be the detail Close button or the detail `h2`. The card is not `activeElement`. `section.card-detail` has `aria-labelledby` pointing at an `h2` whose text includes the card title. Closing detail moves focus back to `div.board-card` for that id. No assertion may require `scrollIntoView`.

Replace the living expectation in `tests/sessionStartPanel.test.ts` test `repeat press (click, Enter, Space) opens session once when unheld & started, and stays no-op otherwise`:

- First click opens detail and does not call `onOpenCardSession`.
- Second click, Enter, and Space on that same view-mode card close detail and do not call `onOpenCardSession`.
- `Open session` still calls `onOpenCardSession` when `assigneeSessionId` is set.
- `holdsDrafts` and edit mode still ignore the press (keep those assertions).
- A press on a different card with no drafts still replaces the panel.

In `tests/bulkCardActionsPanel.test.ts`, after Select cards, expect `cardNode(root, 'a').querySelector('input')` to be null and the checkbox to be a sibling outside the `role="button"` node:

```ts
const card = cardNode(root, 'a');
expect(card.getAttribute('role')).toBe('button');
expect(card.querySelector('input')).toBeNull();
const checkbox = card.parentElement?.querySelector<HTMLInputElement>(`input.${BULK_CHECKBOX_CLASS}`);
expect(checkbox).not.toBeNull();
checkbox?.click();
await settle();
expect(panel(root)).toBeNull();
```

- [ ] **Step 3.2: Run detail and selection tests to verify they fail**

Run: `bun test tests/cardDetail.test.ts tests/sessionStartPanel.test.ts tests/bulkCardActionsPanel.test.ts`

Expected: FAIL. `openDetail` calls `submitOpenSession` on the second press when `assigneeSessionId` is set. The checkbox is appended inside the card. Focus stays on the card. The title is a `div`.

- [ ] **Step 3.3: Implement focus, repeat-close, and checkbox shell**

In `openDetail`, replace the `assigneeSessionId` branch with `this.closeDetail()` and return. Do not call `submitOpenSession` from card click, Enter, or Space.

In `paintDetailView`, render the title as `h2.card-detail-title` with `id` `card-detail-title-${detail.detailId}` and `tabIndex = -1`. Set `panel.setAttribute('aria-labelledby', heading.id)`. After the detail is appended, focus the Close button if it exists, otherwise the heading. Do not call `scrollIntoView`. `closeDetail` already calls `focusCard`; leave that, still without `scrollIntoView`.

In `paintCard`, wrap the card in `div.board-card-shell`. Append the checkbox to the shell before the `role="button"` node, not inside it. Keep `data-card-id` on `div.board-card` so `cardNode` still resolves. Checkbox click and keydown still `stopPropagation`. Card click and keydown still ignore a checkbox target.

- [ ] **Step 3.4: Run detail and selection tests**

Run: `bun test tests/cardDetail.test.ts tests/sessionStartPanel.test.ts tests/bulkCardActionsPanel.test.ts`

Expected: PASS.

- [ ] **Step 3.5: Write failing filter-order, alert, and dispatcher-remount tests**

In `tests/boardFiltersPanel.test.ts`, add a case that `setBoards` then `renderBoard`s twice. Child class order under `#root` starts with `board-header`, then `board-filters`, then `board-switcher`, then `board-columns` on both paints. The existing test that expects `board-filters` first when no boards are set stays valid: with no header, order remains filters → switcher → columns.

When search apply rejects with `search boom`, `div.board-filters-error` has `role="alert"` and includes `search boom`.

Open Board settings, record `section.board-dispatcher-settings` and the field inputs, type into Search (the path that only syncs the search field), and expect those dispatcher nodes to be the same objects and the draft text unchanged.

- [ ] **Step 3.6: Run filter tests to verify they fail**

Run: `bun test tests/boardFiltersPanel.test.ts`

Expected: FAIL. `mountBoardFilters` uses `root.prepend`, so the first paint with a header puts filters before the header. `syncBoardFilters` always `disposeDispatcherSettings` + `mountDispatcherSettings`. The error div has no role.

- [ ] **Step 3.7: Fix filter order, alert, and in-place dispatcher sync**

Change `mountBoardFilters` from `root.prepend(section)` to `root.append(section)`. `paint()` already calls `paintBoardHeader()` (prepend) before `mountBoardFilters`, so the first paint is header → filters → switcher → columns. Later paints remove the header and prepend it again in front of the surviving filters section.

In `paintFilterNotes`, `div.board-filters-error` gets `setAttribute('role', 'alert')`.

Replace the dispose/remount block in `syncBoardFilters` with updates:

```ts
const drafts = ui.dispatcherSettings.drafts;
const fieldError = ui.dispatcherSettings.error;
view.dispatcherSettings.fields.maxConcurrentRunning.update({
  value: drafts.maxConcurrentRunning,
  disabled: ui.dispatcherSettings.busy,
  ...(fieldError === undefined ? {} : { error: fieldError }),
});
```

Repeat for `maxConcurrentRunningPerProject`, `dispatchFailureLimit`, `claimTtlMs`, and `maxAttachmentBytes`. Update the save button `loading` / `disabled` from `ui.dispatcherSettings.busy`. Do not dispose the section on search sync. Keep the cancel-button reappend only if a sync still moves nodes; if nothing is remounted, delete that reappend.

- [ ] **Step 3.8: Run filter tests**

Run: `bun test tests/boardFiltersPanel.test.ts tests/dispatcherUi.test.ts`

Expected: PASS.

- [ ] **Step 3.9: Write failing dispatcher hint, label, and Cancel tests**

In `tests/dispatcherUi.test.ts`:

- Each dispatcher number field shows visible helper text that empty means unset (`helper` text includes `unset`). Saving a cleared Max concurrent running calls `onSetBoardDispatcherSettings` with `maxConcurrentRunning: null` and the board omits the number. Do not send `0` or any stand-in.
- Enter `abc` in Max concurrent running and save. The error text includes `Max concurrent running` and does not include `maxConcurrentRunning`. The error is `role="alert"` or the SDK field error association (`aria-invalid` on the field).
- Edit Claim hold time, Cancel, open settings again: the field shows the saved board value and `onSetBoardDispatcherSettings` was not called.
- Save in flight, Cancel before resolve: dialog closes; when the promise resolves, the discarded draft is not written back and the dialog is not reopened. Cancel is enabled while `busy`.

- [ ] **Step 3.10: Run dispatcher tests to verify they fail**

Run: `bun test tests/dispatcherUi.test.ts`

Expected: FAIL. Parse uses camelCase labels. Fields have no `helper`. Cancel only closes the dialog.

- [ ] **Step 3.11: Implement dispatcher hints, labels, and Cancel**

In `parseDispatcherSettingsDrafts`, pass the visible labels into `parse`: `Max concurrent running`, `Max concurrent per project`, `Dispatch failure limit`, `Claim hold time (milliseconds)`, `Max attachment size (bytes)`. Empty trimmed input still returns `null`. Do not substitute a number.

In `mountDispatcherSettings`, pass `helper: 'Empty leaves this setting unset'` on each number field. Put `ui.error` on the field whose label is contained in the error string via the `error` prop (SDK sets `aria-invalid`). Also set `role="alert"` on `.board-dispatcher-settings-error` if that node remains.

`appendSettingsCancel` takes `onDiscard: () => void` and calls it before `dialog.close()`. Backdrop `close` (the existing click-on-dialog handler) also calls `onDiscard`. Wire `onDiscard` to a new callback `onDiscardDispatcherDrafts` that sets `dispatcherSettingsDrafts = undefined`.

Add `dispatcherSaveGeneration` on the renderer. `submitDispatcherSettings` captures the generation. Cancel increments it, clears drafts, and does not call `onSetBoardDispatcherSettings`. The save `.then` returns before assigning `dispatcherSettingsDrafts` when the generation differs, and does not open the dialog. Cancel’s button is not disabled when `dispatcherSettingsBusy` is true.

Skills field in `paintDetailEdit`: `mountTextField` `helper: 'Each skill is one line'`. Do not add a helper that invents a skill list. Do not add numeric defaults on Tenant, Model, Model provider, Priority, or Goal move limit.

- [ ] **Step 3.12: Run dispatcher and editing tests**

Run: `bun test tests/dispatcherUi.test.ts tests/cardDetail.test.ts`

Expected: PASS.

- [ ] **Step 3.13: Write failing swarm-focus and comment-alert tests**

In `tests/swarmTemplateGuest.test.ts`, open the dialog, click Next, and expect `document.activeElement` to be the first focusable control inside `.swarm-template-step-workers` (the first worker title field). Click Back and expect focus on the first control of `.swarm-template-step-root`. Do not call `scrollIntoView`. Cancel still closes without `onApplySwarmTemplate`.

In `tests/commentPanel.test.ts`, when `div.card-comment-error` is shown, it has `role="alert"`, and the Comment field has `aria-invalid="true"` and `aria-describedby` pointing at that error. Same for `div.card-comment-name-error` and the Your name field. Existing error strings stay.

- [ ] **Step 3.14: Run swarm and comment tests to verify they fail**

Run: `bun test tests/swarmTemplateGuest.test.ts tests/commentPanel.test.ts`

Expected: FAIL. Next/Back only toggle `hidden`. Comment errors are plain divs.

- [ ] **Step 3.15: Implement swarm step focus and comment alerts**

After `paintStep()` in the Next and Back handlers, focus the first `input`, `textarea`, or `button` in the visible step that is not `hidden`. Do not call `scrollIntoView`.

In `paintCommentComposer` and the name form, set `role="alert"` on the error div and an id. After `mountTextField`, set `aria-invalid` and `aria-describedby` on the field’s textarea or input when that error is shown. Leave Send and Save name behavior as they are.

- [ ] **Step 3.16: Checkpoint**

Run: `bun test tests/cardDetail.test.ts tests/sessionStartPanel.test.ts tests/bulkCardActionsPanel.test.ts tests/boardFiltersPanel.test.ts tests/dispatcherUi.test.ts tests/commentPanel.test.ts tests/swarmTemplateGuest.test.ts`

Expected: PASS.

Optional commit only if the operator asks.

---

### Task 4: Layout, panel slice, adapt, polish

Maps `tasks.md` §4 (4.1–4.4).

**Files:**
- Modify: `panel/style.css`
- Modify: `src/ui/surfaceRenderer.ts` (`paintColumn`, constructor, `paintBoardHeader`, `paintSwitcher`)
- Modify: `src/ui/boardFilters.ts` (hide the always-visible Board settings button when surface is `panel`)
- Modify: `src/panel.ts`, `src/page.ts`
- Modify: `src/ui/markdownView.ts`
- Modify: every `new SurfaceRenderer(...)` call site reported by `bun run typecheck`
- Test: `tests/surface.test.ts`, `tests/boardPolish.test.ts`, `tests/markdownView.test.ts`, `tests/sessionStartStyles.test.ts` or a new `tests/boardUxA11yStyles.test.ts`

**Interfaces:**
- Consumes: `scrollToColumn`, `filterView.settingsPanel.showModal()`, header lifecycle buttons.
- Produces: `constructor(root: HTMLElement, chromeSurface: 'panel' | 'page')` with no default parameter. `src/panel.ts` passes `'panel'`. `src/page.ts` passes `'page'`.

- [ ] **Step 4.1: Write failing layout tests**

Add `tests/boardUxA11yStyles.test.ts` that reads `panel/style.css` as text:

```ts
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
```

Do not add a second width custom property. The living token stays `--board-detail-width: 26rem`.

In a guest render test (`tests/boardPolish.test.ts` or `tests/surface.test.ts`), paint a column with no cards and expect `div.board-cards .board-column-empty` text `No cards. Drag one here or press +`. The element is not `aria-hidden`.

- [ ] **Step 4.2: Run layout tests to verify they fail**

Run: `bun test tests/boardUxA11yStyles.test.ts tests/boardPolish.test.ts`

Expected: FAIL. Empty copy is only `.board-cards:empty::before`. Accent fallback is `#3b82f6`. Switcher buttons use SDK `size: 'xs'` and no 11px rule. The inset media query omits `.board-header` and `.board-bulk-bar`.

- [ ] **Step 4.3: Implement inset, empty column, switcher size, and accent**

In the existing `@media (min-width: 40rem)` block, add `.board-header` and `.board-bulk-bar` to the `#root:has(> .card-detail)` inset that already uses `margin-inline-end: var(--board-detail-width)`. Do not add a new width custom property.

In `paintColumn`, when `cards.length === 0`, append `p.board-column-empty` inside `div.board-cards` with that exact sentence. Do not set `aria-hidden`.

Delete the `.board-cards:empty::before` rule and the drop-target rule that styles that `::before`. Point the drop-target border at `.board-column.is-drop-target .board-column-empty`. Update the reduced-motion rule that names `.board-cards:empty::before` so it names `.board-column-empty` instead.

Replace `var(--oc-accent, #3b82f6)` with `var(--oc-accent, var(--oc-primary))`. `--oc-primary` is already the accent used in this file. Do not add a hex color.

On `.board-switcher .oc-sdk-btn`, set `font-size: 11px`. Stop passing `size: 'xs'` from `paintSwitcher` if that class would otherwise compute below 11px; the 11px rule must apply to the visible label.

Extend the existing `@media (pointer: coarse)` block so primary actions that are not already listed also have `min-height: 2.75rem`: `.board-chrome-dialog .oc-sdk-btn[data-variant='default']` and `.swarm-template-submit`. Do not add a smaller minimum. Change status, bulk default, and complete prompt primaries are already in that block.

- [ ] **Step 4.4: Run layout tests**

Run: `bun test tests/boardUxA11yStyles.test.ts tests/boardPolish.test.ts tests/sessionStartStyles.test.ts tests/boardFiltersStyles.test.ts tests/boardPersistenceStyles.test.ts`

Expected: PASS.

- [ ] **Step 4.5: Write failing panel-slice tests**

In `tests/surface.test.ts`, construct `new SurfaceRenderer(panelRoot, 'panel')` and `new SurfaceRenderer(pageRoot, 'page')` once the constructor requires the argument. Paint a board with `setBoards` including a non-default board so lifecycle buttons exist.

Panel expectations:
- The always-visible header row does not contain `button.board-create`, `button.board-rename`, `button.board-archive`, or `button.board-restore-open` as direct controls of `.board-header-lifecycle`.
- A visible button labeled `Board actions` opens a `dialog.board-chrome-dialog` that contains those lifecycle actions and a control that opens Board settings.
- `nav.board-operate-strip` shows buttons whose text includes `Running`, `Blocked`, and `Review` plus the column counts.
- `.board-columns` is still present (same document, not a second board).

Page expectations:
- `button.board-create` is in the visible header row.
- `nav.board-operate-strip` is absent.

Both renderers show the same selected board’s column headings.

- [ ] **Step 4.6: Run panel-slice tests to verify they fail**

Run: `bun test tests/surface.test.ts`

Expected: FAIL compiling, because the constructor does not take `chromeSurface`, and the operate strip does not exist.

- [ ] **Step 4.7: Thread the surface and compress panel chrome**

```ts
constructor(root: HTMLElement, chromeSurface: 'panel' | 'page') {
  this.root = root;
  this.chromeSurface = chromeSurface;
  this.root.addEventListener('keydown', (event) => this.handleEscape(event));
}
```

No default parameter. `src/panel.ts` passes `'panel'`. `src/page.ts` passes `'page'`.

Run: `bun run typecheck`

Every remaining `new SurfaceRenderer(root)` error gets an explicit argument. Guest tests that render the full board pass `'page'`. Tests that already pass `{ surface: 'panel' }` to `createBoardReady` pass `'panel'` to the renderer they hand it. Tests that build both roots (`tests/surface.test.ts`, `tests/sessionStartPanel.test.ts`) pass the matching literal. Do not add an overload that omits the argument.

When `chromeSurface === 'panel'`:
- `paintBoardHeader` puts Create, Rename, Archive, and Restore inside `dialog.board-chrome-dialog.board-actions-dialog` opened by a visible button `Board actions` (`button.board-actions-open`). The dialog gets `h2` + `aria-labelledby` (Task 1 rule).
- That dialog includes a button `Board settings` that calls `this.filterView?.settingsPanel.showModal()`.
- `mountBoardFilters` receives `chromeSurface` on `BoardFiltersUi`. When it is `'panel'`, do not append `button.board-settings-open` to the visible filters section. When it is `'page'`, keep today’s visible Board settings button.
- Append `nav.board-operate-strip` with `aria-label` `Operate` and one button per Running, Blocked, and Review whose label is `${column.title} ${String(count)}` and whose click calls `scrollToColumn` for that column id. Page does not append this nav.

When `chromeSurface === 'page'`, the header lifecycle row stays as it is after Task 2 (visible Create / Rename / Archive / Restore).

- [ ] **Step 4.8: Run surface tests**

Run: `bun test tests/surface.test.ts tests/sessionStartPanel.test.ts`

Expected: PASS.

- [ ] **Step 4.9: Write the failing markdown target test, then fix it**

In `tests/markdownView.test.ts`, change `sets the link attributes with setAttribute values` so the anchor has `href` and does not have `target="_blank"`. Keep the click test: `preventDefault` then `onOpenUrl` once.

Run: `bun test tests/markdownView.test.ts`

Expected: FAIL on `target`.

In `linkElement`, delete `setAttribute('target', '_blank')` and `setAttribute('rel', 'noopener noreferrer')`. Keep `href` via `setAttribute` and the click listener.

Run: `bun test tests/markdownView.test.ts`

Expected: PASS.

- [ ] **Step 4.10: Full guest checkpoint**

Run: `bun test`

Expected: PASS.

Run: `bun run build`

Expected: PASS. Rebuilds the committed IIFE bundles (`panel/main.js`, `panel/page.js`). Do not hand-edit those bundles.

If `bun test` fails on an assertion this plan told you to update, update that assertion to the spec string. Do not weaken Biome, TypeScript, or the test runner.

Optional commit only if the operator asks. Include the rebuilt `panel/*.js` bundles in that commit. Do not commit dotfiles.

---

## Spec coverage

| Requirement | Task |
| --- | --- |
| Confirm helper, no `window.confirm` on bulk delete/archive, board archive, attachment remove | 1, 2 |
| Drafts survive paint; `clear` / `renderError` drop overlays; board switch abandons lifecycle and swarm | 1 |
| Dialog `h2` + `aria-labelledby`; gate title includes card title | 1 |
| Busy Cancel, stale generation, Escape dismisses | 1 |
| `role="alert"` + `aria-invalid` / `aria-describedby` or SDK `error` | 1, 2, 3 |
| Complete / block / review required and optional labels | 2 |
| Clear selection, one primary, destructive Delete, omit Running/Review, inline bulk validation | 2 |
| Create/rename errors stay in the dialog | 2 |
| Detail focus, repeat click closes, Open session stays the button, checkbox outside the card button | 3 |
| Header → filters → switcher → columns; filter error alert; no dispatcher remount on search | 3 |
| Empty=unset hints, human dispatcher errors, settings Cancel discards drafts | 3 |
| Skills one-per-line hint; swarm step focus; comment and name alerts | 3 |
| Detail inset, empty-column DOM, panel operate slice, switcher ≥11px, no hex accent, coarse primary targets | 4 |
| Markdown links without `target="_blank"` | 4 |
| Hotspot create-card confirm, domain commands, auto-decompose extra copy | Out of scope |
