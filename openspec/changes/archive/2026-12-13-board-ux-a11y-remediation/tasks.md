## 1. Overlay integrity and shared chrome helpers

- [x] 1.1 Add guest confirm-dialog helper (title, body, names list, primary/secondary/destructive) used instead of `window.confirm` / `window.alert`
- [x] 1.2 Teach `removeBoardBody` / paint to preserve active chrome overlays (gates, lifecycle, swarm, settings, bulk panel) and keep drafts in renderer state
- [x] 1.3 Wire every `dialog.board-chrome-dialog` with `h2` + `aria-labelledby`; gate titles include card title; Cancel remains enabled while busy (stale generation)
- [x] 1.4 Route gate/swarm/lifecycle/dispatcher errors through SDK field `error` or equivalent `aria-invalid` + `role="alert"` association

## 2. Gates, review, bulk, and destructive flows

- [x] 2.1 Complete / block / review: labels, required/optional markers, labeled review textarea, Cancel-while-busy, in-place error updates without remounting dialog
- [x] 2.2 Bulk bar: rename Done → Clear selection; one primary Change status; Delete destructive; omit Running/Review from status chooser; inline validation
- [x] 2.3 Bulk archive/delete and board archive/attachment remove use chrome confirm with names + irreversibility/restore copy
- [x] 2.4 Create/rename board: show reject errors inside dialog; lifecycle/swarm/bulk drafts survive foreign paint

## 3. Detail focus, selection, filters, dispatcher clarify

- [x] 3.1 `openDetail` focuses Close or titled heading; second click on same card closes detail; Open session stays explicit button; checkbox outside card `role="button"`
- [x] 3.2 Stable paint order header → filters → columns; filter errors `role="alert"`; stop remounting dispatcher settings on every search keystroke
- [x] 3.3 Dispatcher empty=unset hints; human-readable error labels; Skills “one per line”; settings Cancel discards unsaved drafts per design
- [x] 3.4 Swarm: focus first control after Next/Back; comment/name errors as alert

## 4. Layout, panel slice, adapt, polish

- [x] 4.1 Detail open insets header + bulk + columns; empty column accessible DOM empty-state (not `::before` alone)
- [x] 4.2 Panel surface compressed operate chrome (Running/Blocked/Review emphasis); page keeps full board
- [x] 4.3 Switcher functional text ≥11px; primary touch targets; remove `#3b82f6` accent fallback; markdown links without misleading `target="_blank"`
- [x] 4.4 Update presentation tests for new labels, dialogs, panel slice, focus, and confirms; run `bun test` and `bun run build`
