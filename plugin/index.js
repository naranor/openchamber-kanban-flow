// src/plugin/index.ts
import { access, readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

// src/plugin/roleGate.ts
var WORKER_CANNOT_UNBLOCK = "Worker cannot unblock a card";
var WORKER_CANNOT_MOVE = "Worker cannot move another card";
var WORKER_CANNOT_COMMAND = "Worker cannot use this command";
var CALLER_SESSION_REQUIRED = "Caller session is required";
var AMBIGUOUS_WORKER = "Ambiguous worker session";
var TRIAGE_CANNOT_COMMAND = "Triage session cannot use this command";
var TRIAGE_CANNOT_TARGET = "Triage session cannot write this card";
function graphReaches(workerCardId, nodes) {
  if (nodes.length === 0) {
    return false;
  }
  const allowed = new Set([workerCardId]);
  let progressed = true;
  while (progressed) {
    progressed = false;
    for (const node of nodes) {
      if (allowed.has(node.tempId)) {
        continue;
      }
      const parents = node.parentTempIds ?? [];
      if (parents.length > 0 && parents.every((parentId) => allowed.has(parentId))) {
        allowed.add(node.tempId);
        progressed = true;
      }
    }
  }
  return nodes.every((node) => allowed.has(node.tempId));
}
function refusalForRole(role, boardSlug, write) {
  if (role.kind === "ambiguous") {
    return AMBIGUOUS_WORKER;
  }
  if (role.kind === "orchestrator") {
    return;
  }
  if (role.kind === "triage") {
    return triageRefusal(role.cardId, role.boardSlug === boardSlug, write);
  }
  return workerRefusal(role.cardId, role.boardSlug === boardSlug, write);
}
function triageRefusal(triageCardId, sameBoard, write) {
  if (!sameBoard) {
    return TRIAGE_CANNOT_TARGET;
  }
  if (write.kind === "triage" || write.kind === "block") {
    return write.cardId === triageCardId ? undefined : TRIAGE_CANNOT_TARGET;
  }
  return TRIAGE_CANNOT_COMMAND;
}
function workerRefusal(workerCardId, sameBoard, write) {
  if (write.kind === "unblock" || write.kind === "resolve") {
    return WORKER_CANNOT_UNBLOCK;
  }
  if (!sameBoard) {
    return write.kind === "move" ? WORKER_CANNOT_MOVE : WORKER_CANNOT_COMMAND;
  }
  if (write.kind === "move") {
    return write.cardId === workerCardId ? undefined : WORKER_CANNOT_MOVE;
  }
  if (write.kind === "own" || write.kind === "block") {
    return write.cardId === workerCardId ? undefined : WORKER_CANNOT_COMMAND;
  }
  if (write.kind === "create") {
    return write.parentIds.includes(workerCardId) ? undefined : WORKER_CANNOT_COMMAND;
  }
  if (write.kind === "link") {
    return write.parentId === workerCardId ? undefined : WORKER_CANNOT_COMMAND;
  }
  if (write.kind === "lock") {
    return sameBoard ? undefined : WORKER_CANNOT_COMMAND;
  }
  if (write.kind === "graph") {
    return graphReaches(workerCardId, write.nodes) ? undefined : WORKER_CANNOT_COMMAND;
  }
  return WORKER_CANNOT_COMMAND;
}

// src/plugin/intakeTools.ts
var ORCHESTRATOR_PROTOCOL = [
  "Orchestrator protocol:",
  "Discover boards with kanban_list without boardSlug. Pass the chosen boardSlug on every other board tool. There is no default board.",
  "Read projects with kanban_projects. A ready card uses the agent's assigneeProjectId when set. When the agent omits the project, the board default project is used if that setting is set. Creating a ready card is rejected when both are unset.",
  "Create linked cards with one kanban_create_graph call. Each node has tempId, title, columnId, and carries description, priority, and assigneeProjectId. Put decisions in the node description. parentTempIds name temp ids in this call or existing card ids. Decide at kanban_create or kanban_create_graph whether the new card needs a separate worktree and pass worktree: true when it does. Omit worktree when no separate copy is needed. A parent card can enter ready only when all of its direct children are done or archived; children do not wait for their parent. Therefore a consumer/assembler must be the parent (or ancestor) of the producer whose deliverable it reads — never make a producer the parent of its consumer, and when order between two cards is uncertain omit the edge between them. Producer cards with no open children use columnId ready; consumer/assembler cards whose children are open must use columnId todo, not ready. Send idempotencyKey; a repeat of that key returns the same ids and creates no cards.",
  "Read any card with kanban_list or kanban_show. Edit description, priority, or project with kanban_edit. Link or unlink existing cards with kanban_link and kanban_unlink.",
  "Read why starts are not happening with kanban_diagnostics. It reports an unset maxConcurrentRunning, a missing project, a future schedule, a blocked card, or a resource wait with its key and holder. Resource contention is not a reason to split work.",
  "A blocked notification is not resolution. Acknowledge an unresolved obstacle with kanban_comment and leave the card Blocked. Use kanban_resolve_blocked only for a deliberate decision on needs_input or dependency. Request recovery with kanban_request_triage. kanban_unblock stays available to a session that is not running a card.",
  "Do not create cards in running, done, or review."
].join(`
`);
function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function boardLines(body) {
  if (!isRecord(body) || !Array.isArray(body.boards)) {
    return JSON.stringify(body);
  }
  return body.boards.map((board) => {
    const value = board;
    return `${String(value.slug ?? "")} ${String(value.name ?? "")} archived=${String(value.archived === true)}`;
  }).join(`
`);
}
function cardLines(body) {
  if (!isRecord(body) || !Array.isArray(body.cards)) {
    return JSON.stringify(body);
  }
  return body.cards.map((card) => {
    const value = card;
    const extra = [
      ...typeof value.priority === "number" ? [`priority=${BigInt(value.priority).toString()}`] : [],
      ...typeof value.assigneeProjectId === "string" ? [`project=${value.assigneeProjectId}`] : []
    ];
    return [
      String(value.id ?? ""),
      String(value.title ?? ""),
      String(value.columnId ?? ""),
      ...extra
    ].join(" ");
  }).join(`
`);
}
function projectLines(body) {
  if (!isRecord(body) || !Array.isArray(body.projects)) {
    return JSON.stringify(body);
  }
  return body.projects.map((project) => {
    const value = project;
    return `${String(value.id ?? "")} ${String(value.name ?? "")}`;
  }).join(`
`);
}
function graphLines(body) {
  if (!isRecord(body) || !Array.isArray(body.graphCards)) {
    return JSON.stringify(body);
  }
  return body.graphCards.map((pair) => {
    const value = pair;
    return `${String(value.tempId ?? "")} ${String(value.cardId ?? "")}`;
  }).join(`
`);
}
function trimmedKey(args) {
  if (!("idempotencyKey" in args) || args.idempotencyKey === null) {
    return;
  }
  if (typeof args.idempotencyKey !== "string") {
    return "invalid";
  }
  const trimmed = args.idempotencyKey.trim();
  return trimmed === "" ? undefined : trimmed;
}
function readGraphNode(raw) {
  if (!isRecord(raw) || typeof raw.tempId !== "string" || typeof raw.title !== "string" || typeof raw.columnId !== "string") {
    return "invalid";
  }
  if ("description" in raw && raw.description !== null && typeof raw.description !== "string") {
    return "invalid";
  }
  if ("priority" in raw && raw.priority !== null && typeof raw.priority !== "number" && typeof raw.priority !== "string") {
    return "invalid";
  }
  if ("assigneeProjectId" in raw && raw.assigneeProjectId !== null && typeof raw.assigneeProjectId !== "string") {
    return "invalid";
  }
  if ("parentTempIds" in raw && !Array.isArray(raw.parentTempIds)) {
    return "invalid";
  }
  if (Array.isArray(raw.parentTempIds) && raw.parentTempIds.some((parentId) => typeof parentId !== "string")) {
    return "invalid";
  }
  if ("worktree" in raw && raw.worktree !== true) {
    return "invalid";
  }
  return {
    tempId: raw.tempId,
    title: raw.title,
    columnId: raw.columnId,
    ..."description" in raw && typeof raw.description === "string" ? { description: raw.description } : {},
    ..."priority" in raw ? { priority: raw.priority } : {},
    ..."assigneeProjectId" in raw && typeof raw.assigneeProjectId === "string" ? { assigneeProjectId: raw.assigneeProjectId } : raw.assigneeProjectId === null ? { assigneeProjectId: null } : {},
    ...Array.isArray(raw.parentTempIds) ? { parentTempIds: raw.parentTempIds } : {},
    ...raw.worktree === true ? { worktree: true } : {}
  };
}
function listTool(deps) {
  return {
    kanban_list: {
      description: `${ORCHESTRATOR_PROTOCOL}
List boards, or cards on one board.`,
      input: {
        type: "object",
        properties: { boardSlug: { type: "string" } }
      },
      async execute(args = {}) {
        if ("boardSlug" in args && args.boardSlug !== undefined) {
          if (typeof args.boardSlug !== "string" || args.boardSlug.trim() === "") {
            return deps.contentOf("boardSlug is required");
          }
        }
        return deps.withService(async (listen) => {
          const path = typeof args.boardSlug === "string" ? `/v1/boards/${encodeURIComponent(args.boardSlug.trim())}/cards` : "/v1/boards";
          const result = await deps.serviceRequest(listen, "GET", path);
          if ("content" in result) {
            return result;
          }
          if (result.status < 200 || result.status >= 300) {
            return deps.contentOf(deps.errorContent(result.body, `Apply failed: ${String(result.status)}`));
          }
          return deps.contentOf(typeof args.boardSlug === "string" ? cardLines(result.body) : boardLines(result.body));
        });
      }
    }
  };
}
function projectsTool(deps) {
  return {
    kanban_projects: {
      description: "Read the published project catalog.",
      input: { type: "object", properties: {} },
      async execute() {
        return deps.withService(async (listen) => {
          const result = await deps.serviceRequest(listen, "GET", "/v1/projects");
          if ("content" in result) {
            return result;
          }
          if (result.status === 503) {
            return deps.contentOf(deps.errorContent(result.body, "Project catalog is unavailable"));
          }
          if (result.status < 200 || result.status >= 300) {
            return deps.contentOf(deps.errorContent(result.body, `Apply failed: ${String(result.status)}`));
          }
          return deps.contentOf(projectLines(result.body));
        });
      }
    }
  };
}
function idleLines(body) {
  if (body === null || typeof body !== "object" || !("reasons" in body)) {
    return "Invalid apply wire";
  }
  const reasons = body.reasons;
  if (!Array.isArray(reasons)) {
    return "Invalid apply wire";
  }
  const lines = [];
  for (const reason of reasons) {
    if (reason === null || typeof reason !== "object" || !("message" in reason)) {
      return "Invalid apply wire";
    }
    const message = reason.message;
    if (typeof message !== "string") {
      return "Invalid apply wire";
    }
    const cardId = reason.cardId;
    lines.push(typeof cardId === "string" ? `${cardId}: ${message}` : message);
  }
  return lines.join(`
`);
}
function diagnosticsTool(deps) {
  return deps.tool("kanban_diagnostics", "Read why the dispatcher is not starting cards.", { type: "object", properties: {} }, async (args) => deps.withService(async (listen) => {
    const slug = args.boardSlug.trim();
    const result = await deps.serviceRequest(listen, "GET", `/v1/boards/${encodeURIComponent(slug)}/dispatch-idle`);
    if ("content" in result) {
      return result;
    }
    if (result.status < 200 || result.status >= 300) {
      return deps.contentOf(deps.errorContent(result.body, `Apply failed: ${String(result.status)}`));
    }
    return deps.contentOf(idleLines(result.body));
  }));
}
function graphTool(deps) {
  return deps.tool("kanban_create_graph", "Create a linked card graph in one call. Decide whether each node needs a separate worktree and pass worktree: true on that node when it does.", {
    type: "object",
    properties: {
      nodes: { type: "array" },
      idempotencyKey: { type: "string" }
    },
    required: ["nodes"]
  }, async (args, sessionId) => {
    if (!Array.isArray(args.nodes) || args.nodes.length === 0) {
      return deps.contentOf("Graph nodes are required");
    }
    const key = trimmedKey(args);
    if (key === "invalid") {
      return deps.contentOf("Invalid apply wire");
    }
    const nodes = [];
    for (const raw of args.nodes) {
      const node = readGraphNode(raw);
      if (node === "invalid") {
        return deps.contentOf("Invalid apply wire");
      }
      nodes.push(node);
    }
    if (sessionId === undefined) {
      return deps.contentOf(CALLER_SESSION_REQUIRED);
    }
    return deps.withService(async (listen) => {
      const result = await deps.serviceRequest(listen, "POST", "/v1/apply", {
        boardSlug: args.boardSlug.trim(),
        ...sessionId === undefined ? {} : { callerSessionId: sessionId },
        command: {
          type: "createCardGraph",
          input: {
            nodes,
            ...key === undefined ? {} : { idempotencyKey: key }
          }
        }
      });
      if ("content" in result) {
        return result;
      }
      if (result.status < 200 || result.status >= 300) {
        return deps.contentOf(deps.errorContent(result.body, `Apply failed: ${String(result.status)}`));
      }
      return deps.contentOf(graphLines(result.body));
    });
  }, (args) => ({
    kind: "graph",
    nodes: Array.isArray(args.nodes) ? args.nodes.flatMap((raw) => {
      if (raw === null || typeof raw !== "object") {
        return [];
      }
      const record = raw;
      if (typeof record.tempId !== "string") {
        return [];
      }
      const parentTempIds = Array.isArray(record.parentTempIds) ? record.parentTempIds.filter((id) => typeof id === "string") : [];
      return [{ tempId: record.tempId, parentTempIds }];
    }) : []
  }));
}
function editTool(deps) {
  return deps.tool("kanban_edit", "Edit a card title, description, priority, or project.", {
    type: "object",
    properties: {
      cardId: { type: "string" },
      title: { type: "string" },
      description: { type: "string" },
      priority: { type: "number" },
      assigneeProjectId: { type: "string" }
    },
    required: ["cardId"]
  }, async (args, sessionId) => {
    const cardId = typeof args.cardId === "string" ? args.cardId : "";
    if (cardId.trim() === "") {
      return deps.contentOf("Invalid apply wire");
    }
    const hasTitle = "title" in args;
    const hasDescription = "description" in args;
    const hasPriority = "priority" in args;
    const hasProject = "assigneeProjectId" in args;
    if (!hasTitle && !hasDescription && !hasPriority && !hasProject) {
      return deps.contentOf("Edit field is required");
    }
    if (hasTitle && typeof args.title !== "string") {
      return deps.contentOf("Invalid apply wire");
    }
    if (hasDescription && args.description !== null && typeof args.description !== "string") {
      return deps.contentOf("Invalid apply wire");
    }
    if (hasPriority && args.priority !== null && typeof args.priority !== "number" && typeof args.priority !== "string") {
      return deps.contentOf("Invalid apply wire");
    }
    if (hasProject && args.assigneeProjectId !== null && typeof args.assigneeProjectId !== "string") {
      return deps.contentOf("Invalid apply wire");
    }
    return deps.withService((listen) => deps.apply(listen, "editCardFields", {
      id: cardId,
      ...hasTitle ? { title: args.title } : {},
      ...hasDescription ? { description: args.description } : {},
      ...hasPriority ? { priority: args.priority } : {},
      ...hasProject ? { assigneeProjectId: args.assigneeProjectId } : {}
    }, args.boardSlug, sessionId));
  }, (args) => ({ kind: "own", cardId: typeof args.cardId === "string" ? args.cardId : "" }));
}
function linkTool(deps, id, command) {
  return deps.tool(id, id === "kanban_link" ? "Link an existing card to a parent." : "Unlink an existing card from a parent.", {
    type: "object",
    properties: {
      childId: { type: "string" },
      parentId: { type: "string" }
    },
    required: ["childId", "parentId"]
  }, async (args, sessionId) => {
    const childId = typeof args.childId === "string" ? args.childId.trim() : "";
    const parentId = typeof args.parentId === "string" ? args.parentId.trim() : "";
    if (childId === "" || parentId === "") {
      return deps.contentOf("Invalid apply wire");
    }
    return deps.withService((listen) => deps.apply(listen, command, { childId, parentId }, args.boardSlug, sessionId));
  }, (args) => ({
    kind: "link",
    parentId: typeof args.parentId === "string" ? args.parentId : ""
  }));
}
function intakeTools(deps) {
  return {
    ...listTool(deps),
    ...projectsTool(deps),
    ...diagnosticsTool(deps),
    ...graphTool(deps),
    ...editTool(deps),
    ...linkTool(deps, "kanban_link", "linkCardParent"),
    ...linkTool(deps, "kanban_unlink", "unlinkCardParent")
  };
}

// src/plugin/index.ts
var EXTENSION_ID = "kanban-flow";
var LISTEN_FILE = "listen.json";
var COLUMN_IDS = [
  "triage",
  "todo",
  "ready",
  "running",
  "blocked",
  "review",
  "done",
  "archived"
];
var BLOCK_TYPES = ["needs_input", "dependency", "capability"];
var REJECT_REVIEW_COLUMNS = ["triage", "todo", "ready"];
function isBlockType(value) {
  return typeof value === "string" && BLOCK_TYPES.includes(value);
}
function isColumnId(value) {
  return typeof value === "string" && COLUMN_IDS.includes(value);
}
function isRejectReviewColumn(value) {
  return typeof value === "string" && REJECT_REVIEW_COLUMNS.includes(value);
}
function isPlainObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function contentOf(message) {
  return { content: message };
}
function openchamberDataRoot() {
  const override = process.env.OPENCHAMBER_DATA_DIR;
  if (override !== undefined && override.trim() !== "") {
    return override.trim();
  }
  return join(homedir(), ".config", "openchamber");
}
function hostGuestDataDir() {
  return join(openchamberDataRoot(), "guest-data", EXTENSION_ID);
}
async function resolveServiceDataDir() {
  const fromEnv = process.env.OPENCHAMBER_SERVICE_DATA_DIR;
  if (fromEnv !== undefined && fromEnv.trim() !== "") {
    return fromEnv.trim();
  }
  const fallback = hostGuestDataDir();
  try {
    await access(join(fallback, LISTEN_FILE));
    return fallback;
  } catch {
    return contentOf(`Kanban service listen.json not found at ${join(fallback, LISTEN_FILE)}. Open the Kanban Flow board once so OpenChamber starts the service.`);
  }
}
async function readListen() {
  const dataDir = await resolveServiceDataDir();
  if (typeof dataDir !== "string") {
    return dataDir;
  }
  try {
    const raw = JSON.parse(await readFile(join(dataDir, LISTEN_FILE), "utf8"));
    if (typeof raw !== "object" || raw === null || typeof raw.port !== "number" || typeof raw.token !== "string" || raw.token.trim() === "") {
      return contentOf("Invalid listen.json");
    }
    return { port: raw.port, token: raw.token };
  } catch (reason) {
    return contentOf(reason instanceof Error ? reason.message : "Failed to read listen.json");
  }
}
async function serviceRequest(listen, method, path, body) {
  try {
    const response = await fetch(`http://127.0.0.1:${String(listen.port)}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${listen.token}`,
        ...body === undefined ? {} : { "content-type": "application/json" }
      },
      ...body === undefined ? {} : { body: JSON.stringify(body) }
    });
    let payload;
    try {
      payload = await response.json();
    } catch {
      payload = undefined;
    }
    return { status: response.status, body: payload };
  } catch (reason) {
    return contentOf(reason instanceof Error ? reason.message : "Service unreachable");
  }
}
function errorContent(payload, fallback) {
  if (typeof payload === "object" && payload !== null && "error" in payload && typeof payload.error === "string") {
    return payload.error;
  }
  return fallback;
}
function showContent(payload) {
  if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
    return JSON.stringify(payload);
  }
  const card = payload;
  const comments = Array.isArray(card.comments) ? card.comments : [];
  const parents = Array.isArray(card.parents) ? card.parents : [];
  const children = Array.isArray(card.children) ? card.children : [];
  const runAttempts = Array.isArray(card.runAttempts) ? card.runAttempts : [];
  const lines = [
    `Title: ${String(card.title ?? "")}`,
    ...typeof card.description === "string" && card.description !== "" ? [`Description: ${card.description}`] : [],
    `Status: ${String(card.status ?? "")}`,
    ...isPlainObject(card.resourceWait) && typeof card.resourceWait.resource === "string" && typeof card.resourceWait.ownerCardId === "string" ? [
      `Waiting for resource ${card.resourceWait.resource} held by ${card.resourceWait.ownerCardId}`
    ] : [],
    ...typeof card.priority === "number" ? [`Priority: ${BigInt(card.priority).toString()}`] : [],
    ...typeof card.assigneeProjectId === "string" ? [`Project: ${card.assigneeProjectId}`] : [],
    ...comments.length > 0 ? [
      "Comments:",
      ...comments.map((comment) => {
        const value = comment;
        return `- ${String(value.author ?? "")}: ${String(value.text ?? "")}`;
      })
    ] : [],
    ...parents.length > 0 ? [
      "Parents:",
      ...parents.map((parent) => {
        const value = parent;
        const lastRun = isPlainObject(value.lastCompletedRun) ? value.lastCompletedRun : null;
        return [
          `- ${String(value.id ?? "")}: ${String(value.title ?? "")} (${String(value.columnId ?? "")})`,
          ...value.completionSummary === undefined ? [] : [`  Completion summary: ${String(value.completionSummary)}`],
          ...typeof value.workReport === "string" ? [`  Work report: ${value.workReport}`] : [],
          ...lastRun === null ? [] : [
            ...typeof lastRun.summary === "string" ? [`  Last completed summary: ${lastRun.summary}`] : [],
            ...lastRun.handoff !== undefined ? [`  Last completed handoff: ${JSON.stringify(lastRun.handoff, null, 2)}`] : []
          ]
        ].join(`
`);
      })
    ] : [],
    ...children.length > 0 ? [
      "Children:",
      ...children.map((child) => {
        const value = child;
        return `"${String(value.title ?? "")}" (${String(value.id ?? "")}) [${String(value.columnId ?? "")}]`;
      })
    ] : [],
    ...typeof card.workReport === "string" ? [`Work report: ${card.workReport}`] : [],
    ...typeof card.completionSummary === "string" ? [`Completion summary: ${card.completionSummary}`] : [],
    ...typeof card.reviewSummary === "string" ? [`Review summary: ${card.reviewSummary}`] : [],
    ...typeof card.blockType === "string" ? [`Block type: ${card.blockType}`] : [],
    ...typeof card.blockReason === "string" ? [`Block reason: ${card.blockReason}`] : [],
    ...typeof card.blockOccurrenceId === "string" ? [`Block occurrence: ${card.blockOccurrenceId}`] : [],
    ...typeof card.triageClaimId === "string" ? [`Triage claim: ${card.triageClaimId}`] : [],
    ...Array.isArray(card.parentIds) ? [`Parent ids: ${card.parentIds.map((id) => String(id)).join(", ")}`] : [],
    ...typeof card.blockRetryCount === "number" ? [`Block retry count: ${String(card.blockRetryCount)}`] : [],
    ...card.blockedFromReview === true ? ["Blocked from review: true"] : [],
    ...Array.isArray(card.triageDecomposedChildIds) && card.triageDecomposedChildIds.length > 0 ? [`Triage decomposed children: ${card.triageDecomposedChildIds.join(", ")}`] : [],
    ...typeof card.scheduledAtIso === "string" ? [`Scheduled at: ${card.scheduledAtIso}`] : [],
    ...typeof card.dispatchFailureCount === "number" ? [`Dispatch failures: ${String(card.dispatchFailureCount)}`] : [],
    ...typeof card.tenant === "string" ? [`Tenant: ${card.tenant}`] : [],
    ...card.worktreeRequested === true ? ["Worktree requested: true"] : [],
    ...typeof card.worktreeDirectory === "string" ? [`Worktree directory: ${card.worktreeDirectory}`] : [],
    ...Array.isArray(card.skills) && card.skills.every((name) => typeof name === "string") ? [`Skills: ${card.skills.join(", ")}`] : [],
    ...typeof card.model === "string" ? [`Model: ${card.model}`] : [],
    ...typeof card.modelProvider === "string" ? [`Model provider: ${card.modelProvider}`] : [],
    ...card.goal === true ? ["Goal: true"] : [],
    ...typeof card.goalMoveLimit === "number" ? [`Goal move limit: ${String(card.goalMoveLimit)}`] : [],
    ...typeof card.goalJudgeStatus === "string" ? [`Goal judge status: ${card.goalJudgeStatus}`] : [],
    ...typeof card.prCompletionContract === "string" ? [`PR completion contract: ${card.prCompletionContract}`] : [],
    ...typeof card.prBoundUrl === "string" ? [`PR bound URL: ${card.prBoundUrl}`] : [],
    ...runAttempts.length > 0 ? [
      "Run attempts:",
      ...runAttempts.map((attempt, index) => {
        const value = attempt;
        const parts = [`${String(index + 1)}.`];
        if (typeof value.outcome === "string") {
          parts.push(`outcome=${value.outcome}`);
        }
        if (typeof value.startedAtIso === "string") {
          parts.push(`started=${value.startedAtIso}`);
        }
        if (typeof value.endedAtIso === "string") {
          parts.push(`ended=${value.endedAtIso}`);
        }
        if (typeof value.summary === "string") {
          parts.push(`summary=${value.summary}`);
        }
        if (value.handoff !== undefined) {
          parts.push(`handoff=${JSON.stringify(value.handoff, null, 2)}`);
        }
        return `- ${parts.join(" ")}`;
      })
    ] : [],
    ...Array.isArray(card.attachments) && card.attachments.length > 0 ? card.attachments.map((item) => {
      const value = item;
      return `Attachment: ${String(value.name ?? "")} | ${String(value.absolutePath ?? "")} | ${String(value.byteLength ?? "")} | ${String(value.id ?? "")}`;
    }) : []
  ];
  return lines.join(`
`);
}
async function withService(run) {
  const listen = await readListen();
  if ("content" in listen) {
    return listen;
  }
  return run(listen);
}
function writeFromCommand(type, input) {
  if (type === "unblockCard") {
    return { kind: "unblock" };
  }
  if (type === "resolveBlockedCard") {
    return { kind: "resolve" };
  }
  if (type === "moveCard") {
    return { kind: "move", cardId: typeof input.id === "string" ? input.id : "" };
  }
  if (type === "blockCard") {
    return { kind: "block", cardId: typeof input.id === "string" ? input.id : "" };
  }
  if (type === "specifyTriageCard" || type === "decomposeTriageCard") {
    return { kind: "triage", cardId: typeof input.cardId === "string" ? input.cardId : "" };
  }
  if (type === "addAgentComment" || type === "addComment" || type === "completeCard" || type === "requestReview" || type === "heartbeatCard" || type === "editCardFields") {
    return { kind: "own", cardId: typeof input.id === "string" ? input.id : "" };
  }
  if (type === "createCard") {
    const parentIds = Array.isArray(input.parentIds) ? input.parentIds.filter((id) => typeof id === "string") : [];
    return { kind: "create", parentIds };
  }
  if (type === "createCardGraph" && Array.isArray(input.nodes)) {
    return { kind: "graph", nodes: [] };
  }
  if (type === "linkCardParent" || type === "unlinkCardParent") {
    return {
      kind: "link",
      parentId: typeof input.parentId === "string" ? input.parentId : ""
    };
  }
  return { kind: "other" };
}
async function apply(listen, type, input, boardSlug, callerSessionId) {
  const gate = await openWrite(listen, callerSessionId === undefined ? undefined : { sessionID: callerSessionId }, boardSlug, writeFromCommand(type, input));
  if ("content" in gate) {
    return gate;
  }
  const result = await serviceRequest(listen, "POST", "/v1/apply", {
    boardSlug,
    ...callerSessionId === undefined ? {} : { callerSessionId },
    command: { type, input }
  });
  if ("content" in result) {
    return result;
  }
  if (result.status < 200 || result.status >= 300) {
    return contentOf(errorContent(result.body, `Apply failed: ${String(result.status)}`));
  }
  if (typeof result.body === "object" && result.body !== null && "notice" in result.body && typeof result.body.notice === "string") {
    return contentOf(result.body.notice);
  }
  return contentOf(compactApplyContent(type, input, result.body));
}
function repairInputOf(args, cardId, title, description, children) {
  const claimId = typeof args.claimId === "string" ? args.claimId.trim() : "";
  const operationId = typeof args.operationId === "string" ? args.operationId.trim() : "";
  const evidence = typeof args.evidence === "string" ? args.evidence.trim() : "";
  if (claimId === "") {
    return "Triage claim is required";
  }
  if (operationId === "") {
    return "Repair operation is required";
  }
  if (evidence === "") {
    return "Repair evidence is required";
  }
  if (!Array.isArray(args.observed)) {
    return "Repair observation is required";
  }
  return {
    cardId,
    kind: "repair",
    claimId,
    operationId,
    finalize: args.finalize === true,
    ...title.trim() === "" ? {} : { title },
    ...description === "" && title.trim() === "" ? {} : { description },
    evidence,
    observed: args.observed,
    remove: Array.isArray(args.remove) ? args.remove : [],
    add: Array.isArray(args.add) ? args.add : [],
    children,
    childLinks: Array.isArray(args.childLinks) ? args.childLinks : []
  };
}
function compactApplyContent(type, input, body) {
  if (!isPlainObject(body)) {
    return JSON.stringify(body);
  }
  const cardId = typeof input.id === "string" ? input.id : typeof input.cardId === "string" ? input.cardId : typeof body.cardId === "string" ? body.cardId : undefined;
  const tasks = isPlainObject(body.board) && Array.isArray(body.board.tasks) ? body.board.tasks : [];
  const createdValues = isPlainObject(body.receipt) && isPlainObject(body.receipt.createdIds) ? Object.values(body.receipt.createdIds).filter((id) => typeof id === "string") : [];
  const affectedIds = new Set([
    ...cardId === undefined ? [] : [cardId],
    ...typeof body.cardId === "string" ? [body.cardId] : [],
    ...createdValues
  ]);
  const affected = tasks.flatMap((task) => {
    if (!isPlainObject(task) || typeof task.id !== "string") {
      return [];
    }
    if (affectedIds.size > 0 && !affectedIds.has(task.id)) {
      return [];
    }
    return [
      {
        id: task.id,
        ...typeof task.columnId === "string" ? { columnId: task.columnId } : {}
      }
    ];
  });
  const receipt = isPlainObject(body.receipt) ? body.receipt : undefined;
  const createdIds = receipt !== undefined && isPlainObject(receipt.createdIds) ? receipt.createdIds : undefined;
  return JSON.stringify({
    outcome: "ok",
    command: type,
    ...cardId === undefined ? {} : { cardId },
    ...typeof body.cardId === "string" ? { createdId: body.cardId } : {},
    affected,
    ...createdIds === undefined ? {} : { createdIds },
    ...receipt === undefined ? {} : { receipt }
  });
}
function callerFromContext(context) {
  const raw = context?.sessionID ?? context?.sessionId;
  return typeof raw === "string" && raw.trim() !== "" ? raw.trim() : undefined;
}
async function openWrite(listen, context, boardSlug, write) {
  const sessionId = callerFromContext(context);
  if (sessionId === undefined) {
    return contentOf(CALLER_SESSION_REQUIRED);
  }
  const result = await serviceRequest(listen, "GET", `/v1/session-role?sessionId=${encodeURIComponent(sessionId)}`);
  if ("content" in result) {
    return result;
  }
  if (result.status < 200 || result.status >= 300 || !isPlainObject(result.body)) {
    return contentOf(errorContent(result.body, `Apply failed: ${String(result.status)}`));
  }
  const body = result.body;
  const kind = body.kind;
  if (kind !== "orchestrator" && kind !== "worker" && kind !== "triage" && kind !== "ambiguous") {
    return contentOf("Invalid apply wire");
  }
  const role = kind === "worker" && typeof body.boardSlug === "string" && typeof body.cardId === "string" ? { kind: "worker", boardSlug: body.boardSlug, cardId: body.cardId } : kind === "triage" && typeof body.boardSlug === "string" && typeof body.cardId === "string" ? { kind: "triage", boardSlug: body.boardSlug, cardId: body.cardId } : kind === "worker" || kind === "triage" || kind === "ambiguous" ? { kind: "ambiguous" } : { kind: "orchestrator" };
  const refusal = refusalForRole(role, boardSlug, write);
  if (refusal !== undefined) {
    return contentOf(refusal);
  }
  return { sessionId };
}
function tool(id, description, inputSchema, execute, writeOf) {
  const withBoard = {
    ...inputSchema,
    properties: {
      ...isPlainObject(inputSchema.properties) ? inputSchema.properties : {},
      boardSlug: { type: "string" }
    },
    required: [...Array.isArray(inputSchema.required) ? inputSchema.required : [], "boardSlug"]
  };
  return {
    [id]: {
      description,
      input: withBoard,
      async execute(args, context) {
        if (typeof args.boardSlug !== "string" || args.boardSlug.trim() === "") {
          return contentOf("boardSlug is required");
        }
        const record = args ?? {};
        const sessionId = writeOf === undefined ? undefined : callerFromContext(context);
        return execute(record, sessionId);
      }
    }
  };
}
function buildToolDefinitions() {
  return {
    ...intakeTools({
      apply,
      serviceRequest,
      withService,
      contentOf,
      errorContent,
      tool
    }),
    ...tool("kanban_create", "Create a kanban card. Decide whether it needs a separate worktree and pass worktree: true when it does.", {
      type: "object",
      properties: {
        title: { type: "string" },
        columnId: { type: "string" },
        idempotencyKey: { type: "string" },
        tenant: { type: "string" },
        parentIds: { type: "array", items: { type: "string" } },
        skills: { type: "array", items: { type: "string" } },
        model: { type: "string" },
        modelProvider: { type: "string" },
        goal: { type: "boolean" },
        goalMoveLimit: { type: "number" },
        description: { type: "string" },
        priority: { type: "number" },
        assigneeProjectId: { type: "string" },
        worktree: { type: "boolean" }
      },
      required: ["title", "columnId"]
    }, async (args, sessionId) => {
      const title = typeof args.title === "string" ? args.title : "";
      const columnId = args.columnId;
      if (title.trim() === "") {
        return contentOf("Card title is required");
      }
      if (!isColumnId(columnId)) {
        return contentOf(`Unknown column: ${String(columnId)}`);
      }
      if ("idempotencyKey" in args && args.idempotencyKey !== null) {
        if (typeof args.idempotencyKey !== "string") {
          return contentOf("Invalid apply wire");
        }
      }
      if ("tenant" in args && args.tenant !== null && typeof args.tenant !== "string") {
        return contentOf("Invalid apply wire");
      }
      if ("parentIds" in args && args.parentIds !== undefined && !Array.isArray(args.parentIds)) {
        return contentOf("Invalid apply wire");
      }
      if ("skills" in args && args.skills !== null && args.skills !== undefined && !Array.isArray(args.skills)) {
        return contentOf("Invalid apply wire");
      }
      if ("model" in args && args.model !== null && typeof args.model !== "string") {
        return contentOf("Invalid apply wire");
      }
      if ("modelProvider" in args && args.modelProvider !== null && typeof args.modelProvider !== "string") {
        return contentOf("Invalid apply wire");
      }
      if ("goal" in args && args.goal !== null && typeof args.goal !== "boolean") {
        return contentOf("Invalid apply wire");
      }
      if ("goalMoveLimit" in args && args.goalMoveLimit !== null && typeof args.goalMoveLimit !== "number") {
        return contentOf("Invalid apply wire");
      }
      if ("description" in args && typeof args.description !== "string") {
        return contentOf("Invalid apply wire");
      }
      if ("priority" in args && args.priority !== null && typeof args.priority !== "number" && typeof args.priority !== "string") {
        return contentOf("Invalid apply wire");
      }
      if ("assigneeProjectId" in args && typeof args.assigneeProjectId !== "string") {
        return contentOf("Invalid apply wire");
      }
      if ("worktree" in args && args.worktree !== true) {
        return contentOf("Worktree request must be true");
      }
      const trimmedKey = typeof args.idempotencyKey === "string" && args.idempotencyKey.trim() !== "" ? args.idempotencyKey.trim() : undefined;
      return withService((listen) => apply(listen, "createCard", {
        title,
        columnId,
        ...trimmedKey === undefined ? {} : { idempotencyKey: trimmedKey },
        ..."tenant" in args ? { tenant: args.tenant } : {},
        ...Array.isArray(args.parentIds) ? { parentIds: args.parentIds } : {},
        ..."skills" in args ? { skills: args.skills } : {},
        ..."model" in args ? { model: args.model } : {},
        ..."modelProvider" in args ? { modelProvider: args.modelProvider } : {},
        ..."goal" in args ? { goal: args.goal } : {},
        ..."goalMoveLimit" in args ? { goalMoveLimit: args.goalMoveLimit } : {},
        ..."description" in args ? { description: args.description } : {},
        ..."priority" in args ? { priority: args.priority } : {},
        ..."assigneeProjectId" in args ? { assigneeProjectId: args.assigneeProjectId } : {},
        ...args.worktree === true ? { worktree: true } : {},
        agentPlacement: true
      }, args.boardSlug, sessionId));
    }, (args) => ({
      kind: "create",
      parentIds: Array.isArray(args.parentIds) ? args.parentIds.filter((id) => typeof id === "string") : []
    })),
    ...tool("kanban_show", "Show a kanban card", {
      type: "object",
      properties: { cardId: { type: "string" } },
      required: ["cardId"]
    }, async (args) => {
      const cardId = typeof args.cardId === "string" ? args.cardId : "";
      return withService(async (listen) => {
        const result = await serviceRequest(listen, "GET", `/v1/cards/${encodeURIComponent(cardId)}?boardSlug=${encodeURIComponent(args.boardSlug)}`);
        if ("content" in result) {
          return result;
        }
        if (result.status < 200 || result.status >= 300) {
          return contentOf(errorContent(result.body, `Card not found: ${cardId}`));
        }
        return contentOf(showContent(result.body));
      });
    }),
    ...tool("kanban_comment", "Add an agent comment", {
      type: "object",
      properties: {
        cardId: { type: "string" },
        author: { type: "string" },
        text: { type: "string" }
      },
      required: ["cardId", "author", "text"]
    }, async (args, sessionId) => {
      const author = typeof args.author === "string" ? args.author : "";
      const text = typeof args.text === "string" ? args.text : "";
      const cardId = typeof args.cardId === "string" ? args.cardId : "";
      if (author.trim() === "") {
        return contentOf("Comment author is required");
      }
      if (text.trim() === "") {
        return contentOf("Comment text is required");
      }
      return withService((listen) => apply(listen, "addAgentComment", { id: cardId, author, text }, args.boardSlug, sessionId));
    }, (args) => ({
      kind: "own",
      cardId: typeof args.cardId === "string" ? args.cardId : ""
    })),
    ...tool("kanban_move", "Move a kanban card", {
      type: "object",
      properties: {
        cardId: { type: "string" },
        columnId: { type: "string" }
      },
      required: ["cardId", "columnId"]
    }, async (args, sessionId) => {
      const cardId = typeof args.cardId === "string" ? args.cardId : "";
      const columnId = args.columnId;
      if (columnId === "done") {
        return withService(async (listen) => {
          const shown = await serviceRequest(listen, "GET", `/v1/cards/${encodeURIComponent(cardId)}?boardSlug=${encodeURIComponent(args.boardSlug)}`);
          if ("content" in shown) {
            return shown;
          }
          if (shown.status >= 200 && shown.status < 300 && isPlainObject(shown.body) && shown.body.status === "review") {
            return contentOf("Use kanban_approve_review to approve a card in review");
          }
          if (shown.status >= 200 && shown.status < 300 && isPlainObject(shown.body) && shown.body.goal === true && shown.body.goalJudgeStatus !== "match") {
            return contentOf("Goal judge match required");
          }
          return contentOf("Use kanban_complete to move a card to done");
        });
      }
      if (columnId === "review") {
        return withService(async (listen) => {
          const shown = await serviceRequest(listen, "GET", `/v1/cards/${encodeURIComponent(cardId)}?boardSlug=${encodeURIComponent(args.boardSlug)}`);
          if ("content" in shown) {
            return shown;
          }
          if (shown.status >= 200 && shown.status < 300 && isPlainObject(shown.body) && shown.body.goal === true && shown.body.goalJudgeStatus !== "match") {
            return contentOf("Goal judge match required");
          }
          return contentOf("Use kanban_request_review to move a card to review");
        });
      }
      if (columnId === "blocked") {
        return contentOf("Use kanban_block to block a card");
      }
      if (columnId === "archived") {
        return contentOf("Archived moves are not available via this tool");
      }
      if (!isColumnId(columnId)) {
        return contentOf(`Unknown column: ${String(columnId)}`);
      }
      return withService(async (listen) => {
        const shown = await serviceRequest(listen, "GET", `/v1/cards/${encodeURIComponent(cardId)}?boardSlug=${encodeURIComponent(args.boardSlug)}`);
        if ("content" in shown) {
          return shown;
        }
        if (shown.status >= 200 && shown.status < 300) {
          const status = shown.body.status;
          if (status === "review" && isRejectReviewColumn(columnId)) {
            return contentOf("Use kanban_reject_review to send a card in review back");
          }
          if (status === "blocked" && columnId !== "triage") {
            return contentOf("Use kanban_unblock when the card is in Blocked");
          }
        }
        return apply(listen, "moveCard", { id: cardId, columnId }, args.boardSlug, sessionId);
      });
    }, (args) => ({
      kind: "move",
      cardId: typeof args.cardId === "string" ? args.cardId : ""
    })),
    ...tool("kanban_complete", "Use when the work is finished and the card should move to done.", {
      type: "object",
      properties: {
        cardId: { type: "string", description: "Id of the card to complete." },
        summary: {
          type: "string",
          description: "Completion summary of the finished work."
        },
        handoff: {
          type: "object",
          description: "Optional handoff object for the parent card."
        }
      },
      required: ["cardId", "summary"]
    }, async (args, sessionId) => {
      const summary = typeof args.summary === "string" ? args.summary : "";
      const cardId = typeof args.cardId === "string" ? args.cardId : "";
      if (summary.trim() === "") {
        return contentOf("Completion summary is required");
      }
      if ("handoff" in args && args.handoff !== undefined && !isPlainObject(args.handoff)) {
        return contentOf("Completion handoff must be an object");
      }
      const input = { id: cardId, summary };
      if ("handoff" in args) {
        input.handoff = args.handoff;
      }
      return withService((listen) => apply(listen, "completeCard", input, args.boardSlug, sessionId));
    }, (args) => ({ kind: "own", cardId: typeof args.cardId === "string" ? args.cardId : "" })),
    ...tool("kanban_request_review", "Use when the work is ready for review.", {
      type: "object",
      properties: {
        cardId: { type: "string", description: "Id of the card to send to review." },
        summary: {
          type: "string",
          description: "Review summary of the work to inspect."
        }
      },
      required: ["cardId", "summary"]
    }, async (args, sessionId) => {
      const cardId = typeof args.cardId === "string" ? args.cardId : "";
      const summary = typeof args.summary === "string" ? args.summary : "";
      if (summary.trim() === "") {
        return contentOf("Review summary is required");
      }
      return withService((listen) => apply(listen, "requestReview", { id: cardId, summary }, args.boardSlug, sessionId));
    }, (args) => ({ kind: "own", cardId: typeof args.cardId === "string" ? args.cardId : "" })),
    ...tool("kanban_approve_review", "Approve a kanban card in review", {
      type: "object",
      properties: {
        cardId: { type: "string" },
        summary: { type: "string" }
      },
      required: ["cardId", "summary"]
    }, async (args, sessionId) => {
      const cardId = typeof args.cardId === "string" ? args.cardId : "";
      const summary = typeof args.summary === "string" ? args.summary : "";
      if (summary.trim() === "") {
        return contentOf("Review summary is required");
      }
      return withService((listen) => apply(listen, "approveReview", { id: cardId, summary }, args.boardSlug, sessionId));
    }, () => ({ kind: "other" })),
    ...tool("kanban_reject_review", "Send a review card back with remarks", {
      type: "object",
      properties: {
        cardId: { type: "string" },
        columnId: { type: "string", enum: [...REJECT_REVIEW_COLUMNS] },
        reason: { type: "string" }
      },
      required: ["cardId", "columnId", "reason"]
    }, async (args, sessionId) => {
      const cardId = typeof args.cardId === "string" ? args.cardId : "";
      const reason = typeof args.reason === "string" ? args.reason : "";
      if (reason.trim() === "") {
        return contentOf("Review remarks are required");
      }
      return withService((listen) => apply(listen, "rejectReview", { id: cardId, columnId: args.columnId, reason }, args.boardSlug, sessionId));
    }, () => ({ kind: "other" })),
    ...tool("kanban_goal_verdict", "Record a goal judge verdict for the card you are judging.", {
      type: "object",
      properties: {
        cardId: { type: "string" },
        verdict: { type: "string", enum: ["match", "continue", "unreachable"] },
        reason: { type: "string" }
      },
      required: ["cardId", "verdict", "reason"]
    }, async (args, sessionId) => {
      const cardId = typeof args.cardId === "string" ? args.cardId : "";
      const reason = typeof args.reason === "string" ? args.reason : "";
      const verdict = args.verdict;
      if (reason.trim() === "") {
        return contentOf("Goal judge reason is required");
      }
      if (verdict !== "match" && verdict !== "continue" && verdict !== "unreachable") {
        return contentOf("Invalid goal judge JSON");
      }
      return withService((listen) => apply(listen, "judgeGoalVerdict", { cardId, verdict, reason }, args.boardSlug, sessionId));
    }, () => ({ kind: "other" })),
    ...tool("kanban_block", "Use when the card cannot continue and must be blocked.", {
      type: "object",
      properties: {
        cardId: { type: "string", description: "Id of the card to block." },
        reason: {
          type: "string",
          description: "Block reason explaining why the card cannot continue."
        },
        blockType: {
          type: "string",
          enum: [...BLOCK_TYPES],
          description: "Optional block type. Omit to use the service default."
        }
      },
      required: ["cardId", "reason"]
    }, async (args, sessionId) => {
      const cardId = typeof args.cardId === "string" ? args.cardId : "";
      const reason = typeof args.reason === "string" ? args.reason : "";
      if (reason.trim() === "") {
        return contentOf("Block reason is required");
      }
      if ("blockType" in args && args.blockType !== undefined && !isBlockType(args.blockType)) {
        return contentOf("Invalid block type");
      }
      const input = { id: cardId, reason };
      if ("blockType" in args && args.blockType !== undefined) {
        input.blockType = args.blockType;
      }
      return withService((listen) => apply(listen, "blockCard", input, args.boardSlug, sessionId));
    }, (args) => ({ kind: "own", cardId: typeof args.cardId === "string" ? args.cardId : "" })),
    ...tool("kanban_request_triage", "Send a kanban card to triage with a reason", {
      type: "object",
      properties: {
        cardId: { type: "string" },
        reason: { type: "string" }
      },
      required: ["cardId", "reason"]
    }, async (args, sessionId) => {
      const cardId = typeof args.cardId === "string" ? args.cardId : "";
      const reason = typeof args.reason === "string" ? args.reason : "";
      if (cardId.trim() === "") {
        return contentOf("cardId is required");
      }
      if (reason.trim() === "") {
        return contentOf("Block reason is required");
      }
      return withService((listen) => apply(listen, "requestTriage", { id: cardId, reason }, args.boardSlug, sessionId));
    }, () => ({ kind: "other" })),
    ...tool("kanban_unblock", "Unblock a kanban card", {
      type: "object",
      properties: { cardId: { type: "string" } },
      required: ["cardId"]
    }, async (args, sessionId) => {
      const cardId = typeof args.cardId === "string" ? args.cardId : "";
      return withService((listen) => apply(listen, "unblockCard", { id: cardId }, args.boardSlug, sessionId));
    }, () => ({ kind: "unblock" })),
    ...tool("kanban_resolve_blocked", "Resolve a blocked needs_input or dependency card with a decision and an optional project.", {
      type: "object",
      properties: {
        cardId: { type: "string" },
        decision: { type: "string" },
        assigneeProjectId: { type: "string" }
      },
      required: ["cardId", "decision"]
    }, async (args, sessionId) => {
      const cardId = typeof args.cardId === "string" ? args.cardId : "";
      const decision = typeof args.decision === "string" ? args.decision : "";
      if (cardId.trim() === "" || decision.trim() === "") {
        return contentOf("Decision is required");
      }
      return withService((listen) => apply(listen, "resolveBlockedCard", {
        id: cardId,
        decision,
        ..."assigneeProjectId" in args ? { assigneeProjectId: args.assigneeProjectId } : {}
      }, args.boardSlug, sessionId));
    }, () => ({ kind: "resolve" })),
    ...tool("kanban_clarify", "Clarify a triage card. Without finalize the card stays in triage. finalize true submits a terminal repair.", {
      type: "object",
      properties: {
        cardId: { type: "string" },
        title: { type: "string" },
        description: { type: "string" },
        finalize: { type: "boolean" },
        claimId: { type: "string" },
        operationId: { type: "string" },
        evidence: { type: "string" },
        observed: { type: "array" },
        remove: { type: "array" },
        add: { type: "array" }
      },
      required: ["cardId", "title", "description"]
    }, async (args, sessionId) => {
      const cardId = typeof args.cardId === "string" ? args.cardId : "";
      const title = typeof args.title === "string" ? args.title : "";
      const description = typeof args.description === "string" ? args.description : "";
      if (title.trim() === "") {
        return contentOf("Card title is required");
      }
      if (args.finalize === true) {
        const repair = repairInputOf(args, cardId, title, description, []);
        if (typeof repair === "string") {
          return contentOf(repair);
        }
        return withService((listen) => apply(listen, "decomposeTriageCard", repair, args.boardSlug, sessionId));
      }
      return withService((listen) => apply(listen, "specifyTriageCard", { cardId, title, description }, args.boardSlug, sessionId));
    }, (args) => ({
      kind: "triage",
      cardId: typeof args.cardId === "string" ? args.cardId : ""
    })),
    ...tool("kanban_decompose", "Decompose a triage card into child cards (children array), or specify title+description only. Links are optional: when omitted, each child is linked to this card.", {
      type: "object",
      properties: {
        cardId: { type: "string" },
        title: { type: "string" },
        description: { type: "string" },
        children: {
          type: "array",
          description: "Child cards: { title, description?, assigneeProjectId? }. Prefer this for decompose."
        },
        links: {
          type: "array",
          description: "Optional. { childIndex, parentCardId? } or { childIndex, parentChildIndex? }. Parent waits for all direct children to be Done before entering Ready (producer = childIndex, consumer/assembler = parentChildIndex; never make a producer the parent of its consumer). When omitted, every child links to cardId."
        },
        parent: {
          type: "object",
          description: "Optional parent title/description rewrite applied with the decompose."
        },
        kind: { type: "string" },
        claimId: { type: "string" },
        operationId: { type: "string" },
        evidence: { type: "string" },
        observed: { type: "array" },
        remove: { type: "array" },
        add: { type: "array" },
        childLinks: { type: "array" }
      },
      required: ["cardId"]
    }, async (args, sessionId) => {
      const cardId = typeof args.cardId === "string" ? args.cardId : "";
      const title = typeof args.title === "string" ? args.title : "";
      const description = typeof args.description === "string" ? args.description : "";
      const children = args.children;
      const hasChildren = Array.isArray(children) && children.length > 0;
      const hasSpecify = title.trim() !== "";
      if (args.kind === "repair") {
        const repair = repairInputOf(args, cardId, title, description, Array.isArray(children) ? children : []);
        if (typeof repair === "string") {
          return contentOf(repair);
        }
        return withService((listen) => apply(listen, "decomposeTriageCard", repair, args.boardSlug, sessionId));
      }
      if (hasChildren && hasSpecify) {
        return contentOf("Provide either title+description or children, not both");
      }
      if (hasChildren) {
        const childList = children;
        const rawLinks = args.links;
        const links = Array.isArray(rawLinks) && rawLinks.length > 0 ? rawLinks : childList.map((_, childIndex) => ({
          childIndex,
          parentCardId: cardId
        }));
        const parent = isPlainObject(args.parent) && (typeof args.parent.title === "string" || typeof args.parent.description === "string") ? {
          ...typeof args.parent.title === "string" ? { title: args.parent.title } : {},
          ...typeof args.parent.description === "string" ? { description: args.parent.description } : {}
        } : undefined;
        return withService((listen) => apply(listen, "decomposeTriageCard", {
          cardId,
          kind: "decompose",
          children: childList,
          links,
          ...parent === undefined ? {} : { parent }
        }, args.boardSlug, sessionId));
      }
      if (hasSpecify) {
        return withService((listen) => apply(listen, "decomposeTriageCard", { cardId, kind: "specify", title, description }, args.boardSlug, sessionId));
      }
      return contentOf("Provide either title+description or a non-empty children array");
    }, (args) => ({
      kind: "triage",
      cardId: typeof args.cardId === "string" ? args.cardId : ""
    })),
    ...tool("kanban_heartbeat", "Use for optional progress signaling on a long step, with an optional note. Heartbeat is not required to keep the card.", {
      type: "object",
      properties: {
        cardId: { type: "string", description: "Id of the card to signal progress for." },
        note: {
          type: "string",
          description: "Optional progress note. Omit when there is nothing to record."
        }
      },
      required: ["cardId"]
    }, async (args, sessionId) => {
      const cardId = typeof args.cardId === "string" ? args.cardId : "";
      const note = typeof args.note === "string" ? args.note.trim() : "";
      const input = { id: cardId };
      if (note !== "") {
        input.note = note;
      }
      return withService((listen) => apply(listen, "heartbeatCard", input, args.boardSlug, sessionId));
    }, (args) => ({ kind: "own", cardId: typeof args.cardId === "string" ? args.cardId : "" })),
    ...tool("kanban_attach", "Attach a file to a kanban card", {
      type: "object",
      properties: {
        cardId: { type: "string" },
        name: { type: "string" },
        contentBase64: { type: "string" }
      },
      required: ["cardId", "name", "contentBase64"]
    }, async (args, sessionId) => {
      const cardId = typeof args.cardId === "string" ? args.cardId : "";
      const name = typeof args.name === "string" ? args.name : "";
      const contentBase64 = typeof args.contentBase64 === "string" ? args.contentBase64 : "";
      const boardSlug = args.boardSlug;
      if (sessionId === undefined) {
        return contentOf(CALLER_SESSION_REQUIRED);
      }
      return withService(async (listen) => {
        const gate = await openWrite(listen, { sessionID: sessionId }, boardSlug, {
          kind: "own",
          cardId
        });
        if ("content" in gate) {
          return gate;
        }
        const result = await serviceRequest(listen, "POST", "/v1/attachments", {
          boardSlug,
          cardId,
          name,
          contentBase64,
          ...sessionId === undefined ? {} : { callerSessionId: sessionId }
        });
        if ("content" in result) {
          return result;
        }
        if (result.status >= 400) {
          return contentOf(errorContent(result.body, `HTTP ${String(result.status)}`));
        }
        const attachment = isPlainObject(result.body) ? result.body.attachment : undefined;
        if (!isPlainObject(attachment)) {
          return contentOf("Invalid attachment response");
        }
        return contentOf([
          `id=${String(attachment.id ?? "")}`,
          `name=${String(attachment.name ?? "")}`,
          `absolutePath=${String(attachment.absolutePath ?? "")}`,
          `byteLength=${String(attachment.byteLength ?? "")}`
        ].join(`
`));
      });
    }, (args) => ({ kind: "own", cardId: typeof args.cardId === "string" ? args.cardId : "" })),
    ...tool("kanban_acquire_lock", "Acquire a board-local resource lock for an ancestor card. A wait result ends this attempt.", {
      type: "object",
      properties: {
        resource: { type: "string" },
        parentCardId: { type: "string" }
      },
      required: ["resource", "parentCardId"]
    }, async (args, sessionId) => {
      const resource = typeof args.resource === "string" ? args.resource.trim() : "";
      const parentCardId = typeof args.parentCardId === "string" ? args.parentCardId.trim() : "";
      const boardSlug = typeof args.boardSlug === "string" ? args.boardSlug.trim() : "";
      if (resource === "") {
        return contentOf("Resource key is required");
      }
      if (parentCardId === "") {
        return contentOf("parentCardId is required");
      }
      if (sessionId === undefined) {
        return contentOf(CALLER_SESSION_REQUIRED);
      }
      return withService(async (listen) => {
        const roleResult = await serviceRequest(listen, "GET", `/v1/session-role?sessionId=${encodeURIComponent(sessionId)}`);
        if ("content" in roleResult) {
          return roleResult;
        }
        if (roleResult.status < 200 || roleResult.status >= 300 || !isPlainObject(roleResult.body)) {
          return contentOf(errorContent(roleResult.body, `Apply failed: ${String(roleResult.status)}`));
        }
        if (roleResult.body.kind === "ambiguous") {
          return contentOf("Ambiguous worker session");
        }
        if (roleResult.body.kind !== "worker" || roleResult.body.boardSlug !== boardSlug) {
          return contentOf("Lock acquisition requires an active worker");
        }
        const result = await serviceRequest(listen, "POST", "/v1/locks/acquire", {
          boardSlug,
          callerSessionId: sessionId,
          resource,
          parentCardId
        });
        if ("content" in result) {
          return result;
        }
        if (result.status < 200 || result.status >= 300) {
          return contentOf(errorContent(result.body, `Apply failed: ${String(result.status)}`));
        }
        if (!isPlainObject(result.body) || typeof result.body.status !== "string") {
          return contentOf("Invalid lock response");
        }
        return contentOf(JSON.stringify({
          status: result.body.status,
          ownerCardId: result.body.ownerCardId
        }));
      });
    }, () => ({ kind: "lock" })),
    ...tool("kanban_attachment_read", "Read a file attachment from a kanban card", {
      type: "object",
      properties: {
        cardId: { type: "string" },
        attachmentId: { type: "string" }
      },
      required: ["cardId", "attachmentId"]
    }, async (args) => {
      const cardId = typeof args.cardId === "string" ? args.cardId : "";
      const attachmentId = typeof args.attachmentId === "string" ? args.attachmentId : "";
      const boardSlug = args.boardSlug;
      return withService(async (listen) => {
        const result = await serviceRequest(listen, "GET", `/v1/attachments/${encodeURIComponent(attachmentId)}?boardSlug=${encodeURIComponent(boardSlug)}&cardId=${encodeURIComponent(cardId)}`);
        if ("content" in result) {
          return result;
        }
        if (result.status >= 400) {
          return contentOf(errorContent(result.body, `HTTP ${String(result.status)}`));
        }
        const payload = isPlainObject(result.body) ? result.body : null;
        if (payload === null) {
          return contentOf("Invalid attachment response");
        }
        return contentOf([
          `id=${String(payload.id ?? "")}`,
          `name=${String(payload.name ?? "")}`,
          `absolutePath=${String(payload.absolutePath ?? "")}`,
          `byteLength=${String(payload.byteLength ?? "")}`,
          `contentBase64=${String(payload.contentBase64 ?? "")}`
        ].join(`
`));
      });
    })
  };
}
var plugin_default = {
  id: "kanban-flow",
  async setup(ctx) {
    if (typeof ctx?.tool?.transform !== "function") {
      throw new Error("OpenCode plugin setup requires ctx.tool.transform");
    }
    const defs = buildToolDefinitions();
    await ctx.tool.transform((editor) => {
      for (const [name, def] of Object.entries(defs)) {
        editor.add({
          name,
          description: def.description,
          input: def.input,
          execute: def.execute
        });
      }
    });
  }
};
export {
  plugin_default as default
};
