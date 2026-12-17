## MODIFIED Requirements

### Requirement: Swarm template form on both surfaces

Both panel and page MUST expose a board-chrome control with `data-testid="swarm-template"` and visible label «Swarm template». Activating the control MUST open a modal `dialog.board-chrome-dialog.swarm-template-dialog` hosting `form.swarm-template-form`. The form MUST include root title, root description (shared note), worker rows (default N=1, add/remove with floor 1), verifier title and project name, and assembler title and project name. Each worker row MUST include title and project name. The dialog MUST present those fields in three client-only steps without changing the apply payload: (1) Root title and shared note, (2) Workers, (3) Verifier and Assembler. Step navigation MUST keep draft values; only the final step’s submit «Apply swarm template» performs apply. Cancel MUST close the dialog without apply from any step. Actions MUST use primary Apply and secondary Cancel per `surface-form-chrome`. The guest form MUST NOT send `tenant`, skills, model, or goal fields. Submit MUST stay disabled while that board’s swarm apply is in flight. On project-gate or apply failure, field values MUST remain filled, the dialog MUST stay open on the step where submit occurred, the error MUST render in `div.swarm-template-error` with the message verbatim, and the guest MUST NOT clear the board renderer.

#### Scenario: Both surfaces expose swarm control

- **WHEN** the board document is loaded on the panel and on the page
- **THEN** each surface shows `data-testid="swarm-template"` labeled «Swarm template»

#### Scenario: Default one worker row

- **WHEN** the user opens the swarm form and reaches the Workers step
- **THEN** exactly one worker row is present and remove MUST NOT reduce workers below one

#### Scenario: Apply error keeps form values

- **WHEN** swarm apply fails after the user filled the form
- **THEN** the form fields stay filled and `div.swarm-template-error` shows the error text

#### Scenario: Three steps before apply

- **WHEN** the user opens Swarm template
- **THEN** Root fields show first, Workers second, Verifier/Assembler third, and Apply swarm template is available on the final step
