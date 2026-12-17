import { ALL_PROJECTS_FILTER_OPTION_ID, type ColumnId } from '../../src/domain/index.ts';
import { createBoardReady } from '../../src/ui/boardReady.ts';
import { SurfaceRenderer } from '../../src/ui/surfaceRenderer.ts';
import { inputEvent, rootWithId } from './dom.ts';
import type { FakeHost } from './host.ts';

// Card nodes are always selected through the `div.board-card` prefix, because the panel carries the same data attribute.
export function cardNode(root: HTMLElement, id: string): HTMLElement {
  const node = root.querySelector<HTMLElement>(`div.board-card[data-card-id="${id}"]`);
  if (!node) {
    throw new Error(`card node missing: ${id}`);
  }
  return node;
}

export function panel(root: HTMLElement): HTMLElement | null {
  return root.querySelector<HTMLElement>('section.card-detail');
}

export function panelCount(root: HTMLElement): number {
  return root.querySelectorAll('section.card-detail').length;
}

export function panelButtons(root: HTMLElement): string[] {
  return [
    ...root.querySelectorAll<HTMLButtonElement>(
      'section.card-detail div.card-detail-actions button',
    ),
  ].map((node) => node.textContent ?? '');
}

const MOVE_PREFIX = 'Move to ';

export function moveTrigger(root: HTMLElement): HTMLButtonElement {
  const node = root.querySelector<HTMLButtonElement>('div.card-detail-move button.oc-sdk-trigger');
  if (!node) {
    throw new Error('move select trigger missing');
  }
  return node;
}

// Opens the move list once; an already open list stays open.
export function openMove(root: HTMLElement): void {
  if (root.querySelector('div.card-detail-move .oc-sdk-popup') === null) {
    moveTrigger(root).click();
  }
}

export function moveOptions(root: HTMLElement): HTMLButtonElement[] {
  openMove(root);
  return [...root.querySelectorAll<HTMLButtonElement>('div.card-detail-move [role="option"]')];
}

// A target column of the move list; `Move to Done` in a test names the option `Done`.
function moveOption(root: HTMLElement, title: string): HTMLButtonElement {
  const found = moveOptions(root).find(
    (node) => node.querySelector('.oc-sdk-option-label')?.textContent === title,
  );
  if (!found) {
    throw new Error(`move option missing: ${title}`);
  }
  return found;
}

export function panelButton(root: HTMLElement, label: string): HTMLButtonElement {
  if (label.startsWith(MOVE_PREFIX)) {
    return moveOption(root, label.slice(MOVE_PREFIX.length));
  }
  const found = [...root.querySelectorAll<HTMLButtonElement>('section.card-detail button')]
    .filter(
      (node) =>
        node.closest('section.card-comments') === null &&
        node.closest('section.card-attachments') === null &&
        node.closest('section.card-assignee') === null &&
        node.closest('section.card-dependencies') === null &&
        node.closest('section.card-runs') === null &&
        node.closest('section.card-block') === null &&
        node.closest('section.card-session') === null &&
        node.closest('.card-complete-prompt') === null &&
        node.closest('.card-block-prompt') === null,
    )
    .find((node) => node.textContent === label);
  if (!found) {
    throw new Error(`panel button missing: ${label}`);
  }
  return found;
}

export function panelField(
  root: HTMLElement,
  label: string,
): HTMLInputElement | HTMLTextAreaElement {
  for (const field of root.querySelectorAll('section.card-detail label.oc-sdk-field')) {
    if (field.querySelector('.oc-sdk-field-label')?.textContent === label) {
      const input = field.querySelector<HTMLInputElement | HTMLTextAreaElement>('.oc-sdk-input');
      if (input) {
        return input;
      }
    }
  }
  throw new Error(`panel field missing: ${label}`);
}

export function setField(input: HTMLInputElement | HTMLTextAreaElement, value: string): void {
  input.value = value;
  input.dispatchEvent(inputEvent());
}

export function panelText(root: HTMLElement, selector: string): string {
  return root.querySelector(`section.card-detail ${selector}`)?.textContent ?? '';
}

export function panelHas(root: HTMLElement, selector: string): boolean {
  return root.querySelector(`section.card-detail ${selector}`) !== null;
}

export function keydown(target: HTMLElement, key: string): Event {
  const event = new window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
  target.dispatchEvent(event);
  return event;
}

export function clickEvent(target: HTMLElement): Event {
  const event = new window.MouseEvent('click', { bubbles: true, cancelable: true });
  target.dispatchEvent(event);
  return event;
}

export interface DragStub {
  readonly types: string[];
  effectAllowed: string;
  dropEffect: string;
  setData(type: string, value: string): void;
  getData(type: string): string;
}

// An in-memory stand-in for `DataTransfer`; `getData` of a missing type is the empty string.
export function dragStub(initial?: Iterable<readonly [string, string]>): DragStub {
  const data = new Map<string, string>(initial);
  return {
    effectAllowed: '',
    dropEffect: '',
    get types() {
      return [...data.keys()];
    },
    setData: (type, value) => {
      data.set(type, value);
    },
    getData: (type) => data.get(type) ?? '',
  };
}

// happy-dom aliases `DragEvent` to `Event`, so bubbling and cancelation are set explicitly.
// `dataTransfer` is always defined: the stub or `null`, never `undefined`.
export function dragEvent(type: string, transfer: DragStub | null): Event {
  const event = new window.DragEvent(type, { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'dataTransfer', { value: transfer });
  return event;
}

export function columnNode(root: HTMLElement, columnId: ColumnId): HTMLElement {
  const node = root.querySelector<HTMLElement>(
    `section.board-column[data-column-id="${columnId}"]`,
  );
  if (!node) {
    throw new Error(`column node missing: ${columnId}`);
  }
  return node;
}

// The one prompt, or `null`; more than one is a test failure.
export function movePrompt(root: HTMLElement): HTMLElement | null {
  const found = root.querySelectorAll<HTMLElement>('section.card-move');
  if (found.length > 1) {
    throw new Error(`expected at most one move prompt, found ${String(found.length)}`);
  }
  return found[0] ?? null;
}

export function completePrompt(root: HTMLElement): HTMLElement | null {
  const found = root.querySelectorAll<HTMLElement>('div.card-complete-prompt');
  if (found.length > 1) {
    throw new Error(`expected at most one complete prompt, found ${String(found.length)}`);
  }
  return found[0] ?? null;
}

export function blockPrompt(root: HTMLElement): HTMLElement | null {
  const found = root.querySelectorAll<HTMLElement>('div.card-block-prompt');
  if (found.length > 1) {
    throw new Error(`expected at most one block prompt, found ${String(found.length)}`);
  }
  return found[0] ?? null;
}

export function completePromptButton(root: HTMLElement, label: string): HTMLButtonElement {
  const found = [
    ...(completePrompt(root)?.querySelectorAll<HTMLButtonElement>('button') ?? []),
  ].find((node) => node.textContent === label);
  if (found === undefined) {
    throw new Error(`complete prompt button missing: ${label}`);
  }
  return found;
}

export function confirmCompletePrompt(root: HTMLElement, summary = 'Completed'): void {
  const field = completePrompt(root)?.querySelector<HTMLTextAreaElement>(
    'textarea.card-complete-prompt-summary',
  );
  if (field !== null && field !== undefined) {
    setField(field, summary);
  }
  completePromptButton(root, 'Confirm complete').click();
}

export function panelAllButtons(root: HTMLElement): string[] {
  return [...root.querySelectorAll<HTMLButtonElement>('section.card-detail button')]
    .filter(
      (node) =>
        node.closest('section.card-comments') === null &&
        node.closest('section.card-attachments') === null &&
        node.closest('section.card-assignee') === null &&
        node.closest('section.card-dependencies') === null &&
        node.closest('section.card-runs') === null &&
        node.closest('section.card-block') === null &&
        node.closest('section.card-session') === null &&
        node.closest('.card-complete-prompt') === null &&
        node.closest('.card-block-prompt') === null,
    )
    .map((node) => node.textContent ?? '');
}

// The targets of the move list, spelled the way the tests name them: `Move to <column>`.
export function moveButtons(root: HTMLElement): string[] {
  return moveOptions(root).map(
    (node) => `${MOVE_PREFIX}${node.querySelector('.oc-sdk-option-label')?.textContent ?? ''}`,
  );
}

// Collects the exceptions that happy-dom catches in event listeners and reports as `ErrorEvent`
// on `window`. Call it before the events are dispatched; the array fills as errors arrive.
export function listenerErrors(): unknown[] {
  const errors: unknown[] = [];
  window.addEventListener('error', (event) => {
    errors.push(event.error);
  });
  return errors;
}

// Mounts a real renderer on a fake host; two calls on one store model the panel and the page.
export async function mountBoard(fake: FakeHost, _unused?: unknown) {
  const root = rootWithId();
  const renderer = new SurfaceRenderer(root, 'panel');
  const ready = createBoardReady(renderer, { surface: 'panel' });
  await ready(fake.host);
  return { root, ready, renderer };
}

export function commentSection(root: HTMLElement): HTMLElement | null {
  return root.querySelector<HTMLElement>('section.card-comments');
}

export function commentButtons(root: HTMLElement): string[] {
  return [...root.querySelectorAll<HTMLButtonElement>('section.card-comments button')].map(
    (node) => node.textContent ?? '',
  );
}

export function commentButton(root: HTMLElement, label: string): HTMLButtonElement {
  const found = [...root.querySelectorAll<HTMLButtonElement>('section.card-comments button')].find(
    (node) => node.textContent === label,
  );
  if (!found) {
    throw new Error(`comment button missing: ${label}`);
  }
  return found;
}

export function commentField(
  root: HTMLElement,
  label: string,
): HTMLInputElement | HTMLTextAreaElement {
  for (const field of root.querySelectorAll('section.card-comments label.oc-sdk-field')) {
    if (field.querySelector('.oc-sdk-field-label')?.textContent === label) {
      const input = field.querySelector<HTMLInputElement | HTMLTextAreaElement>('.oc-sdk-input');
      if (input) {
        return input;
      }
    }
  }
  throw new Error(`comment field missing: ${label}`);
}

// Joins CSS declaration blocks for every rule whose comma-separated selector list includes `selector`.
export function declarationsOf(css: string, selector: string): string {
  const bodies: string[] = [];
  for (const rule of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selectors = (rule[1] ?? '').split(',').map((part) => part.trim());
    if (selectors.includes(selector)) {
      bodies.push(rule[2] ?? '');
    }
  }
  return bodies.join('\n');
}

export function assigneeSection(root: HTMLElement): HTMLElement | null {
  return root.querySelector<HTMLElement>('section.card-assignee');
}

export function assigneeTrigger(root: HTMLElement): HTMLButtonElement {
  const node = root.querySelector<HTMLButtonElement>('section.card-assignee button.oc-sdk-trigger');
  if (!node) {
    throw new Error('assignee trigger missing');
  }
  return node;
}

export function assigneeTriggerText(root: HTMLElement): string {
  return (
    root.querySelector('section.card-assignee button.oc-sdk-trigger .oc-sdk-trigger-value')
      ?.textContent ?? ''
  );
}

export function openAssignee(root: HTMLElement): void {
  if (root.querySelector('section.card-assignee .oc-sdk-popup') === null) {
    assigneeTrigger(root).click();
  }
}

export function assigneeOptionLabels(root: HTMLElement): string[] {
  return [
    ...root.querySelectorAll('section.card-assignee [role="option"] > .oc-sdk-option-label'),
  ].map((node) => node.textContent ?? '');
}

export function pickAssignee(root: HTMLElement, projectId: string): void {
  openAssignee(root);
  const labelId = root.querySelector('section.card-assignee .oc-sdk-field-label')?.id ?? '';
  if (!labelId.endsWith('-label')) {
    throw new Error(`assignee select label id unexpected: ${labelId}`);
  }
  const uid = labelId.slice(0, -'-label'.length);
  const targetId = `${uid}-${projectId}`;
  const option = [
    ...root.querySelectorAll<HTMLButtonElement>('section.card-assignee [role="option"]'),
  ].find((node) => node.id === targetId);
  if (!option) {
    throw new Error(`assignee option missing: ${projectId}`);
  }
  option.click();
}

export function assigneeButton(root: HTMLElement, label: string): HTMLButtonElement {
  const found = [...root.querySelectorAll<HTMLButtonElement>('section.card-assignee button')]
    .filter((node) => node.closest('.oc-sdk-select') === null)
    .find((node) => node.textContent === label);
  if (!found) {
    throw new Error(`assignee button missing: ${label}`);
  }
  return found;
}

export function assigneeButtons(root: HTMLElement): string[] {
  return [...root.querySelectorAll<HTMLButtonElement>('section.card-assignee button')]
    .filter((node) => node.closest('.oc-sdk-select') === null)
    .map((node) => node.textContent ?? '');
}

export function filterSection(root: HTMLElement): HTMLElement | null {
  return root.querySelector<HTMLElement>('section.board-filters');
}

export function searchInput(root: HTMLElement): HTMLInputElement {
  const node = root.querySelector<HTMLInputElement>(
    'section.board-filters .board-filters-search input.oc-sdk-input',
  );
  if (!node) {
    throw new Error('filter search input missing');
  }
  return node;
}

export function searchClearButton(root: HTMLElement): HTMLButtonElement {
  const node = root.querySelector<HTMLButtonElement>(
    'section.board-filters .board-filters-search button.oc-sdk-search-clear',
  );
  if (!node) {
    throw new Error('filter search clear button missing');
  }
  return node;
}

export function setSearch(root: HTMLElement, value: string): void {
  const input = searchInput(root);
  input.value = value;
  input.dispatchEvent(inputEvent());
}

export function blurSearch(root: HTMLElement): void {
  searchInput(root).dispatchEvent(new window.FocusEvent('blur'));
}

export function filterAssigneeTrigger(root: HTMLElement): HTMLButtonElement {
  const node = root.querySelector<HTMLButtonElement>(
    'section.board-filters .board-filters-assignee button.oc-sdk-trigger',
  );
  if (!node) {
    throw new Error('filter assignee trigger missing');
  }
  return node;
}

export function filterAssigneeTriggerText(root: HTMLElement): string {
  return (
    root.querySelector(
      'section.board-filters .board-filters-assignee button.oc-sdk-trigger .oc-sdk-trigger-value',
    )?.textContent ?? ''
  );
}

export function openFilterAssignee(root: HTMLElement): void {
  if (root.querySelector('section.board-filters .oc-sdk-popup') === null) {
    filterAssigneeTrigger(root).click();
  }
}

export function filterAssigneeOptionLabels(root: HTMLElement): string[] {
  return [
    ...root.querySelectorAll('section.board-filters [role="option"] > .oc-sdk-option-label'),
  ].map((node) => node.textContent ?? '');
}

export function pickFilterAssignee(root: HTMLElement, projectId: string): void {
  openFilterAssignee(root);
  const labelId =
    root.querySelector('section.board-filters .board-filters-assignee .oc-sdk-field-label')?.id ??
    '';
  if (!labelId.endsWith('-label')) {
    throw new Error(`filter assignee select label id unexpected: ${labelId}`);
  }
  const uid = labelId.slice(0, -'-label'.length);
  const targetId = `${uid}-${projectId}`;
  const option = [
    ...root.querySelectorAll<HTMLButtonElement>('section.board-filters [role="option"]'),
  ].find((node) => node.id === targetId);
  if (!option) {
    throw new Error(`filter assignee option missing: ${projectId}`);
  }
  option.click();
}

export function clearAssigneeFilterViaSelect(root: HTMLElement): void {
  pickFilterAssignee(root, ALL_PROJECTS_FILTER_OPTION_ID);
}

/** @deprecated Use clearAssigneeFilterViaSelect; clear buttons were removed from the filter bar. */
export function clearAssigneeFilterButton(_root: HTMLElement): null {
  return null;
}

export function showArchivedSwitch(root: HTMLElement): HTMLButtonElement {
  const node = root.querySelector<HTMLButtonElement>(
    'dialog.board-settings-dialog .board-settings-show-archived button[role="switch"]',
  );
  if (!node) {
    throw new Error('Show archived switch missing');
  }
  return node;
}

export function filterErrorText(root: HTMLElement): string | null {
  return root.querySelector('section.board-filters .board-filters-error')?.textContent ?? null;
}

export function filterHostErrorText(root: HTMLElement): string | null {
  return root.querySelector('section.board-filters .board-filters-host-error')?.textContent ?? null;
}

export function filterCurrentText(root: HTMLElement): string | null {
  return (
    root.querySelector('section.board-filters .board-filters-assignee-current')?.textContent ?? null
  );
}

export function dependencySection(root: HTMLElement): HTMLElement | null {
  return root.querySelector<HTMLElement>('section.card-dependencies');
}

export function parentDependencyItems(root: HTMLElement): HTMLElement[] {
  return [
    ...root.querySelectorAll<HTMLElement>(
      'section.card-dependencies .card-dependencies-parents .card-dependency-item',
    ),
  ];
}

export function childDependencyItems(root: HTMLElement): HTMLElement[] {
  return [
    ...root.querySelectorAll<HTMLElement>(
      'section.card-dependencies .card-dependencies-children .card-dependency-item',
    ),
  ];
}

export function parentDependencyTitles(root: HTMLElement): string[] {
  return parentDependencyItems(root).map(
    (item) => item.querySelector('.card-dependency-title')?.textContent ?? '',
  );
}

export function childDependencyTitles(root: HTMLElement): string[] {
  return childDependencyItems(root).map(
    (item) => item.querySelector('.card-dependency-title')?.textContent ?? '',
  );
}

export function addParentTrigger(root: HTMLElement): HTMLButtonElement {
  const node = root.querySelector<HTMLButtonElement>(
    'section.card-dependencies .card-dependencies-add button.oc-sdk-trigger',
  );
  if (!node) {
    throw new Error('add parent trigger missing');
  }
  return node;
}

export function addParentTriggerText(root: HTMLElement): string {
  return (
    root.querySelector(
      'section.card-dependencies .card-dependencies-add button.oc-sdk-trigger .oc-sdk-trigger-value',
    )?.textContent ?? ''
  );
}

export function openAddParent(root: HTMLElement): void {
  if (
    root.querySelector('section.card-dependencies .card-dependencies-add .oc-sdk-popup') === null
  ) {
    addParentTrigger(root).click();
  }
}

export function addParentOptionLabels(root: HTMLElement): string[] {
  return [
    ...root.querySelectorAll(
      'section.card-dependencies .card-dependencies-add [role="option"] > .oc-sdk-option-label',
    ),
  ].map((node) => node.textContent ?? '');
}

export function pickAddParent(root: HTMLElement, parentId: string): void {
  openAddParent(root);
  const labelId =
    root.querySelector('section.card-dependencies .card-dependencies-add .oc-sdk-field-label')
      ?.id ?? '';
  if (!labelId.endsWith('-label')) {
    throw new Error(`add parent select label id unexpected: ${labelId}`);
  }
  const uid = labelId.slice(0, -'-label'.length);
  const targetId = `${uid}-${parentId}`;
  const option = [
    ...root.querySelectorAll<HTMLButtonElement>(
      'section.card-dependencies .card-dependencies-add [role="option"]',
    ),
  ].find((node) => node.id === targetId);
  if (!option) {
    throw new Error(`add parent option missing: ${parentId}`);
  }
  option.click();
}

export function removeParentButton(root: HTMLElement, parentId: string): HTMLButtonElement {
  const item = parentDependencyItems(root).find((node) => node.dataset.dependencyId === parentId);
  const btn = item?.querySelector<HTMLButtonElement>('button') ?? null;
  if (!btn) {
    throw new Error(`remove parent button missing: ${parentId}`);
  }
  return btn;
}

export function removeChildButton(root: HTMLElement, childId: string): HTMLButtonElement {
  const item = childDependencyItems(root).find((node) => node.dataset.dependencyId === childId);
  const btn = item?.querySelector<HTMLButtonElement>('button') ?? null;
  if (!btn) {
    throw new Error(`remove child button missing: ${childId}`);
  }
  return btn;
}

export function dependencyErrorText(root: HTMLElement): string | null {
  return (
    root.querySelector('section.card-dependencies .card-dependencies-error')?.textContent ?? null
  );
}

export function tileChildProgressText(root: HTMLElement, cardId: string): string | null {
  return (
    cardNode(root, cardId).querySelector('.board-card-meta .board-card-children')?.textContent ??
    null
  );
}

export function eventsSection(root: HTMLElement): HTMLElement | null {
  return root.querySelector<HTMLElement>('section.card-events');
}

export function eventsTitleText(root: HTMLElement): string | null {
  return root.querySelector('section.card-events .card-events-title')?.textContent ?? null;
}

export function eventsEmptyText(root: HTMLElement): string | null {
  return root.querySelector('section.card-events .card-event-empty')?.textContent ?? null;
}

export function eventItems(root: HTMLElement): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>('section.card-events .card-event')];
}

export function eventSummaries(root: HTMLElement): string[] {
  return eventItems(root).map(
    (item) => item.querySelector('.card-event-summary')?.textContent ?? '',
  );
}

export function eventTimes(root: HTMLElement): HTMLTimeElement[] {
  return eventItems(root)
    .map((item) => item.querySelector<HTMLTimeElement>('time.card-event-time'))
    .filter((node): node is HTMLTimeElement => node !== null);
}

export function sessionSection(root: HTMLElement): HTMLElement | null {
  return root.querySelector<HTMLElement>('section.card-session');
}

export function sessionRow(root: HTMLElement): HTMLElement | null {
  return root.querySelector<HTMLElement>('section.card-session .card-session-row');
}

export function sessionButton(root: HTMLElement, label?: string): HTMLButtonElement {
  const buttons = [...root.querySelectorAll<HTMLButtonElement>('section.card-session button')];
  const found =
    label === undefined ? buttons[0] : buttons.find((node) => node.textContent === label);
  if (!found) {
    throw new Error(`session button missing: ${label ?? '(any)'}`);
  }
  return found;
}

export function sessionIdText(root: HTMLElement): string | null {
  return root.querySelector('section.card-session .card-session-id')?.textContent ?? null;
}

export function sessionNotes(root: HTMLElement): string[] {
  return [...root.querySelectorAll('section.card-session .card-session-note')].map(
    (node) => node.textContent ?? '',
  );
}

export function sessionErrorText(root: HTMLElement): string | null {
  return root.querySelector('section.card-session .card-session-error')?.textContent ?? null;
}
