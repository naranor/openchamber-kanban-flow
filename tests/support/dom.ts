import { Window } from 'happy-dom';
import type { BoardHandlers } from '../../src/ui/surfaceRenderer.ts';

export const ZERO_HEADINGS = [
  'Triage 0',
  'To Do 0',
  'Ready 0',
  'Running 0',
  'Blocked 0',
  'Review 0',
  'Done 0',
];

export const ALL_ZERO_HEADINGS = [
  'Triage 0',
  'To Do 0',
  'Ready 0',
  'Running 0',
  'Blocked 0',
  'Review 0',
  'Done 0',
  'Archived 0',
];

// Installs the happy-dom globals that the SDK UI components touch.
export function installDom(): void {
  const window = new Window();
  const globals = globalThis as unknown as Record<string, unknown>;
  globals.window = window;
  globals.document = window.document;
  globals.HTMLElement = window.HTMLElement;
  globals.HTMLStyleElement = window.HTMLStyleElement;
  globals.HTMLAnchorElement = window.HTMLAnchorElement;
  globals.HTMLInputElement = window.HTMLInputElement;
  globals.HTMLTextAreaElement = window.HTMLTextAreaElement;
  globals.HTMLButtonElement = window.HTMLButtonElement;
  globals.HTMLLabelElement = window.HTMLLabelElement;
  globals.HTMLSpanElement = window.HTMLSpanElement;
  globals.Element = window.Element;
  globals.Node = window.Node;
}

export function rootWithId(): HTMLElement {
  const root = document.createElement('div');
  root.id = 'root';
  document.body.append(root);
  return root;
}

export function inputEvent(): Event {
  return new window.Event('input');
}

// Lets pending promise chains and zero-delay timers run.
export function settle(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

export function headings(root: HTMLElement): string[] {
  return [...root.querySelectorAll('.board-column-header > h2.board-column-heading')].map(
    (node) => node.textContent ?? '',
  );
}

// Retry callback for tests that paint an error and never press Retry.
export const NO_RETRY = (): void => undefined;

// The message of a painted load error, without the Retry button text.
export function errorMessage(root: HTMLElement): string {
  return root.querySelector('.board-error .oc-sdk-text')?.textContent ?? '';
}

export const UNUSED_HANDLERS: BoardHandlers = {
  onCreateCard: () => Promise.reject(new Error('unused')),
  onUpdateCard: () => Promise.reject(new Error('unused')),
  onMoveCard: () => Promise.reject(new Error('unused')),
  onCompleteCard: () => Promise.reject(new Error('unused')),
  onBlockCard: () => Promise.reject(new Error('unused')),
  onUnblockCard: () => Promise.reject(new Error('unused')),
  onRequestReview: () => Promise.reject(new Error('unused')),
  onApproveReview: () => Promise.reject(new Error('unused')),
  onRejectReview: () => Promise.reject(new Error('unused')),
  onAddComment: () => Promise.reject(new Error('unused')),
  onEnsureHotspotFileCard: () => Promise.reject(new Error('unused')),
  onSetUserLabel: () => Promise.reject(new Error('unused')),
  onSetCardAssignee: () => Promise.reject(new Error('unused')),
  onClearCardAssignee: () => Promise.reject(new Error('unused')),
  onLinkCardParent: () => Promise.reject(new Error('unused')),
  onUnlinkCardParent: () => Promise.reject(new Error('unused')),
  onSetBoardFilters: () => Promise.reject(new Error('unused')),
  onSetBoardDispatcherSettings: () => Promise.reject(new Error('unused')),
  onApplyAutonomyProfile: () => Promise.reject(new Error('unused')),
  onSetCardSchedule: () => Promise.reject(new Error('unused')),
  onTriageSpecify: () => Promise.reject(new Error('unused')),
  onTriageDecompose: () => Promise.reject(new Error('unused')),
  onApplySwarmTemplate: () => Promise.reject(new Error('unused')),
  onStartCardSession: () => Promise.reject(new Error('unused')),
  onOpenCardSession: () => Promise.reject(new Error('unused')),
  onOpenUrl: () => Promise.reject(new Error('unused')),
  onDeleteCard: () => Promise.reject(new Error('unused')),
  onDeleteCards: () => Promise.reject(new Error('unused')),
};

export const FIXED_DEPS = {
  newId: () => 'fixed-id',
  nowIso: () => '2026-12-04T00:00:00.000Z',
};

export function openBoardSettings(root: HTMLElement): void {
  const menuOpener = root.querySelector<HTMLButtonElement>('button.board-actions-open');
  const menuSettings = root.querySelector<HTMLButtonElement>(
    '.board-actions-dropdown button.board-settings-open',
  );
  if (menuOpener !== null && menuSettings !== null) {
    menuOpener.click();
    menuSettings.click();
    return;
  }
  const dialog = root.querySelector<HTMLDialogElement>('dialog.board-settings-dialog');
  if (dialog !== null) {
    dialog.showModal();
  }
}
