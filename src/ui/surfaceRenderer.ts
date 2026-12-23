import type { GuestProject } from '@openchamber/sdk';
import {
  type ButtonHandle,
  mountButton,
  mountSelect,
  mountText,
  mountTextField,
  type SelectHandle,
  type SelectProps,
} from '@openchamber/sdk/ui';
import {
  type BlockType,
  BOARD_COLUMNS,
  type BoardEvent,
  type BoardState,
  type CardComment,
  COLUMN_BLOCKED,
  COLUMN_REVIEW,
  COLUMN_RUNNING,
  type ColumnId,
  type CompletionHandoff,
  cardHasBlockMemory,
  cardHasOpenRunAttempt,
  cardShowsFromReviewFlag,
  cardsInColumn,
  childProgressOf,
  columnPlacementTargets,
  columnTitle,
  explainDispatchIdle,
  formatPriority,
  hasLiveSession,
  hotspotPathFromCommentText,
  hotspotPathsForCardActions,
  isBoardArchived,
  moveNeedsConfirmation,
  NO_TENANT_FILTER_OPTION_ID,
  parentCardsOf,
  type SetBoardFiltersInput,
  type TaskCard,
  visibleCardsInColumn,
  visibleColumns,
} from '../domain/index.ts';
import type { ProjectsState } from '../host/projects.ts';
import {
  type DispatcherSettingsDrafts,
  draftsFromBoard,
  parseDispatcherSettingsDrafts,
} from './boardDispatcherSettings.ts';
import {
  type BoardFiltersCallbacks,
  type BoardFiltersErrors,
  type BoardFiltersUi,
  type BoardFiltersView,
  disposeBoardFilters,
  mountBoardFilters,
  syncBoardFilters,
} from './boardFilters.ts';
import {
  BOARD_COLUMN_SELECT_ALL_CLASS,
  BULK_CHECKBOX_CLASS,
  type BulkFailure,
  BulkSelection,
  columnSelectAllState,
  toggleColumnSelectAll,
} from './bulkCardActions.ts';
import { type BulkPanelDraft, paintBulkBar } from './bulkCardRunner.ts';
import { type DependencyBusy, mountCardDependencies } from './cardDependencies.ts';
import { mountCardEvents } from './cardEvents.ts';
import { openChromeConfirm } from './chromeConfirm.ts';
import {
  datetimeLocalValueToIso,
  formatDisplayTime,
  isoToDatetimeLocalValue,
} from './formatTime.ts';
import { renderMarkdown } from './markdownView.ts';
import {
  emptySwarmDraft,
  mountSwarmTemplateControl,
  type SwarmTemplateDraft,
} from './swarmTemplateForm.ts';

export interface CardEditInput {
  readonly title: string;
  readonly description: string;
  readonly priorityText: string;
  readonly tenant?: string | null;
  readonly skills?: readonly string[] | null;
  readonly model?: string | null;
  readonly modelProvider?: string | null;
  readonly goal?: boolean | null;
  readonly goalMoveLimit?: number | null;
  readonly prCompletionContract?: string | null;
}

export interface StartCardSessionOutcome {
  readonly board: BoardState;
  readonly warning?: string;
}

export interface BoardHandlers {
  onCreateCard(columnId: ColumnId, title: string): Promise<BoardState>;
  onUpdateCard(cardId: string, input: CardEditInput): Promise<BoardState>;
  onMoveCard(cardId: string, columnId: ColumnId): Promise<BoardState>;
  onCompleteCard(cardId: string, summary: string, handoff?: CompletionHandoff): Promise<BoardState>;
  onBlockCard(cardId: string, reason: string, blockType: BlockType): Promise<BoardState>;
  onUnblockCard(cardId: string): Promise<BoardState>;
  onRequestReview(cardId: string, summary: string): Promise<BoardState>;
  onApproveReview(cardId: string, summary: string | undefined): Promise<BoardState>;
  onRejectReview(
    cardId: string,
    columnId: 'triage' | 'todo' | 'ready',
    reason: string,
  ): Promise<BoardState>;
  onAddComment(cardId: string, text: string): Promise<BoardState>;
  onEnsureHotspotFileCard(
    path: string,
  ): Promise<{ readonly board: BoardState; readonly cardId: string }>;
  onSetUserLabel(label: string): Promise<BoardState>;
  onSetCardAssignee(cardId: string, projectId: string): Promise<BoardState>;
  onClearCardAssignee(cardId: string): Promise<BoardState>;
  onLinkCardParent(childId: string, parentId: string): Promise<BoardState>;
  onUnlinkCardParent(childId: string, parentId: string): Promise<BoardState>;
  onSetBoardFilters(input: SetBoardFiltersInput): Promise<BoardState>;
  onSetBoardDispatcherSettings(input: {
    readonly maxConcurrentRunning: number | null;
    readonly maxConcurrentRunningPerProject: number | null;
    readonly dispatchFailureLimit: number | null;
    readonly waitingInputPollSeconds: number | null;
    readonly idleTicksBeforeReview: number | null;
    readonly hostCallTimeoutMs: number | null;
    readonly nudgeMaxAttempts: number | null;
    readonly maxAttachmentBytes: number | null;
    readonly defaultProjectId: string | null;
    readonly reviewPolicy: 'human' | 'auto-approve' | 'agent-review' | null;
    readonly agentAskPolicy: 'stop' | 'auto-answer' | null;
    readonly agentPermissionDecision: 'allow' | 'deny' | null;
    readonly agentQuestionMessage: string | null;
  }): Promise<BoardState>;
  onApplyAutonomyProfile(): Promise<BoardState>;
  onSetCardSchedule(cardId: string, scheduledAtIso: string | null): Promise<BoardState>;
  onTriageSpecify(cardId: string): Promise<void>;
  onTriageDecompose(cardId: string): Promise<void>;
  onApplySwarmTemplate(input: {
    readonly rootTitle: string;
    readonly rootDescription: string;
    readonly workers: ReadonlyArray<{ readonly title: string; readonly projectName: string }>;
    readonly verifier: { readonly title: string; readonly projectName: string };
    readonly assembler: { readonly title: string; readonly projectName: string };
  }): Promise<BoardState>;
  onStartCardSession(cardId: string): Promise<StartCardSessionOutcome>;
  onOpenCardSession(cardId: string): Promise<void>;
  onOpenUrl(url: string): Promise<void>;
  onDeleteCard(cardId: string): Promise<BoardState>;
  onDeleteCards(cardIds: readonly string[]): Promise<BoardState>;
  onAttachCardFile?(
    cardId: string,
    input: { readonly name: string; readonly contentBase64: string },
  ): Promise<BoardState>;
  onRemoveCardAttachment?(cardId: string, attachmentId: string): Promise<BoardState>;
  onDownloadCardAttachment?(cardId: string, attachmentId: string): Promise<void>;
}

export type BoardSummary = {
  readonly slug: string;
  readonly name: string;
  readonly description: string;
} & Parameters<typeof isBoardArchived>[0];

function syncNativeBoardPicker(
  select: HTMLSelectElement,
  boards: ReadonlyArray<BoardSummary>,
  selectedSlug: string,
): void {
  select.replaceChildren();
  for (const board of boards.filter((item) => !isBoardArchived(item))) {
    const option = document.createElement('option');
    option.value = board.slug;
    option.textContent = board.name;
    option.selected = board.slug === selectedSlug;
    select.append(option);
  }
}

export interface BoardLifecycleHandlers {
  readonly onSelectBoard?: (slug: string) => void;
  readonly onCreateBoard?: (input: {
    slug: string;
    name: string;
    description: string;
  }) => Promise<void>;
  readonly onRenameBoard?: (input: { name: string; description: string }) => Promise<void>;
  readonly onArchiveBoard?: () => Promise<void>;
  readonly onRestoreBoard?: (slug: string) => Promise<void>;
}

interface Disposable {
  dispose(): void;
}

interface FormState {
  readonly formId: number;
  readonly columnId: ColumnId;
  draft: string;
  error: string | undefined;
  busy: boolean;
}

interface AssigneeView {
  readonly section: HTMLElement;
  readonly row: HTMLElement;
  selectHandle: SelectHandle;
}

interface SessionView {
  readonly section: HTMLElement;
  readonly buttonHandle: ButtonHandle | null;
}

interface DetailState {
  readonly detailId: number;
  readonly cardId: string;
  mode: 'view' | 'edit';
  titleDraft: string;
  descriptionDraft: string;
  priorityDraft: string;
  tenantDraft: string;
  skillsDraft: string;
  modelDraft: string;
  modelProviderDraft: string;
  goalDraft: boolean;
  goalMoveLimitDraft: string;
  goalTouched: boolean;
  goalMoveLimitTouched: boolean;
  error: string | undefined;
  busy: boolean;
  assigneeBusy: 'assign' | 'clear' | null;
  assigneeError: string | undefined;
  sessionBusy: 'start' | 'open' | null;
  sessionError: string | undefined;
  sessionWarning: string | undefined;
  dependencyBusy: DependencyBusy;
  dependencyError: string | undefined;
  commentDraft: string;
  commentError: string | undefined;
  commentBusy: boolean;
  hotspotFileBusy: boolean;
  hotspotFileError: string | undefined;
  nameEditing: boolean;
  nameDraft: string;
  nameError: string | undefined;
  nameBusy: boolean;
  blockBusy: boolean;
  triageBusy: boolean;
  triageError: string | undefined;
  triageNotice: string | undefined;
  scheduleBusy: boolean;
  scheduleDraft: string;
  scheduleError: string | undefined;
  attachmentBusy: boolean;
  attachmentError: string | undefined;
  agentSettingsOpen: boolean;
  scheduleOpen: boolean;
  dependenciesOpen: boolean;
  attachmentsOpen: boolean;
  eventsOpen: boolean;
}

interface BlockState {
  readonly blockId: number;
  readonly cardId: string;
  blockType: BlockType;
  draftReason: string;
  error: string | undefined;
  busy: boolean;
}

interface CompleteState {
  readonly completeId: number;
  readonly cardId: string;
  draftSummary: string;
  draftChangedFiles: string;
  draftHowVerified: string;
  draftRemainingRisk: string;
  error: string | undefined;
  busy: boolean;
}

interface MoveState {
  readonly moveId: number;
  readonly cardId: string;
  readonly columnId: ColumnId;
  shown: boolean;
  error: string | undefined;
  busy: boolean;
}

type ReviewRejectColumnId = 'triage' | 'todo' | 'ready';

const REVIEW_REJECT_COLUMNS: readonly ReviewRejectColumnId[] = ['triage', 'todo', 'ready'];

interface ReviewState {
  readonly reviewId: number;
  readonly cardId: string;
  readonly action: 'request' | 'approve' | 'reject';
  readonly targetColumnId?: ReviewRejectColumnId;
  draft: string;
  error: string | undefined;
  busy: boolean;
}

function isReviewRejectColumn(columnId: ColumnId): columnId is ReviewRejectColumnId {
  return (REVIEW_REJECT_COLUMNS as readonly ColumnId[]).includes(columnId);
}

function reviewPromptHeading(review: ReviewState): string {
  if (review.action === 'request') {
    return 'Request review';
  }
  if (review.action === 'approve') {
    return 'Approve';
  }
  if (review.targetColumnId === undefined) {
    return '';
  }
  return columnTitle(review.targetColumnId);
}

function reviewPromptCaption(action: ReviewState['action']): string {
  if (action === 'request') {
    return 'Work report (required)';
  }
  if (action === 'approve') {
    return 'Approval note (optional)';
  }
  return 'Remarks (required)';
}

function reviewPromptConfirmLabel(action: ReviewState['action']): string {
  if (action === 'request') {
    return 'Confirm review';
  }
  if (action === 'approve') {
    return 'Confirm approve';
  }
  return 'Confirm send';
}

interface LifecycleDraft {
  mode: 'create' | 'rename';
  slug: string;
  name: string;
  description: string;
  error?: string;
}

interface SwarmUiState {
  draft: SwarmTemplateDraft;
  step: number;
  error: string;
  busy: boolean;
}

type GateKind = 'complete' | 'block' | 'review';

// Visible rows of the description editor (layout only, not an input cap).
const DESCRIPTION_ROWS = 8;

// Visible rows of the comment input (layout only, not an input cap).
const COMMENT_ROWS = 3;

// Shown beside Priority in edit mode. Empty is unset; a value must be a positive integer.
const PRIORITY_FIELD_HELPER = 'Empty means none. A set value must be a positive integer.';

// Private drag type: keeps the card id from being dropped as text and foreign drags from matching.
const DRAG_DATA_TYPE = 'application/x-kanban-card';
const DRAG_EFFECT = 'move';

// State classes the stylesheet keys on while a card is dragged over a column.
const DRAGGING_CLASS = 'is-dragging';
const DROP_TARGET_CLASS = 'is-drop-target';

const HEADING_ID_PREFIX = 'board-column-heading-';
const BOARD_LABEL = 'Kanban board';
const SWITCHER_LABEL = 'Columns';
const MOVE_LABEL = 'Move to';
const MOVE_PLACEHOLDER = 'Choose column';
const ESCAPE_KEY = 'Escape';

function messageOf(reason: unknown): string {
  return reason instanceof Error ? reason.message : String(reason);
}

function childProgressLabel(closed: number, total: number): string {
  return `${String(closed)}/${String(total)} children`;
}

function handoffFieldLabel(key: string): string {
  const words = key.replace(/([a-z0-9])([A-Z])/g, '$1 $2').split(' ');
  return words
    .map((word, index) => {
      const lower = word.toLowerCase();
      if (index === 0 && lower.length > 0) {
        return `${lower.charAt(0).toUpperCase()}${lower.slice(1)}`;
      }
      return lower;
    })
    .join(' ');
}

function handoffFieldValue(value: unknown): string | undefined {
  if (typeof value === 'string') {
    return value;
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  return undefined;
}

function handoffLines(handoff: CompletionHandoff): string[] {
  const lines: string[] = [];
  for (const [key, value] of Object.entries(handoff)) {
    const text = handoffFieldValue(value);
    if (text !== undefined) {
      lines.push(`${handoffFieldLabel(key)}: ${text}`);
    }
  }
  return lines;
}

// Collapses the current children of a section behind a summary. The section keeps its class.
function wrapElementChildren(
  section: HTMLElement,
  summaryText: string,
  open: boolean,
  onToggle: (open: boolean) => void,
): void {
  const existing = [...section.childNodes];
  const details = document.createElement('details');
  details.className = 'card-section-disclosure';
  details.open = open;
  const summary = document.createElement('summary');
  summary.className = 'card-section-disclosure-summary';
  summary.textContent = summaryText;
  details.append(summary);
  for (const node of existing) {
    details.append(node);
  }
  details.addEventListener('toggle', () => {
    onToggle(details.open);
  });
  section.append(details);
}

// happy-dom tests do not install the HTMLDialogElement global, so tagName is the guard.
function isDialog(node: Element): node is HTMLDialogElement {
  return node.tagName === 'DIALOG';
}

function isBoardActionsMenuOpen(menu: HTMLElement): boolean {
  const panel = menu.querySelector('.board-actions-dropdown');
  return panel instanceof HTMLElement && !panel.hidden;
}

function setBoardActionsMenuOpen(menu: HTMLElement, open: boolean): void {
  const toggle = menu.querySelector<HTMLButtonElement>('.board-actions-open');
  const panel = menu.querySelector<HTMLElement>('.board-actions-dropdown');
  if (panel === null) {
    return;
  }
  panel.hidden = !open;
  toggle?.setAttribute('aria-expanded', open ? 'true' : 'false');
  if (open) {
    menu.setAttribute('data-chrome-overlay', '');
  } else {
    menu.removeAttribute('data-chrome-overlay');
  }
}

function closeEnclosingActionsDialog(node: HTMLElement): void {
  const menu = node.closest('.board-actions-menu');
  if (menu instanceof HTMLElement && isBoardActionsMenuOpen(menu)) {
    setBoardActionsMenuOpen(menu, false);
  }
}

function markMenuItem(button: HTMLButtonElement): void {
  button.setAttribute('role', 'menuitem');
}

function chromeActionButton(
  label: string,
  variant: 'default' | 'ghost',
  type: 'button' | 'submit' = 'button',
): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = type;
  button.className = 'oc-sdk oc-sdk-btn';
  button.dataset.variant = variant;
  button.textContent = label;
  return button;
}

const SELECT_CHEVRON_PATH = 'M12 13.172l4.95-4.95 1.414 1.414L12 16 5.636 9.636 7.05 8.222z';

function chromeSelectTrigger(label: string, extraClass: string): HTMLButtonElement {
  const trigger = document.createElement('button');
  trigger.type = 'button';
  trigger.className = `oc-sdk oc-sdk-trigger ${extraClass}`;
  const value = document.createElement('span');
  value.className = 'oc-sdk-trigger-value';
  value.textContent = label;
  const chevron = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  chevron.setAttribute('viewBox', '0 0 24 24');
  chevron.setAttribute('width', '14');
  chevron.setAttribute('height', '14');
  chevron.setAttribute('aria-hidden', 'true');
  chevron.setAttribute('fill', 'currentColor');
  chevron.classList.add('oc-sdk-trigger-chevron');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', SELECT_CHEVRON_PATH);
  chevron.append(path);
  trigger.append(value, chevron);
  return trigger;
}

function bindFieldAlert(container: HTMLElement, alert: HTMLElement): void {
  const control = container.querySelector<HTMLElement>('.oc-sdk-input');
  if (control === null) {
    return;
  }
  control.setAttribute('aria-invalid', 'true');
  control.setAttribute('aria-describedby', alert.id);
}

function divWithClass(className: string, parent: HTMLElement): HTMLElement {
  const node = document.createElement('div');
  node.className = className;
  parent.append(node);
  return node;
}

function alertWithClass(
  className: string,
  parent: HTMLElement,
  text: string,
  id?: string,
): HTMLElement {
  const node = divWithClass(className, parent);
  node.setAttribute('role', 'alert');
  if (id !== undefined) {
    node.id = id;
  }
  node.textContent = text;
  return node;
}

function markInvalid(control: HTMLElement, alert: HTMLElement): void {
  control.setAttribute('aria-invalid', 'true');
  control.setAttribute('aria-describedby', alert.id);
}

function labeledControl(panel: HTMLElement, label: string): HTMLElement | null {
  for (const field of panel.querySelectorAll('label.oc-sdk-field')) {
    if (field.querySelector('.oc-sdk-field-label')?.textContent === label) {
      return field.querySelector<HTMLElement>('.oc-sdk-input');
    }
  }
  return null;
}

function spanWithClass(className: string, parent: HTMLElement, text: string): HTMLElement {
  const node = document.createElement('span');
  node.className = className;
  node.textContent = text;
  parent.append(node);
  return node;
}

// Plural form for the card footer: "1 comment", "2 comments".
function commentCountText(count: number): string {
  return count === 1 ? '1 comment' : `${String(count)} comments`;
}

function cloneEvents(events: readonly BoardEvent[]): BoardEvent[] {
  return events.map((event) =>
    event.kind === 'card.updated' && event.changedFields !== undefined
      ? { ...event, changedFields: [...event.changedFields] }
      : { ...event },
  );
}

function cloneProjects(projects: readonly GuestProject[]): readonly GuestProject[] {
  return projects.map((project) => ({
    id: project.id,
    name: project.name,
    directory: project.directory,
  }));
}

function projectsEqual(a: ProjectsState, b: ProjectsState): boolean {
  if (a.status !== b.status) {
    return false;
  }
  if (a.status === 'error' && b.status === 'error' && a.message !== b.message) {
    return false;
  }
  if (a.projects.length !== b.projects.length) {
    return false;
  }
  return a.projects.every((item, index) => {
    const other = b.projects[index];
    return (
      other !== undefined &&
      item.id === other.id &&
      item.name === other.name &&
      item.directory === other.directory
    );
  });
}

function selectPlaceholder(
  status: ProjectsState['status'],
  optionCount: number,
  assigned: boolean,
): string {
  if (optionCount === 0) {
    if (status === 'loading') {
      return 'Loading projects...';
    }
    if (status === 'error') {
      return 'Projects unavailable';
    }
    return 'No projects available';
  }
  return assigned ? 'Select project' : 'Unassigned';
}

export type LiveSessionProjection =
  | { readonly status: 'loading' }
  | { readonly status: 'unavailable' }
  | {
      readonly status: 'ready';
      readonly activity: string;
      readonly outcome: 'completed' | 'failed' | null;
    };

export class SurfaceRenderer {
  private readonly root: HTMLElement;
  private readonly chromeSurface: 'panel' | 'page';
  private handles: Disposable[] = [];
  private state: BoardState | undefined = undefined;
  private handlers: BoardHandlers | undefined = undefined;
  private projects: ProjectsState = { status: 'loading', projects: [] };
  private events: readonly BoardEvent[] = [];
  private sessionProjections: Readonly<Record<string, LiveSessionProjection>> = {};
  private filterView: BoardFiltersView | null = null;
  private filterGeneration = 0;
  private searchSeq = 0;
  private searchDraft: string | undefined = undefined;
  private searchCommitted: string | undefined = undefined;
  private assigneeBusy: 'select' | 'clear' | null = null;
  private tenantBusy: 'select' | 'clear' | null = null;
  private toggleBusy = false;
  private dispatcherSettingsBusy = false;
  private dispatcherSettingsDrafts: DispatcherSettingsDrafts | undefined = undefined;
  private dispatcherSaveGeneration = 0;
  private pendingDetailFocus = false;
  private filterErrors: BoardFiltersErrors = {};
  private assigneeView: AssigneeView | null = null;
  private sessionView: SessionView | null = null;
  private form: FormState | null = null;
  private formCounter = 0;
  private detail: DetailState | null = null;
  private detailCounter = 0;
  private move: MoveState | null = null;
  private moveCounter = 0;
  private review: ReviewState | null = null;
  private complete: CompleteState | null = null;
  private block: BlockState | null = null;
  private dragCardId: string | null = null;
  private boards: readonly BoardSummary[] = [];
  private selectedBoardSlug: string | undefined;
  private lifecycle: BoardLifecycleHandlers = {};
  private readonly bulkSelection = new BulkSelection();
  private bulkSelectMode = false;
  private frozenBulkTargets: readonly string[] | null = null;
  private bulkFailures: BulkFailure[] = [];
  private bulkBusy = false;
  private bulkAlert: string | undefined = undefined;
  private bulkPanel: BulkPanelDraft | null = null;
  private overlayPark: HTMLElement | null = null;
  private lifecycleForm: LifecycleDraft | null = null;
  private swarmUi: SwarmUiState | null = null;
  private droppingOverlays = false;
  private gateTitleSeq = 0;
  private readonly chromeHandles: Array<{ dispose(): void }> = [];
  private gateConfirmHandle: ButtonHandle | null = null;
  private gateCancelHandle: ButtonHandle | null = null;
  private gateSelectHandle: SelectHandle | null = null;

  private readonly blockTypeOptions: { readonly id: BlockType; readonly label: string }[] = [
    { id: 'needs_input', label: 'Needs input' },
    { id: 'dependency', label: 'Dependency' },
    { id: 'capability', label: 'Capability' },
  ];

  constructor(root: HTMLElement, chromeSurface: 'panel' | 'page') {
    this.root = root;
    this.chromeSurface = chromeSurface;
    this.root.addEventListener('keydown', (event) => this.handleEscape(event));
  }

  // Escape closes the innermost open layer; it never drops a draft the person typed.
  private handleEscape(event: KeyboardEvent): void {
    if (event.key !== ESCAPE_KEY || event.defaultPrevented) {
      return;
    }
    if (this.detail?.triageBusy === true) {
      return;
    }
    if (event.target instanceof Node && this.filterView?.section.contains(event.target) === true) {
      return;
    }
    // An open project list owns Escape.
    if (this.root.querySelector('.oc-sdk-popup') !== null) {
      return;
    }
    if (this.complete !== null) {
      this.cancelComplete();
      return;
    }
    if (this.review !== null) {
      this.cancelReview();
      return;
    }
    if (this.block !== null) {
      this.cancelBlock();
      return;
    }
    if (this.move?.shown === true) {
      this.cancelMove();
      return;
    }
    if (this.form !== null) {
      this.cancel();
      return;
    }
    const detail = this.detail;
    if (detail !== null && detail.mode === 'edit') {
      this.cancelEdit();
      return;
    }
    if (this.blurFocusedCommentDraft(event)) {
      return;
    }
    const state = this.state;
    if (
      detail !== null &&
      state !== undefined &&
      detail.mode === 'view' &&
      !this.holdsDrafts(state, detail)
    ) {
      this.closeDetail();
    }
  }

  // A non-empty comment or name draft must not trap Escape inside the field.
  private blurFocusedCommentDraft(event: KeyboardEvent): boolean {
    const target = event.target;
    if (!(target instanceof HTMLElement)) {
      return false;
    }
    const commentField = target.closest('.card-comment-compose .oc-sdk-input');
    const nameField = target.closest('.card-comment-name .oc-sdk-input');
    const field = commentField ?? nameField;
    if (field !== target) {
      return false;
    }
    const detail = this.detail;
    if (detail === null) {
      return false;
    }
    const draft = nameField !== null ? detail.nameDraft : detail.commentDraft;
    if (draft === '') {
      return false;
    }
    target.blur();
    return true;
  }

  clear(): void {
    this.filterGeneration += 1;
    this.searchSeq = 0;
    this.searchDraft = undefined;
    this.searchCommitted = undefined;
    this.assigneeBusy = null;
    this.tenantBusy = null;
    this.toggleBusy = false;
    this.dispatcherSettingsBusy = false;
    this.dispatcherSettingsDrafts = undefined;
    this.filterErrors = {};
    this.sessionProjections = {};
    if (this.filterView !== null) {
      disposeBoardFilters(this.filterView);
      this.filterView = null;
    }
    this.lifecycleForm = null;
    this.swarmUi = null;
    this.droppingOverlays = true;
    this.removeBoardBody();
    this.droppingOverlays = false;
    this.form = null;
    this.detail = null;
    this.move = null;
    this.review = null;
    this.complete = null;
    this.block = null;
    this.dragCardId = null;
    this.bulkSelection.clear();
    this.bulkSelectMode = false;
    this.frozenBulkTargets = null;
    this.bulkFailures = [];
    this.bulkBusy = false;
    this.bulkAlert = undefined;
    this.bulkPanel = null;
  }

  setSessionProjections(next: Readonly<Record<string, LiveSessionProjection>>): void {
    this.sessionProjections = { ...next };
    if (this.state === undefined) {
      return;
    }
    this.refreshCardMeta();
    this.patchOpenSessionProjection();
  }

  // Session ticks rewrite tile meta and the open session strip. Full paint remounts drafts.
  private patchOpenSessionProjection(): void {
    const detail = this.detail;
    const state = this.state;
    const sessionView = this.sessionView;
    if (state === undefined || detail === null || detail.mode !== 'view' || sessionView === null) {
      return;
    }
    const card = state.tasks.find((task) => task.id === detail.cardId);
    if (card === undefined) {
      return;
    }
    const fact = this.liveSessionFact(card);
    const section = sessionView.section;
    const existing = section.querySelector<HTMLElement>('.card-session-status');
    if (fact === undefined) {
      existing?.remove();
      return;
    }
    if (existing !== null) {
      existing.textContent = fact.text;
      return;
    }
    const status = document.createElement('div');
    status.className = 'card-session-status';
    status.textContent = fact.text;
    const row = section.querySelector('.card-session-row');
    if (row !== null) {
      row.after(status);
      return;
    }
    section.prepend(status);
  }

  setProjects(next: ProjectsState): void {
    if (projectsEqual(this.projects, next)) {
      return;
    }
    const projects = cloneProjects(next.projects);
    this.projects =
      next.status === 'error'
        ? { status: 'error', projects, message: next.message }
        : { status: next.status, projects };
    this.refreshCardMeta();
    this.syncFiltersInPlace();
    const view = this.assigneeView;
    const detail = this.detail;
    const state = this.state;
    if (state === undefined || detail === null || detail.mode !== 'view' || view === null) {
      return;
    }
    const card = state.tasks.find((task) => task.id === detail.cardId);
    if (card === undefined) {
      return;
    }
    this.syncAssigneeView(view, card, detail);
    const sessionView = this.sessionView;
    if (card.columnId === 'ready' && card.assigneeSessionId === undefined && sessionView !== null) {
      this.syncSessionView(sessionView, card, detail);
    }
  }

  setTriageNotice(cardId: string, notice: string): void {
    const detail = this.detail;
    if (detail === null || detail.cardId !== cardId) {
      return;
    }
    detail.triageNotice = notice;
    detail.triageError = undefined;
    detail.triageBusy = false;
    if (this.state !== undefined) {
      this.paint();
    }
  }

  setEvents(events: readonly BoardEvent[]): void {
    if (this.events.length === 0 && events.length === 0) {
      return;
    }
    this.events = cloneEvents(events);
  }

  setBoards(
    boards: readonly BoardSummary[],
    selectedBoardSlug: string,
    lifecycle: BoardLifecycleHandlers = {},
  ): void {
    const slugChanged =
      this.selectedBoardSlug !== undefined && this.selectedBoardSlug !== selectedBoardSlug;
    this.boards = boards;
    this.selectedBoardSlug = selectedBoardSlug;
    this.bulkSelection.clear();
    this.bulkSelectMode = false;
    this.frozenBulkTargets = null;
    this.bulkFailures = [];
    this.bulkAlert = undefined;
    this.bulkPanel = null;
    this.root.querySelector('.board-bulk-panel')?.remove();
    this.lifecycle = lifecycle;
    if (slugChanged) {
      this.abandonBoardChrome();
    }
  }

  private syncAssigneeView(view: AssigneeView, card: TaskCard, detail: DetailState): void {
    const props = this.buildSelectProps(card, detail);
    if (props.disabled && view.section.querySelector('.oc-sdk-popup') !== null) {
      view.selectHandle.dispose();
      view.selectHandle = mountSelect(view.row, props);
      const unassign = [...view.row.children].find(
        (node) => node.tagName === 'BUTTON' && node.classList.contains('oc-sdk-btn'),
      );
      if (unassign !== undefined) {
        view.row.append(unassign);
      }
    } else {
      view.selectHandle.update({
        options: props.options,
        value: props.value,
        placeholder: props.placeholder,
        disabled: props.disabled,
      });
    }
    for (const node of view.section.querySelectorAll(
      '.card-assignee-current, .card-assignee-status, .card-assignee-host-error, .card-assignee-error',
    )) {
      node.remove();
    }
    this.paintAssigneeNotes(view.section, card, detail);
  }

  showBoardLoading(): void {
    if (this.root.querySelector('.board-columns, .board-error, .board-loading') !== null) {
      return;
    }
    const status = document.createElement('div');
    status.className = 'board-loading';
    status.setAttribute('role', 'status');
    status.textContent = 'Loading board';
    this.root.append(status);
  }

  renderBoard(state: BoardState, handlers: BoardHandlers): void {
    this.state = state;
    this.handlers = handlers;
    this.paint();
  }

  renderError(message: string, onRetry: () => void): void {
    this.clear();
    const box = divWithClass('board-error', this.root);
    box.setAttribute('role', 'alert');
    this.handles.push(mountText(box, { text: message }));
    this.handles.push(mountButton(box, { label: 'Retry', onClick: onRetry }));
  }

  private syncSessionView(view: SessionView, card: TaskCard, detail: DetailState): void {
    view.buttonHandle?.update({
      disabled: detail.sessionBusy !== null || !this.canStartFromProjectState(card),
      loading: detail.sessionBusy === 'start',
    });
    for (const node of view.section.querySelectorAll('.card-session-note, .card-session-error')) {
      node.remove();
    }
    this.paintSessionNotes(view.section, card, detail);
  }

  private removeBoardBody(): void {
    if (this.droppingOverlays) {
      this.destroyChromeOverlays();
    } else {
      this.parkActiveOverlays();
    }
    this.assigneeView?.selectHandle.dispose();
    this.assigneeView = null;
    this.sessionView?.buttonHandle?.dispose();
    this.sessionView = null;
    for (const handle of this.handles) {
      handle.dispose();
    }
    this.handles = [];
    for (const node of this.root.querySelectorAll(
      '.board-header, .board-switcher, .board-dispatch-idle, .board-operate-strip, .board-columns, .board-bulk-bar, .board-bulk-panel, .card-detail, .card-move, .card-review-prompt, .card-complete-prompt, .card-block-prompt, .board-error, .board-loading',
    )) {
      if (this.overlayPark?.contains(node) === true) {
        continue;
      }
      node.remove();
    }
  }

  // Moves live chrome out of the body wipe so a later paint can reattach the same node.
  private parkActiveOverlays(): void {
    const nodes = [...this.root.querySelectorAll<HTMLElement>('[data-chrome-overlay]')];
    if (nodes.length === 0) {
      return;
    }
    const park = this.ensureOverlayPark();
    for (const node of nodes) {
      if (node === park || park.contains(node)) {
        continue;
      }
      if (this.filterView?.section.contains(node) === true) {
        continue;
      }
      const swarm = node.closest('section.swarm-template');
      const target = swarm instanceof HTMLElement ? swarm : node;
      if (park.contains(target)) {
        continue;
      }
      park.append(target);
    }
  }

  private ensureOverlayPark(): HTMLElement {
    const existing = this.overlayPark;
    if (existing?.isConnected) {
      return existing;
    }
    const park = document.createElement('div');
    park.className = 'board-overlay-park';
    park.hidden = true;
    this.overlayPark = park;
    this.root.append(park);
    return park;
  }

  private discardEmptyOverlayPark(): void {
    const park = this.overlayPark;
    if (park === null) {
      return;
    }
    if (park.childElementCount === 0) {
      park.remove();
      this.overlayPark = null;
    }
  }

  private destroyChromeOverlays(): void {
    this.releaseChromeHandles();
    for (const node of [...this.root.querySelectorAll('[data-chrome-overlay]')]) {
      if (isDialog(node) && node.open) {
        node.close();
      }
      node.remove();
    }
    this.overlayPark?.remove();
    this.overlayPark = null;
  }

  private releaseChromeHandles(): void {
    for (const handle of this.chromeHandles) {
      handle.dispose();
    }
    this.chromeHandles.length = 0;
    this.gateConfirmHandle = null;
    this.gateCancelHandle = null;
    this.gateSelectHandle = null;
  }

  private holdChrome<T extends { dispose(): void }>(handle: T): T {
    this.chromeHandles.push(handle);
    return handle;
  }

  private abandonBoardChrome(): void {
    this.lifecycleForm = null;
    this.swarmUi = null;
    const selector = 'dialog.board-lifecycle-dialog, section.swarm-template';
    for (const node of [...this.root.querySelectorAll(selector)]) {
      for (const dialog of node.querySelectorAll('dialog')) {
        if (isDialog(dialog) && dialog.open) {
          dialog.close();
        }
      }
      if (isDialog(node) && node.open) {
        node.close();
      }
      node.remove();
    }
  }

  private filterCallbacks(): BoardFiltersCallbacks {
    return {
      onSearch: (value) => this.noteSearchDraft(value),
      onSearchBlur: () => this.blurSearchFilter(),
      onSearchCommit: (value) => this.submitSearchFilter(value),
      onAssignee: (projectId) => this.submitAssigneeFilter(projectId),
      onClearAssignee: () => this.submitClearAssigneeFilter(),
      onTenant: (optionId) => this.submitTenantFilter(optionId),
      onClearTenant: () => this.submitClearTenantFilter(),
      onToggle: (checked) => this.submitToggleFilter(checked),
      onClearFilters: () => this.submitClearFilters(),
      onDispatcherDraftChange: (next) => {
        this.dispatcherSettingsDrafts = next;
      },
      onSaveDispatcherSettings: () => this.submitDispatcherSettings(),
      onApplyAutonomyProfile: () => this.submitApplyAutonomyProfile(),
      onDiscardDispatcherDrafts: () => this.discardDispatcherDrafts(),
    };
  }

  private currentFilterUi(): BoardFiltersUi {
    const state = this.state;
    const drafts =
      this.dispatcherSettingsDrafts ??
      (state === undefined
        ? {
            maxConcurrentRunning: '',
            maxConcurrentRunningPerProject: '',
            dispatchFailureLimit: '',
            waitingInputPollSeconds: '',
            idleTicksBeforeReview: '',
            hostCallTimeoutMs: '',
            nudgeMaxAttempts: '',
            maxAttachmentBytes: '',
            defaultProjectId: '',
            reviewPolicy: '',
            agentAskPolicy: '',
            agentPermissionDecision: '',
            agentQuestionMessage: '',
          }
        : draftsFromBoard(state));
    return {
      searchDraft: this.searchDraft,
      assigneeBusy: this.assigneeBusy,
      tenantBusy: this.tenantBusy,
      toggleBusy: this.toggleBusy,
      dispatcherSettings: {
        drafts,
        busy: this.dispatcherSettingsBusy,
        ...(this.filterErrors.dispatcherSettings === undefined
          ? {}
          : { error: this.filterErrors.dispatcherSettings }),
      },
      errors: this.filterErrors,
      chromeSurface: this.chromeSurface,
    };
  }

  private syncFiltersInPlace(): void {
    if (this.state === undefined || this.filterView === null) {
      return;
    }
    syncBoardFilters(this.filterView, this.state, this.projects, this.currentFilterUi());
  }

  private setFilterError(owner: keyof BoardFiltersErrors, message: string | undefined): void {
    const prev = this.filterErrors;
    if (owner === 'search') {
      const { search: _dropped, ...rest } = prev;
      this.filterErrors = message === undefined ? rest : { ...rest, search: message };
      return;
    }
    if (owner === 'assignee') {
      const { assignee: _dropped, ...rest } = prev;
      this.filterErrors = message === undefined ? rest : { ...rest, assignee: message };
      return;
    }
    if (owner === 'tenant') {
      const { tenant: _dropped, ...rest } = prev;
      this.filterErrors = message === undefined ? rest : { ...rest, tenant: message };
      return;
    }
    if (owner === 'toggle') {
      const { toggle: _dropped, ...rest } = prev;
      this.filterErrors = message === undefined ? rest : { ...rest, toggle: message };
      return;
    }
    const { dispatcherSettings: _dropped, ...rest } = prev;
    this.filterErrors = message === undefined ? rest : { ...rest, dispatcherSettings: message };
  }

  private submitApplyAutonomyProfile(): void {
    const handlers = this.handlers;
    if (handlers === undefined || this.dispatcherSettingsBusy) {
      return;
    }
    const generation = this.filterGeneration;
    const saveGeneration = this.dispatcherSaveGeneration;
    this.dispatcherSettingsBusy = true;
    this.setFilterError('dispatcherSettings', undefined);
    this.syncFiltersInPlace();
    handlers.onApplyAutonomyProfile().then(
      (next) => {
        if (saveGeneration !== this.dispatcherSaveGeneration) {
          return;
        }
        if (generation === this.filterGeneration) {
          this.dispatcherSettingsBusy = false;
          this.dispatcherSettingsDrafts = draftsFromBoard(next);
          this.setFilterError('dispatcherSettings', undefined);
        }
        this.renderBoard(next, handlers);
      },
      (reason: unknown) => {
        if (saveGeneration !== this.dispatcherSaveGeneration) {
          return;
        }
        if (generation !== this.filterGeneration) {
          return;
        }
        this.dispatcherSettingsBusy = false;
        this.setFilterError('dispatcherSettings', messageOf(reason));
        this.syncFiltersInPlace();
      },
    );
  }

  private submitDispatcherSettings(): void {
    const handlers = this.handlers;
    const state = this.state;
    if (handlers === undefined || state === undefined || this.dispatcherSettingsBusy) {
      return;
    }
    const drafts = this.dispatcherSettingsDrafts ?? draftsFromBoard(state);
    let parsed: ReturnType<typeof parseDispatcherSettingsDrafts>;
    try {
      parsed = parseDispatcherSettingsDrafts(drafts);
    } catch (reason) {
      this.setFilterError('dispatcherSettings', messageOf(reason));
      this.syncFiltersInPlace();
      return;
    }
    const generation = this.filterGeneration;
    const saveGeneration = this.dispatcherSaveGeneration;
    this.dispatcherSettingsBusy = true;
    this.setFilterError('dispatcherSettings', undefined);
    this.syncFiltersInPlace();
    handlers.onSetBoardDispatcherSettings(parsed).then(
      (next) => {
        if (saveGeneration !== this.dispatcherSaveGeneration) {
          return;
        }
        if (generation === this.filterGeneration) {
          this.dispatcherSettingsBusy = false;
          this.dispatcherSettingsDrafts = draftsFromBoard(next);
          this.setFilterError('dispatcherSettings', undefined);
        }
        this.renderBoard(next, handlers);
      },
      (reason: unknown) => {
        if (saveGeneration !== this.dispatcherSaveGeneration) {
          return;
        }
        if (generation !== this.filterGeneration) {
          return;
        }
        this.dispatcherSettingsBusy = false;
        this.setFilterError('dispatcherSettings', messageOf(reason));
        this.syncFiltersInPlace();
      },
    );
  }

  private discardDispatcherDrafts(): void {
    this.dispatcherSaveGeneration += 1;
    this.dispatcherSettingsDrafts = undefined;
    this.dispatcherSettingsBusy = false;
    this.setFilterError('dispatcherSettings', undefined);
    this.syncFiltersInPlace();
  }

  private noteSearchDraft(value: string): void {
    if (this.handlers === undefined) {
      return;
    }
    this.searchDraft = value;
    this.setFilterError('search', undefined);
    this.syncFiltersInPlace();
  }

  private blurSearchFilter(): void {
    if (this.handlers === undefined || this.searchDraft === undefined) {
      return;
    }
    if (this.searchDraft === this.searchCommitted) {
      return;
    }
    this.submitSearchFilter(this.searchDraft);
  }

  private submitSearchFilter(value: string): void {
    const handlers = this.handlers;
    if (handlers === undefined) {
      return;
    }
    const generation = this.filterGeneration;
    this.searchSeq += 1;
    const seq = this.searchSeq;
    this.searchDraft = value;
    this.searchCommitted = value;
    this.setFilterError('search', undefined);
    this.syncFiltersInPlace();
    handlers.onSetBoardFilters({ search: value }).then(
      (next) => {
        if (generation === this.filterGeneration && seq === this.searchSeq) {
          this.searchDraft = undefined;
          this.setFilterError('search', undefined);
        }
        this.renderBoard(next, handlers);
      },
      (reason: unknown) => {
        if (generation !== this.filterGeneration || seq !== this.searchSeq) {
          return;
        }
        this.setFilterError('search', messageOf(reason));
        this.syncFiltersInPlace();
      },
    );
  }

  private submitAssigneeFilter(projectId: string): void {
    this.runFilterFlagCommand(
      { owner: 'assignee', busy: 'select' },
      { assigneeProjectId: projectId },
    );
  }

  private submitClearAssigneeFilter(): void {
    this.runFilterFlagCommand({ owner: 'assignee', busy: 'clear' }, { assigneeProjectId: null });
  }

  private submitTenantFilter(optionId: string): void {
    const tenant = optionId === NO_TENANT_FILTER_OPTION_ID ? '' : optionId;
    this.runFilterFlagCommand({ owner: 'tenant', busy: 'select' }, { tenant });
  }

  private submitClearTenantFilter(): void {
    this.runFilterFlagCommand({ owner: 'tenant', busy: 'clear' }, { tenant: null });
  }

  private submitToggleFilter(checked: boolean): void {
    this.runFilterFlagCommand({ owner: 'toggle' }, { showArchived: checked });
  }

  private submitClearFilters(): void {
    const handlers = this.handlers;
    if (handlers === undefined) {
      return;
    }
    const generation = this.filterGeneration;
    this.searchSeq += 1;
    const seq = this.searchSeq;
    this.searchDraft = '';
    this.searchCommitted = '';
    this.setFilterError('search', undefined);
    this.setFilterError('assignee', undefined);
    this.setFilterError('tenant', undefined);
    this.setFilterError('toggle', undefined);
    this.syncFiltersInPlace();
    handlers
      .onSetBoardFilters({
        search: '',
        assigneeProjectId: null,
        tenant: null,
      })
      .then(
        (next) => {
          if (generation === this.filterGeneration && seq === this.searchSeq) {
            this.searchDraft = undefined;
            this.assigneeBusy = null;
            this.tenantBusy = null;
            this.toggleBusy = false;
          }
          this.renderBoard(next, handlers);
        },
        (reason: unknown) => {
          if (generation !== this.filterGeneration || seq !== this.searchSeq) {
            return;
          }
          this.searchDraft = undefined;
          this.setFilterError('search', messageOf(reason));
          this.syncFiltersInPlace();
        },
      );
  }

  private runFilterFlagCommand(
    kind:
      | { readonly owner: 'assignee'; readonly busy: 'select' | 'clear' }
      | { readonly owner: 'tenant'; readonly busy: 'select' | 'clear' }
      | { readonly owner: 'toggle' },
    input: SetBoardFiltersInput,
  ): void {
    const handlers = this.handlers;
    if (handlers === undefined) {
      return;
    }
    if (kind.owner === 'assignee' && this.assigneeBusy !== null) {
      return;
    }
    if (kind.owner === 'tenant' && this.tenantBusy !== null) {
      return;
    }
    if (kind.owner === 'toggle' && this.toggleBusy) {
      return;
    }
    const generation = this.filterGeneration;
    if (kind.owner === 'assignee') {
      this.assigneeBusy = kind.busy;
    } else if (kind.owner === 'tenant') {
      this.tenantBusy = kind.busy;
    } else {
      this.toggleBusy = true;
    }
    this.setFilterError(kind.owner, undefined);
    this.syncFiltersInPlace();
    handlers.onSetBoardFilters(input).then(
      (next) => {
        if (generation === this.filterGeneration) {
          if (kind.owner === 'assignee') {
            this.assigneeBusy = null;
          } else if (kind.owner === 'tenant') {
            this.tenantBusy = null;
          } else {
            this.toggleBusy = false;
          }
          this.setFilterError(kind.owner, undefined);
        }
        this.renderBoard(next, handlers);
      },
      (reason: unknown) => {
        if (generation !== this.filterGeneration) {
          return;
        }
        if (kind.owner === 'assignee') {
          this.assigneeBusy = null;
        } else if (kind.owner === 'tenant') {
          this.tenantBusy = null;
        } else {
          this.toggleBusy = false;
        }
        this.setFilterError(kind.owner, messageOf(reason));
        this.syncFiltersInPlace();
      },
    );
  }

  private paint(): void {
    const state = this.state;
    if (state === undefined) {
      return;
    }
    const columns = visibleColumns(state);
    if (
      this.form !== null &&
      !this.form.busy &&
      !columns.some((column) => column.id === this.form?.columnId)
    ) {
      this.form = null;
    }
    const detail = this.detail;
    if (detail !== null && !state.tasks.some((task) => task.id === detail.cardId)) {
      this.detail = null;
    }
    const move = this.move;
    if (move !== null && !move.busy) {
      const moving = state.tasks.find((task) => task.id === move.cardId);
      if (moving === undefined || moving.columnId === move.columnId) {
        this.move = null;
      }
    }
    if (this.review !== null && !this.review.busy) {
      const reviewing = state.tasks.find((task) => task.id === this.review?.cardId);
      const expectedColumn = this.review.action === 'request' ? 'running' : 'review';
      if (reviewing === undefined || reviewing.columnId !== expectedColumn) {
        this.review = null;
      }
    }
    if (this.complete !== null && !this.complete.busy) {
      const completing = state.tasks.find((task) => task.id === this.complete?.cardId);
      if (completing === undefined || columnTitle(completing.columnId) === 'Done') {
        this.complete = null;
      }
    }
    if (this.block !== null && !this.block.busy) {
      const blocking = state.tasks.find((task) => task.id === this.block?.cardId);
      if (blocking === undefined || columnTitle(blocking.columnId) === 'Blocked') {
        this.block = null;
      }
    }
    // A repaint keeps the horizontal position, so a move on a narrow view does not jump back.
    const scrollLeft = this.root.querySelector<HTMLElement>('.board-columns')?.scrollLeft ?? 0;
    this.removeBoardBody();
    this.paintBoardHeader();
    const filterUi = this.currentFilterUi();
    if (this.filterView === null) {
      this.filterView = mountBoardFilters(
        this.root,
        state,
        this.projects,
        filterUi,
        this.filterCallbacks(),
      );
    } else {
      syncBoardFilters(this.filterView, state, this.projects, filterUi);
    }
    const switcher = document.createElement('nav');
    switcher.className = 'board-switcher';
    switcher.setAttribute('aria-label', SWITCHER_LABEL);
    this.root.append(switcher);
    this.paintDispatchIdle(state);
    this.paintBulkBar(state);
    const row = document.createElement('div');
    row.className = 'board-columns';
    row.setAttribute('role', 'region');
    row.setAttribute('aria-label', BOARD_LABEL);
    for (const column of columns) {
      this.paintColumn(row, state, column.id, column.title);
    }
    this.paintOperateStrip(row, state);
    this.root.append(row);
    if (this.move !== null && !columns.some((column) => column.id === this.move?.columnId)) {
      this.paintMove(this.root, state, this.move, columnTitle(this.move.columnId));
    }
    this.paintSwitcher(switcher, row, state);
    row.scrollLeft = scrollLeft;
    row.addEventListener('scroll', () => this.syncSwitcher(switcher, row));
    this.syncSwitcher(switcher, row);
    this.paintDetail(state);
    this.paintGatePrompts();
    this.restoreParkedConfirms();
    this.discardEmptyOverlayPark();
  }

  // Confirm dialogs are not rebuilt from renderer state; put the same open node back on root.
  private restoreParkedConfirms(): void {
    const park = this.overlayPark;
    if (park === null) {
      return;
    }
    for (const node of [...park.querySelectorAll('dialog.board-confirm-dialog')]) {
      if (!isDialog(node) || !node.open) {
        node.remove();
        continue;
      }
      this.root.append(node);
    }
  }

  private paintGatePrompts(): void {
    const dialog = this.gateDialog();
    const active = this.activeGate();
    if (active === null) {
      if (dialog !== null) {
        this.closeGateDialog(dialog);
      }
      return;
    }
    if (dialog !== null && this.gateDialogKind(dialog) === active) {
      this.root.append(dialog);
      this.syncOpenGate(dialog);
      return;
    }
    if (dialog !== null) {
      this.closeGateDialog(dialog);
    }
    const complete = this.complete;
    if (active === 'complete' && complete !== null) {
      this.mountGateDialog(
        () => this.cancelComplete(),
        (host) => {
          this.paintCompletePrompt(host, complete);
        },
      );
      return;
    }
    const block = this.block;
    if (active === 'block' && block !== null) {
      this.mountGateDialog(
        () => this.cancelBlock(),
        (host) => {
          this.paintBlockPrompt(host, block);
        },
      );
      return;
    }
    const review = this.review;
    if (active === 'review' && review !== null) {
      this.mountGateDialog(
        () => this.cancelReview(),
        (host) => {
          this.paintReviewPrompt(host, review);
        },
      );
    }
  }

  private activeGate(): GateKind | null {
    if (this.complete !== null) {
      return 'complete';
    }
    if (this.block !== null) {
      return 'block';
    }
    if (this.review !== null) {
      return 'review';
    }
    return null;
  }

  private gateDialog(): HTMLDialogElement | null {
    const found = this.root.querySelector('dialog.card-gate-dialog');
    return found !== null && isDialog(found) ? found : null;
  }

  private gateDialogKind(dialog: HTMLElement): GateKind | null {
    if (dialog.querySelector('.card-complete-prompt') !== null) {
      return 'complete';
    }
    if (dialog.querySelector('.card-block-prompt') !== null) {
      return 'block';
    }
    if (dialog.querySelector('.card-review-prompt') !== null) {
      return 'review';
    }
    return null;
  }

  private closeGateDialog(dialog: HTMLDialogElement): void {
    if (dialog.open) {
      dialog.close();
    }
    dialog.remove();
    this.releaseChromeHandles();
  }

  private mountGateDialog(onDismiss: () => void, paint: (host: HTMLElement) => void): void {
    const dialog = document.createElement('dialog');
    dialog.className = 'board-chrome-dialog card-gate-dialog';
    dialog.setAttribute('data-chrome-overlay', '');
    dialog.addEventListener('cancel', (event) => {
      event.preventDefault();
      onDismiss();
    });
    dialog.addEventListener('click', (event) => {
      if (event.target === dialog) {
        onDismiss();
      }
    });
    this.root.append(dialog);
    paint(dialog);
    const heading = dialog.querySelector('h2');
    if (heading !== null && heading.id !== '') {
      dialog.setAttribute('aria-labelledby', heading.id);
    }
    dialog.showModal();
  }

  private syncOpenGate(dialog: HTMLElement): void {
    const complete = this.complete;
    if (complete !== null) {
      const locked = complete.busy || this.isStartBusyFor(complete.cardId);
      this.setGateArea(
        dialog,
        'textarea.card-complete-prompt-summary',
        complete.draftSummary,
        locked,
      );
      this.setGateArea(
        dialog,
        'textarea.card-complete-prompt-changed-files',
        complete.draftChangedFiles,
        locked,
      );
      this.setGateArea(
        dialog,
        'textarea.card-complete-prompt-how-verified',
        complete.draftHowVerified,
        locked,
      );
      this.setGateArea(
        dialog,
        'textarea.card-complete-prompt-remaining-risk',
        complete.draftRemainingRisk,
        locked,
      );
      this.associatePromptError(
        dialog,
        'card-complete-prompt',
        'card-complete-prompt-error',
        `card-complete-prompt-error-${String(complete.completeId)}`,
        complete.error,
        'textarea.card-complete-prompt-summary',
      );
      this.gateConfirmHandle?.update({ loading: complete.busy, disabled: locked });
      this.gateCancelHandle?.update({ disabled: false });
      this.setGateHeading(dialog, `Complete card: ${this.cardTitle(complete.cardId)}`);
      return;
    }
    const block = this.block;
    if (block !== null) {
      this.setGateArea(dialog, 'textarea.card-block-prompt-reason', block.draftReason, block.busy);
      this.gateSelectHandle?.update({ value: block.blockType, disabled: block.busy });
      this.associatePromptError(
        dialog,
        'card-block-prompt',
        'card-block-prompt-error',
        `card-block-prompt-error-${String(block.blockId)}`,
        block.error,
        'textarea.card-block-prompt-reason',
      );
      this.gateConfirmHandle?.update({ loading: block.busy, disabled: block.busy });
      this.gateCancelHandle?.update({ disabled: false });
      this.setGateHeading(dialog, `Block card: ${this.cardTitle(block.cardId)}`);
      return;
    }
    const review = this.review;
    if (review === null) {
      return;
    }
    this.setGateArea(dialog, 'textarea.card-review-prompt-text', review.draft, review.busy);
    this.associatePromptError(
      dialog,
      'card-review-prompt',
      'card-review-prompt-error',
      `card-review-prompt-error-${String(review.reviewId)}`,
      review.error,
      'textarea.card-review-prompt-text',
    );
    this.gateConfirmHandle?.update({ loading: review.busy, disabled: review.busy });
    this.gateCancelHandle?.update({ disabled: false });
    const label = reviewPromptHeading(review);
    this.setGateHeading(dialog, `${label}: ${this.cardTitle(review.cardId)}`);
  }

  private setGateArea(
    dialog: HTMLElement,
    selector: string,
    value: string,
    disabled: boolean,
  ): void {
    const area = dialog.querySelector<HTMLTextAreaElement>(selector);
    if (area === null) {
      return;
    }
    if (area.value !== value) {
      area.value = value;
    }
    area.disabled = disabled;
  }

  private setGateHeading(dialog: HTMLElement, text: string): void {
    const heading = dialog.querySelector('h2');
    if (heading !== null) {
      heading.textContent = text;
    }
  }

  private cardTitle(cardId: string): string {
    return this.state?.tasks.find((task) => task.id === cardId)?.title ?? '';
  }

  private associatePromptError(
    dialog: HTMLElement,
    promptClass: string,
    errorClass: string,
    errorId: string,
    message: string | undefined,
    fieldSelector: string,
  ): void {
    const prompt = dialog.classList.contains(promptClass)
      ? dialog
      : dialog.querySelector(`.${promptClass}`);
    if (prompt === null) {
      return;
    }
    const field = prompt.querySelector<HTMLElement>(fieldSelector);
    const existing = prompt.querySelector<HTMLElement>(`.${errorClass}`);
    if (message === undefined) {
      existing?.remove();
      field?.removeAttribute('aria-invalid');
      field?.removeAttribute('aria-describedby');
      return;
    }
    const errorEl = existing ?? document.createElement('div');
    errorEl.className = errorClass;
    errorEl.id = errorId;
    errorEl.setAttribute('role', 'alert');
    errorEl.textContent = message;
    if (existing === null) {
      const actions = prompt.querySelector('[class*="prompt-actions"]');
      if (actions !== null) {
        actions.before(errorEl);
      } else {
        prompt.append(errorEl);
      }
    }
    field?.setAttribute('aria-invalid', 'true');
    field?.setAttribute('aria-describedby', errorId);
  }

  private paintGateHeading(parent: HTMLElement, className: string, text: string): void {
    this.gateTitleSeq += 1;
    const heading = document.createElement('h2');
    heading.className = `board-chrome-dialog-title ${className}`;
    heading.id = `board-gate-title-${String(this.gateTitleSeq)}`;
    heading.textContent = text;
    parent.append(heading);
  }

  private paintDispatchIdle(state: BoardState): void {
    const report = explainDispatchIdle(state, new Date().toISOString());
    if (report.reasons.length === 0) {
      return;
    }
    const section = document.createElement('section');
    section.className = 'board-dispatch-idle';
    for (const reason of report.reasons) {
      const line = document.createElement('p');
      line.className = 'board-dispatch-idle-reason';
      line.textContent =
        reason.cardId === undefined ? reason.message : `${reason.cardId}: ${reason.message}`;
      section.append(line);
    }
    this.root.append(section);
  }

  private paintBoardHeader(): void {
    const header = document.createElement('header');
    header.className = 'board-header';

    const primary = document.createElement('div');
    primary.className = 'board-header-primary';
    const tools = document.createElement('div');
    tools.className = 'board-header-tools';

    if (this.boards.length > 0) {
      const pickerHost = document.createElement('div');
      pickerHost.className = 'board-picker-host';
      const select = document.createElement('select');
      select.className = 'board-picker';
      select.tabIndex = -1;
      select.setAttribute('aria-hidden', 'true');
      syncNativeBoardPicker(select, this.boards, this.selectedBoardSlug ?? '');
      select.addEventListener('change', () => this.lifecycle.onSelectBoard?.(select.value));
      const activeBoards = this.boards
        .filter((item) => !isBoardArchived(item))
        .map((board) => ({ id: board.slug, label: board.name }));
      mountSelect(pickerHost, {
        label: 'Boards',
        value: this.selectedBoardSlug ?? null,
        options: activeBoards,
        onChange: (slug) => {
          select.value = slug;
          this.lifecycle.onSelectBoard?.(slug);
        },
      });
      primary.append(select, pickerHost);
      const lifecycle = document.createElement('div');
      lifecycle.className = 'board-header-lifecycle';
      primary.append(lifecycle);
      this.paintPanelActions(lifecycle);
      this.restoreParkedLifecycle(header);
    }

    header.append(primary, tools);
    this.attachSwarm(tools);
    this.paintSelectCardsControl(tools);
    this.root.prepend(header);
  }

  private paintSelectCardsControl(mount: HTMLElement): void {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'board-select-cards oc-sdk oc-sdk-btn';
    button.dataset.variant = 'ghost';
    this.syncSelectCardsControl(button);
    button.addEventListener('click', () => {
      this.bulkSelectMode = !this.bulkSelectMode;
      if (!this.bulkSelectMode) {
        this.bulkSelection.clear();
        this.frozenBulkTargets = null;
        this.bulkFailures = [];
      }
      this.syncSelectCardsChrome();
      this.paint();
    });
    mount.append(button);
  }

  private syncSelectCardsControl(button: HTMLButtonElement): void {
    button.textContent = this.bulkSelectMode ? 'Selecting cards' : 'Select cards';
    button.setAttribute('aria-pressed', this.bulkSelectMode ? 'true' : 'false');
  }

  private syncSelectCardsChrome(): void {
    const button = this.root.querySelector<HTMLButtonElement>(
      'header.board-header .board-select-cards',
    );
    if (button !== null) {
      this.syncSelectCardsControl(button);
    }
  }

  private paintPanelActions(lifecycle: HTMLElement): void {
    const parked = this.openParkedBoardActionsMenu();
    if (parked !== null) {
      lifecycle.append(parked);
      return;
    }
    this.overlayPark?.querySelector('.board-actions-menu')?.remove();
    const menu = document.createElement('div');
    menu.className = 'board-actions-menu';
    const open = chromeSelectTrigger('Board actions', 'board-actions-open');
    open.setAttribute('aria-haspopup', 'menu');
    open.setAttribute('aria-expanded', 'false');
    this.gateTitleSeq += 1;
    const panelId = `board-actions-panel-${String(this.gateTitleSeq)}`;
    open.setAttribute('aria-controls', panelId);
    const panel = document.createElement('div');
    panel.id = panelId;
    panel.className = 'board-actions-dropdown board-actions-dialog';
    panel.setAttribute('role', 'menu');
    panel.setAttribute('aria-label', 'Board actions');
    panel.hidden = true;
    this.appendLifecycleActions(panel);
    const settings = chromeActionButton('Board settings', 'ghost');
    settings.classList.add('board-settings-open');
    markMenuItem(settings);
    settings.addEventListener('click', () => {
      closeEnclosingActionsDialog(settings);
      this.openBoardSettings();
    });
    panel.append(settings);
    open.addEventListener('click', (event) => {
      event.stopPropagation();
      const next = panel.hidden;
      setBoardActionsMenuOpen(menu, next);
      if (next) {
        this.armBoardActionsDismiss(menu);
      }
    });
    menu.append(open, panel);
    lifecycle.append(menu);
  }

  private openParkedBoardActionsMenu(): HTMLElement | null {
    const found = this.overlayPark?.querySelector('.board-actions-menu');
    if (found instanceof HTMLElement && isBoardActionsMenuOpen(found)) {
      return found;
    }
    return null;
  }

  private armBoardActionsDismiss(menu: HTMLElement): void {
    const onPointer = (event: PointerEvent) => {
      if (event.target instanceof Node && menu.contains(event.target)) {
        return;
      }
      setBoardActionsMenuOpen(menu, false);
      cleanup();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') {
        return;
      }
      setBoardActionsMenuOpen(menu, false);
      menu.querySelector<HTMLButtonElement>('.board-actions-open')?.focus();
      cleanup();
    };
    const cleanup = () => {
      document.removeEventListener('pointerdown', onPointer, true);
      document.removeEventListener('keydown', onKey, true);
    };
    document.addEventListener('pointerdown', onPointer, true);
    document.addEventListener('keydown', onKey, true);
  }

  private mountedHeader(): HTMLElement | null {
    const header = this.root.querySelector('header.board-header');
    return header instanceof HTMLElement ? header : null;
  }

  private openBoardSettings(): void {
    const settings = this.filterView?.settingsPanel;
    if (settings === undefined || !isDialog(settings)) {
      return;
    }
    settings.showModal();
  }

  private appendLifecycleActions(parent: HTMLElement): void {
    const create = chromeActionButton('Create board', 'ghost');
    create.classList.add('board-create');
    markMenuItem(create);
    create.addEventListener('click', () => {
      closeEnclosingActionsDialog(create);
      const header = this.mountedHeader();
      if (header === null) {
        return;
      }
      this.openLifecycleForm(header, 'create');
    });
    parent.append(create);
    const selected = this.boards.find((board) => board.slug === this.selectedBoardSlug);
    if (selected !== undefined && selected.slug !== 'default' && !isBoardArchived(selected)) {
      const rename = chromeActionButton('Rename board', 'ghost');
      rename.classList.add('board-rename');
      markMenuItem(rename);
      rename.addEventListener('click', () => {
        closeEnclosingActionsDialog(rename);
        const header = this.mountedHeader();
        if (header === null) {
          return;
        }
        this.openLifecycleForm(header, 'rename', selected);
      });
      parent.append(rename);
      const archive = chromeActionButton('Archive board', 'ghost');
      archive.classList.add('board-archive');
      markMenuItem(archive);
      archive.addEventListener('click', () => {
        closeEnclosingActionsDialog(archive);
        void this.confirmArchiveBoard(selected.name);
      });
      parent.append(archive);
    }
    const restore = chromeActionButton('Restore board', 'ghost');
    restore.classList.add('board-restore-open');
    markMenuItem(restore);
    restore.addEventListener('click', () => {
      closeEnclosingActionsDialog(restore);
      const header = this.mountedHeader();
      if (header === null) {
        return;
      }
      for (const node of header.querySelectorAll('dialog.board-lifecycle-dialog')) {
        node.remove();
      }
      this.overlayPark?.querySelector('dialog.board-lifecycle-dialog')?.remove();
      const dialog = document.createElement('dialog');
      dialog.className = 'board-chrome-dialog board-lifecycle-dialog board-restore';
      dialog.setAttribute('data-chrome-overlay', '');
      this.gateTitleSeq += 1;
      const title = document.createElement('h2');
      title.id = `board-restore-title-${String(this.gateTitleSeq)}`;
      title.className = 'board-chrome-dialog-title';
      title.textContent = 'Restore board';
      dialog.setAttribute('aria-labelledby', title.id);
      dialog.append(title);
      const inactiveBoards = this.boards.filter((board) => isBoardArchived(board));
      if (inactiveBoards.length === 0) {
        const empty = document.createElement('p');
        empty.textContent = 'No boards to restore';
        dialog.append(empty);
      }
      for (const board of inactiveBoards) {
        const button = chromeActionButton(board.name, 'default');
        button.addEventListener('click', () => {
          dialog.close();
          void this.lifecycle.onRestoreBoard?.(board.slug);
        });
        dialog.append(button);
      }
      const cancel = chromeActionButton('Cancel', 'ghost');
      cancel.addEventListener('click', () => dialog.close());
      dialog.append(cancel);
      header.append(dialog);
      dialog.showModal();
    });
    parent.append(restore);
  }

  private restoreParkedLifecycle(header: HTMLElement): void {
    const parked = this.overlayPark?.querySelector('dialog.board-lifecycle-dialog');
    if (parked === null || parked === undefined || !isDialog(parked)) {
      return;
    }
    if (parked.classList.contains('board-restore')) {
      if (parked.open) {
        header.append(parked);
        return;
      }
      parked.remove();
      return;
    }
    const form = this.lifecycleForm;
    if (form === null) {
      parked.remove();
      return;
    }
    header.append(parked);
    const slug = parked.querySelector<HTMLInputElement>('input[name="slug"]');
    if (slug !== null) {
      slug.value = form.slug;
    }
    const name = parked.querySelector<HTMLInputElement>('input[name="name"]');
    if (name !== null) {
      name.value = form.name;
    }
    const description = parked.querySelector<HTMLTextAreaElement>('textarea[name="description"]');
    if (description !== null) {
      description.value = form.description;
    }
    this.syncLifecycleError(parked, form);
  }

  private syncLifecycleError(dialog: HTMLElement, draft: LifecycleDraft): void {
    const message = draft.error;
    let errorEl = dialog.querySelector<HTMLElement>('p.board-lifecycle-error');
    if (message === undefined || message === '') {
      errorEl?.remove();
      this.clearLifecycleFieldInvalid(dialog);
      return;
    }
    if (errorEl === null) {
      errorEl = document.createElement('p');
      errorEl.className = 'board-lifecycle-error';
      const actions = dialog.querySelector('.board-chrome-dialog-actions');
      if (actions !== null) {
        actions.before(errorEl);
      } else {
        dialog.append(errorEl);
      }
    }
    if (errorEl.id === '') {
      this.gateTitleSeq += 1;
      errorEl.id = `board-lifecycle-error-${String(this.gateTitleSeq)}`;
    }
    errorEl.setAttribute('role', 'alert');
    errorEl.textContent = message;
    this.bindLifecycleField(dialog, 'input[name="slug"]', message.includes('Slug'), errorEl.id);
    this.bindLifecycleField(dialog, 'input[name="name"]', message.includes('Name'), errorEl.id);
  }

  private bindLifecycleField(
    dialog: HTMLElement,
    selector: string,
    invalid: boolean,
    errorId: string,
  ): void {
    const input = dialog.querySelector<HTMLInputElement>(selector);
    if (input === null) {
      return;
    }
    if (!invalid) {
      input.removeAttribute('aria-invalid');
      input.removeAttribute('aria-describedby');
      return;
    }
    input.setAttribute('aria-invalid', 'true');
    input.setAttribute('aria-describedby', errorId);
  }

  private clearLifecycleFieldInvalid(dialog: HTMLElement): void {
    for (const selector of ['input[name="slug"]', 'input[name="name"]']) {
      const input = dialog.querySelector<HTMLInputElement>(selector);
      input?.removeAttribute('aria-invalid');
      input?.removeAttribute('aria-describedby');
    }
  }

  private attachSwarm(header: HTMLElement): void {
    const parked = this.overlayPark?.querySelector('section.swarm-template');
    if (parked instanceof HTMLElement) {
      header.append(parked);
      return;
    }
    const ui = this.swarmUi ?? {
      draft: emptySwarmDraft(),
      step: 0,
      error: '',
      busy: false,
    };
    mountSwarmTemplateControl(
      header,
      async (draft) => {
        const handlers = this.handlers;
        if (handlers === undefined) {
          throw new Error('Board handlers are not ready');
        }
        await handlers.onApplySwarmTemplate(draft);
      },
      ui,
    );
    header.querySelector('.swarm-template-toggle')?.addEventListener('click', () => {
      if (this.swarmUi === null) {
        this.swarmUi = ui;
      }
    });
  }

  private async confirmArchiveBoard(name: string): Promise<void> {
    const accepted = await openChromeConfirm(this.root, {
      title: 'Archive board',
      body: `Archive board "${name}"? This can be restored later.`,
      names: [],
      confirmLabel: 'Archive',
      destructive: false,
    });
    if (!accepted) {
      return;
    }
    void this.lifecycle.onArchiveBoard?.();
  }

  private openLifecycleForm(
    parent: HTMLElement,
    mode: 'create' | 'rename',
    selected?: BoardSummary,
  ): void {
    for (const node of parent.querySelectorAll('dialog.board-lifecycle-dialog')) {
      node.remove();
    }
    this.overlayPark?.querySelector('dialog.board-lifecycle-dialog')?.remove();
    const draft: LifecycleDraft = {
      mode,
      slug: mode === 'rename' ? (selected?.slug ?? '') : '',
      name: selected?.name ?? '',
      description: selected?.description ?? '',
    };
    this.lifecycleForm = draft;
    const dialog = document.createElement('dialog');
    dialog.className = 'board-chrome-dialog board-lifecycle-dialog';
    dialog.setAttribute('data-chrome-overlay', '');
    this.gateTitleSeq += 1;
    const titleId = `board-lifecycle-title-${String(this.gateTitleSeq)}`;
    const title = document.createElement('h2');
    title.id = titleId;
    title.className = 'board-chrome-dialog-title';
    title.textContent = mode === 'create' ? 'Create board' : 'Rename board';
    dialog.setAttribute('aria-labelledby', titleId);
    dialog.append(title);
    const body = document.createElement('div');
    body.className = 'board-lifecycle-dialog-body';
    dialog.append(body);
    const form = document.createElement('form');
    form.id = titleId.replace('-title-', '-form-');
    form.className =
      mode === 'create' ? 'board-lifecycle-form board-create' : 'board-lifecycle-form board-rename';
    form.method = 'dialog';
    body.append(form);
    const appendField = (
      labelText: string,
      control: HTMLInputElement | HTMLTextAreaElement,
    ): void => {
      const field = document.createElement('label');
      field.className = 'board-chrome-dialog-field oc-sdk-field';
      const caption = document.createElement('span');
      caption.className = 'oc-sdk-field-label';
      caption.textContent = labelText;
      control.className = 'oc-sdk-input';
      control.setAttribute('aria-label', labelText);
      field.append(caption, control);
      form.append(field);
    };
    const slug = document.createElement('input');
    slug.name = 'slug';
    slug.required = mode === 'create';
    slug.value = draft.slug;
    if (mode === 'create') {
      appendField('Slug', slug);
    }
    const name = document.createElement('input');
    name.name = 'name';
    name.value = draft.name;
    name.required = true;
    appendField('Name', name);
    const description = document.createElement('textarea');
    description.name = 'description';
    description.value = draft.description;
    appendField('Description', description);
    const remember = (): void => {
      if (this.lifecycleForm === null) {
        return;
      }
      this.lifecycleForm.slug = slug.value;
      this.lifecycleForm.name = name.value;
      this.lifecycleForm.description = description.value;
    };
    slug.addEventListener('input', remember);
    name.addEventListener('input', remember);
    description.addEventListener('input', remember);
    const actions = document.createElement('div');
    actions.className = 'board-chrome-dialog-actions board-lifecycle-dialog-actions';
    const submit = chromeActionButton('Save', 'default', 'submit');
    submit.setAttribute('form', form.id);
    const cancel = chromeActionButton('Cancel', 'ghost');
    const dismiss = (): void => {
      this.lifecycleForm = null;
      if (dialog.open) {
        dialog.close();
      }
      dialog.remove();
    };
    cancel.addEventListener('click', dismiss);
    actions.append(cancel, submit);
    dialog.append(actions);
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      remember();
      const operation =
        mode === 'create'
          ? this.lifecycle.onCreateBoard?.({
              slug: slug.value,
              name: name.value,
              description: description.value,
            })
          : this.lifecycle.onRenameBoard?.({ name: name.value, description: description.value });
      void operation?.then(
        () => {
          this.lifecycleForm = null;
          if (dialog.open) {
            dialog.close();
          }
          dialog.remove();
        },
        (reason: unknown) => {
          if (this.lifecycleForm === null) {
            return;
          }
          this.lifecycleForm.error = messageOf(reason);
          this.syncLifecycleError(dialog, this.lifecycleForm);
        },
      );
    });
    parent.append(dialog);
    dialog.showModal();
  }

  // Jump bar for narrow views: one button per visible column, shown by the stylesheet only where needed.
  private paintSwitcher(switcher: HTMLElement, row: HTMLElement, state: BoardState): void {
    for (const column of visibleColumns(state)) {
      const count = visibleCardsInColumn(state, column.id).length;
      this.handles.push(
        mountButton(switcher, {
          label: `${column.title} ${String(count)}`,
          variant: 'ghost',
          onClick: () => this.scrollToColumn(row, column.id),
        }),
      );
      const button = switcher.lastElementChild;
      if (button instanceof HTMLElement) {
        button.dataset.columnId = column.id;
      }
    }
  }

  private paintOperateStrip(row: HTMLElement, state: BoardState): void {
    if (this.chromeSurface !== 'panel') {
      return;
    }
    const nav = document.createElement('nav');
    nav.className = 'board-operate-strip';
    nav.setAttribute('aria-label', 'Operate');
    const columns = visibleColumns(state);
    for (const columnId of [COLUMN_RUNNING, COLUMN_BLOCKED, COLUMN_REVIEW]) {
      const column = columns.find((item) => item.id === columnId);
      if (column === undefined) {
        continue;
      }
      const count = visibleCardsInColumn(state, column.id).length;
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'oc-sdk oc-sdk-btn';
      button.dataset.variant = 'ghost';
      button.textContent = `${column.title} ${String(count)}`;
      button.addEventListener('click', () => {
        this.scrollToColumn(row, column.id);
      });
      nav.append(button);
    }
    this.root.append(nav);
  }

  private scrollToColumn(row: HTMLElement, columnId: ColumnId): void {
    for (const section of row.querySelectorAll<HTMLElement>('section.board-column')) {
      if (section.dataset.columnId === columnId) {
        row.scrollTo({ left: section.offsetLeft });
        return;
      }
    }
  }

  // Marks the jump button of the column that is nearest to the start edge of the row.
  private syncSwitcher(switcher: HTMLElement, row: HTMLElement): void {
    let nearest: string | undefined;
    let best = Number.POSITIVE_INFINITY;
    for (const section of row.querySelectorAll<HTMLElement>('section.board-column')) {
      const distance = Math.abs(section.offsetLeft - row.scrollLeft);
      if (distance < best) {
        best = distance;
        nearest = section.dataset.columnId;
      }
    }
    for (const button of switcher.querySelectorAll<HTMLElement>('button')) {
      if (button.dataset.columnId === nearest) {
        button.setAttribute('aria-current', 'true');
      } else {
        button.removeAttribute('aria-current');
      }
    }
  }

  private paintColumn(row: HTMLElement, state: BoardState, id: ColumnId, title: string): void {
    const cards = visibleCardsInColumn(state, id);
    const section = document.createElement('section');
    section.className = 'board-column';
    section.dataset.columnId = id;
    const headingId = `${HEADING_ID_PREFIX}${id}`;
    section.setAttribute('aria-labelledby', headingId);
    row.append(section);
    section.addEventListener('dragover', (event) => this.dragOver(id, event, section));
    section.addEventListener('dragleave', (event) => this.dragLeave(event, section));
    section.addEventListener('drop', (event) => this.drop(id, event));

    const header = divWithClass('board-column-header', section);
    // The dot is decoration; the title and count carry the meaning.
    spanWithClass('board-column-dot', header, '').setAttribute('aria-hidden', 'true');
    const heading = document.createElement('h2');
    heading.className = 'board-column-heading';
    heading.id = headingId;
    header.append(heading);
    spanWithClass('board-column-title', heading, title);
    heading.append(' ');
    spanWithClass('board-column-count', heading, String(cards.length));
    const showBulkCheckbox = this.bulkSelectMode || this.bulkSelection.size() > 0;
    if (showBulkCheckbox && cards.length > 0) {
      const selectAll = document.createElement('input');
      selectAll.type = 'checkbox';
      selectAll.className = BOARD_COLUMN_SELECT_ALL_CLASS;
      selectAll.setAttribute('aria-label', `Select all cards in ${title}`);
      const selectState = columnSelectAllState(state, id, new Set(this.bulkSelection.listIds()));
      selectAll.checked = selectState === 'all';
      selectAll.indeterminate = selectState === 'some';
      selectAll.addEventListener('click', (event) => {
        event.stopPropagation();
      });
      selectAll.addEventListener('keydown', (event) => {
        event.stopPropagation();
      });
      selectAll.addEventListener('change', () => {
        const next = toggleColumnSelectAll(state, id, new Set(this.bulkSelection.listIds()));
        this.bulkSelection.clear();
        this.bulkSelection.addAll([...next]);
        this.paint();
      });
      header.append(selectAll);
    }
    this.handles.push(
      mountButton(header, {
        label: '+',
        variant: 'ghost',
        size: 'sm',
        onClick: () => this.openForm(id),
      }),
    );
    header.querySelector('button')?.setAttribute('aria-label', `Add card to ${title}`);

    if (this.form?.columnId === id) {
      this.paintForm(section, this.form);
    }

    if (this.move?.columnId === id) {
      this.paintMove(section, state, this.move, title);
    }

    const list = divWithClass('board-cards', section);
    if (cards.length === 0) {
      const hiddenByFilters = cardsInColumn(state, id).length > 0;
      const empty = document.createElement(hiddenByFilters ? 'div' : 'p');
      empty.className = 'board-column-empty';
      if (hiddenByFilters) {
        const message = document.createElement('p');
        message.className = 'board-column-empty-message';
        message.textContent = 'Filters hide cards in this column.';
        empty.append(message);
        const clear = chromeActionButton('Clear filters', 'ghost');
        clear.classList.add('board-column-clear-filters');
        clear.addEventListener('click', () => this.submitClearFilters());
        empty.append(clear);
      } else {
        empty.textContent = 'No cards. Drag one here or press +';
      }
      list.append(empty);
    }
    for (const card of cards) {
      this.paintCard(list, state, card);
    }
  }

  private paintCard(list: HTMLElement, state: BoardState, card: TaskCard): void {
    const shell = divWithClass('board-card-shell', list);
    const node = divWithClass('board-card', shell);
    node.dataset.cardId = card.id;
    node.setAttribute('role', 'button');
    node.setAttribute('tabindex', '0');
    node.setAttribute('draggable', 'true');
    if (this.detail?.cardId === card.id) {
      node.setAttribute('aria-current', 'true');
    }
    node.addEventListener('dragstart', (event) => this.startDrag(card.id, node, event));
    node.addEventListener('dragend', () => {
      node.classList.remove(DRAGGING_CLASS);
      this.clearDropTargets();
      if (this.dragCardId === card.id) {
        this.dragCardId = null;
      }
    });
    const showBulkCheckbox = this.bulkSelectMode || this.bulkSelection.size() > 0;
    if (showBulkCheckbox) {
      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.className = BULK_CHECKBOX_CLASS;
      checkbox.checked = this.bulkSelection.has(card.id);
      checkbox.setAttribute('aria-label', `Select ${card.title}`);
      checkbox.addEventListener('click', (event) => {
        event.stopPropagation();
      });
      checkbox.addEventListener('keydown', (event) => {
        event.stopPropagation();
      });
      checkbox.addEventListener('change', () => {
        this.bulkSelection.toggle(card.id);
        this.paint();
      });
      shell.insertBefore(checkbox, node);
    }
    this.handles.push(mountText(node, { text: card.title }));
    this.paintCardMeta(node, state, card);
    node.addEventListener('click', (event) => {
      if (
        event.target instanceof HTMLInputElement &&
        event.target.className === BULK_CHECKBOX_CLASS
      ) {
        return;
      }
      this.openDetail(card.id);
    });
    node.addEventListener('keydown', (event) => {
      if (event.target !== node) {
        return;
      }
      if (event.key === 'Enter') {
        this.openDetail(card.id);
      } else if (event.key === ' ') {
        event.preventDefault();
        this.openDetail(card.id);
      }
    });
  }

  private assigneeName(card: TaskCard): string | undefined {
    if (card.assigneeProjectId === undefined) {
      return undefined;
    }
    return this.projects.projects.find((project) => project.id === card.assigneeProjectId)?.name;
  }

  // Footer of a card: priority, assigned project, comment count, and child progress; absent facts paint nothing.
  private paintCardMeta(node: HTMLElement, state: BoardState, card: TaskCard): void {
    node.querySelector('.board-card-meta')?.remove();
    const facts: Array<{
      readonly className: string;
      readonly text: string;
      readonly title?: string;
    }> = [];
    if (card.priority !== undefined) {
      facts.push({
        className: 'board-card-priority',
        text: `Priority ${formatPriority(card.priority)}`,
      });
    }
    const assignee = this.assigneeName(card);
    if (assignee !== undefined) {
      facts.push({ className: 'board-card-assignee', text: assignee });
    }
    const commentCount = card.comments?.length ?? 0;
    if (commentCount > 0) {
      facts.push({ className: 'board-card-comments', text: commentCountText(commentCount) });
    }
    const progress = childProgressOf(state, card.id);
    if (progress.total > 0) {
      facts.push({
        className: 'board-card-children',
        text: childProgressLabel(progress.closed, progress.total),
        title: `${String(progress.closed)} of ${String(progress.total)} children closed`,
      });
    }
    const live = this.liveSessionFact(card);
    if (live !== undefined) {
      facts.push(live);
    }
    const idle = this.idleBadge(state, card);
    if (idle !== undefined) {
      facts.push(idle);
    }
    if (card.blockRetryCount !== undefined) {
      facts.push({
        className: 'board-card-block-retry',
        text: `Block retry count: ${String(card.blockRetryCount)}`,
      });
    }
    if (facts.length === 0) {
      return;
    }
    const meta = divWithClass('board-card-meta', node);
    for (const fact of facts) {
      const span = spanWithClass(fact.className, meta, fact.text);
      if (fact.title !== undefined) {
        span.title = fact.title;
      }
    }
  }

  // Project names can arrive after the first paint, so the footers are rebuilt in place.
  private refreshCardMeta(): void {
    const state = this.state;
    if (state === undefined) {
      return;
    }
    for (const node of this.root.querySelectorAll<HTMLElement>('div.board-card')) {
      const card = state.tasks.find((task) => task.id === node.dataset.cardId);
      if (card !== undefined) {
        this.paintCardMeta(node, state, card);
      }
    }
  }

  private paintForm(section: HTMLElement, open: FormState): void {
    const node = divWithClass('board-card-form', section);
    this.handles.push(
      mountTextField(node, {
        label: 'Title',
        value: open.draft,
        onChange: (value) => {
          open.draft = value;
        },
        disabled: open.busy,
        ...(open.error === undefined ? {} : { error: open.error }),
      }),
    );
    this.handles.push(
      mountButton(node, {
        label: 'Create',
        variant: 'default',
        loading: open.busy,
        onClick: () => this.submit(),
      }),
    );
    this.handles.push(
      mountButton(node, {
        label: 'Cancel',
        variant: 'ghost',
        disabled: open.busy,
        onClick: () => this.cancel(),
      }),
    );
  }

  private paintMove(section: HTMLElement, state: BoardState, move: MoveState, title: string): void {
    const card = state.tasks.find((task) => task.id === move.cardId);
    if (!move.shown || card === undefined) {
      return;
    }
    const node = document.createElement('section');
    node.className = 'card-move';
    section.append(node);
    divWithClass('card-move-text', node).textContent = moveNeedsConfirmation(move.columnId)
      ? `Move "${card.title}" to ${title}?`
      : `Could not move "${card.title}" to ${title}`;
    if (move.error !== undefined) {
      alertWithClass('card-move-error', node, move.error);
    }
    const actions = divWithClass('card-move-actions', node);
    this.handles.push(
      mountButton(actions, {
        label: 'Move',
        variant: 'default',
        loading: move.busy,
        disabled: this.isStartBusyFor(move.cardId),
        onClick: () => this.submitMove(),
      }),
    );
    this.handles.push(
      mountButton(actions, {
        label: 'Cancel',
        variant: 'ghost',
        disabled: move.busy,
        onClick: () => this.cancelMove(),
      }),
    );
  }

  private paintDetail(state: BoardState): void {
    const detail = this.detail;
    if (detail === null) {
      this.pendingDetailFocus = false;
      return;
    }
    const card = state.tasks.find((task) => task.id === detail.cardId);
    if (card === undefined) {
      this.pendingDetailFocus = false;
      return;
    }
    // Validate parent references before creating section.card-detail or any detail controls.
    if (detail.mode === 'view') {
      parentCardsOf(state, card.id);
    }
    const panel = document.createElement('section');
    panel.className = 'card-detail';
    panel.dataset.cardId = card.id;
    this.root.append(panel);
    if (detail.mode === 'view') {
      this.paintDetailView(panel, state, card, detail);
    } else {
      panel.setAttribute('aria-label', card.title);
      this.paintDetailEdit(panel, detail);
    }
  }

  private paintDetailView(
    panel: HTMLElement,
    state: BoardState,
    card: TaskCard,
    detail: DetailState,
  ): void {
    const primary = divWithClass('card-detail-primary', panel);
    const work = divWithClass('card-detail-work', panel);
    const relations = divWithClass('card-detail-relations', panel);
    const discussion = divWithClass('card-detail-discussion', panel);
    const heading = document.createElement('h2');
    heading.className = 'card-detail-title';
    heading.id = `card-detail-title-${String(detail.detailId)}`;
    heading.tabIndex = -1;
    heading.textContent = card.title;
    primary.append(heading);
    panel.setAttribute('aria-labelledby', heading.id);
    divWithClass('card-detail-priority', primary).textContent =
      card.priority === undefined ? 'Priority: none' : `Priority: ${formatPriority(card.priority)}`;
    const description = divWithClass('card-detail-description', primary);
    renderMarkdown(description, card.description, (url) => this.openUrl(url));
    if (card.resourceWait !== undefined) {
      divWithClass('card-detail-resource-wait', primary).textContent =
        `Waiting for resource ${card.resourceWait.resource} held by ${card.resourceWait.ownerCardId}`;
    }
    this.paintDetailError(primary, detail);
    const actions = divWithClass('card-detail-actions', primary);
    this.handles.push(
      mountButton(actions, {
        label: 'Edit',
        variant: 'default',
        disabled: detail.triageBusy,
        onClick: () => this.beginEdit(),
      }),
    );
    if (columnTitle(card.columnId) === 'Blocked') {
      this.handles.push(
        mountButton(actions, {
          label: 'Unblock',
          variant: 'ghost',
          loading: detail.blockBusy,
          disabled: detail.blockBusy || this.block?.busy === true,
          onClick: () => this.submitUnblock(card.id),
        }),
      );
    }
    this.handles.push(
      mountButton(actions, { label: 'Close', variant: 'ghost', onClick: () => this.closeDetail() }),
    );
    const moveColumns = this.offeredMoveColumns(state, card);
    if (moveColumns.length > 0) {
      const moves = divWithClass('card-detail-move', primary);
      this.handles.push(
        mountSelect(moves, {
          label: MOVE_LABEL,
          value: null,
          placeholder: MOVE_PLACEHOLDER,
          options: moveColumns.map((columnId) => ({
            id: columnId,
            label: columnTitle(columnId),
          })),
          disabled:
            this.move?.busy === true ||
            detail.sessionBusy === 'start' ||
            (this.complete?.cardId === card.id && this.complete.busy === true) ||
            (this.block !== null && (this.block.busy || this.block.cardId === card.id)) ||
            detail.blockBusy,
          onChange: (columnId) => this.requestMoveTo(card.id, columnId),
        }),
      );
    }
    this.paintAssigneeSection(work, card, detail);
    this.paintSessionSection(work, card, detail);
    this.paintScheduleSection(work, card, detail);
    if (card.columnId === 'triage') {
      this.paintTriageSection(work, card, detail);
    }
    this.paintAgentSettingsSection(work, card, detail);
    this.paintReviewSection(work, state, card);
    this.paintCardRunsSection(work, card);
    this.paintBlockSection(work, card);
    this.handles.push(
      ...mountCardDependencies(
        relations,
        state,
        card,
        {
          busy: detail.dependencyBusy,
          disabled: detail.sessionBusy === 'start',
          error: detail.dependencyError,
        },
        {
          onLink: (parentId) => this.submitLinkParent(parentId),
          onUnlinkParent: (parentId) => this.submitUnlinkParent(parentId),
          onUnlinkChild: (childId) => this.submitUnlinkChild(childId),
        },
      ),
    );
    const dependencySection = relations.querySelector('section.card-dependencies');
    if (dependencySection instanceof HTMLElement) {
      wrapElementChildren(dependencySection, 'Dependencies', detail.dependenciesOpen, (open) => {
        detail.dependenciesOpen = open;
      });
    }
    this.paintAttachmentsSection(discussion, card, detail);
    this.paintCommentSection(discussion, state, card, detail);
    mountCardEvents(discussion, state, card, this.events);
    const eventsSection = discussion.querySelector('section.card-events');
    if (eventsSection instanceof HTMLElement) {
      wrapElementChildren(eventsSection, 'Events', detail.eventsOpen, (open) => {
        detail.eventsOpen = open;
      });
    }
    if (this.pendingDetailFocus) {
      this.pendingDetailFocus = false;
      this.focusOpenedDetail(panel);
    }
  }

  private offeredMoveColumns(state: BoardState, card: TaskCard): ColumnId[] {
    const placement = columnPlacementTargets(state, card.id).filter((id) => id !== card.columnId);
    const blockColumnId = BOARD_COLUMNS.find((column) => column.title === 'Blocked')?.id;
    const finishedColumnId = BOARD_COLUMNS.find((column) => column.title === 'Done')?.id;
    const archiveColumnId = BOARD_COLUMNS.find((column) => column.title === 'Archived')?.id;
    const extra: ColumnId[] = [];
    if (
      blockColumnId !== undefined &&
      card.columnId !== finishedColumnId &&
      card.columnId !== archiveColumnId &&
      card.columnId !== blockColumnId &&
      !placement.includes(blockColumnId)
    ) {
      extra.push(blockColumnId);
    }
    if (
      blockColumnId !== undefined &&
      finishedColumnId !== undefined &&
      card.columnId === blockColumnId &&
      !placement.includes(finishedColumnId)
    ) {
      extra.push(finishedColumnId);
    }
    const ids = new Set<ColumnId>([...placement, ...extra]);
    return BOARD_COLUMNS.map((column) => column.id).filter((id) => ids.has(id));
  }

  private requestMoveTo(cardId: string, columnId: string): void {
    const target = BOARD_COLUMNS.find((column) => column.id === columnId);
    if (target !== undefined) {
      this.requestMove(cardId, target.id);
    }
  }

  private paintReviewSection(panel: HTMLElement, state: BoardState, card: TaskCard): void {
    const running = card.columnId === COLUMN_RUNNING;
    const inReview = card.columnId === COLUMN_REVIEW;
    if (
      !running &&
      !inReview &&
      card.workReport === undefined &&
      card.reviewSummary === undefined
    ) {
      return;
    }
    const section = document.createElement('section');
    section.className = 'card-review';
    if (running || inReview) {
      const row = divWithClass('card-review-row', section);
      const disabled = this.review?.busy === true;
      if (running) {
        this.handles.push(
          mountButton(row, {
            label: 'Request review',
            disabled,
            onClick: () => this.requestReview(card.id, 'request'),
          }),
        );
      } else {
        this.paintReviewLeaveButtons(row, state, card, disabled);
      }
    }
    if (card.workReport !== undefined) {
      divWithClass('card-review-work-report', section).textContent = card.workReport;
    }
    if (card.reviewSummary !== undefined) {
      divWithClass('card-review-summary', section).textContent = card.reviewSummary;
    }
    panel.append(section);
  }

  private paintReviewLeaveButtons(
    row: HTMLElement,
    state: BoardState,
    card: TaskCard,
    disabled: boolean,
  ): void {
    const targets = columnPlacementTargets(state, card.id);
    this.handles.push(
      mountButton(row, {
        label: 'Approve',
        disabled,
        onClick: () => this.requestReview(card.id, 'approve'),
      }),
    );
    for (const columnId of REVIEW_REJECT_COLUMNS) {
      if (!targets.includes(columnId)) {
        continue;
      }
      this.handles.push(
        mountButton(row, {
          label: `Send to ${columnTitle(columnId)}`,
          disabled,
          onClick: () => this.requestReview(card.id, 'reject', columnId),
        }),
      );
    }
  }

  private paintCardRunsSection(panel: HTMLElement, card: TaskCard): void {
    if (card.runAttempts === undefined || card.runAttempts.length === 0) {
      return;
    }
    const section = document.createElement('section');
    section.className = 'card-runs';
    for (const attempt of card.runAttempts) {
      const item = divWithClass('card-run-item', section);
      const lines: string[] = [];
      if (attempt.outcome !== undefined) {
        lines.push(`Outcome: ${attempt.outcome}`);
      }
      lines.push(`Started: ${formatDisplayTime(attempt.startedAtIso)}`);
      if (attempt.endedAtIso !== undefined) {
        lines.push(`Ended: ${formatDisplayTime(attempt.endedAtIso)}`);
      }
      if (attempt.summary !== undefined) {
        lines.push(`Summary: ${attempt.summary}`);
      }
      if (attempt.handoff !== undefined) {
        lines.push(...handoffLines(attempt.handoff));
      }
      item.textContent = lines.join('\n');
    }
    panel.append(section);
  }

  private paintCompletePrompt(parent: HTMLElement, complete: CompleteState): void {
    const section = document.createElement('div');
    section.className = 'card-complete-prompt';
    this.paintGateHeading(
      section,
      'card-complete-prompt-title',
      `Complete card: ${this.cardTitle(complete.cardId)}`,
    );
    const startLocksComplete = this.isStartBusyFor(complete.cardId);
    const appendLabeledArea = (
      parent: HTMLElement,
      fieldClass: string,
      labelText: string,
      value: string,
      onInput: (next: string) => void,
    ): void => {
      const field = divWithClass('card-prompt-field', parent);
      const label = document.createElement('label');
      label.className = 'card-prompt-field-label';
      label.textContent = labelText;
      const area = document.createElement('textarea');
      area.className = fieldClass;
      area.value = value;
      area.disabled = complete.busy || startLocksComplete;
      area.setAttribute('aria-label', labelText);
      area.addEventListener('input', () => {
        onInput(area.value);
      });
      label.append(area);
      field.append(label);
    };
    appendLabeledArea(
      section,
      'card-complete-prompt-summary',
      'Summary (required)',
      complete.draftSummary,
      (next) => {
        complete.draftSummary = next;
      },
    );
    const optional = document.createElement('details');
    optional.className = 'card-complete-optional';
    const optionalSummary = document.createElement('summary');
    optionalSummary.className = 'card-complete-optional-summary';
    optionalSummary.textContent = 'Optional handoff detail';
    optional.append(optionalSummary);
    section.append(optional);
    appendLabeledArea(
      optional,
      'card-complete-prompt-changed-files',
      'Changed files (optional)',
      complete.draftChangedFiles,
      (next) => {
        complete.draftChangedFiles = next;
      },
    );
    appendLabeledArea(
      optional,
      'card-complete-prompt-how-verified',
      'How verified (optional)',
      complete.draftHowVerified,
      (next) => {
        complete.draftHowVerified = next;
      },
    );
    appendLabeledArea(
      optional,
      'card-complete-prompt-remaining-risk',
      'Remaining risk (optional)',
      complete.draftRemainingRisk,
      (next) => {
        complete.draftRemainingRisk = next;
      },
    );
    this.associatePromptError(
      section,
      'card-complete-prompt',
      'card-complete-prompt-error',
      `card-complete-prompt-error-${String(complete.completeId)}`,
      complete.error,
      'textarea.card-complete-prompt-summary',
    );
    const actions = divWithClass('card-complete-prompt-actions', section);
    this.gateConfirmHandle = this.holdChrome(
      mountButton(actions, {
        label: 'Confirm complete',
        variant: 'default',
        loading: complete.busy,
        disabled: complete.busy || startLocksComplete,
        onClick: () => this.submitComplete(),
      }),
    );
    this.gateCancelHandle = this.holdChrome(
      mountButton(actions, {
        label: 'Cancel',
        variant: 'ghost',
        onClick: () => this.cancelComplete(),
      }),
    );
    parent.append(section);
  }

  private paintReviewPrompt(parent: HTMLElement, review: ReviewState): void {
    const section = document.createElement('div');
    section.className = 'card-review-prompt';
    this.paintGateHeading(
      section,
      'card-review-prompt-title',
      `${reviewPromptHeading(review)}: ${this.cardTitle(review.cardId)}`,
    );
    const field = document.createElement('label');
    field.className = 'card-prompt-field-label';
    const caption = document.createElement('span');
    caption.textContent = reviewPromptCaption(review.action);
    const textarea = document.createElement('textarea');
    textarea.className = 'card-review-prompt-text';
    textarea.value = review.draft;
    textarea.disabled = review.busy;
    textarea.addEventListener('input', () => {
      review.draft = textarea.value;
    });
    field.append(caption, textarea);
    section.append(field);
    this.associatePromptError(
      section,
      'card-review-prompt',
      'card-review-prompt-error',
      `card-review-prompt-error-${String(review.reviewId)}`,
      review.error,
      'textarea.card-review-prompt-text',
    );
    const actions = divWithClass('card-review-prompt-actions', section);
    this.gateConfirmHandle = this.holdChrome(
      mountButton(actions, {
        label: reviewPromptConfirmLabel(review.action),
        variant: 'default',
        loading: review.busy,
        disabled: review.busy,
        onClick: () => this.submitReview(),
      }),
    );
    this.gateCancelHandle = this.holdChrome(
      mountButton(actions, {
        label: 'Cancel',
        variant: 'ghost',
        onClick: () => this.cancelReview(),
      }),
    );
    parent.append(section);
  }

  private buildSelectProps(
    card: TaskCard,
    detail: DetailState,
  ): SelectProps & { readonly placeholder: string; readonly disabled: boolean } {
    const projects = this.projects.projects;
    const options = projects.map((project) => ({
      id: project.id,
      label: project.name,
      hint: project.directory,
    }));
    const matched =
      card.assigneeProjectId === undefined
        ? undefined
        : projects.find((project) => project.id === card.assigneeProjectId);
    return {
      label: 'Assignee',
      value: matched === undefined ? null : matched.id,
      options,
      onChange: (projectId) => this.submitAssign(projectId),
      placeholder: selectPlaceholder(
        this.projects.status,
        options.length,
        card.assigneeProjectId !== undefined,
      ),
      disabled:
        options.length === 0 || detail.assigneeBusy !== null || detail.sessionBusy === 'start',
    };
  }

  private isStartBusyFor(cardId: string): boolean {
    return this.detail?.cardId === cardId && this.detail.sessionBusy === 'start';
  }

  private canStartFromProjectState(card: TaskCard): boolean {
    return (
      card.assigneeProjectId !== undefined &&
      this.projects.projects.some((project) => project.id === card.assigneeProjectId)
    );
  }

  private sessionProjectNote(card: TaskCard): string | undefined {
    if (card.assigneeProjectId === undefined) {
      return 'Project is required to start';
    }
    if (this.canStartFromProjectState(card)) {
      return undefined;
    }
    if (this.projects.status === 'loading') {
      return 'Loading projects...';
    }
    if (this.projects.status === 'error') {
      return this.projects.message;
    }
    return `Assigned project is unavailable: ${card.assigneeProjectId}`;
  }

  // Idle badge when polling is on, forced review is unset, and the live session is idle.
  private idleBadge(
    state: BoardState,
    card: TaskCard,
  ): { readonly className: string; readonly text: string } | undefined {
    if (card.columnId !== 'running' || card.goal === true) {
      return undefined;
    }
    if (state.waitingInputPollSeconds === undefined || state.idleTicksBeforeReview !== undefined) {
      return undefined;
    }
    const projection = this.sessionProjections[card.id];
    if (projection?.status !== 'ready' || projection.activity !== 'idle') {
      return undefined;
    }
    return { className: 'board-card-idle', text: 'Idle' };
  }

  private liveSessionFact(
    card: TaskCard,
  ): { readonly className: string; readonly text: string } | undefined {
    if (!hasLiveSession(card)) {
      return undefined;
    }
    const projection = this.sessionProjections[card.id];
    if (projection === undefined) {
      return undefined;
    }
    if (projection.status === 'loading') {
      return { className: 'board-card-session-status', text: 'Session loading' };
    }
    if (projection.status === 'unavailable') {
      return { className: 'board-card-session-status', text: 'Session unavailable' };
    }
    const parts = [`Activity: ${projection.activity}`];
    if (projection.outcome !== null) {
      parts.push(`Outcome: ${projection.outcome}`);
    }
    return { className: 'board-card-session-status', text: parts.join(' · ') };
  }

  private paintLiveSessionProjection(section: HTMLElement, card: TaskCard): void {
    const fact = this.liveSessionFact(card);
    if (fact === undefined) {
      return;
    }
    divWithClass('card-session-status', section).textContent = fact.text;
  }

  private paintSessionNotes(section: HTMLElement, card: TaskCard, detail: DetailState): void {
    const projectNote = this.sessionProjectNote(card);
    if (projectNote !== undefined) {
      divWithClass('card-session-note', section).textContent = projectNote;
    }
    if (detail.sessionWarning !== undefined) {
      divWithClass('card-session-note', section).textContent = detail.sessionWarning;
    }
    if (detail.sessionError !== undefined) {
      alertWithClass('card-session-error', section, detail.sessionError);
    }
  }

  private paintAgentSettingsSection(panel: HTMLElement, card: TaskCard, detail: DetailState): void {
    const lines: Array<{ readonly className: string; readonly text: string }> = [];
    if (card.tenant !== undefined) {
      lines.push({ className: 'card-detail-tenant', text: `Tenant: ${card.tenant}` });
    }
    if (card.skills !== undefined) {
      lines.push({ className: 'card-detail-skills', text: `Skills: ${card.skills.join(', ')}` });
    }
    if (card.model !== undefined) {
      lines.push({ className: 'card-detail-model', text: `Model: ${card.model}` });
    }
    if (card.modelProvider !== undefined) {
      lines.push({
        className: 'card-detail-model-provider',
        text: `Model provider: ${card.modelProvider}`,
      });
    }
    if (card.goal === true) {
      lines.push({ className: 'card-detail-goal', text: 'Goal card' });
    }
    if (card.goalMoveLimit !== undefined) {
      lines.push({
        className: 'card-detail-goal-limit',
        text: `Goal move limit: ${String(card.goalMoveLimit)}`,
      });
    }
    if (card.goalJudgeStatus !== undefined) {
      lines.push({
        className: 'card-detail-goal-status',
        text: `Goal judge status: ${card.goalJudgeStatus}`,
      });
    }
    const hasPr = card.prCompletionContract !== undefined || card.prBoundUrl !== undefined;
    if (lines.length === 0 && !hasPr) {
      return;
    }
    const details = document.createElement('details');
    details.className = 'card-agent-settings';
    details.open = detail.agentSettingsOpen;
    const summary = document.createElement('summary');
    summary.className = 'card-agent-settings-summary';
    summary.textContent = 'Agent settings';
    details.append(summary);
    for (const line of lines) {
      divWithClass(line.className, details).textContent = line.text;
    }
    if (hasPr) {
      const prSection = divWithClass('pr-completion-contract', details);
      if (card.prCompletionContract !== undefined) {
        divWithClass('pr-completion-contract-value', prSection).textContent =
          `PR completion contract: ${card.prCompletionContract}`;
      }
      if (card.prBoundUrl !== undefined) {
        divWithClass('pr-completion-contract-bound', prSection).textContent =
          `PR bound URL: ${card.prBoundUrl}`;
      }
    }
    details.addEventListener('toggle', () => {
      detail.agentSettingsOpen = details.open;
    });
    panel.append(details);
  }

  private paintScheduleSection(panel: HTMLElement, card: TaskCard, detail: DetailState): void {
    const section = document.createElement('section');
    section.className = 'card-schedule';
    panel.append(section);
    const field = divWithClass('card-schedule-field', section);
    const label = document.createElement('label');
    label.className = 'card-schedule-label';
    label.textContent = 'Schedule';
    const input = document.createElement('input');
    input.type = 'datetime-local';
    input.className = 'card-schedule-input';
    input.value = detail.scheduleDraft;
    input.disabled = detail.scheduleBusy;
    input.setAttribute('aria-label', 'Schedule');
    input.addEventListener('input', () => {
      detail.scheduleDraft = input.value;
    });
    label.append(input);
    field.append(label);
    const actions = divWithClass('card-schedule-actions', section);
    this.handles.push(
      mountButton(actions, {
        label: 'Save schedule',
        loading: detail.scheduleBusy,
        disabled: detail.scheduleBusy,
        onClick: () => this.submitCardSchedule(false),
      }),
    );
    this.handles.push(
      mountButton(actions, {
        label: 'Clear schedule',
        disabled:
          detail.scheduleBusy || (card.scheduledAtIso === undefined && detail.scheduleDraft === ''),
        onClick: () => this.submitCardSchedule(true),
      }),
    );
    if (detail.scheduleError !== undefined) {
      const error = alertWithClass(
        'card-schedule-error',
        section,
        detail.scheduleError,
        `card-schedule-error-${String(detail.detailId)}`,
      );
      markInvalid(input, error);
    }
    wrapElementChildren(section, 'Schedule', detail.scheduleOpen, (open) => {
      detail.scheduleOpen = open;
    });
  }

  private submitCardSchedule(clear: boolean): void {
    const detail = this.detail;
    const handlers = this.handlers;
    if (
      detail === null ||
      handlers === undefined ||
      detail.scheduleBusy ||
      detail.mode !== 'view'
    ) {
      return;
    }
    let scheduledAtIso: string | null;
    try {
      scheduledAtIso = clear ? null : datetimeLocalValueToIso(detail.scheduleDraft);
    } catch (reason) {
      detail.scheduleError = messageOf(reason);
      this.paint();
      return;
    }
    const detailId = detail.detailId;
    detail.scheduleBusy = true;
    detail.scheduleError = undefined;
    this.paint();
    handlers.onSetCardSchedule(detail.cardId, scheduledAtIso).then(
      (next) => {
        const open = this.detail;
        if (open !== null && open.detailId === detailId) {
          open.scheduleBusy = false;
          open.scheduleError = undefined;
          const card = next.tasks.find((task) => task.id === open.cardId);
          open.scheduleDraft = isoToDatetimeLocalValue(card?.scheduledAtIso ?? '');
        }
        this.renderBoard(next, handlers);
      },
      (reason: unknown) => {
        const open = this.detail;
        if (open === null || open.detailId !== detailId) {
          return;
        }
        open.scheduleBusy = false;
        open.scheduleError = messageOf(reason);
        this.paint();
      },
    );
  }

  private paintSessionSection(panel: HTMLElement, card: TaskCard, detail: DetailState): void {
    const hasSession = card.assigneeSessionId !== undefined;
    const isReady = card.columnId === 'ready';
    if (
      !isReady &&
      !hasSession &&
      detail.sessionError === undefined &&
      detail.sessionWarning === undefined
    ) {
      return;
    }
    const section = document.createElement('section');
    section.className = 'card-session';
    panel.append(section);
    let buttonHandle: ButtonHandle | null = null;
    if (hasSession) {
      const row = divWithClass('card-session-row', section);
      buttonHandle = mountButton(row, {
        label: 'Open session',
        loading: detail.sessionBusy === 'open',
        disabled: detail.sessionBusy !== null,
        onClick: () => this.submitOpenSession(),
      });
      divWithClass('card-session-id', row).textContent = `Session: ${card.assigneeSessionId}`;
      this.paintLiveSessionProjection(section, card);
      if (isReady) {
        divWithClass('card-session-note', section).textContent =
          'Prior session is kept; Start opens a new run';
      }
      if (detail.sessionWarning !== undefined) {
        divWithClass('card-session-note', section).textContent = detail.sessionWarning;
      }
      if (detail.sessionError !== undefined) {
        alertWithClass('card-session-error', section, detail.sessionError);
      }
    } else if (isReady) {
      const row = divWithClass('card-session-row', section);
      buttonHandle = mountButton(row, {
        label: 'Start',
        loading: detail.sessionBusy === 'start',
        disabled: detail.sessionBusy !== null || !this.canStartFromProjectState(card),
        onClick: () => this.submitSessionStart(),
      });
      this.paintSessionNotes(section, card, detail);
    } else {
      if (detail.sessionWarning !== undefined) {
        divWithClass('card-session-note', section).textContent = detail.sessionWarning;
      }
      if (detail.sessionError !== undefined) {
        alertWithClass('card-session-error', section, detail.sessionError);
      }
    }
    this.sessionView = { section, buttonHandle };
  }

  private submitSessionStart(): void {
    const detail = this.detail;
    const handlers = this.handlers;
    if (
      detail === null ||
      handlers === undefined ||
      detail.mode !== 'view' ||
      detail.sessionBusy !== null
    ) {
      return;
    }
    const detailId = detail.detailId;
    detail.sessionBusy = 'start';
    detail.sessionError = undefined;
    detail.sessionWarning = undefined;
    this.paint();
    handlers.onStartCardSession(detail.cardId).then(
      (outcome) => {
        const open = this.detail;
        if (open !== null && open.detailId === detailId) {
          open.sessionBusy = null;
          open.sessionError = undefined;
          open.sessionWarning = outcome.warning;
        }
        this.renderBoard(outcome.board, handlers);
      },
      (reason: unknown) => {
        const open = this.detail;
        if (open === null || open.detailId !== detailId) {
          return;
        }
        open.sessionBusy = null;
        open.sessionError = messageOf(reason);
        this.paint();
      },
    );
  }

  private submitOpenSession(): void {
    const detail = this.detail;
    const handlers = this.handlers;
    if (
      detail === null ||
      handlers === undefined ||
      detail.mode !== 'view' ||
      detail.sessionBusy !== null
    ) {
      return;
    }
    const detailId = detail.detailId;
    detail.sessionBusy = 'open';
    detail.sessionError = undefined;
    this.paint();
    handlers.onOpenCardSession(detail.cardId).then(
      () => {
        const open = this.detail;
        if (open === null || open.detailId !== detailId) {
          return;
        }
        open.sessionBusy = null;
        open.sessionError = undefined;
        this.paint();
      },
      (reason: unknown) => {
        const open = this.detail;
        if (open === null || open.detailId !== detailId) {
          return;
        }
        open.sessionBusy = null;
        open.sessionError = messageOf(reason);
        this.paint();
      },
    );
  }

  private paintAssigneeNotes(section: HTMLElement, card: TaskCard, detail: DetailState): void {
    const projects = this.projects.projects;
    const matched =
      card.assigneeProjectId === undefined
        ? undefined
        : projects.find((project) => project.id === card.assigneeProjectId);
    if (card.assigneeProjectId !== undefined && matched === undefined) {
      divWithClass('card-assignee-current', section).textContent =
        `Assigned project: ${card.assigneeProjectId}`;
    }
    if (this.projects.status === 'loading' && projects.length > 0) {
      divWithClass('card-assignee-status', section).textContent = 'Loading projects...';
    }
    if (this.projects.status === 'error') {
      alertWithClass('card-assignee-host-error', section, this.projects.message);
    }
    if (detail.assigneeError !== undefined) {
      const error = alertWithClass(
        'card-assignee-error',
        section,
        detail.assigneeError,
        `card-assignee-error-${String(detail.detailId)}`,
      );
      const trigger = section.querySelector<HTMLElement>('button.oc-sdk-trigger');
      if (trigger !== null) {
        markInvalid(trigger, error);
      }
    }
  }

  private paintAssigneeSection(panel: HTMLElement, card: TaskCard, detail: DetailState): void {
    const section = document.createElement('section');
    section.className = 'card-assignee';
    panel.append(section);
    const row = divWithClass('card-assignee-row', section);
    const selectHandle = mountSelect(row, this.buildSelectProps(card, detail));
    if (card.assigneeProjectId !== undefined) {
      this.handles.push(
        mountButton(row, {
          label: 'Unassign',
          variant: 'ghost',
          loading: detail.assigneeBusy === 'clear',
          disabled:
            detail.assigneeBusy !== null ||
            detail.sessionBusy === 'start' ||
            cardHasOpenRunAttempt(card),
          onClick: () => this.submitUnassign(),
        }),
      );
    }
    this.paintAssigneeNotes(section, card, detail);
    this.assigneeView = { section, row, selectHandle };
  }

  private runAssigneeCommand(
    busy: 'assign' | 'clear',
    call: (handlers: BoardHandlers, cardId: string) => Promise<BoardState>,
    onSuccess?: (open: DetailState) => void,
  ): void {
    const detail = this.detail;
    const handlers = this.handlers;
    if (
      detail === null ||
      handlers === undefined ||
      detail.assigneeBusy !== null ||
      detail.sessionBusy === 'start' ||
      detail.mode !== 'view'
    ) {
      return;
    }
    const detailId = detail.detailId;
    detail.assigneeBusy = busy;
    detail.assigneeError = undefined;
    this.paint();
    call(handlers, detail.cardId).then(
      (next) => {
        const open = this.detail;
        if (open !== null && open.detailId === detailId) {
          open.assigneeBusy = null;
          open.assigneeError = undefined;
          onSuccess?.(open);
        }
        this.renderBoard(next, handlers);
      },
      (reason: unknown) => {
        const open = this.detail;
        if (open === null || open.detailId !== detailId) {
          return;
        }
        open.assigneeBusy = null;
        open.assigneeError = messageOf(reason);
        this.paint();
      },
    );
  }

  private submitAssign(projectId: string): void {
    this.runAssigneeCommand('assign', (handlers, cardId) =>
      handlers.onSetCardAssignee(cardId, projectId),
    );
  }

  private submitUnassign(): void {
    this.runAssigneeCommand(
      'clear',
      (handlers, cardId) => handlers.onClearCardAssignee(cardId),
      (open) => {
        open.sessionError = undefined;
        open.sessionWarning = undefined;
      },
    );
  }

  private submitLinkParent(parentId: string): void {
    this.runDependencyCommand({ op: 'link' }, (handlers, cardId) =>
      handlers.onLinkCardParent(cardId, parentId),
    );
  }

  private submitUnlinkParent(parentId: string): void {
    this.runDependencyCommand({ op: 'unlink-parent', cardId: parentId }, (handlers, cardId) =>
      handlers.onUnlinkCardParent(cardId, parentId),
    );
  }

  private submitUnlinkChild(childId: string): void {
    this.runDependencyCommand({ op: 'unlink-child', cardId: childId }, (handlers, cardId) =>
      handlers.onUnlinkCardParent(childId, cardId),
    );
  }

  private runDependencyCommand(
    busy: Exclude<DependencyBusy, null>,
    call: (handlers: BoardHandlers, cardId: string) => Promise<BoardState>,
  ): void {
    const detail = this.detail;
    const handlers = this.handlers;
    if (
      detail === null ||
      handlers === undefined ||
      detail.mode !== 'view' ||
      detail.dependencyBusy !== null ||
      detail.sessionBusy === 'start'
    ) {
      return;
    }
    const detailId = detail.detailId;
    detail.dependencyBusy = busy;
    detail.dependencyError = undefined;
    this.paint();
    call(handlers, detail.cardId).then(
      (next) => {
        const open = this.detail;
        if (open !== null && open.detailId === detailId) {
          open.dependencyBusy = null;
          open.dependencyError = undefined;
        }
        this.renderBoard(next, handlers);
      },
      (reason: unknown) => {
        const open = this.detail;
        if (open === null || open.detailId !== detailId) {
          return;
        }
        open.dependencyBusy = null;
        open.dependencyError = messageOf(reason);
        this.paint();
      },
    );
  }

  private isNameFormShown(label: string | undefined, detail: DetailState): boolean {
    return label === undefined || detail.nameEditing || detail.nameBusy;
  }

  private hasComposerLabel(label: string | undefined, detail: DetailState): label is string {
    return !this.isNameFormShown(label, detail);
  }

  private paintTriageSection(panel: HTMLElement, card: TaskCard, detail: DetailState): void {
    const section = document.createElement('section');
    section.className = 'card-triage';
    panel.append(section);
    const row = divWithClass('card-triage-row', section);
    this.handles.push(
      mountButton(row, {
        label: 'Specify',
        disabled: detail.triageBusy,
        onClick: () => this.submitTriageSpecify(card.id),
      }),
    );
    this.handles.push(
      mountButton(row, {
        label: 'Decompose',
        disabled: detail.triageBusy,
        onClick: () => this.submitTriageDecompose(card.id),
      }),
    );
    if (detail.triageError !== undefined) {
      alertWithClass('card-triage-error', section, detail.triageError);
    } else if (card.triageAgentError !== undefined) {
      alertWithClass('card-triage-error', section, card.triageAgentError);
    } else if (detail.triageNotice !== undefined) {
      divWithClass('card-triage-notice', section).textContent = detail.triageNotice;
    }
  }

  private submitTriageSpecify(cardId: string): void {
    const handlers = this.handlers;
    const detail = this.detail;
    if (handlers === undefined || detail === null || detail.cardId !== cardId) {
      return;
    }
    detail.triageBusy = true;
    detail.triageError = undefined;
    detail.triageNotice = undefined;
    this.paint();
    const detailId = detail.detailId;
    handlers.onTriageSpecify(cardId).then(
      () => {
        const open = this.detail;
        if (open === null || open.detailId !== detailId) {
          return;
        }
        open.triageBusy = false;
        this.paint();
      },
      (reason: unknown) => {
        const open = this.detail;
        if (open === null || open.detailId !== detailId) {
          return;
        }
        open.triageBusy = false;
        open.triageError = messageOf(reason);
        this.paint();
      },
    );
  }

  private submitTriageDecompose(cardId: string): void {
    const handlers = this.handlers;
    const detail = this.detail;
    if (handlers === undefined || detail === null || detail.cardId !== cardId) {
      return;
    }
    detail.triageBusy = true;
    detail.triageError = undefined;
    detail.triageNotice = undefined;
    this.paint();
    const detailId = detail.detailId;
    handlers.onTriageDecompose(cardId).then(
      () => {
        const open = this.detail;
        if (open === null || open.detailId !== detailId) {
          return;
        }
        open.triageBusy = false;
        this.paint();
      },
      (reason: unknown) => {
        const open = this.detail;
        if (open === null || open.detailId !== detailId) {
          return;
        }
        open.triageBusy = false;
        open.triageError = messageOf(reason);
        this.paint();
      },
    );
  }

  private holdsDrafts(state: BoardState, detail: DetailState): boolean {
    return (
      detail.triageBusy ||
      detail.scheduleBusy ||
      detail.attachmentBusy ||
      detail.assigneeBusy !== null ||
      detail.sessionBusy !== null ||
      detail.dependencyBusy !== null ||
      detail.commentDraft !== '' ||
      detail.commentBusy ||
      detail.hotspotFileBusy ||
      detail.nameBusy ||
      detail.nameEditing ||
      (this.complete !== null && this.complete.cardId === detail.cardId) ||
      (this.block !== null && this.block.cardId === detail.cardId) ||
      detail.blockBusy ||
      (this.isNameFormShown(state.userLabel, detail) && detail.nameDraft !== '') ||
      this.dispatcherSettingsBusy
    );
  }

  private async confirmRemoveAttachment(
    cardId: string,
    attachmentId: string,
    attachmentName: string,
    detailId: number,
  ): Promise<void> {
    const handlers = this.handlers;
    if (handlers?.onRemoveCardAttachment === undefined || this.detail?.detailId !== detailId) {
      return;
    }
    const accepted = await openChromeConfirm(this.root, {
      title: 'Remove attachment',
      body: `Remove attachment ${attachmentName}?`,
      names: [],
      confirmLabel: 'Remove',
      destructive: false,
    });
    const open = this.detail;
    if (!accepted || open === null || open.detailId !== detailId) {
      return;
    }
    if (handlers.onRemoveCardAttachment === undefined) {
      return;
    }
    open.attachmentBusy = true;
    open.attachmentError = undefined;
    this.paint();
    handlers.onRemoveCardAttachment(cardId, attachmentId).then(
      (next) => {
        if (this.detail?.detailId === detailId) {
          this.detail.attachmentBusy = false;
        }
        this.renderBoard(next, handlers);
      },
      (reason: unknown) => {
        if (this.detail?.detailId !== detailId) {
          return;
        }
        this.detail.attachmentBusy = false;
        this.detail.attachmentError = messageOf(reason);
        this.paint();
      },
    );
  }

  private paintAttachmentsSection(panel: HTMLElement, card: TaskCard, detail: DetailState): void {
    const section = document.createElement('section');
    section.className = 'card-attachments';
    panel.append(section);
    const title = divWithClass('card-attachments-title', section);
    const items = card.attachments ?? [];
    title.textContent = `Attachments ${String(items.length)}`;
    for (const item of items) {
      const row = divWithClass('card-attachment-row', section);
      const meta = divWithClass('card-attachment-meta', row);
      meta.textContent = `${item.name} (${String(item.byteLength)} bytes) [${item.id}]`;
      const actions = divWithClass('card-attachment-actions', row);
      const handlers = this.handlers;
      if (handlers?.onDownloadCardAttachment !== undefined) {
        this.handles.push(
          mountButton(actions, {
            label: 'Download',
            loading: detail.attachmentBusy,
            disabled: detail.attachmentBusy,
            onClick: () => {
              const open = this.detail;
              if (open === null || handlers.onDownloadCardAttachment === undefined) {
                return;
              }
              open.attachmentBusy = true;
              open.attachmentError = undefined;
              this.paint();
              handlers.onDownloadCardAttachment(card.id, item.id).then(
                () => {
                  if (this.detail?.detailId === open.detailId) {
                    open.attachmentBusy = false;
                    this.paint();
                  }
                },
                (reason: unknown) => {
                  if (this.detail?.detailId !== open.detailId) {
                    return;
                  }
                  open.attachmentBusy = false;
                  open.attachmentError = messageOf(reason);
                  this.paint();
                },
              );
            },
          }),
        );
      }
      if (handlers?.onRemoveCardAttachment !== undefined) {
        this.handles.push(
          mountButton(actions, {
            label: 'Remove',
            loading: detail.attachmentBusy,
            disabled: detail.attachmentBusy,
            onClick: () => {
              const open = this.detail;
              if (open === null || handlers.onRemoveCardAttachment === undefined) {
                return;
              }
              void this.confirmRemoveAttachment(card.id, item.id, item.name, open.detailId);
            },
          }),
        );
      }
    }
    const handlers = this.handlers;
    let fileInput: HTMLInputElement | undefined;
    if (handlers?.onAttachCardFile !== undefined) {
      const input = document.createElement('input');
      input.type = 'file';
      input.setAttribute('aria-label', 'Attach file');
      input.disabled = detail.attachmentBusy;
      input.addEventListener('change', () => {
        const file = input.files?.[0];
        if (file === undefined || handlers.onAttachCardFile === undefined) {
          return;
        }
        const open = this.detail;
        if (open === null) {
          return;
        }
        open.attachmentBusy = true;
        open.attachmentError = undefined;
        this.paint();
        const reader = new FileReader();
        reader.onload = () => {
          const result = reader.result;
          if (typeof result !== 'string' || handlers.onAttachCardFile === undefined) {
            open.attachmentBusy = false;
            open.attachmentError = 'Failed to read file';
            this.paint();
            return;
          }
          const comma = result.indexOf(',');
          const contentBase64 = comma >= 0 ? result.slice(comma + 1) : result;
          handlers.onAttachCardFile(card.id, { name: file.name, contentBase64 }).then(
            (next) => {
              if (this.detail?.detailId === open.detailId) {
                open.attachmentBusy = false;
              }
              this.renderBoard(next, handlers);
            },
            (reason: unknown) => {
              if (this.detail?.detailId !== open.detailId) {
                return;
              }
              open.attachmentBusy = false;
              open.attachmentError = messageOf(reason);
              this.paint();
            },
          );
        };
        reader.onerror = () => {
          open.attachmentBusy = false;
          open.attachmentError = 'Failed to read file';
          this.paint();
        };
        reader.readAsDataURL(file);
      });
      fileInput = input;
      section.append(input);
    }
    if (detail.attachmentError !== undefined) {
      const error = alertWithClass(
        'card-attachments-error',
        section,
        detail.attachmentError,
        `card-attachments-error-${String(detail.detailId)}`,
      );
      if (fileInput !== undefined) {
        markInvalid(fileInput, error);
      }
    }
    wrapElementChildren(section, 'Attachments', detail.attachmentsOpen, (open) => {
      detail.attachmentsOpen = open;
    });
  }

  private paintCommentSection(
    panel: HTMLElement,
    state: BoardState,
    card: TaskCard,
    detail: DetailState,
  ): void {
    const section = document.createElement('section');
    section.className = 'card-comments';
    panel.append(section);
    const comments = card.comments ?? [];
    divWithClass('card-comments-title', section).textContent =
      `Comments ${String(comments.length)}`;
    this.paintCommentList(section, comments);
    this.paintHotspotFileActions(section, state, card, detail);
    const label = state.userLabel;
    if (!this.hasComposerLabel(label, detail)) {
      this.paintNameForm(section, label, detail);
      return;
    }
    // Reset hidden name drafts during view paint so an unseen draft cannot lock navigation.
    detail.nameDraft = '';
    detail.nameError = undefined;
    this.paintCommentComposer(section, label, detail);
  }

  private paintCommentList(section: HTMLElement, comments: readonly CardComment[]): void {
    const list = divWithClass('card-comment-list', section);
    if (comments.length === 0) {
      divWithClass('card-comment-empty', list).textContent = 'No comments yet';
      return;
    }
    for (const comment of comments) {
      const item = divWithClass('card-comment', list);
      if (hotspotPathFromCommentText(comment.text) !== undefined) {
        item.classList.add('card-comment-hotspot');
        item.dataset.testid = 'hotspot-comment';
      }
      divWithClass('card-comment-author', item).textContent = comment.author;
      const timestamp = document.createElement('time');
      timestamp.className = 'card-comment-time';
      timestamp.setAttribute('datetime', comment.createdAtIso);
      timestamp.title = comment.createdAtIso;
      timestamp.textContent = formatDisplayTime(comment.createdAtIso);
      item.append(timestamp);
      divWithClass('card-comment-text', item).textContent = comment.text;
    }
  }

  private paintHotspotFileActions(
    section: HTMLElement,
    state: BoardState,
    card: TaskCard,
    detail: DetailState,
  ): void {
    const paths = hotspotPathsForCardActions(state, card);
    if (paths.length === 0) {
      return;
    }
    const handlers = this.handlers;
    if (handlers === undefined) {
      return;
    }
    const box = divWithClass('card-hotspot-actions', section);
    if (detail.hotspotFileError !== undefined) {
      alertWithClass('card-hotspot-actions-error', box, detail.hotspotFileError);
    }
    const row = divWithClass('card-hotspot-actions-row', box);
    const label = 'Create card for file';
    for (const path of paths) {
      this.handles.push(
        mountButton(row, {
          label,
          disabled: detail.hotspotFileBusy,
          loading: detail.hotspotFileBusy,
          onClick: () => {
            const open = this.detail;
            if (open === null || open.cardId !== card.id) {
              return;
            }
            void this.confirmHotspotFileCard(open, path, handlers);
          },
        }),
      );
      const buttons = row.querySelectorAll<HTMLButtonElement>('button');
      const last = buttons[buttons.length - 1];
      if (last !== undefined) {
        last.classList.add('hotspot-file-action');
        last.dataset.testid = 'hotspot-file-action';
        last.dataset.hotspotPath = path;
      }
    }
  }

  private async confirmHotspotFileCard(
    open: DetailState,
    path: string,
    handlers: BoardHandlers,
  ): Promise<void> {
    const accepted = await openChromeConfirm(this.root, {
      title: 'Create card for file',
      body: path,
      names: [],
      confirmLabel: 'Create card for file',
      destructive: false,
    });
    if (!accepted || this.detail?.detailId !== open.detailId) {
      return;
    }
    open.hotspotFileBusy = true;
    open.hotspotFileError = undefined;
    this.paint();
    handlers.onEnsureHotspotFileCard(path).then(
      (outcome) => {
        if (this.detail?.detailId !== open.detailId) {
          return;
        }
        open.hotspotFileBusy = false;
        if (this.detail?.cardId !== outcome.cardId) {
          this.closeDetail();
        }
        this.renderBoard(outcome.board, handlers);
        this.openDetail(outcome.cardId);
      },
      (reason: unknown) => {
        if (this.detail?.detailId !== open.detailId) {
          return;
        }
        open.hotspotFileBusy = false;
        open.hotspotFileError = messageOf(reason);
        this.paint();
      },
    );
  }

  private paintNameForm(
    section: HTMLElement,
    label: string | undefined,
    detail: DetailState,
  ): void {
    const box = divWithClass('card-comment-name', section);
    this.handles.push(
      mountTextField(box, {
        label: 'Your name',
        value: detail.nameDraft,
        onChange: (value) => {
          detail.nameDraft = value;
        },
        disabled: detail.nameBusy,
      }),
    );
    if (detail.nameError !== undefined) {
      const error = divWithClass('card-comment-name-error', box);
      error.id = `card-comment-name-error-${String(detail.detailId)}`;
      error.setAttribute('role', 'alert');
      error.textContent = detail.nameError;
      bindFieldAlert(box, error);
    }
    const actions = divWithClass('card-comment-name-actions', box);
    this.handles.push(
      mountButton(actions, {
        label: 'Save name',
        loading: detail.nameBusy,
        onClick: () => this.submitName(),
      }),
    );
    if (label !== undefined) {
      this.handles.push(
        mountButton(actions, {
          label: 'Cancel',
          disabled: detail.nameBusy,
          onClick: () => this.cancelName(),
        }),
      );
    }
  }

  private paintCommentComposer(section: HTMLElement, label: string, detail: DetailState): void {
    const asRow = divWithClass('card-comment-as', section);
    const asText = document.createElement('span');
    asText.className = 'card-comment-as-text';
    asText.textContent = `Commenting as ${label}`;
    asRow.append(asText);
    this.handles.push(
      mountButton(asRow, {
        label: 'Change name',
        disabled: detail.commentBusy,
        onClick: () => this.beginNameEdit(),
      }),
    );
    const compose = divWithClass('card-comment-compose', section);
    this.handles.push(
      mountTextField(compose, {
        label: 'Comment',
        value: detail.commentDraft,
        multiline: true,
        rows: COMMENT_ROWS,
        onChange: (value) => {
          detail.commentDraft = value;
        },
        disabled: detail.commentBusy,
      }),
    );
    if (detail.commentError !== undefined) {
      const error = divWithClass('card-comment-error', compose);
      error.id = `card-comment-error-${String(detail.detailId)}`;
      error.setAttribute('role', 'alert');
      error.textContent = detail.commentError;
      bindFieldAlert(compose, error);
    }
    const actions = divWithClass('card-comment-actions', compose);
    this.handles.push(
      mountButton(actions, {
        label: 'Send',
        loading: detail.commentBusy,
        onClick: () => this.submitComment(),
      }),
    );
  }

  private paintDetailEdit(panel: HTMLElement, detail: DetailState): void {
    this.handles.push(
      mountTextField(panel, {
        label: 'Title',
        value: detail.titleDraft,
        onChange: (value) => {
          detail.titleDraft = value;
        },
        disabled: detail.busy,
      }),
    );
    this.handles.push(
      mountTextField(panel, {
        label: 'Description',
        value: detail.descriptionDraft,
        multiline: true,
        rows: DESCRIPTION_ROWS,
        onChange: (value) => {
          detail.descriptionDraft = value;
        },
        disabled: detail.busy,
      }),
    );
    this.handles.push(
      mountTextField(panel, {
        label: 'Priority',
        helper: PRIORITY_FIELD_HELPER,
        value: detail.priorityDraft,
        onChange: (value) => {
          detail.priorityDraft = value;
        },
        disabled: detail.busy,
      }),
    );
    const agentSettings = document.createElement('details');
    agentSettings.className = 'card-agent-settings';
    agentSettings.open = detail.agentSettingsOpen;
    const agentSummary = document.createElement('summary');
    agentSummary.className = 'card-agent-settings-summary';
    agentSummary.textContent = 'Agent settings';
    agentSettings.append(agentSummary);
    panel.append(agentSettings);
    this.handles.push(
      mountTextField(agentSettings, {
        label: 'Tenant',
        value: detail.tenantDraft,
        onChange: (value) => {
          detail.tenantDraft = value;
        },
        disabled: detail.busy,
      }),
    );
    this.handles.push(
      mountTextField(agentSettings, {
        label: 'Skills',
        helper: 'Each skill is one line',
        value: detail.skillsDraft,
        onChange: (value) => {
          detail.skillsDraft = value;
        },
        disabled: detail.busy,
      }),
    );
    this.handles.push(
      mountTextField(agentSettings, {
        label: 'Model',
        value: detail.modelDraft,
        onChange: (value) => {
          detail.modelDraft = value;
        },
        disabled: detail.busy,
      }),
    );
    this.handles.push(
      mountTextField(agentSettings, {
        label: 'Model provider',
        value: detail.modelProviderDraft,
        onChange: (value) => {
          detail.modelProviderDraft = value;
        },
        disabled: detail.busy,
      }),
    );
    const goalLabel = document.createElement('label');
    goalLabel.className = 'oc-sdk-field card-detail-goal-field';
    const goalText = document.createElement('span');
    goalText.className = 'oc-sdk-field-label';
    goalText.textContent = 'Goal';
    const goalInput = document.createElement('input');
    goalInput.className = 'oc-sdk-input';
    goalInput.type = 'checkbox';
    goalInput.checked = detail.goalDraft;
    goalInput.disabled = detail.busy;
    goalInput.addEventListener('change', () => {
      detail.goalDraft = goalInput.checked;
      detail.goalTouched = true;
    });
    goalLabel.append(goalText, goalInput);
    agentSettings.append(goalLabel);
    this.handles.push(
      mountTextField(agentSettings, {
        label: 'Goal move limit',
        value: detail.goalMoveLimitDraft,
        onChange: (value) => {
          detail.goalMoveLimitDraft = value;
          detail.goalMoveLimitTouched = true;
        },
        disabled: detail.busy,
      }),
    );
    const openCard = this.state?.tasks.find((task) => task.id === detail.cardId);
    if (openCard?.prBoundUrl !== undefined) {
      const bound = divWithClass('pr-completion-contract-bound', agentSettings);
      bound.textContent = `PR bound URL: ${openCard.prBoundUrl}`;
    }
    agentSettings.addEventListener('toggle', () => {
      detail.agentSettingsOpen = agentSettings.open;
    });
    this.paintDetailError(panel, detail);
    const actions = divWithClass('card-detail-actions', panel);
    this.handles.push(
      mountButton(actions, {
        label: 'Save',
        variant: 'default',
        loading: detail.busy,
        onClick: () => this.submitEdit(),
      }),
    );
    this.handles.push(
      mountButton(actions, {
        label: 'Cancel',
        variant: 'ghost',
        disabled: detail.busy,
        onClick: () => this.cancelEdit(),
      }),
    );
  }

  private paintDetailError(panel: HTMLElement, detail: DetailState): void {
    if (detail.error === undefined) {
      return;
    }
    const error = alertWithClass(
      'card-detail-error',
      panel,
      detail.error,
      `card-detail-error-${String(detail.detailId)}`,
    );
    const message = detail.error.toLowerCase();
    if (message.includes('title')) {
      const title = labeledControl(panel, 'Title');
      if (title !== null) {
        markInvalid(title, error);
      }
    }
    if (message.includes('priority')) {
      const priority = labeledControl(panel, 'Priority');
      if (priority !== null) {
        markInvalid(priority, error);
      }
    }
  }

  private openForm(columnId: ColumnId): void {
    if (this.form?.busy || this.form?.columnId === columnId) {
      return;
    }
    this.formCounter += 1;
    this.form = {
      formId: this.formCounter,
      columnId,
      draft: '',
      error: undefined,
      busy: false,
    };
    this.paint();
    this.focusFirstField('.board-card-form');
  }

  // Puts the caret in the first text field of a container, so typing can start at once.
  private focusFirstField(containerSelector: string): void {
    this.root.querySelector<HTMLElement>(`${containerSelector} .oc-sdk-input`)?.focus();
  }

  // Moves focus into a freshly opened detail. Later paints rebuild the panel and must not steal the caret.
  private focusOpenedDetail(panel: HTMLElement): void {
    const actions = panel.querySelector('.card-detail-actions');
    const close = [...(actions?.querySelectorAll('button') ?? [])].find(
      (button) => button.textContent === 'Close',
    );
    const heading = panel.querySelector<HTMLElement>('h2.card-detail-title');
    (close ?? heading)?.focus();
  }

  // Returns the focus to a card after its detail closes, so a keyboard user keeps the place.
  private focusCard(cardId: string): void {
    for (const node of this.root.querySelectorAll<HTMLElement>('div.board-card')) {
      if (node.dataset.cardId === cardId) {
        node.focus();
        return;
      }
    }
  }

  private cancel(): void {
    if (this.form === null || this.form.busy) {
      return;
    }
    this.form = null;
    this.paint();
  }

  private submit(): void {
    const form = this.form;
    const handlers = this.handlers;
    if (form === null || form.busy || handlers === undefined) {
      return;
    }
    const formId = form.formId;
    form.busy = true;
    form.error = undefined;
    this.paint();
    handlers.onCreateCard(form.columnId, form.draft).then(
      (next) => {
        if (this.form?.formId !== formId) {
          return;
        }
        this.form = null;
        this.renderBoard(next, handlers);
      },
      (reason: unknown) => {
        const open = this.form;
        if (open === null || open.formId !== formId) {
          return;
        }
        open.busy = false;
        open.error = messageOf(reason);
        this.paint();
        this.focusFirstField('.board-card-form');
      },
    );
  }

  private openDetail(cardId: string): void {
    const state = this.state;
    if (state === undefined) {
      return;
    }
    const open = this.detail;
    if (open !== null) {
      if (open.cardId === cardId && open.mode === 'view' && !this.holdsDrafts(state, open)) {
        this.closeDetail();
        return;
      }
      // A press never drops unsaved edit, comment, or shown name drafts.
      if (open.cardId === cardId || open.mode === 'edit' || this.holdsDrafts(state, open)) {
        return;
      }
    }
    this.detailCounter += 1;
    const opened = this.state?.tasks.find((task) => task.id === cardId);
    this.detail = {
      detailId: this.detailCounter,
      cardId,
      mode: 'view',
      titleDraft: '',
      descriptionDraft: '',
      priorityDraft: '',
      tenantDraft: '',
      skillsDraft: '',
      modelDraft: '',
      modelProviderDraft: '',
      goalDraft: opened?.goal === true,
      goalMoveLimitDraft: opened?.goalMoveLimit === undefined ? '' : String(opened.goalMoveLimit),
      goalTouched: false,
      goalMoveLimitTouched: false,
      error: undefined,
      busy: false,
      assigneeBusy: null,
      assigneeError: undefined,
      sessionBusy: null,
      sessionError: undefined,
      sessionWarning: undefined,
      dependencyBusy: null,
      dependencyError: undefined,
      commentDraft: '',
      commentError: undefined,
      commentBusy: false,
      hotspotFileBusy: false,
      hotspotFileError: undefined,
      nameEditing: false,
      nameDraft: '',
      nameError: undefined,
      nameBusy: false,
      blockBusy: false,
      triageBusy: false,
      triageError: undefined,
      triageNotice: undefined,
      scheduleBusy: false,
      scheduleDraft: isoToDatetimeLocalValue(opened?.scheduledAtIso ?? ''),
      scheduleError: undefined,
      attachmentBusy: false,
      attachmentError: undefined,
      agentSettingsOpen: false,
      scheduleOpen: false,
      dependenciesOpen: false,
      attachmentsOpen: false,
      eventsOpen: false,
    };
    this.pendingDetailFocus = true;
    this.paint();
  }

  private beginEdit(): void {
    const detail = this.detail;
    if (detail === null || detail.mode !== 'view') {
      return;
    }
    const card = this.state?.tasks.find((task) => task.id === detail.cardId);
    if (card === undefined) {
      return;
    }
    detail.titleDraft = card.title;
    detail.descriptionDraft = card.description;
    detail.priorityDraft = card.priority === undefined ? '' : formatPriority(card.priority);
    detail.tenantDraft = card.tenant ?? '';
    detail.skillsDraft = card.skills === undefined ? '' : card.skills.join('\n');
    detail.modelDraft = card.model ?? '';
    detail.modelProviderDraft = card.modelProvider ?? '';
    detail.goalDraft = card.goal === true;
    detail.goalMoveLimitDraft = card.goalMoveLimit === undefined ? '' : String(card.goalMoveLimit);
    detail.goalTouched = false;
    detail.goalMoveLimitTouched = false;
    detail.agentSettingsOpen = false;
    detail.error = undefined;
    detail.mode = 'edit';
    this.paint();
    this.focusFirstField('section.card-detail');
  }

  private cancelEdit(): void {
    const detail = this.detail;
    if (detail === null || detail.busy || detail.mode !== 'edit') {
      return;
    }
    detail.titleDraft = '';
    detail.descriptionDraft = '';
    detail.priorityDraft = '';
    detail.tenantDraft = '';
    detail.skillsDraft = '';
    detail.modelDraft = '';
    detail.modelProviderDraft = '';
    detail.goalDraft = false;
    detail.goalMoveLimitDraft = '';
    detail.goalTouched = false;
    detail.goalMoveLimitTouched = false;
    detail.agentSettingsOpen = false;
    detail.error = undefined;
    detail.mode = 'view';
    this.paint();
  }

  private closeDetail(): void {
    const cardId = this.detail?.cardId;
    this.detail = null;
    if (this.review !== null && this.review.cardId === cardId && !this.review.busy) {
      this.review = null;
    }
    if (this.complete !== null && this.complete.cardId === cardId && !this.complete.busy) {
      this.complete = null;
    }
    if (this.block !== null && this.block.cardId === cardId && !this.block.busy) {
      this.block = null;
    }
    this.paint();
    if (cardId !== undefined) {
      this.focusCard(cardId);
    }
  }

  private submitEdit(): void {
    const detail = this.detail;
    const handlers = this.handlers;
    if (detail === null || handlers === undefined || detail.busy || detail.mode !== 'edit') {
      return;
    }
    const detailId = detail.detailId;
    detail.busy = true;
    detail.error = undefined;
    this.paint();
    handlers
      .onUpdateCard(detail.cardId, {
        title: detail.titleDraft,
        description: detail.descriptionDraft,
        priorityText: detail.priorityDraft,
        tenant: detail.tenantDraft === '' ? null : detail.tenantDraft,
        skills: (() => {
          const names = detail.skillsDraft
            .split(/\r?\n/)
            .map((line) => line.trim())
            .filter((line) => line.length > 0);
          return names.length === 0 ? null : names;
        })(),
        model: detail.modelDraft === '' ? null : detail.modelDraft,
        modelProvider: detail.modelProviderDraft === '' ? null : detail.modelProviderDraft,
        ...(detail.goalTouched
          ? { goal: detail.goalDraft ? true : null }
          : detail.goalDraft
            ? { goal: true }
            : {}),
        ...(detail.goalMoveLimitTouched
          ? {
              goalMoveLimit:
                detail.goalMoveLimitDraft === '' ? null : Number(detail.goalMoveLimitDraft),
            }
          : {}),
      })
      .then(
        (next) => {
          const open = this.detail;
          if (open === null || open.detailId !== detailId) {
            return;
          }
          open.busy = false;
          open.mode = 'view';
          open.error = undefined;
          this.renderBoard(next, handlers);
        },
        (reason: unknown) => {
          const open = this.detail;
          if (open === null || open.detailId !== detailId) {
            return;
          }
          open.busy = false;
          open.error = messageOf(reason);
          this.paint();
        },
      );
  }

  private submitComment(): void {
    const detail = this.detail;
    const handlers = this.handlers;
    if (detail === null || handlers === undefined || detail.commentBusy || detail.mode !== 'view') {
      return;
    }
    const detailId = detail.detailId;
    detail.commentBusy = true;
    detail.commentError = undefined;
    this.paint();
    handlers.onAddComment(detail.cardId, detail.commentDraft).then(
      (next) => {
        const open = this.detail;
        if (open !== null && open.detailId === detailId) {
          open.commentBusy = false;
          open.commentDraft = '';
          open.commentError = undefined;
        }
        this.renderBoard(next, handlers);
      },
      (reason: unknown) => {
        const open = this.detail;
        if (open === null || open.detailId !== detailId) {
          return;
        }
        open.commentBusy = false;
        open.commentError = messageOf(reason);
        this.paint();
      },
    );
  }

  private beginNameEdit(): void {
    const detail = this.detail;
    const label = this.state?.userLabel;
    if (detail === null || detail.mode !== 'view' || detail.commentBusy || label === undefined) {
      return;
    }
    detail.nameEditing = true;
    detail.nameDraft = label;
    detail.nameError = undefined;
    this.paint();
  }

  private cancelName(): void {
    const detail = this.detail;
    if (
      detail === null ||
      detail.nameBusy ||
      detail.mode !== 'view' ||
      this.state?.userLabel === undefined
    ) {
      return;
    }
    detail.nameEditing = false;
    detail.nameDraft = '';
    detail.nameError = undefined;
    this.paint();
  }

  private submitName(): void {
    const detail = this.detail;
    const handlers = this.handlers;
    if (detail === null || handlers === undefined || detail.nameBusy || detail.mode !== 'view') {
      return;
    }
    const detailId = detail.detailId;
    detail.nameBusy = true;
    detail.nameError = undefined;
    this.paint();
    handlers.onSetUserLabel(detail.nameDraft).then(
      (next) => {
        const open = this.detail;
        if (open !== null && open.detailId === detailId) {
          open.nameBusy = false;
          open.nameEditing = false;
          open.nameDraft = '';
          open.nameError = undefined;
        }
        this.renderBoard(next, handlers);
      },
      (reason: unknown) => {
        const open = this.detail;
        if (open === null || open.detailId !== detailId) {
          return;
        }
        open.nameBusy = false;
        open.nameError = messageOf(reason);
        this.paint();
      },
    );
  }

  private startDrag(cardId: string, node: HTMLElement, event: DragEvent): void {
    if (this.isStartBusyFor(cardId)) {
      event.preventDefault();
      return;
    }
    this.dragCardId = cardId;
    // Styling the source in the same turn can cancel the browser drag, so the class lands next turn.
    setTimeout(() => node.classList.add(DRAGGING_CLASS), 0);
    const transfer = event.dataTransfer;
    if (transfer !== null) {
      transfer.setData(DRAG_DATA_TYPE, cardId);
      transfer.effectAllowed = DRAG_EFFECT;
    }
  }

  private clearDropTargets(): void {
    for (const node of this.root.querySelectorAll(`.${DROP_TARGET_CLASS}`)) {
      node.classList.remove(DROP_TARGET_CLASS);
    }
  }

  private dragLeave(event: DragEvent, section: HTMLElement): void {
    const next = event.relatedTarget as Node | null;
    if (next !== null && section.contains(next)) {
      return;
    }
    section.classList.remove(DROP_TARGET_CLASS);
  }

  private dragOver(columnId: ColumnId, event: DragEvent, section: HTMLElement): void {
    const dragged = this.dragCardId;
    const transfer = event.dataTransfer;
    if (
      dragged === null ||
      transfer === null ||
      !transfer.types.includes(DRAG_DATA_TYPE) ||
      !this.canMove(dragged, columnId)
    ) {
      return;
    }
    event.preventDefault();
    transfer.dropEffect = DRAG_EFFECT;
    section.classList.add(DROP_TARGET_CLASS);
  }

  private drop(columnId: ColumnId, event: DragEvent): void {
    this.clearDropTargets();
    const dragged = this.dragCardId;
    const transfer = event.dataTransfer;
    if (
      dragged === null ||
      transfer === null ||
      transfer.getData(DRAG_DATA_TYPE) !== dragged ||
      !this.canMove(dragged, columnId)
    ) {
      return;
    }
    event.preventDefault();
    this.dragCardId = null;
    this.requestMove(dragged, columnId);
  }

  private canMove(cardId: string, columnId: ColumnId): boolean {
    if (this.state === undefined || this.handlers === undefined) {
      return false;
    }
    if (this.isStartBusyFor(cardId)) {
      return false;
    }
    const card = this.state.tasks.find((task) => task.id === cardId);
    if (card === undefined || card.columnId === columnId) {
      return false;
    }
    if (!this.offeredMoveColumns(this.state, card).includes(columnId)) {
      return false;
    }
    if (this.complete?.busy === true) {
      return false;
    }
    if (this.block?.busy === true) {
      return false;
    }
    const detail = this.detail;
    if (detail !== null && detail.cardId === cardId && detail.blockBusy) {
      return false;
    }
    if (this.block !== null && this.block.cardId === cardId) {
      return false;
    }
    return this.move === null || (this.move.shown && !this.move.busy);
  }

  private requestMove(cardId: string, columnId: ColumnId): void {
    if (!this.canMove(cardId, columnId)) {
      return;
    }
    const card = this.state?.tasks.find((task) => task.id === cardId);
    if (card !== undefined && columnTitle(card.columnId) === 'Blocked') {
      if (columnTitle(columnId) === 'Done') {
        this.requestComplete(cardId);
        return;
      }
      if (columnId !== 'triage') {
        return;
      }
    }
    if (card?.columnId === COLUMN_RUNNING && columnId === COLUMN_REVIEW) {
      this.requestReview(cardId, 'request');
      return;
    }
    if (card?.columnId === COLUMN_REVIEW) {
      if (columnTitle(columnId) === 'Done') {
        this.requestReview(cardId, 'approve');
        return;
      }
      if (isReviewRejectColumn(columnId)) {
        this.requestReview(cardId, 'reject', columnId);
        return;
      }
    }
    if (columnTitle(columnId) === 'Done') {
      this.requestComplete(cardId);
      return;
    }
    if (columnTitle(columnId) === 'Blocked') {
      this.requestBlockCard(cardId);
      return;
    }
    this.moveCounter += 1;
    const shown = moveNeedsConfirmation(columnId);
    this.move = {
      moveId: this.moveCounter,
      cardId,
      columnId,
      shown,
      error: undefined,
      busy: false,
    };
    if (shown) {
      // Wait for the answer of the person; the prompt is painted.
      this.paint();
    } else {
      // Submit paints too, so a replaced prompt disappears.
      this.submitMove();
    }
  }

  private submitMove(): void {
    const move = this.move;
    const handlers = this.handlers;
    if (move === null || move.busy || handlers === undefined || this.isStartBusyFor(move.cardId)) {
      return;
    }
    const moveId = move.moveId;
    move.busy = true;
    move.error = undefined;
    // Always repaint: a replaced prompt is removed and the `Move to` buttons are disabled.
    // A direct move paints no prompt because `shown` is false.
    this.paint();
    handlers.onMoveCard(move.cardId, move.columnId).then(
      (next) => {
        if (this.move?.moveId === moveId) {
          this.move = null;
        }
        // The result is the freshest saved board, so it is painted in every case.
        this.renderBoard(next, handlers);
      },
      (reason: unknown) => {
        const open = this.move;
        if (open === null || open.moveId !== moveId) {
          return;
        }
        open.busy = false;
        open.shown = true;
        open.error = messageOf(reason);
        this.paint();
      },
    );
  }

  private cancelMove(): void {
    if (this.move === null || this.move.busy) {
      return;
    }
    this.move = null;
    this.paint();
  }

  private requestReview(cardId: string, action: 'request' | 'approve'): void;
  private requestReview(
    cardId: string,
    action: 'reject',
    targetColumnId: ReviewRejectColumnId,
  ): void;
  private requestReview(
    cardId: string,
    action: ReviewState['action'],
    targetColumnId?: ReviewRejectColumnId,
  ): void {
    if (this.review !== null) {
      return;
    }
    if (action === 'reject' && targetColumnId === undefined) {
      return;
    }
    this.moveCounter += 1;
    this.review = {
      reviewId: this.moveCounter,
      cardId,
      action,
      ...(targetColumnId === undefined ? {} : { targetColumnId }),
      draft: '',
      error: undefined,
      busy: false,
    };
    this.paint();
  }

  private submitReview(): void {
    const review = this.review;
    const handlers = this.handlers;
    if (review === null || review.busy || handlers === undefined) {
      return;
    }
    if (review.action !== 'approve' && review.draft.trim() === '') {
      review.error =
        review.action === 'request' ? 'Review summary is required' : 'Review remarks are required';
      this.paint();
      return;
    }
    if (review.action === 'reject' && review.targetColumnId === undefined) {
      return;
    }
    const reviewId = review.reviewId;
    review.busy = true;
    review.error = undefined;
    this.paint();
    const operation = this.reviewOperation(handlers, review);
    operation.then(
      (next) => {
        if (this.review?.reviewId !== reviewId) {
          return;
        }
        this.review = null;
        this.renderBoard(next, handlers);
      },
      (reason: unknown) => {
        if (this.review?.reviewId !== reviewId) {
          return;
        }
        review.busy = false;
        review.error = messageOf(reason);
        this.paint();
      },
    );
  }

  private reviewOperation(handlers: BoardHandlers, review: ReviewState): Promise<BoardState> {
    if (review.action === 'request') {
      return handlers.onRequestReview(review.cardId, review.draft);
    }
    if (review.action === 'approve') {
      const summary = review.draft.trim() === '' ? undefined : review.draft;
      return handlers.onApproveReview(review.cardId, summary);
    }
    const columnId = review.targetColumnId;
    if (columnId === undefined) {
      return Promise.reject(new Error('Review target is required'));
    }
    return handlers.onRejectReview(review.cardId, columnId, review.draft);
  }

  private cancelReview(): void {
    if (this.review === null) {
      return;
    }
    this.review = null;
    this.paint();
  }

  private requestComplete(cardId: string): void {
    if (
      this.complete !== null ||
      this.move !== null ||
      this.review !== null ||
      this.block !== null
    ) {
      return;
    }
    this.moveCounter += 1;
    this.complete = {
      completeId: this.moveCounter,
      cardId,
      draftSummary: '',
      draftChangedFiles: '',
      draftHowVerified: '',
      draftRemainingRisk: '',
      error: undefined,
      busy: false,
    };
    this.paint();
  }

  private assembleCompleteHandoff(complete: CompleteState): CompletionHandoff | undefined {
    const handoff: Record<string, string> = {};
    const changedFiles = complete.draftChangedFiles.trim();
    const howVerified = complete.draftHowVerified.trim();
    const remainingRisk = complete.draftRemainingRisk.trim();
    if (changedFiles !== '') {
      handoff.changedFiles = changedFiles;
    }
    if (howVerified !== '') {
      handoff.howVerified = howVerified;
    }
    if (remainingRisk !== '') {
      handoff.remainingRisk = remainingRisk;
    }
    return Object.keys(handoff).length === 0 ? undefined : handoff;
  }

  private submitComplete(): void {
    const handlers = this.handlers;
    const complete = this.complete;
    if (
      handlers === undefined ||
      complete === null ||
      complete.busy ||
      this.isStartBusyFor(complete.cardId)
    ) {
      return;
    }
    if (complete.draftSummary.trim() === '') {
      complete.error = 'Completion summary is required';
      this.paint();
      return;
    }
    const cardId = complete.cardId;
    const summary = complete.draftSummary;
    const handoff = this.assembleCompleteHandoff(complete);
    const completeId = complete.completeId;
    complete.busy = true;
    complete.error = undefined;
    this.paint();
    const call =
      handoff === undefined
        ? handlers.onCompleteCard(cardId, summary)
        : handlers.onCompleteCard(cardId, summary, handoff);
    call.then(
      (next) => {
        if (this.complete?.completeId !== completeId) {
          return;
        }
        this.complete = null;
        this.renderBoard(next, handlers);
      },
      (reason: unknown) => {
        const open = this.complete;
        if (open === null || open.completeId !== completeId) {
          return;
        }
        open.busy = false;
        open.error = messageOf(reason);
        this.paint();
      },
    );
  }

  private cancelComplete(): void {
    if (this.complete === null) {
      return;
    }
    this.complete = null;
    this.paint();
  }

  private requestBlockCard(cardId: string): void {
    if (this.block !== null || this.complete !== null || this.move !== null) {
      return;
    }
    this.moveCounter += 1;
    this.block = {
      blockId: this.moveCounter,
      cardId,
      blockType: 'needs_input',
      draftReason: '',
      error: undefined,
      busy: false,
    };
    this.paint();
  }

  private paintBlockPrompt(parent: HTMLElement, block: BlockState): void {
    const section = document.createElement('div');
    section.className = 'card-block-prompt';
    this.paintGateHeading(
      section,
      'card-block-prompt-title',
      `Block card: ${this.cardTitle(block.cardId)}`,
    );
    const typeRow = divWithClass('card-block-prompt-type', section);
    this.gateSelectHandle = this.holdChrome(
      mountSelect(typeRow, {
        label: 'Block type',
        value: block.blockType,
        options: this.blockTypeOptions,
        disabled: block.busy,
        onChange: (value) => {
          block.blockType = value as BlockType;
        },
      }),
    );
    const reasonField = divWithClass('card-prompt-field', section);
    const reasonLabel = document.createElement('label');
    reasonLabel.className = 'card-prompt-field-label';
    reasonLabel.textContent = 'Block reason (required)';
    const reason = document.createElement('textarea');
    reason.className = 'card-block-prompt-reason';
    reason.value = block.draftReason;
    reason.disabled = block.busy;
    reason.setAttribute('aria-label', 'Block reason');
    reason.addEventListener('input', () => {
      block.draftReason = reason.value;
    });
    reasonLabel.append(reason);
    reasonField.append(reasonLabel);
    this.associatePromptError(
      section,
      'card-block-prompt',
      'card-block-prompt-error',
      `card-block-prompt-error-${String(block.blockId)}`,
      block.error,
      'textarea.card-block-prompt-reason',
    );
    const actions = divWithClass('card-block-prompt-actions', section);
    this.gateConfirmHandle = this.holdChrome(
      mountButton(actions, {
        label: 'Confirm block',
        variant: 'default',
        loading: block.busy,
        disabled: block.busy,
        onClick: () => this.submitBlock(),
      }),
    );
    this.gateCancelHandle = this.holdChrome(
      mountButton(actions, {
        label: 'Cancel',
        variant: 'ghost',
        onClick: () => this.cancelBlock(),
      }),
    );
    parent.append(section);
  }

  private submitBlock(): void {
    const block = this.block;
    const handlers = this.handlers;
    if (block === null || block.busy || handlers === undefined) {
      return;
    }
    if (block.draftReason.trim() === '') {
      block.error = 'Block reason is required';
      this.paint();
      return;
    }
    const blockId = block.blockId;
    block.busy = true;
    block.error = undefined;
    this.paint();
    handlers.onBlockCard(block.cardId, block.draftReason, block.blockType).then(
      (next) => {
        if (this.block?.blockId !== blockId) {
          return;
        }
        this.block = null;
        this.renderBoard(next, handlers);
      },
      (reason: unknown) => {
        const open = this.block;
        if (open === null || open.blockId !== blockId) {
          return;
        }
        open.busy = false;
        open.error = messageOf(reason);
        this.paint();
      },
    );
  }

  private cancelBlock(): void {
    if (this.block === null) {
      return;
    }
    this.block = null;
    this.paint();
  }

  private submitUnblock(cardId: string): void {
    const detail = this.detail;
    const handlers = this.handlers;
    if (detail === null || handlers === undefined || detail.blockBusy) {
      return;
    }
    detail.blockBusy = true;
    detail.error = undefined;
    this.paint();
    handlers.onUnblockCard(cardId).then(
      (next) => {
        if (this.detail?.cardId === cardId) {
          this.detail.blockBusy = false;
        }
        this.renderBoard(next, handlers);
      },
      (reason: unknown) => {
        const open = this.detail;
        if (open === null || open.cardId !== cardId) {
          return;
        }
        open.blockBusy = false;
        open.error = messageOf(reason);
        this.paint();
      },
    );
  }

  private blockTypeLabel(blockType: BlockType): string {
    return this.blockTypeOptions.find((option) => option.id === blockType)?.label ?? blockType;
  }

  private paintBlockSection(panel: HTMLElement, card: TaskCard): void {
    if (!cardHasBlockMemory(card)) {
      return;
    }
    const section = document.createElement('section');
    section.className = 'card-block';
    if (card.blockType !== undefined) {
      divWithClass('card-block-type', section).textContent =
        `Block type: ${this.blockTypeLabel(card.blockType)}`;
    }
    if (card.blockReason !== undefined) {
      divWithClass('card-block-reason', section).textContent = `Block reason: ${card.blockReason}`;
    }
    if (card.blockRetryCount !== undefined) {
      divWithClass('card-block-retry-count', section).textContent =
        `Block retry count: ${String(card.blockRetryCount)}`;
    }
    if (cardShowsFromReviewFlag(card)) {
      divWithClass('card-block-from-review', section).textContent = 'From review: yes';
    }
    panel.append(section);
  }

  private paintBulkBar(state: BoardState): void {
    // Getters stay live so panel listeners keep the drafts written after this paint.
    const renderer = this;
    paintBulkBar({
      root: this.root,
      state,
      handlers: this.handlers,
      selection: this.bulkSelection,
      selectMode: this.bulkSelectMode,
      projectOptions: this.projects.projects.map((project) => ({
        id: project.id,
        label: project.name,
      })),
      failures: this.bulkFailures,
      busy: this.bulkBusy,
      frozenTargets: this.frozenBulkTargets,
      get alert() {
        return renderer.bulkAlert;
      },
      setAlert: (message) => {
        renderer.bulkAlert = message;
      },
      get panel() {
        return renderer.bulkPanel;
      },
      setPanel: (panel) => {
        renderer.bulkPanel = panel;
      },
      setFailures: (failures) => {
        this.bulkFailures = failures;
      },
      setBusy: (busy) => {
        this.bulkBusy = busy;
      },
      setFrozenTargets: (targets) => {
        this.frozenBulkTargets = targets;
      },
      exitSelectMode: () => {
        this.bulkSelectMode = false;
      },
      clearDetailIfRemoved: (cardId, board) => {
        if (this.detail?.cardId === cardId && !board.tasks.some((task) => task.id === cardId)) {
          this.detail = null;
        }
      },
      renderBoard: (board) => {
        if (this.handlers !== undefined) {
          this.renderBoard(board, this.handlers);
        }
      },
      repaint: () => {
        this.paint();
      },
    });
  }

  private openUrl(url: string): void {
    const detail = this.detail;
    const handlers = this.handlers;
    if (detail === null || handlers === undefined) {
      return;
    }
    const detailId = detail.detailId;
    const hadError = detail.error !== undefined;
    detail.error = undefined;
    if (hadError) {
      this.paint();
    }
    handlers.onOpenUrl(url).catch((reason: unknown) => {
      const open = this.detail;
      if (open === null || open.detailId !== detailId || open.mode !== 'view') {
        return;
      }
      open.error = messageOf(reason);
      this.paint();
    });
  }
}
