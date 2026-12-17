import {
  type CheckboxHandle,
  mountSearchField,
  mountSelect,
  mountSwitch,
  type SearchFieldHandle,
  type SelectHandle,
  type SelectProps,
} from '@openchamber/sdk/ui';
import {
  ALL_PROJECTS_FILTER_OPTION_ID,
  ALL_TENANTS_FILTER_OPTION_ID,
  type BoardState,
  NO_TENANT_FILTER_OPTION_ID,
} from '../domain/index.ts';
import type { ProjectsState } from '../host/projects.ts';
import {
  type DispatcherSettingsCallbacks,
  type DispatcherSettingsDrafts,
  type DispatcherSettingsUi,
  type DispatcherSettingsView,
  disposeDispatcherSettings,
  mountDispatcherSettings,
  syncDispatcherSettings,
} from './boardDispatcherSettings.ts';

export interface BoardFiltersErrors {
  readonly search?: string;
  readonly assignee?: string;
  readonly tenant?: string;
  readonly toggle?: string;
  readonly dispatcherSettings?: string;
}

export interface BoardFiltersUi {
  readonly searchDraft: string | undefined;
  readonly assigneeBusy: 'select' | 'clear' | null;
  readonly tenantBusy: 'select' | 'clear' | null;
  readonly toggleBusy: boolean;
  readonly dispatcherSettings: DispatcherSettingsUi;
  readonly errors: BoardFiltersErrors;
  readonly chromeSurface: 'panel' | 'page';
}

export interface BoardFiltersCallbacks {
  onSearch(value: string): void;
  onSearchBlur(): void;
  onSearchCommit(value: string): void;
  onAssignee(projectId: string): void;
  onClearAssignee(): void;
  onTenant(optionId: string): void;
  onClearTenant(): void;
  onToggle(checked: boolean): void;
  onClearFilters(): void;
  onDispatcherDraftChange(next: DispatcherSettingsDrafts): void;
  onSaveDispatcherSettings(): void;
  onApplyAutonomyProfile(): void;
  onDiscardDispatcherDrafts(): void;
}

export interface BoardFiltersView {
  readonly section: HTMLElement;
  readonly controls: HTMLElement;
  readonly messagesHost: HTMLElement;
  readonly settingsPanel: HTMLElement;
  readonly dispatcherHost: HTMLElement;
  readonly assigneeGroup: HTMLElement;
  readonly tenantGroup: HTMLElement;
  readonly clearFiltersSlot: HTMLElement;
  readonly clearFiltersButton: HTMLButtonElement;
  readonly searchHandle: SearchFieldHandle;
  selectHandle: SelectHandle;
  tenantSelectHandle: SelectHandle;
  readonly showArchivedSwitchHandle: CheckboxHandle;
  dispatcherSettings: DispatcherSettingsView;
  readonly callbacks: BoardFiltersCallbacks;
}

function appendSettingsCancel(
  actions: HTMLElement,
  dialog: HTMLElement,
  onDiscard: () => void,
): void {
  const cancel = document.createElement('button');
  cancel.type = 'button';
  cancel.className = 'oc-sdk oc-sdk-btn';
  cancel.dataset.variant = 'ghost';
  cancel.textContent = 'Cancel';
  cancel.addEventListener('click', () => {
    onDiscard();
    closeSettingsDialog(dialog);
  });
  actions.prepend(cancel);
}

// happy-dom tests do not install the HTMLDialogElement global, so tagName is the guard.
function closeSettingsDialog(dialog: HTMLElement): void {
  if (dialog.tagName !== 'DIALOG') {
    return;
  }
  (dialog as HTMLDialogElement).close();
}

function divWithClass(className: string, parent: HTMLElement): HTMLElement {
  const node = document.createElement('div');
  node.className = className;
  parent.append(node);
  return node;
}

function filterAssigneePlaceholder(status: ProjectsState['status'], optionCount: number): string {
  if (optionCount === 0) {
    if (status === 'loading') {
      return 'Loading projects...';
    }
    if (status === 'error') {
      return 'Projects unavailable';
    }
    return 'No projects available';
  }
  return 'All projects';
}

function buildFilterSelectProps(
  state: BoardState,
  projects: ProjectsState,
  ui: BoardFiltersUi,
  callbacks: BoardFiltersCallbacks,
): SelectProps & { readonly placeholder: string; readonly disabled: boolean } {
  const activeAssigneeId = state.filters?.assigneeProjectId;
  const list = projects.projects;
  const projectOptions = list.map((project) => ({
    id: project.id,
    label: project.name,
    hint: project.directory,
  }));
  const matched =
    activeAssigneeId === undefined
      ? undefined
      : list.find((project) => project.id === activeAssigneeId);
  const options =
    projectOptions.length === 0
      ? projectOptions
      : [{ id: ALL_PROJECTS_FILTER_OPTION_ID, label: 'All projects' }, ...projectOptions];
  if (
    projectOptions.length > 0 &&
    activeAssigneeId !== undefined &&
    matched === undefined &&
    !options.some((option) => option.id === activeAssigneeId)
  ) {
    options.push({ id: activeAssigneeId, label: activeAssigneeId });
  }
  const value =
    projectOptions.length === 0
      ? null
      : activeAssigneeId === undefined
        ? ALL_PROJECTS_FILTER_OPTION_ID
        : matched === undefined
          ? activeAssigneeId
          : matched.id;
  return {
    value,
    options,
    onChange: (projectId) => {
      if (projectId === ALL_PROJECTS_FILTER_OPTION_ID) {
        callbacks.onClearAssignee();
        return;
      }
      callbacks.onAssignee(projectId);
    },
    placeholder: filterAssigneePlaceholder(projects.status, projectOptions.length),
    disabled: projectOptions.length === 0 || ui.assigneeBusy !== null,
  };
}

function buildTenantOptions(state: BoardState): Array<{ id: string; label: string }> {
  const seen = new Set<string>();
  const options: Array<{ id: string; label: string }> = [
    { id: ALL_TENANTS_FILTER_OPTION_ID, label: 'All tenants' },
    { id: NO_TENANT_FILTER_OPTION_ID, label: 'No tenant' },
  ];
  for (const task of state.tasks) {
    if (task.tenant === undefined || seen.has(task.tenant)) {
      continue;
    }
    seen.add(task.tenant);
    options.push({ id: task.tenant, label: task.tenant });
  }
  const active = state.filters?.tenant;
  if (active !== undefined && active !== '' && !seen.has(active)) {
    options.push({ id: active, label: active });
  }
  return options;
}

function buildTenantSelectProps(
  state: BoardState,
  ui: BoardFiltersUi,
  callbacks: BoardFiltersCallbacks,
): SelectProps & { readonly placeholder: string; readonly disabled: boolean } {
  const active = state.filters?.tenant;
  const options = buildTenantOptions(state);
  const value =
    active === undefined
      ? ALL_TENANTS_FILTER_OPTION_ID
      : active === ''
        ? NO_TENANT_FILTER_OPTION_ID
        : active;
  return {
    value,
    options,
    onChange: (optionId) => {
      if (optionId === ALL_TENANTS_FILTER_OPTION_ID) {
        callbacks.onClearTenant();
        return;
      }
      callbacks.onTenant(optionId);
    },
    placeholder: 'All tenants',
    disabled: ui.tenantBusy !== null,
  };
}

function paintFilterNotes(
  messagesHost: HTMLElement,
  state: BoardState,
  projects: ProjectsState,
  ui: BoardFiltersUi,
): void {
  messagesHost.replaceChildren();
  const activeAssigneeId = state.filters?.assigneeProjectId;
  const matched =
    activeAssigneeId === undefined
      ? undefined
      : projects.projects.find((project) => project.id === activeAssigneeId);
  if (activeAssigneeId !== undefined && matched === undefined) {
    divWithClass('board-filters-assignee-current', messagesHost).textContent =
      `Filtered project: ${activeAssigneeId}`;
  }
  if (projects.status === 'loading' && projects.projects.length > 0) {
    divWithClass('board-filters-status', messagesHost).textContent = 'Loading projects...';
  }
  if (projects.status === 'error') {
    divWithClass('board-filters-host-error', messagesHost).textContent = projects.message;
  }
  const errorLines = [
    ui.errors.search,
    ui.errors.assignee,
    ui.errors.tenant,
    ui.errors.toggle,
    ui.errors.dispatcherSettings,
  ].filter((entry): entry is string => entry !== undefined);
  if (errorLines.length > 0) {
    const error = divWithClass('board-filters-error', messagesHost);
    error.setAttribute('role', 'alert');
    error.textContent = errorLines.join('\n');
  }
}

function setClearSlotVisible(slot: HTMLElement, visible: boolean): void {
  slot.classList.toggle('board-filters-clear-slot--visible', visible);
  slot.setAttribute('aria-hidden', visible ? 'false' : 'true');
}

function nonSearchFiltersActive(state: BoardState): boolean {
  return state.filters?.assigneeProjectId !== undefined || state.filters?.tenant !== undefined;
}

function boardFiltersActive(state: BoardState, ui: BoardFiltersUi): boolean {
  const search = ui.searchDraft ?? state.filters?.search ?? '';
  return search !== '' || nonSearchFiltersActive(state);
}

function mountClearFiltersButton(
  slot: HTMLElement,
  callbacks: BoardFiltersCallbacks,
): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'board-filters-clear oc-sdk oc-sdk-btn';
  button.dataset.variant = 'ghost';
  button.textContent = 'Clear filters';
  button.addEventListener('click', () => callbacks.onClearFilters());
  slot.append(button);
  return button;
}

function syncClearFiltersControl(
  view: BoardFiltersView,
  state: BoardState,
  ui: BoardFiltersUi,
): void {
  setClearSlotVisible(view.clearFiltersSlot, boardFiltersActive(state, ui));
}

function dispatcherCallbacks(callbacks: BoardFiltersCallbacks): DispatcherSettingsCallbacks {
  return {
    onDraftChange: (next) => callbacks.onDispatcherDraftChange(next),
    onSave: () => callbacks.onSaveDispatcherSettings(),
    onApplyAutonomyProfile: () => callbacks.onApplyAutonomyProfile(),
  };
}

export function mountBoardFilters(
  root: HTMLElement,
  state: BoardState,
  projects: ProjectsState,
  ui: BoardFiltersUi,
  callbacks: BoardFiltersCallbacks,
): BoardFiltersView {
  const section = document.createElement('section');
  section.className = 'board-filters';
  root.append(section);

  const controls = divWithClass('board-filters-controls', section);
  const searchBox = divWithClass('board-filters-search', controls);
  const searchHandle = mountSearchField(searchBox, {
    label: 'Search',
    placeholder: 'Search',
    value: ui.searchDraft ?? state.filters?.search ?? '',
    onChange: (value) => callbacks.onSearch(value),
  });
  const searchInput = searchBox.querySelector('input');
  const searchClear = searchBox.querySelector('button.oc-sdk-search-clear');
  if (searchInput instanceof HTMLInputElement) {
    searchInput.addEventListener('blur', () => callbacks.onSearchBlur());
    searchInput.addEventListener(
      'keydown',
      (event) => {
        if (event.key !== 'Escape' || searchInput.value === '') {
          return;
        }
        event.preventDefault();
        callbacks.onSearchCommit('');
      },
      true,
    );
  }
  if (searchClear instanceof HTMLButtonElement) {
    searchClear.addEventListener('click', () => callbacks.onSearchCommit(''));
  }

  const assigneeGroup = divWithClass('board-filters-assignee', controls);
  assigneeGroup.setAttribute('role', 'group');
  assigneeGroup.setAttribute('aria-label', 'Filter by project');
  const selectHandle = mountSelect(
    assigneeGroup,
    buildFilterSelectProps(state, projects, ui, callbacks),
  );

  const tenantGroup = divWithClass('board-filters-tenant', controls);
  tenantGroup.setAttribute('role', 'group');
  tenantGroup.setAttribute('aria-label', 'Filter by tenant');
  const tenantSelectHandle = mountSelect(tenantGroup, buildTenantSelectProps(state, ui, callbacks));

  const clearFiltersSlot = divWithClass(
    'board-filters-clear-slot board-filters-clear-slot--toolbar',
    controls,
  );
  const clearFiltersButton = mountClearFiltersButton(clearFiltersSlot, callbacks);
  setClearSlotVisible(clearFiltersSlot, boardFiltersActive(state, ui));

  const settings = document.createElement('dialog');
  settings.className = 'board-chrome-dialog board-settings-dialog';
  settings.setAttribute('data-chrome-overlay', '');
  const heading = document.createElement('h2');
  heading.id = 'board-settings-title';
  heading.className = 'board-chrome-dialog-title';
  heading.textContent = 'Board settings';
  settings.setAttribute('aria-labelledby', heading.id);
  settings.append(heading);
  const settingsBody = document.createElement('div');
  settingsBody.className = 'board-settings-dialog-body';
  settings.append(settingsBody);
  section.append(settings);
  settings.addEventListener('click', (event) => {
    if (event.target === settings) {
      callbacks.onDiscardDispatcherDrafts();
      closeSettingsDialog(settings);
    }
  });

  const showArchivedGroup = divWithClass(
    'board-settings-show-archived board-settings-general-row',
    settingsBody,
  );
  const showArchivedSwitchHandle = mountSwitch(showArchivedGroup, {
    label: 'Show archived',
    checked: state.filters?.showArchived === true,
    disabled: ui.toggleBusy,
    onChange: (checked) => callbacks.onToggle(checked),
  });

  const dispatcherHost = divWithClass('board-settings-dispatcher-host', settingsBody);
  const settingsActions = document.createElement('div');
  settingsActions.className = 'board-chrome-dialog-actions board-settings-dialog-actions';
  const dispatcherSettings = mountDispatcherSettings(
    dispatcherHost,
    ui.dispatcherSettings,
    dispatcherCallbacks(callbacks),
    settingsActions,
  );
  settings.append(settingsActions);
  appendSettingsCancel(settingsActions, settings, () => callbacks.onDiscardDispatcherDrafts());

  const messagesHost = divWithClass('board-filters-messages', section);
  section.insertBefore(messagesHost, settings);

  paintFilterNotes(messagesHost, state, projects, ui);
  return {
    section,
    controls,
    messagesHost,
    settingsPanel: settings,
    dispatcherHost,
    assigneeGroup,
    tenantGroup,
    clearFiltersSlot,
    clearFiltersButton,
    searchHandle,
    selectHandle,
    tenantSelectHandle,
    showArchivedSwitchHandle,
    dispatcherSettings,
    callbacks,
  };
}

export function syncBoardFilters(
  view: BoardFiltersView,
  state: BoardState,
  projects: ProjectsState,
  ui: BoardFiltersUi,
): void {
  view.searchHandle.update({
    value: ui.searchDraft ?? state.filters?.search ?? '',
  });

  const selectProps = buildFilterSelectProps(state, projects, ui, view.callbacks);
  if (selectProps.disabled && view.assigneeGroup.querySelector('.oc-sdk-popup') !== null) {
    view.selectHandle.dispose();
    view.selectHandle = mountSelect(view.assigneeGroup, selectProps);
  } else {
    view.selectHandle.update({
      options: selectProps.options,
      value: selectProps.value,
      placeholder: selectProps.placeholder,
      disabled: selectProps.disabled,
    });
  }

  const tenantProps = buildTenantSelectProps(state, ui, view.callbacks);
  view.tenantSelectHandle.update({
    options: tenantProps.options,
    value: tenantProps.value,
    placeholder: tenantProps.placeholder,
    disabled: tenantProps.disabled,
  });

  view.showArchivedSwitchHandle.update({
    checked: state.filters?.showArchived === true,
    disabled: ui.toggleBusy,
  });

  syncClearFiltersControl(view, state, ui);

  syncDispatcherSettings(view.dispatcherSettings, ui.dispatcherSettings);

  paintFilterNotes(view.messagesHost, state, projects, ui);
}

export function disposeBoardFilters(view: BoardFiltersView): void {
  view.searchHandle.dispose();
  view.selectHandle.dispose();
  view.tenantSelectHandle.dispose();
  view.showArchivedSwitchHandle.dispose();
  disposeDispatcherSettings(view.dispatcherSettings);
  view.section.remove();
}
