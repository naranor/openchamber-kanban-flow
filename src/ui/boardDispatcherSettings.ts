import {
  type ButtonHandle,
  mountButton,
  mountTextField,
  type TextFieldHandle,
} from '@openchamber/sdk/ui';
import {
  AUTO_ANSWER_REQUIRES,
  NEW_BOARD_NUDGE_MAX_ATTEMPTS,
  type BoardState,
} from '../domain/index.ts';

export type DispatcherSettingsDrafts = {
  maxConcurrentRunning: string;
  maxConcurrentRunningPerProject: string;
  dispatchFailureLimit: string;
  waitingInputPollSeconds: string;
  idleTicksBeforeReview: string;
  hostCallTimeoutMs: string;
  nudgeMaxAttempts: string;
  maxAttachmentBytes: string;
  defaultProjectId: string;
  reviewPolicy: string;
  agentAskPolicy: string;
  agentPermissionDecision: string;
  agentQuestionMessage: string;
};

export type DispatcherSettingsUi = {
  readonly drafts: DispatcherSettingsDrafts;
  readonly busy: boolean;
  readonly error?: string;
};

export type DispatcherSettingsCallbacks = {
  onDraftChange(next: DispatcherSettingsDrafts): void;
  onSave(): void;
  onApplyAutonomyProfile(): void;
};

export type DispatcherSettingsView = {
  readonly section: HTMLElement;
  drafts: DispatcherSettingsDrafts;
  readonly fields: {
    maxConcurrentRunning: TextFieldHandle;
    maxConcurrentRunningPerProject: TextFieldHandle;
    dispatchFailureLimit: TextFieldHandle;
    waitingInputPollSeconds: TextFieldHandle;
    idleTicksBeforeReview: TextFieldHandle;
    hostCallTimeoutMs: TextFieldHandle;
    nudgeMaxAttempts: TextFieldHandle;
    maxAttachmentBytes: TextFieldHandle;
    defaultProjectId: TextFieldHandle;
    reviewPolicy: TextFieldHandle;
    agentAskPolicy: TextFieldHandle;
    agentPermissionDecision: TextFieldHandle;
    agentQuestionMessage: TextFieldHandle;
  };
  saveHandle: ButtonHandle;
  applyAutonomyHandle: ButtonHandle;
};

function numberText(value: number | undefined): string {
  return value === undefined ? '' : String(value);
}

export function draftsFromBoard(state: BoardState): DispatcherSettingsDrafts {
  return {
    maxConcurrentRunning: numberText(state.maxConcurrentRunning),
    maxConcurrentRunningPerProject: numberText(state.maxConcurrentRunningPerProject),
    dispatchFailureLimit: numberText(state.dispatchFailureLimit),
    waitingInputPollSeconds: numberText(state.waitingInputPollSeconds),
    idleTicksBeforeReview: numberText(state.idleTicksBeforeReview),
    hostCallTimeoutMs: numberText(state.hostCallTimeoutMs),
    nudgeMaxAttempts: numberText(state.nudgeMaxAttempts),
    maxAttachmentBytes: numberText(state.maxAttachmentBytes),
    defaultProjectId: state.defaultProjectId ?? '',
    reviewPolicy: state.reviewPolicy ?? '',
    agentAskPolicy: state.agentAskPolicy ?? '',
    agentPermissionDecision: state.agentPermissionDecision ?? '',
    agentQuestionMessage: state.agentQuestionMessage ?? '',
  };
}

export function parseDispatcherSettingsDrafts(drafts: DispatcherSettingsDrafts): {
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
} {
  const parse = (raw: string, label: string): number | null => {
    const trimmed = raw.trim();
    if (trimmed === '') {
      return null;
    }
    if (!/^\d+$/.test(trimmed)) {
      throw new Error(`${label} must be a positive integer or empty`);
    }
    const value = Number(trimmed);
    if (!Number.isInteger(value) || value < 1) {
      throw new Error(`${label} must be a positive integer or empty`);
    }
    return value;
  };
  return {
    maxConcurrentRunning: parse(drafts.maxConcurrentRunning, 'Max concurrent running'),
    maxConcurrentRunningPerProject: parse(
      drafts.maxConcurrentRunningPerProject,
      'Max concurrent per project',
    ),
    dispatchFailureLimit: parse(drafts.dispatchFailureLimit, 'Dispatch failure limit'),
    waitingInputPollSeconds: parse(
      drafts.waitingInputPollSeconds,
      'Waiting-input poll interval (seconds)',
    ),
    idleTicksBeforeReview: parse(drafts.idleTicksBeforeReview, 'Idle ticks before review'),
    hostCallTimeoutMs: parse(drafts.hostCallTimeoutMs, 'Host call timeout (ms)'),
    nudgeMaxAttempts: parse(drafts.nudgeMaxAttempts, 'Nudge max attempts'),
    maxAttachmentBytes: parse(drafts.maxAttachmentBytes, 'Max attachment size (bytes)'),
    defaultProjectId: drafts.defaultProjectId.trim() === '' ? null : drafts.defaultProjectId,
    reviewPolicy: parseReviewPolicyDraft(drafts.reviewPolicy),
    ...parseAgentAskDrafts(drafts),
  };
}

function parseAgentAskDrafts(drafts: DispatcherSettingsDrafts): {
  readonly agentAskPolicy: 'stop' | 'auto-answer' | null;
  readonly agentPermissionDecision: 'allow' | 'deny' | null;
  readonly agentQuestionMessage: string | null;
} {
  const policy = drafts.agentAskPolicy.trim();
  if (policy === '') {
    return {
      agentAskPolicy: null,
      agentPermissionDecision: null,
      agentQuestionMessage: null,
    };
  }
  if (policy === 'stop') {
    return {
      agentAskPolicy: 'stop',
      agentPermissionDecision: null,
      agentQuestionMessage: null,
    };
  }
  if (policy !== 'auto-answer') {
    throw new Error('Invalid agent ask policy');
  }
  const decision = drafts.agentPermissionDecision.trim();
  const message = drafts.agentQuestionMessage.trim();
  if ((decision !== 'allow' && decision !== 'deny') || message === '') {
    throw new Error(AUTO_ANSWER_REQUIRES);
  }
  return {
    agentAskPolicy: 'auto-answer',
    agentPermissionDecision: decision,
    agentQuestionMessage: drafts.agentQuestionMessage,
  };
}

function parseReviewPolicyDraft(raw: string): 'human' | 'auto-approve' | 'agent-review' | null {
  const trimmed = raw.trim();
  if (trimmed === '') {
    return null;
  }
  if (trimmed === 'human' || trimmed === 'auto-approve' || trimmed === 'agent-review') {
    return trimmed;
  }
  throw new Error('Invalid review policy');
}

export function mountDispatcherSettings(
  parent: HTMLElement,
  ui: DispatcherSettingsUi,
  callbacks: DispatcherSettingsCallbacks,
  actionsRow: HTMLElement,
): DispatcherSettingsView {
  const section = document.createElement('section');
  section.className = 'board-dispatcher-settings';
  parent.append(section);

  const draftState: { drafts: DispatcherSettingsDrafts } = { drafts: { ...ui.drafts } };
  const patch = (key: keyof DispatcherSettingsDrafts, value: string): void => {
    draftState.drafts = { ...draftState.drafts, [key]: value };
    callbacks.onDraftChange(draftState.drafts);
  };

  const concurrency = mountDispatcherGroup(section, 'concurrency', 'Concurrency');
  const waitingInput = mountDispatcherGroup(section, 'waiting-input', 'Waiting input');
  const attachmentSize = mountDispatcherGroup(section, 'attachment-size', 'Attachment size');
  const fields = {
    maxConcurrentRunning: mountNumberField(
      concurrency,
      'Max concurrent running',
      ui.drafts.maxConcurrentRunning,
      ui,
      (value) => patch('maxConcurrentRunning', value),
      UNSET_HINT,
    ),
    maxConcurrentRunningPerProject: mountNumberField(
      concurrency,
      'Max concurrent per project',
      ui.drafts.maxConcurrentRunningPerProject,
      ui,
      (value) => patch('maxConcurrentRunningPerProject', value),
      UNSET_HINT,
    ),
    defaultProjectId: mountNumberField(
      concurrency,
      'Default project',
      ui.drafts.defaultProjectId,
      ui,
      (value) => patch('defaultProjectId', value),
      'Empty leaves the default project off',
    ),
    reviewPolicy: mountNumberField(
      concurrency,
      'Review policy',
      ui.drafts.reviewPolicy,
      ui,
      (value) => patch('reviewPolicy', value),
      'Empty means human. human, auto-approve, or agent-review',
    ),
    agentAskPolicy: mountNumberField(
      waitingInput,
      'Agent ask policy',
      ui.drafts.agentAskPolicy,
      ui,
      (value) => patch('agentAskPolicy', value),
      'Empty keeps the current ask behavior. stop or auto-answer',
    ),
    agentPermissionDecision: mountNumberField(
      waitingInput,
      'Agent permission decision',
      ui.drafts.agentPermissionDecision,
      ui,
      (value) => patch('agentPermissionDecision', value),
      'allow or deny. Required when agent ask policy is auto-answer',
    ),
    agentQuestionMessage: mountNumberField(
      waitingInput,
      'Agent question message',
      ui.drafts.agentQuestionMessage,
      ui,
      (value) => patch('agentQuestionMessage', value),
      'Required when agent ask policy is auto-answer',
    ),
    dispatchFailureLimit: mountNumberField(
      concurrency,
      'Dispatch failure limit',
      ui.drafts.dispatchFailureLimit,
      ui,
      (value) => patch('dispatchFailureLimit', value),
      UNSET_HINT,
    ),
    waitingInputPollSeconds: mountNumberField(
      waitingInput,
      'Waiting-input poll interval (seconds)',
      ui.drafts.waitingInputPollSeconds,
      ui,
      (value) => patch('waitingInputPollSeconds', value),
      fieldHelper('Seconds'),
    ),
    idleTicksBeforeReview: mountNumberField(
      waitingInput,
      'Idle ticks before review',
      ui.drafts.idleTicksBeforeReview,
      ui,
      (value) => patch('idleTicksBeforeReview', value),
      UNSET_HINT,
    ),
    hostCallTimeoutMs: mountNumberField(
      waitingInput,
      'Host call timeout (ms)',
      ui.drafts.hostCallTimeoutMs,
      ui,
      (value) => patch('hostCallTimeoutMs', value),
      UNSET_HINT,
    ),
    nudgeMaxAttempts: mountNumberField(
      waitingInput,
      'Nudge max attempts',
      ui.drafts.nudgeMaxAttempts,
      ui,
      (value) => patch('nudgeMaxAttempts', value),
      `Empty restores ${String(NEW_BOARD_NUDGE_MAX_ATTEMPTS)}`,
    ),
    maxAttachmentBytes: mountNumberField(
      attachmentSize,
      'Max attachment size (bytes)',
      ui.drafts.maxAttachmentBytes,
      ui,
      (value) => patch('maxAttachmentBytes', value),
      fieldHelper('Bytes'),
    ),
  };

  const applyAutonomyHandle = mountButton(actionsRow, {
    label: 'Apply autonomy profile',
    variant: 'ghost',
    loading: ui.busy,
    disabled: ui.busy,
    onClick: () => callbacks.onApplyAutonomyProfile(),
  });

  const saveHandle = mountButton(actionsRow, {
    label: 'Save dispatcher settings',
    variant: 'default',
    loading: ui.busy,
    disabled: ui.busy,
    onClick: () => callbacks.onSave(),
  });

  if (
    ui.drafts.maxConcurrentRunningPerProject.trim() !== '' &&
    ui.drafts.maxConcurrentRunning.trim() === ''
  ) {
    const note = document.createElement('p');
    note.className = 'board-dispatcher-settings-note';
    note.textContent =
      'Global concurrent cap is required for claiming when a per-project cap is set.';
    section.append(note);
  }
  syncDispatcherError(section, ui.error);

  return {
    section,
    fields,
    saveHandle,
    applyAutonomyHandle,
    get drafts() {
      return draftState.drafts;
    },
    set drafts(next: DispatcherSettingsDrafts) {
      draftState.drafts = { ...next };
    },
  };
}

export function syncDispatcherSettings(
  view: DispatcherSettingsView,
  ui: DispatcherSettingsUi,
): void {
  view.drafts = { ...ui.drafts };
  const message = ui.error;
  applyDispatcherField(
    view.fields.maxConcurrentRunning,
    'Max concurrent running',
    view.drafts.maxConcurrentRunning,
    ui.busy,
    message,
  );
  applyDispatcherField(
    view.fields.maxConcurrentRunningPerProject,
    'Max concurrent per project',
    view.drafts.maxConcurrentRunningPerProject,
    ui.busy,
    message,
  );
  applyDispatcherField(
    view.fields.dispatchFailureLimit,
    'Dispatch failure limit',
    view.drafts.dispatchFailureLimit,
    ui.busy,
    message,
  );
  applyDispatcherField(
    view.fields.waitingInputPollSeconds,
    'Waiting-input poll interval (seconds)',
    view.drafts.waitingInputPollSeconds,
    ui.busy,
    message,
  );
  applyDispatcherField(
    view.fields.idleTicksBeforeReview,
    'Idle ticks before review',
    view.drafts.idleTicksBeforeReview,
    ui.busy,
    message,
  );
  applyDispatcherField(
    view.fields.hostCallTimeoutMs,
    'Host call timeout (ms)',
    view.drafts.hostCallTimeoutMs,
    ui.busy,
    message,
  );
  applyDispatcherField(
    view.fields.nudgeMaxAttempts,
    'Nudge max attempts',
    view.drafts.nudgeMaxAttempts,
    ui.busy,
    message,
  );
  applyDispatcherField(
    view.fields.maxAttachmentBytes,
    'Max attachment size (bytes)',
    view.drafts.maxAttachmentBytes,
    ui.busy,
    message,
  );
  applyDispatcherField(
    view.fields.defaultProjectId,
    'Default project',
    view.drafts.defaultProjectId,
    ui.busy,
    message,
  );
  applyDispatcherField(
    view.fields.reviewPolicy,
    'Review policy',
    view.drafts.reviewPolicy,
    ui.busy,
    message,
  );
  applyDispatcherField(
    view.fields.agentAskPolicy,
    'Agent ask policy',
    view.drafts.agentAskPolicy,
    ui.busy,
    message,
  );
  applyDispatcherField(
    view.fields.agentPermissionDecision,
    'Agent permission decision',
    view.drafts.agentPermissionDecision,
    ui.busy,
    message,
  );
  applyDispatcherField(
    view.fields.agentQuestionMessage,
    'Agent question message',
    view.drafts.agentQuestionMessage,
    ui.busy,
    message,
  );
  view.saveHandle.update({ loading: ui.busy, disabled: ui.busy });
  view.applyAutonomyHandle.update({ loading: ui.busy, disabled: ui.busy });
  syncDispatcherError(view.section, message);
}

const UNSET_HINT = 'Empty leaves this setting unset';

function mountDispatcherGroup(section: HTMLElement, groupId: string, legend: string): HTMLElement {
  const group = document.createElement('fieldset');
  group.className = 'board-dispatcher-group';
  group.dataset.dispatcherGroup = groupId;
  const caption = document.createElement('legend');
  caption.className = 'board-dispatcher-group-legend';
  caption.textContent = legend;
  group.append(caption);
  section.append(group);
  return group;
}

function fieldHelper(unit: string): string {
  return `${unit}. ${UNSET_HINT}`;
}

function mountNumberField(
  parent: HTMLElement,
  label: string,
  value: string,
  ui: DispatcherSettingsUi,
  onChange: (value: string) => void,
  helper: string,
): TextFieldHandle {
  const matched = matchingFieldError(ui.error, label);
  return mountTextField(parent, {
    label,
    helper,
    value,
    disabled: ui.busy,
    ...(matched === undefined ? {} : { error: matched }),
    onChange,
  });
}

function applyDispatcherField(
  handle: TextFieldHandle,
  label: string,
  value: string,
  busy: boolean,
  message: string | undefined,
): void {
  const matched = matchingFieldError(message, label);
  handle.update({
    value,
    disabled: busy,
    ...(matched === undefined ? {} : { error: matched }),
  });
}

function matchingFieldError(message: string | undefined, label: string): string | undefined {
  if (message === undefined) {
    return undefined;
  }
  if (!message.includes(label)) {
    return undefined;
  }
  return message;
}

function syncDispatcherError(section: HTMLElement, message: string | undefined): void {
  const existing = section.querySelector<HTMLElement>('.board-dispatcher-settings-error');
  if (message === undefined) {
    existing?.remove();
    return;
  }
  const error = existing ?? document.createElement('p');
  error.className = 'board-dispatcher-settings-error';
  error.setAttribute('role', 'alert');
  error.textContent = message;
  if (existing === null) {
    section.append(error);
  }
}

export function disposeDispatcherSettings(view: DispatcherSettingsView): void {
  view.fields.maxConcurrentRunning.dispose();
  view.fields.maxConcurrentRunningPerProject.dispose();
  view.fields.dispatchFailureLimit.dispose();
  view.fields.waitingInputPollSeconds.dispose();
  view.fields.idleTicksBeforeReview.dispose();
  view.fields.hostCallTimeoutMs.dispose();
  view.fields.nudgeMaxAttempts.dispose();
  view.fields.maxAttachmentBytes.dispose();
  view.fields.defaultProjectId.dispose();
  view.fields.reviewPolicy.dispose();
  view.fields.agentAskPolicy.dispose();
  view.fields.agentPermissionDecision.dispose();
  view.fields.agentQuestionMessage.dispose();
  view.saveHandle.dispose();
  view.section.remove();
}
