import {
  type ButtonHandle,
  mountButton,
  mountSelect,
  type SelectHandle,
} from '@openchamber/sdk/ui';
import {
  type BoardState,
  childCardsOf,
  childProgressOf,
  columnTitle,
  parentCardsOf,
  type TaskCard,
} from '../domain/index.ts';

export type DependencyBusy =
  | { readonly op: 'link' }
  | { readonly op: 'unlink-parent' | 'unlink-child'; readonly cardId: string }
  | null;

export interface CardDependenciesCallbacks {
  onLink(parentId: string): void;
  onUnlinkParent(parentId: string): void;
  onUnlinkChild(childId: string): void;
}

function divWithClass(className: string, parent: HTMLElement): HTMLElement {
  const node = document.createElement('div');
  node.className = className;
  parent.append(node);
  return node;
}

function spanWithClass(className: string, parent: HTMLElement, text: string): HTMLElement {
  const node = document.createElement('span');
  node.className = className;
  node.textContent = text;
  parent.append(node);
  return node;
}

function mountDependencyList(
  container: HTMLElement,
  emptyText: string,
  items: readonly TaskCard[],
  busy: DependencyBusy,
  disabled: boolean,
  kind: 'parent' | 'child',
  onRemove: (cardId: string) => void,
  handles: Array<ButtonHandle | SelectHandle>,
): void {
  if (items.length === 0) {
    divWithClass('card-dependencies-empty', container).textContent = emptyText;
    return;
  }
  const opName = kind === 'parent' ? 'unlink-parent' : 'unlink-child';
  const ariaPrefix = kind === 'parent' ? 'Remove parent ' : 'Remove child ';
  const locked = busy !== null || disabled;
  for (const linked of items) {
    const item = divWithClass('card-dependency-item', container);
    item.dataset.dependencyId = linked.id;
    spanWithClass('card-dependency-title', item, linked.title);
    spanWithClass('card-dependency-status', item, columnTitle(linked.columnId));
    handles.push(
      mountButton(item, {
        label: 'Remove',
        variant: 'ghost',
        loading: busy?.op === opName && busy.cardId === linked.id,
        disabled: locked,
        onClick: () => onRemove(linked.id),
      }),
    );
    item.lastElementChild?.setAttribute('aria-label', `${ariaPrefix}${linked.title}`);
  }
}

export function mountCardDependencies(
  parent: HTMLElement,
  board: BoardState,
  card: TaskCard,
  ui: {
    readonly busy: DependencyBusy;
    readonly disabled?: boolean;
    readonly error: string | undefined;
  },
  callbacks: CardDependenciesCallbacks,
): Array<ButtonHandle | SelectHandle> {
  const parents = parentCardsOf(board, card.id);
  const children = childCardsOf(board, card.id);
  const progress = childProgressOf(board, card.id);
  const handles: Array<ButtonHandle | SelectHandle> = [];
  const disabled = ui.disabled === true;
  const locked = ui.busy !== null || disabled;

  const section = document.createElement('section');
  section.className = 'card-dependencies';

  const parentsBox = divWithClass('card-dependencies-parents', section);
  divWithClass('card-dependencies-title', parentsBox).textContent = 'Parents';
  mountDependencyList(
    parentsBox,
    'No parents',
    parents,
    ui.busy,
    disabled,
    'parent',
    (parentId) => callbacks.onUnlinkParent(parentId),
    handles,
  );

  const addBox = divWithClass('card-dependencies-add', section);
  const linkedSet = new Set(card.parentIds ?? []);
  const candidates = board.tasks.filter((task) => task.id !== card.id && !linkedSet.has(task.id));
  handles.push(
    mountSelect(addBox, {
      label: 'Add parent',
      searchable: true,
      value: null,
      placeholder: candidates.length > 0 ? 'Select card' : 'No other cards',
      options: candidates.map((task) => ({
        id: task.id,
        label: task.title,
        hint: `${columnTitle(task.columnId)} \u00B7 ${task.id}`,
      })),
      disabled: candidates.length === 0 || locked,
      onChange: (parentId) => callbacks.onLink(parentId),
    }),
  );

  const childrenBox = divWithClass('card-dependencies-children', section);
  divWithClass('card-dependencies-title', childrenBox).textContent =
    progress.total > 0
      ? `Children ${String(progress.closed)}/${String(progress.total)}`
      : 'Children';
  mountDependencyList(
    childrenBox,
    'No children',
    children,
    ui.busy,
    disabled,
    'child',
    (childId) => callbacks.onUnlinkChild(childId),
    handles,
  );

  if (ui.error !== undefined) {
    const error = divWithClass('card-dependencies-error', section);
    error.setAttribute('role', 'alert');
    error.textContent = ui.error;
  }

  parent.append(section);
  return handles;
}
