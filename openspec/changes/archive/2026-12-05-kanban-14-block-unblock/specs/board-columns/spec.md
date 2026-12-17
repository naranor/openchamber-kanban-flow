# board-columns Specification

## ADDED Requirements

### Requirement: Block column title and detail block UI visibility

The eight column model MUST keep the existing `blocked` column with title `Blocked` in `BOARD_COLUMNS` and heading labels such as `Blocked <count>`. Block-specific product controls MUST NOT add a ninth column or rename the `blocked` column id. Typed block reasons and retry memory MUST appear only in card detail surfaces (`section.card-block`, `div.card-block-prompt`) and event timeline labels, not in column headings or `nav.board-switcher` button text beyond the locked `Blocked` title and card counts.

#### Scenario: Blocked heading unchanged

- **WHEN** cards exist in column `blocked`
- **THEN** the column heading still reads `Blocked <n>` from `columnTitle('blocked')` and no block reason text is shown in the header

#### Scenario: Block prompt does not mount on column headers

- **WHEN** the board is painted with cards in multiple columns
- **THEN** `div.card-block-prompt` exists only inside an open `section.card-detail`, not under `div.board-column-header`