export type SwarmWorkerDraft = {
  title: string;
  projectName: string;
};

export type SwarmTemplateDraft = {
  rootTitle: string;
  rootDescription: string;
  workers: SwarmWorkerDraft[];
  verifierTitle: string;
  verifierProjectName: string;
  assemblerTitle: string;
  assemblerProjectName: string;
};

export type SwarmTemplateSubmit = {
  readonly rootTitle: string;
  readonly rootDescription: string;
  readonly workers: ReadonlyArray<{ readonly title: string; readonly projectName: string }>;
  readonly verifier: { readonly title: string; readonly projectName: string };
  readonly assembler: { readonly title: string; readonly projectName: string };
};

export type SwarmTemplateUi = {
  draft: SwarmTemplateDraft;
  step: number;
  error: string;
  busy: boolean;
};

const LABEL = 'Swarm template';
const ROOT_STEP = 0;
const WORKERS_STEP = 1;
const VERIFY_STEP = 2;
const LAST_STEP = VERIFY_STEP;
const VERIFY_ROLE_NOTE = 'The verifier checks worker output and the assembler merges results.';

let swarmTitleSeq = 0;

export function emptySwarmDraft(): SwarmTemplateDraft {
  return {
    rootTitle: '',
    rootDescription: '',
    workers: [{ title: '', projectName: '' }],
    verifierTitle: '',
    verifierProjectName: '',
    assemblerTitle: '',
    assemblerProjectName: '',
  };
}

export function mountSwarmTemplateControl(
  parent: HTMLElement,
  onSubmit: (draft: SwarmTemplateSubmit) => Promise<void>,
  ui: SwarmTemplateUi,
): HTMLElement {
  const section = document.createElement('section');
  section.className = 'swarm-template';
  section.dataset.testid = 'swarm-template';
  section.setAttribute('data-testid', 'swarm-template');

  const toggle = actionButton(LABEL, 'ghost');
  toggle.classList.add('swarm-template-toggle');
  section.append(toggle);

  swarmTitleSeq += 1;
  const titleId = `swarm-template-title-${String(swarmTitleSeq)}`;
  const dialog = document.createElement('dialog');
  dialog.className = 'board-chrome-dialog swarm-template-dialog';
  dialog.setAttribute('data-chrome-overlay', '');
  dialog.setAttribute('aria-labelledby', titleId);
  section.append(dialog);

  const heading = document.createElement('h2');
  heading.id = titleId;
  heading.className = 'board-chrome-dialog-title';
  heading.textContent = LABEL;
  dialog.append(heading);

  const body = document.createElement('div');
  body.className = 'swarm-template-dialog-body';
  dialog.append(body);

  const form = document.createElement('form');
  form.id = titleId.replace('-title-', '-form-');
  form.className = 'swarm-template-form';
  body.append(form);

  const progress = document.createElement('p');
  progress.className = 'swarm-template-progress';
  form.append(progress);

  const errorEl = document.createElement('div');
  errorEl.className = 'swarm-template-error';
  errorEl.hidden = true;
  form.append(errorEl);

  const rootStep = stepHost(form, 'swarm-template-step-root');
  const workersStep = stepHost(form, 'swarm-template-step-workers');
  const verifyStep = stepHost(form, 'swarm-template-step-verify');

  const rootTitle = addField(rootStep, 'Root title', 'text', (value) => {
    ui.draft.rootTitle = value;
  });
  const rootDescription = addField(rootStep, 'Shared note', 'textarea', (value) => {
    ui.draft.rootDescription = value;
  });

  const workersHost = document.createElement('div');
  workersHost.className = 'swarm-template-workers';
  workersStep.append(workersHost);

  const paintWorkers = (): void => {
    workersHost.replaceChildren();
    ui.draft.workers.forEach((worker, index) => {
      const row = document.createElement('div');
      row.className = 'swarm-template-worker';
      addField(
        row,
        `Worker ${String(index + 1)} title`,
        'text',
        (value) => {
          worker.title = value;
        },
        worker.title,
      );
      addField(
        row,
        `Worker ${String(index + 1)} project`,
        'text',
        (value) => {
          worker.projectName = value;
        },
        worker.projectName,
      );
      if (ui.draft.workers.length > 1) {
        const remove = actionButton('Remove worker', 'ghost');
        remove.classList.add('swarm-template-remove-worker');
        remove.addEventListener('click', () => {
          if (ui.draft.workers.length <= 1) {
            return;
          }
          ui.draft.workers.splice(index, 1);
          paintWorkers();
        });
        row.append(remove);
      }
      workersHost.append(row);
    });
  };
  paintWorkers();

  const addWorker = actionButton('Add worker', 'ghost');
  addWorker.classList.add('swarm-template-add-worker');
  addWorker.addEventListener('click', () => {
    ui.draft.workers.push({ title: '', projectName: '' });
    paintWorkers();
  });
  workersStep.append(addWorker);

  const roleNote = document.createElement('p');
  roleNote.className = 'swarm-template-role-note';
  roleNote.textContent = VERIFY_ROLE_NOTE;
  verifyStep.append(roleNote);

  const verifierTitle = addField(verifyStep, 'Verifier title', 'text', (value) => {
    ui.draft.verifierTitle = value;
  });
  const verifierProject = addField(verifyStep, 'Verifier project', 'text', (value) => {
    ui.draft.verifierProjectName = value;
  });
  const assemblerTitle = addField(verifyStep, 'Assembler title', 'text', (value) => {
    ui.draft.assemblerTitle = value;
  });
  const assemblerProject = addField(verifyStep, 'Assembler project', 'text', (value) => {
    ui.draft.assemblerProjectName = value;
  });

  const actions = document.createElement('div');
  actions.className = 'board-chrome-dialog-actions swarm-template-dialog-actions';
  const nav = document.createElement('div');
  nav.className = 'swarm-template-dialog-nav';
  const commit = document.createElement('div');
  commit.className = 'swarm-template-dialog-commit';
  const back = actionButton('Back', 'ghost');
  back.classList.add('swarm-template-back');
  const next = actionButton('Next', 'default');
  next.classList.add('swarm-template-next');
  const submit = actionButton('Apply swarm template', 'default', 'submit');
  submit.classList.add('swarm-template-submit');
  submit.setAttribute('form', form.id);
  const cancel = actionButton('Cancel', 'ghost');
  cancel.classList.add('swarm-template-cancel');
  nav.append(back);
  commit.append(cancel, next, submit);
  actions.append(nav, commit);
  dialog.append(actions);

  const writeError = (message: string): void => {
    ui.error = message;
    errorEl.textContent = message;
    if (message !== '') {
      errorEl.hidden = false;
      errorEl.setAttribute('role', 'alert');
    } else {
      errorEl.hidden = true;
      errorEl.removeAttribute('role');
    }
  };
  writeError(ui.error);

  const paintStep = (): void => {
    rootStep.hidden = ui.step !== ROOT_STEP;
    workersStep.hidden = ui.step !== WORKERS_STEP;
    verifyStep.hidden = ui.step !== VERIFY_STEP;
    submit.hidden = ui.step !== LAST_STEP;
    next.hidden = ui.step === LAST_STEP;
    back.hidden = ui.step === ROOT_STEP;
    back.disabled = ui.busy;
    next.disabled = ui.busy;
    submit.disabled = ui.busy;
    progress.textContent = `Step ${String(ui.step + 1)} of ${String(LAST_STEP + 1)}`;
  };
  paintStep();

  const focusVisibleStep = (): void => {
    const visible = [rootStep, workersStep, verifyStep].find((step) => !step.hidden);
    if (visible === undefined) {
      return;
    }
    const control = [...visible.querySelectorAll<HTMLElement>('input, textarea, button')].find(
      (node) => !node.hidden,
    );
    control?.focus();
  };

  back.addEventListener('click', () => {
    if (ui.busy || ui.step === ROOT_STEP) {
      return;
    }
    ui.step -= 1;
    writeError('');
    paintStep();
    focusVisibleStep();
  });
  next.addEventListener('click', () => {
    if (ui.busy || ui.step === LAST_STEP) {
      return;
    }
    const problem = stepError(ui);
    if (problem !== '') {
      writeError(problem);
      return;
    }
    writeError('');
    ui.step += 1;
    paintStep();
    focusVisibleStep();
  });
  cancel.addEventListener('click', () => dialog.close());

  toggle.addEventListener('click', () => {
    ui.step = ROOT_STEP;
    writeError('');
    paintStep();
    dialog.showModal();
  });

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (ui.busy || ui.step !== LAST_STEP) {
      return;
    }
    const problem = fullDraftError(ui.draft);
    if (problem !== '') {
      writeError(problem);
      return;
    }
    ui.busy = true;
    paintStep();
    writeError('');
    void onSubmit({
      rootTitle: ui.draft.rootTitle,
      rootDescription: ui.draft.rootDescription,
      workers: ui.draft.workers.map((worker) => ({
        title: worker.title,
        projectName: worker.projectName,
      })),
      verifier: { title: ui.draft.verifierTitle, projectName: ui.draft.verifierProjectName },
      assembler: { title: ui.draft.assemblerTitle, projectName: ui.draft.assemblerProjectName },
    })
      .then(() => {
        dialog.close();
        const fresh = emptySwarmDraft();
        ui.draft.rootTitle = fresh.rootTitle;
        ui.draft.rootDescription = fresh.rootDescription;
        ui.draft.workers = fresh.workers;
        ui.draft.verifierTitle = fresh.verifierTitle;
        ui.draft.verifierProjectName = fresh.verifierProjectName;
        ui.draft.assemblerTitle = fresh.assemblerTitle;
        ui.draft.assemblerProjectName = fresh.assemblerProjectName;
        rootTitle.value = '';
        rootDescription.value = '';
        verifierTitle.value = '';
        verifierProject.value = '';
        assemblerTitle.value = '';
        assemblerProject.value = '';
        ui.step = ROOT_STEP;
        paintWorkers();
        paintStep();
      })
      .catch((reason: unknown) => {
        ui.step = LAST_STEP;
        writeError(reason instanceof Error ? reason.message : String(reason));
        paintStep();
      })
      .finally(() => {
        ui.busy = false;
        paintStep();
      });
  });

  parent.append(section);
  return section;
}

function blank(value: string): boolean {
  return value.trim() === '';
}

function stepError(ui: SwarmTemplateUi): string {
  if (ui.step === ROOT_STEP) {
    return blank(ui.draft.rootTitle) ? 'Root title is required' : '';
  }
  if (ui.step === WORKERS_STEP) {
    const missing = ui.draft.workers.some(
      (worker) => blank(worker.title) || blank(worker.projectName),
    );
    return missing ? 'Each worker needs a title and a project' : '';
  }
  return '';
}

function fullDraftError(draft: SwarmTemplateDraft): string {
  if (blank(draft.rootTitle)) {
    return 'Root title is required';
  }
  const workerMissing = draft.workers.some(
    (worker) => blank(worker.title) || blank(worker.projectName),
  );
  if (workerMissing) {
    return 'Each worker needs a title and a project';
  }
  const verifyMissing =
    blank(draft.verifierTitle) ||
    blank(draft.verifierProjectName) ||
    blank(draft.assemblerTitle) ||
    blank(draft.assemblerProjectName);
  if (verifyMissing) {
    return 'Verifier and assembler each need a title and a project';
  }
  return '';
}

function stepHost(form: HTMLElement, className: string): HTMLElement {
  const host = document.createElement('div');
  host.className = `swarm-template-step ${className}`;
  form.append(host);
  return host;
}

function actionButton(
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

function addField(
  parent: HTMLElement,
  labelText: string,
  kind: 'text' | 'textarea',
  onInput: (value: string) => void,
  initial = '',
): HTMLInputElement | HTMLTextAreaElement {
  const label = document.createElement('label');
  label.className = 'swarm-template-field oc-sdk-field';
  const span = document.createElement('span');
  span.className = 'oc-sdk-field-label';
  span.textContent = labelText;
  label.append(span);
  const control =
    kind === 'textarea' ? document.createElement('textarea') : document.createElement('input');
  control.className = 'oc-sdk-input';
  if (kind === 'text') {
    (control as HTMLInputElement).type = 'text';
  }
  if (control instanceof HTMLTextAreaElement) {
    control.rows = 3;
  }
  control.value = initial;
  control.setAttribute('aria-label', labelText);
  control.addEventListener('input', () => onInput(control.value));
  label.append(control);
  parent.append(label);
  return control;
}
