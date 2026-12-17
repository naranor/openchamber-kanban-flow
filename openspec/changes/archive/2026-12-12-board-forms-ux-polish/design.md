## Context

The guest board (`surfaceRenderer` + `boardFilters` + chrome dialogs + swarm + bulk) grew feature-by-feature. Design critique of the harness showed: Board settings expand into the document and push columns down; card detail is a flat list; Complete/Block/Review nest inside that list; Create board / bulk / swarm use native controls while create/edit use SDK mounts. Domain and service contracts are stable; the gap is presentation structure on panel and page.

Stakeholders: humans driving the board in OpenChamber; agents unchanged. Constraints: no hard-coded colors (host `--oc-*`); no new limits or invented defaults; both surfaces share `panel/style.css`; OpenChamber sandboxed IIFE bundles.

## Goals / Non-Goals

**Goals:**

- Columns are the first visual and interaction focus after a calm chrome toolbar.
- Board settings (auto-decompose + dispatcher fields) open only via a chrome dialog.
- Card detail uses named section groups with progressive disclosure for secondary content.
- Complete, Block, and Review prompts open as modal chrome dialogs with primary Confirm / secondary Cancel.
- Chrome dialogs, bulk panels, and Swarm share the same primary/secondary action language as SDK buttons.
- Swarm form keeps today’s fields and apply semantics but presents Root → Workers → Verifier/Assembler steps.
- Human-readable view copy and clearer dispatcher unit hints; priority remains integer text per domain.

**Non-Goals:**

- Domain command shapes, apply wire, storage keys, column model.
- New product features (new columns, new swarm fields, priority enums).
- Redesigning OpenChamber SDK primitives themselves.
- Inventing numeric defaults for dispatcher settings.

## Decisions

1. **Settings dialog over inline `<details>`** — Opening Board settings uses `dialog.board-chrome-dialog.board-settings-dialog` from a chrome control (e.g. `button.board-settings-open`). Rationale: reclaim vertical space for columns; matches Create board modal pattern. Alternative rejected: sticky collapsed details (still competes when open).

2. **Prompt overlays reuse `dialog.board-chrome-dialog`** — Complete / Block / Review content (`div.card-*-prompt`) mounts inside a modal dialog attached to the root, not as children of `section.card-detail`. Cancel/close dismisses prompt state as today. Rationale: gate flows need focus; detail stays readable underneath. Alternative rejected: bottom sheet only on mobile (add later if needed; desktop modal first).

3. **Detail section wrappers** — Introduce stable class hooks (`card-detail-primary`, `card-detail-work`, `card-detail-relations`, `card-detail-discussion`) without changing domain data. Existing section classes (`card-assignee`, `card-dependencies`, …) remain for tests. Rationale: hierarchy without rewriting every child mount API.

4. **Shared action variants via CSS + class hooks** — Prefer SDK `mountButton` where already used; for native dialog/bulk/swarm buttons add `oc-sdk-btn`-compatible classes or thin wrappers so primary (filled/outline accent) vs secondary (ghost) match. Rationale: one visual dialect without forking SDK.

5. **Swarm stepped UI, single submit** — Client-only step state; final step submits the same payload. Rationale: no wire change; critique asked for progressive disclosure.

6. **Priority stays text** — Domain `parsePriority` allows any integer; no whitelist. Improve label/hint only.

7. **Restore grouping** — Keep Restore; place with Create/Rename lifecycle cluster (not isolated far-right hero). Rationale: demote accidental CTA weight.

## Risks / Trade-offs

- [Living specs hard-code `details.board-settings` and “prompt inside detail”] → Mitigation: explicit delta specs for every modified capability; update panel tests that count buttons / query selectors.
- [Modal prompts vs open detail draft preservation] → Mitigation: keep existing prompt state on `SurfaceRenderer`; dialog only changes mount parent; closing detail still cancels prompts per living rules.
- [Swarm step UI regresses field coverage] → Mitigation: same field set required on apply; tests still assert all inputs exist before submit.
- [SDK class coupling on native buttons] → Mitigation: CSS maps shared classes; no hard-coded colors.

## Migration Plan

1. Ship guest UI + CSS + tests; rebuild `panel/*.js`.
2. No data migration; no service deploy order dependency.
3. Rollback: revert guest commit; host storage unchanged.

## Open Questions

None blocking implementation.
