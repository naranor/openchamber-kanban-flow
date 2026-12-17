import {
  type BoardEvent,
  type BoardState,
  type CardEvent,
  columnTitle,
  eventsForCard,
  type TaskCard,
} from '../domain/index.ts';
import { formatDisplayTime } from './formatTime.ts';

const EVENTS_TITLE_PREFIX = 'Events ';
const EMPTY_EVENTS_TEXT = 'No events yet';
const CREATED_IN_PREFIX = 'Created in ';
const EDITED_CARD_TEXT = 'Edited card';
const EDITED_PREFIX = 'Edited ';
const AUTO_MOVED_FROM_PREFIX = 'Auto-moved from ';
const MOVED_FROM_PREFIX = 'Moved from ';
const TO_CONNECTOR = ' to ';
const COMMENTED_BY_PREFIX = 'Commented by ';
const ASSIGNED_TO_PREFIX = 'Assigned to ';
const REASSIGNED_FROM_PREFIX = 'Reassigned from ';
const UNASSIGNED_FROM_PREFIX = 'Unassigned from ';
const STARTED_SESSION_PREFIX = 'Started session ';
const ON_CONNECTOR = ' on ';
const SESSION_SUFFIX_PREFIX = ' (session ';
const SESSION_SUFFIX_END = ')';
const LINKED_PARENT_PREFIX = 'Linked parent ';
const LINKED_CHILD_PREFIX = 'Linked child ';
const UNLINKED_PARENT_PREFIX = 'Unlinked parent ';
const UNLINKED_CHILD_PREFIX = 'Unlinked child ';

function divWithClass(className: string, parent: HTMLElement): HTMLElement {
  const node = document.createElement('div');
  node.className = className;
  parent.append(node);
  return node;
}

function cardLabel(board: BoardState, cardId: string): string {
  const found = board.tasks.find((task) => task.id === cardId);
  return found === undefined ? cardId : `"${found.title}" (${cardId})`;
}

function formatEventSummary(board: BoardState, currentCardId: string, event: CardEvent): string {
  switch (event.kind) {
    case 'card.created':
      return `${CREATED_IN_PREFIX}${columnTitle(event.columnId)}`;
    case 'card.updated':
      return event.changedFields === undefined
        ? EDITED_CARD_TEXT
        : `${EDITED_PREFIX}${event.changedFields.join(', ')}`;
    case 'card.moved':
      return `${event.cascade === true ? AUTO_MOVED_FROM_PREFIX : MOVED_FROM_PREFIX}${columnTitle(event.fromColumnId)}${TO_CONNECTOR}${columnTitle(event.toColumnId)}`;
    case 'card.commented':
      return `${COMMENTED_BY_PREFIX}${event.author}`;
    case 'card.assigned':
      return event.previousProjectId === undefined
        ? `${ASSIGNED_TO_PREFIX}${event.projectId}`
        : `${REASSIGNED_FROM_PREFIX}${event.previousProjectId}${TO_CONNECTOR}${event.projectId}`;
    case 'card.unassigned':
      return `${UNASSIGNED_FROM_PREFIX}${event.previousProjectId}${
        event.previousSessionId === undefined
          ? ''
          : `${SESSION_SUFFIX_PREFIX}${event.previousSessionId}${SESSION_SUFFIX_END}`
      }`;
    case 'card.session_started':
      return `${STARTED_SESSION_PREFIX}${event.sessionId}${ON_CONNECTOR}${event.projectId}`;
    case 'card.completed':
      return `Completed: ${event.summary}`;
    case 'card.review_requested':
      return `Review requested: ${event.summary}`;
    case 'card.review_approved':
      return event.summary === undefined ? 'Review approved' : `Review approved: ${event.summary}`;
    case 'card.review_rejected':
      return `Review rejected: ${event.reason}`;
    case 'card.heartbeat':
      return event.note === undefined ? 'Heartbeat' : `Heartbeat: ${event.note}`;
    case 'card.run_started':
      return 'Run started';
    case 'card.run_ended':
      return event.summary === undefined
        ? `Run ended (${event.outcome})`
        : `Run ended (${event.outcome}): ${event.summary}`;
    case 'card.blocked':
      return event.destination === 'triage'
        ? `Blocked → triage: ${event.reason}`
        : `Blocked (${event.blockType}): ${event.reason}`;
    case 'card.unblocked':
      return `Unblocked → ${columnTitle(event.columnId)}`;
    case 'card.awaiting_input':
      return `Waiting for user input (${event.awaitingInput})`;
    case 'card.session_resumed':
      return 'Session resumed';
    case 'card.linked':
      return event.cardId === currentCardId
        ? `${LINKED_PARENT_PREFIX}${cardLabel(board, event.parentId)}`
        : `${LINKED_CHILD_PREFIX}${cardLabel(board, event.cardId)}`;
    case 'card.unlinked':
      return event.cardId === currentCardId
        ? `${UNLINKED_PARENT_PREFIX}${cardLabel(board, event.parentId)}`
        : `${UNLINKED_CHILD_PREFIX}${cardLabel(board, event.cardId)}`;
    case 'card.triage_specified':
      return 'Triage specified';
    case 'card.triage_requested':
      return `Triage requested: ${event.reason}`;
    case 'card.triage_decomposed':
      return `Triage decomposed: ${String(event.childIds.length)} children`;
    case 'card.swarm_template_applied':
      return `Swarm template: ${String(event.workerIds.length)} workers`;
    case 'card.schedule_set':
      return 'Schedule set';
    case 'card.attachment_added':
      return `Attachment added: ${event.name}`;
    case 'card.attachment_removed':
      return `Attachment removed: ${event.name}`;
    case 'card.goal_judge_pending':
      return 'Goal judge pending';
    case 'card.goal_judge_pending_cleared':
      return 'Goal judge pending cleared';
    case 'card.goal_judged':
      return `Goal judged (${event.verdict}): ${event.reason}`;
    case 'card.goal_continue_failed':
      return 'Goal continue failed';
    case 'card.pr_completion_rejected':
      return `PR completion rejected: ${event.reason}`;
  }
}

export function mountCardEvents(
  parent: HTMLElement,
  board: BoardState,
  card: TaskCard,
  events: readonly BoardEvent[],
): void {
  const section = document.createElement('section');
  section.className = 'card-events';
  const cardEvents = eventsForCard(events, card.id);
  divWithClass('card-events-title', section).textContent =
    `${EVENTS_TITLE_PREFIX}${String(cardEvents.length)}`;
  const list = divWithClass('card-event-list', section);
  if (cardEvents.length === 0) {
    divWithClass('card-event-empty', list).textContent = EMPTY_EVENTS_TEXT;
    parent.append(section);
    return;
  }
  for (const event of [...cardEvents].reverse()) {
    const item = divWithClass('card-event', list);
    divWithClass('card-event-summary', item).textContent = formatEventSummary(
      board,
      card.id,
      event,
    );
    const timestamp = document.createElement('time');
    timestamp.className = 'card-event-time';
    timestamp.setAttribute('datetime', event.timestamp);
    timestamp.title = event.timestamp;
    timestamp.textContent = formatDisplayTime(event.timestamp);
    item.append(timestamp);
  }
  parent.append(section);
}
