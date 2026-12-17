import {
  BOARD_COLUMNS,
  type BlockType,
  type BoardState,
  COLUMN_BLOCKED,
  COLUMN_DONE,
  COLUMN_REVIEW,
  COLUMN_RUNNING,
  type ColumnId,
} from '../domain/index.ts';
interface BulkApplyHandlers {
  readonly onMoveCard: (cardId: string, columnId: ColumnId) => Promise<BoardState>;
  readonly onCompleteCard: (cardId: string, summary: string) => Promise<BoardState>;
  readonly onBlockCard: (
    cardId: string,
    reason: string,
    blockType: BlockType,
  ) => Promise<BoardState>;
  readonly onClearCardAssignee: (cardId: string) => Promise<BoardState>;
  readonly onSetCardAssignee: (cardId: string, projectId: string) => Promise<BoardState>;
  readonly onDeleteCard: (cardId: string) => Promise<BoardState>;
  readonly onDeleteCards: (cardIds: readonly string[]) => Promise<BoardState>;
}
import { openChromeConfirm } from './chromeConfirm.ts';
import {
  BULK_ALREADY_UNASSIGNED,
  BULK_BAR_CLASS,
  BULK_BLOCKED_REFUSE,
  BULK_CYCLE_REFUSE,
  BULK_SAME_SUMMARY_REFUSE,
  bulkMoveHasCycle,
  bulkMoveTopoOrder,
  bulkStatusRefuseWholeAction,
  type BulkFailure,
  type BulkSelection,
  formatBulkSelectionLabel,
  freezeBulkTargets,
  hiddenSelectedCount,
  isBulkBlockedSource,
} from './bulkCardActions.ts';

const COLUMN_ARCHIVED: ColumnId = BOARD_COLUMNS[7]?.id ?? 'archived';
const BULK_PANEL_CLASS = 'board-bulk-panel';
const CLEAR_PROJECT_OPTION = '';

let bulkPanelTitleSeq = 0;

function messageOf(reason: unknown): string {
  return reason instanceof Error ? reason.message : String(reason);
}

export type BulkProjectOption = { readonly id: string; readonly label: string };

export type BulkPanelDraft =
  | { readonly kind: 'status'; readonly columnId: string }
  | { readonly kind: 'project'; readonly projectId: string }
  | { readonly kind: 'complete'; readonly summaries: Readonly<Record<string, string>> }
  | { readonly kind: 'block'; readonly blockType: BlockType; readonly reason: string };

type BulkButtonVariant = 'default' | 'ghost' | 'destructive';

export interface BulkRunnerGlue {
  readonly root: HTMLElement;
  readonly state: BoardState;
  readonly handlers: BulkApplyHandlers | undefined;
  readonly selection: BulkSelection;
  readonly selectMode: boolean;
  readonly projectOptions: readonly BulkProjectOption[];
  readonly failures: BulkFailure[];
  readonly busy: boolean;
  readonly frozenTargets: readonly string[] | null;
  readonly alert: string | undefined;
  readonly panel: BulkPanelDraft | null;
  readonly setFailures: (failures: BulkFailure[]) => void;
  readonly setBusy: (busy: boolean) => void;
  readonly setFrozenTargets: (targets: readonly string[] | null) => void;
  readonly setAlert: (message: string | undefined) => void;
  readonly setPanel: (panel: BulkPanelDraft | null) => void;
  readonly exitSelectMode: () => void;
  readonly clearDetailIfRemoved: (cardId: string, board: BoardState) => void;
  readonly renderBoard: (board: BoardState) => void;
  readonly repaint: () => void;
}

function cardTitle(state: BoardState, cardId: string): string {
  return state.tasks.find((task) => task.id === cardId)?.title ?? cardId;
}

function clearBulkPanel(root: HTMLElement): void {
  root.querySelector(`.${BULK_PANEL_CLASS}`)?.remove();
}

function mountBulkPanel(glue: BulkRunnerGlue, title: string, draft: BulkPanelDraft): HTMLElement {
  clearBulkPanel(glue.root);
  glue.setAlert(undefined);
  glue.setPanel(draft);
  bulkPanelTitleSeq += 1;
  const titleId = `board-bulk-panel-title-${String(bulkPanelTitleSeq)}`;
  const panel = document.createElement('div');
  panel.className = BULK_PANEL_CLASS;
  panel.setAttribute('data-chrome-overlay', '');
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-labelledby', titleId);
  const heading = document.createElement('div');
  heading.id = titleId;
  heading.className = 'board-bulk-panel-title';
  heading.textContent = title;
  panel.append(heading);
  glue.root.append(panel);
  return panel;
}

function dismissBulkPanel(glue: BulkRunnerGlue): void {
  clearBulkPanel(glue.root);
  glue.setPanel(null);
  glue.setAlert(undefined);
}

function bulkAlertElement(host: HTMLElement): HTMLElement | null {
  for (const child of host.children) {
    if (child instanceof HTMLElement && child.classList.contains('board-bulk-alert')) {
      return child;
    }
  }
  return null;
}

function renderBulkAlert(host: HTMLElement, message: string): void {
  const existing = bulkAlertElement(host);
  const alert = existing ?? document.createElement('div');
  alert.className = 'board-bulk-alert';
  alert.setAttribute('role', 'alert');
  alert.textContent = message;
  if (existing === null) {
    host.append(alert);
  }
}

function showBulkAlert(glue: BulkRunnerGlue, message: string): void {
  glue.setAlert(message);
  const panel = glue.root.querySelector(`.${BULK_PANEL_CLASS}`);
  if (panel instanceof HTMLElement) {
    renderBulkAlert(panel, message);
  }
}

function focusBulkPanel(panel: HTMLElement): void {
  const target = panel.querySelector<HTMLElement>('textarea, select, input, button');
  target?.focus();
}

function restoreBulkDraft(panel: HTMLElement, draft: BulkPanelDraft): void {
  if (draft.kind === 'status') {
    const select = panel.querySelector<HTMLSelectElement>('select[data-bulk-field="column"]');
    if (select !== null && select.value !== draft.columnId) {
      select.value = draft.columnId;
    }
    return;
  }
  if (draft.kind === 'complete') {
    for (const area of panel.querySelectorAll<HTMLTextAreaElement>('textarea[data-card-id]')) {
      const cardId = area.dataset.cardId;
      if (cardId === undefined) {
        continue;
      }
      const value = draft.summaries[cardId];
      if (value !== undefined && area.value !== value) {
        area.value = value;
      }
    }
    return;
  }
  if (draft.kind === 'block') {
    const typeSelect = panel.querySelector<HTMLSelectElement>(
      'select[data-bulk-field="block-type"]',
    );
    if (typeSelect !== null && typeSelect.value !== draft.blockType) {
      typeSelect.value = draft.blockType;
    }
    const reason = panel.querySelector<HTMLTextAreaElement>('textarea[data-bulk-field="reason"]');
    if (reason !== null && reason.value !== draft.reason) {
      reason.value = draft.reason;
    }
    return;
  }
  if (draft.kind === 'project') {
    const select = panel.querySelector<HTMLSelectElement>('select[data-bulk-field="project"]');
    if (select !== null && select.value !== draft.projectId) {
      select.value = draft.projectId;
    }
  }
}

function reattachBulkPanel(glue: BulkRunnerGlue): void {
  const draft = glue.panel;
  if (draft === null) {
    return;
  }
  const parked = glue.root.querySelector(`.board-overlay-park .${BULK_PANEL_CLASS}`);
  if (!(parked instanceof HTMLElement)) {
    return;
  }
  glue.root.append(parked);
  restoreBulkDraft(parked, draft);
  const message = glue.alert;
  if (message !== undefined) {
    renderBulkAlert(parked, message);
  }
}

function rememberCompleteDraft(glue: BulkRunnerGlue, cardId: string, value: string): void {
  const current = glue.panel;
  if (current === null || current.kind !== 'complete') {
    return;
  }
  glue.setPanel({
    kind: 'complete',
    summaries: { ...current.summaries, [cardId]: value },
  });
}

function rememberBlockDraft(glue: BulkRunnerGlue, blockType: BlockType, reason: string): void {
  glue.setPanel({ kind: 'block', blockType, reason });
}

function bulkActionButton(
  label: string,
  variant: BulkButtonVariant,
  disabled: boolean,
  onClick: () => void,
): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'oc-sdk oc-sdk-btn';
  button.dataset.variant = variant;
  button.textContent = label;
  button.disabled = disabled;
  button.addEventListener('click', onClick);
  return button;
}

function appendCancel(panel: HTMLElement, glue: BulkRunnerGlue): void {
  panel.append(
    bulkActionButton('Cancel', 'ghost', false, () => {
      dismissBulkPanel(glue);
    }),
  );
}

export function paintBulkBar(glue: BulkRunnerGlue): void {
  if (glue.selection.size() === 0 && !glue.selectMode) {
    return;
  }
  const bar = document.createElement('div');
  bar.className = BULK_BAR_CLASS;
  const label = document.createElement('span');
  label.className = 'board-bulk-selection-label';
  const hidden = hiddenSelectedCount(glue.state, new Set(glue.selection.listIds()));
  label.textContent = formatBulkSelectionLabel(glue.selection.size(), hidden);
  bar.append(label);
  const addButton = (
    buttonLabel: string,
    variant: BulkButtonVariant,
    onClick: () => void,
  ): void => {
    bar.append(bulkActionButton(buttonLabel, variant, glue.busy, onClick));
  };
  addButton('Clear selection', 'ghost', () => {
    dismissBulkPanel(glue);
    glue.selection.clear();
    glue.setFrozenTargets(null);
    glue.setFailures([]);
    glue.exitSelectMode();
    glue.repaint();
  });
  if (glue.selection.size() > 0) {
    addButton('Change status', 'default', () => promptBulkStatus(glue));
    addButton('Archive', 'ghost', () => {
      void runBulkArchive(glue);
    });
    addButton('Change project', 'ghost', () => promptBulkProject(glue));
    addButton('Delete', 'destructive', () => {
      void runBulkDelete(glue);
    });
  }
  const failures = glue.failures;
  if (failures.length > 0) {
    const list = document.createElement('ul');
    list.className = 'board-bulk-failures';
    for (const failure of failures) {
      const item = document.createElement('li');
      item.textContent = `${cardTitle(glue.state, failure.cardId)}: ${failure.message}`;
      list.append(item);
    }
    bar.append(list);
  }
  if (glue.panel === null && glue.alert !== undefined) {
    renderBulkAlert(bar, glue.alert);
  }
  glue.root.append(bar);
  reattachBulkPanel(glue);
}

function beginBulkBatch(glue: BulkRunnerGlue): readonly string[] {
  const frozen = freezeBulkTargets(glue.state, new Set(glue.selection.listIds()));
  glue.setFailures([...frozen.failures]);
  const targets = [...frozen.targets];
  glue.setFrozenTargets(targets);
  return targets;
}

async function runBulkSequential(
  glue: BulkRunnerGlue,
  targets: readonly string[],
  applyOne: (cardId: string, board: BoardState) => Promise<BoardState>,
): Promise<void> {
  const handlers = glue.handlers;
  if (handlers === undefined) {
    return;
  }
  glue.setBusy(true);
  glue.repaint();
  let board = glue.state;
  const failures = [...glue.failures];
  for (const cardId of targets) {
    if (!board.tasks.some((task) => task.id === cardId)) {
      failures.push({ cardId, message: `Card not found: ${cardId}` });
      continue;
    }
    try {
      board = await applyOne(cardId, board);
      glue.clearDetailIfRemoved(cardId, board);
      glue.renderBoard(board);
    } catch (reason: unknown) {
      failures.push({ cardId, message: messageOf(reason) });
    }
  }
  glue.setFailures(failures);
  glue.setBusy(false);
  glue.setFrozenTargets(null);
  glue.repaint();
}

function promptBulkStatus(glue: BulkRunnerGlue): void {
  const panel = mountBulkPanel(glue, 'Move selected cards', { kind: 'status', columnId: '' });
  const field = document.createElement('label');
  field.className = 'board-bulk-panel-field';
  const caption = document.createElement('span');
  caption.textContent = 'Column';
  const select = document.createElement('select');
  select.dataset.bulkField = 'column';
  select.setAttribute('aria-label', 'Move selected cards to column');
  const placeholder = document.createElement('option');
  placeholder.value = '';
  placeholder.textContent = 'Choose column';
  select.append(placeholder);
  for (const column of BOARD_COLUMNS) {
    if (column.id === COLUMN_RUNNING || column.id === COLUMN_REVIEW) {
      continue;
    }
    const option = document.createElement('option');
    option.value = column.id;
    option.textContent = column.title;
    select.append(option);
  }
  field.append(caption, select);
  panel.append(field);
  select.addEventListener('change', () => {
    const current = glue.panel;
    if (current === null || current.kind !== 'status') {
      return;
    }
    glue.setPanel({ kind: 'status', columnId: select.value });
  });
  panel.append(
    bulkActionButton('Apply', 'default', false, () => {
      const raw = select.value.trim();
      if (raw === '') {
        return;
      }
      applyBulkStatus(glue, raw as ColumnId);
    }),
  );
  appendCancel(panel, glue);
  focusBulkPanel(panel);
}

function applyBulkStatus(glue: BulkRunnerGlue, columnId: ColumnId): void {
  const whole = bulkStatusRefuseWholeAction(columnId);
  if (whole !== undefined) {
    glue.setAlert(whole);
    glue.repaint();
    return;
  }
  clearBulkPanel(glue.root);
  glue.setPanel(null);
  glue.setAlert(undefined);
  const targets = beginBulkBatch(glue);
  if (columnId === COLUMN_DONE) {
    promptBulkComplete(glue, targets);
    return;
  }
  if (columnId === COLUMN_BLOCKED) {
    promptBulkBlock(glue, targets);
    return;
  }
  const ordered = columnId === COLUMN_ARCHIVED ? targets : bulkMoveTopoOrder(glue.state, targets);
  if (bulkMoveHasCycle(glue.state, ordered)) {
    const failures = [...glue.failures];
    for (const cardId of ordered) {
      failures.push({ cardId, message: BULK_CYCLE_REFUSE });
    }
    glue.setFailures(failures);
    glue.setFrozenTargets(null);
    glue.repaint();
    return;
  }
  void runBulkMove(glue, ordered, columnId);
}

async function runBulkMove(
  glue: BulkRunnerGlue,
  targets: readonly string[],
  columnId: ColumnId,
): Promise<void> {
  const handlers = glue.handlers;
  if (handlers === undefined) {
    return;
  }
  await runBulkSequential(glue, targets, async (cardId, board) => {
    const card = board.tasks.find((task) => task.id === cardId);
    if (card === undefined) {
      throw new Error(`Card not found: ${cardId}`);
    }
    if (isBulkBlockedSource(card, columnId)) {
      throw new Error(BULK_BLOCKED_REFUSE);
    }
    return handlers.onMoveCard(cardId, columnId);
  });
}

function emptySummaries(targets: readonly string[]): Record<string, string> {
  const summaries: Record<string, string> = {};
  for (const cardId of targets) {
    summaries[cardId] = '';
  }
  return summaries;
}

function promptBulkComplete(glue: BulkRunnerGlue, targets: readonly string[]): void {
  const panel = mountBulkPanel(glue, 'Complete selected cards', {
    kind: 'complete',
    summaries: emptySummaries(targets),
  });
  const fields = new Map<string, HTMLTextAreaElement>();
  for (const cardId of targets) {
    const field = document.createElement('label');
    field.className = 'board-bulk-panel-field';
    const caption = document.createElement('span');
    caption.textContent = `Summary — ${cardTitle(glue.state, cardId)}`;
    const area = document.createElement('textarea');
    area.dataset.cardId = cardId;
    area.setAttribute('aria-label', `Completion summary for ${cardTitle(glue.state, cardId)}`);
    area.addEventListener('input', () => {
      rememberCompleteDraft(glue, cardId, area.value);
    });
    field.append(caption, area);
    panel.append(field);
    fields.set(cardId, area);
  }
  const confirm = bulkActionButton('Confirm complete', 'default', false, () => {
    const summaries = new Map<string, string>();
    const seen = new Set<string>();
    for (const cardId of targets) {
      const value = fields.get(cardId)?.value.trim() ?? '';
      if (value === '') {
        showBulkAlert(glue, `Summary required for ${cardTitle(glue.state, cardId)}`);
        return;
      }
      if (seen.has(value)) {
        showBulkAlert(glue, BULK_SAME_SUMMARY_REFUSE);
        return;
      }
      seen.add(value);
      summaries.set(cardId, value);
    }
    dismissBulkPanel(glue);
    void runBulkComplete(glue, targets, summaries);
  });
  panel.append(confirm);
  appendCancel(panel, glue);
  focusBulkPanel(panel);
}

async function runBulkComplete(
  glue: BulkRunnerGlue,
  targets: readonly string[],
  summaries: ReadonlyMap<string, string>,
): Promise<void> {
  const handlers = glue.handlers;
  if (handlers === undefined) {
    return;
  }
  await runBulkSequential(glue, targets, (cardId) => {
    const summary = summaries.get(cardId);
    if (summary === undefined) {
      throw new Error('Missing completion summary');
    }
    return handlers.onCompleteCard(cardId, summary);
  });
}

function promptBulkBlock(glue: BulkRunnerGlue, targets: readonly string[]): void {
  const panel = mountBulkPanel(glue, 'Block selected cards', {
    kind: 'block',
    blockType: 'needs_input',
    reason: '',
  });
  const typeField = document.createElement('label');
  typeField.className = 'board-bulk-panel-field';
  const typeCaption = document.createElement('span');
  typeCaption.textContent = 'Block type';
  const typeSelect = document.createElement('select');
  typeSelect.dataset.bulkField = 'block-type';
  typeSelect.setAttribute('aria-label', 'Block type for selected cards');
  for (const [id, label] of [
    ['needs_input', 'Needs input'],
    ['dependency', 'Dependency'],
    ['capability', 'Capability'],
  ] as const) {
    const option = document.createElement('option');
    option.value = id;
    option.textContent = label;
    typeSelect.append(option);
  }
  typeField.append(typeCaption, typeSelect);
  panel.append(typeField);
  const reasonField = document.createElement('label');
  reasonField.className = 'board-bulk-panel-field';
  const reasonCaption = document.createElement('span');
  reasonCaption.textContent = 'Block reason';
  const reason = document.createElement('textarea');
  reason.dataset.bulkField = 'reason';
  reason.setAttribute('aria-label', 'Block reason for selected cards');
  const remember = (): void => {
    rememberBlockDraft(glue, typeSelect.value as BlockType, reason.value);
  };
  typeSelect.addEventListener('change', remember);
  reason.addEventListener('input', remember);
  reasonField.append(reasonCaption, reason);
  panel.append(reasonField);
  const confirm = bulkActionButton('Confirm block', 'default', false, () => {
    const blockType = typeSelect.value as BlockType;
    const draft = reason.value.trim();
    if (draft === '') {
      showBulkAlert(glue, 'Block reason is required');
      return;
    }
    dismissBulkPanel(glue);
    void runBulkBlock(glue, targets, blockType, draft);
  });
  panel.append(confirm);
  appendCancel(panel, glue);
  focusBulkPanel(panel);
}

async function runBulkBlock(
  glue: BulkRunnerGlue,
  targets: readonly string[],
  blockType: BlockType,
  reason: string,
): Promise<void> {
  const handlers = glue.handlers;
  if (handlers === undefined) {
    return;
  }
  await runBulkSequential(glue, targets, (cardId) =>
    handlers.onBlockCard(cardId, reason, blockType),
  );
}

async function runBulkArchive(glue: BulkRunnerGlue): Promise<void> {
  dismissBulkPanel(glue);
  const targets = beginBulkBatch(glue);
  const titles = targets.map((cardId) => cardTitle(glue.state, cardId));
  const accepted = await openChromeConfirm(glue.root, {
    title: 'Archive cards',
    body: 'Archived cards can be restored.',
    names: titles,
    confirmLabel: 'Archive',
    destructive: false,
  });
  if (!accepted) {
    glue.setFrozenTargets(null);
    return;
  }
  void runBulkMove(glue, targets, COLUMN_ARCHIVED);
}

function promptBulkProject(glue: BulkRunnerGlue): void {
  const panel = mountBulkPanel(glue, 'Change project for selected cards', {
    kind: 'project',
    projectId: CLEAR_PROJECT_OPTION,
  });
  const field = document.createElement('label');
  field.className = 'board-bulk-panel-field';
  const caption = document.createElement('span');
  caption.textContent = 'Project';
  const select = document.createElement('select');
  select.dataset.bulkField = 'project';
  select.setAttribute('aria-label', 'Assignee project for selected cards');
  select.addEventListener('change', () => {
    glue.setPanel({ kind: 'project', projectId: select.value });
  });
  const clearOption = document.createElement('option');
  clearOption.value = CLEAR_PROJECT_OPTION;
  clearOption.textContent = 'Clear assignee';
  select.append(clearOption);
  for (const project of glue.projectOptions) {
    const option = document.createElement('option');
    option.value = project.id;
    option.textContent = project.label;
    select.append(option);
  }
  field.append(caption, select);
  panel.append(field);
  const confirm = bulkActionButton('Apply project', 'default', false, () => {
    const projectId = select.value;
    dismissBulkPanel(glue);
    applyBulkProject(glue, projectId);
  });
  panel.append(confirm);
  appendCancel(panel, glue);
  focusBulkPanel(panel);
}

function applyBulkProject(glue: BulkRunnerGlue, projectId: string): void {
  const targets = beginBulkBatch(glue);
  if (projectId === CLEAR_PROJECT_OPTION) {
    void runBulkSequential(glue, targets, async (cardId, board) => {
      const card = board.tasks.find((task) => task.id === cardId);
      if (card?.assigneeProjectId === undefined) {
        throw new Error(BULK_ALREADY_UNASSIGNED);
      }
      return glue.handlers?.onClearCardAssignee(cardId) ?? board;
    });
    return;
  }
  void runBulkSequential(
    glue,
    targets,
    (cardId) => glue.handlers?.onSetCardAssignee(cardId, projectId) ?? Promise.resolve(glue.state),
  );
}

async function runBulkDelete(glue: BulkRunnerGlue): Promise<void> {
  dismissBulkPanel(glue);
  const targets = beginBulkBatch(glue);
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
  const handlers = glue.handlers;
  if (handlers === undefined) {
    return;
  }
  glue.setBusy(true);
  glue.repaint();
  const failures = [...glue.failures];
  try {
    const board = await handlers.onDeleteCards(targets);
    for (const cardId of targets) {
      glue.clearDetailIfRemoved(cardId, board);
    }
    glue.renderBoard(board);
  } catch (reason: unknown) {
    failures.push({
      cardId: targets[0] ?? 'batch',
      message: messageOf(reason),
    });
  }
  glue.setFailures(failures);
  glue.setBusy(false);
  glue.setFrozenTargets(null);
  glue.repaint();
}
