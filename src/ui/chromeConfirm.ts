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
    // Destructive confirms land on Cancel so Delete is not the first action under Enter.
    if (request.destructive) {
      cancel.focus();
    }
  });
}
