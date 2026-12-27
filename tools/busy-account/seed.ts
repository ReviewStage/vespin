import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { DatabaseSync } from "node:sqlite";
import { parseArgs } from "node:util";
import { Worker } from "node:worker_threads";
import { NodeFileSystem, NodePath } from "@effect/platform-node";
import { AGENT_ARCHIVER, AGENT_BRIEF } from "@repo/features/agent-wire";
import {
  ACCOUNT_INBOX_READ,
  INBOX_ITEMS_READ,
  inboxInOrder,
  inboxOfLiveRows,
} from "@repo/features/inbox-live";
import {
  INBOX_ASK,
  INBOX_ASK_STATUS,
  INBOX_MESSAGE_AUTHOR,
  INBOX_STATUS,
  INBOX_WIRE_VERSION,
  type InboxItem,
  type InboxMessage,
  inboxItemSchema,
} from "@repo/features/inbox-wire";
import { LIVE_POLL_URL } from "@repo/features/live-wire";
import { TASK_LIST_READ, TASK_ROWS_READ, taskSummaryOf } from "@repo/features/task-list-live";
import { TASK_PRIORITY, TASK_STATUS } from "@repo/features/task-wire";
import { workspaceSchema } from "@repo/features/workspace-wire";
import {
  DESKTOP_COLLECTIONS_BUDGET_BYTES,
  keptCollectionsOver,
  keptSqliteStore,
} from "@repo/host/kept-sqlite";
import { portedKeptStore, type SpawnKeptStoreProcess } from "@repo/host/kept-sqlite-remote";
import { openLocalDatabase } from "@repo/host/local-database";
import { localRows } from "@repo/host/local-rows";
import { nodeSqliteDriverLayer, nodeSqlitePrimitives } from "@repo/host/node";
import {
  type EntityPool,
  entityPool,
  ephemeral,
  NOT_KEPT,
  ROWS_IN_COLLECTION,
  type RowCollection,
  type RowKind,
} from "@repo/sync";
import type { WireRecord } from "@repo/wire";
import { BasicIndex, createLiveQueryCollection } from "@tanstack/db";
import { Effect, Layer, Schema } from "effect";
import {
  INBOX_THREAD,
  type InboxChange,
  type PlacedInboxRow,
  placedRow,
} from "../../packages/host/src/inbox-collections.js";
import { INBOX_MESSAGE, threadMessagesOf } from "../../packages/host/src/inbox-messages.js";
import { KEPT_LIST } from "../../packages/host/src/kept-lists.js";
import {
  type KeptWordsDatabase,
  keptWordsIn,
  messageWordsOf,
} from "../../packages/host/src/kept-words.js";
import { leadingAgent } from "../../packages/host/src/task-list-first.js";
import type { AgentRow, PlanRow } from "../../packages/host/src/task-list-rows.js";

const { values: ARGS } = parseArgs({
  args: process.argv.slice(2).filter((argument) => argument !== "--"),
  options: {
    out: { type: "string", default: "/tmp/busy-account" },
    scale: { type: "string", default: "1" },
    account: { type: "string", default: "stub-account" },
  },
});

const MULTIPLE = Number(ARGS.scale);

const OPEN_HOLDERS = 220;

const SCALE = {
  PLANS: Math.round(3240 * MULTIPLE),
  AGENTS: Math.round(4831 * MULTIPLE),
  INBOX: Math.round(639 * MULTIPLE),
} as const;

const NOW = Date.now();
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const WORKSPACE_TEAM = "1b4e28ba-2fa1-41d2-883f-0016d3cca427";
const WORKSPACE_OWN = "6fa459ea-ee8a-4ca4-894e-db77e160355e";

const ME = { userId: "stub-account", name: "Ada Lovelace" } as const;

const PEOPLE = [
  ME,
  { userId: "probeUser0000000000000000000000b", name: "Grace Hopper" },
  { userId: "probeUser0000000000000000000000c", name: "Alan Turing" },
] as const;

const NOUNS = [
  "invite flow",
  "billing rounding",
  "search index",
  "sidebar order",
  "push tokens",
  "sync cursor",
  "release notes",
  "picture viewer",
  "agent composer",
  "workspace switcher",
  "task relations",
  "description editor",
] as const;

const VERBS = ["Fix", "Speed up", "Redesign", "Harden", "Test", "Document", "Remove"] as const;

const WORDS =
  "I read through `src/billing/invoice.ts` and the **rounding** rules the description settles. Two of the cases disagree with what the tests expect, so I'd like a decision before I change either: should a partial cent round half up, as the invoice does today, or to even, as the ledger does? Either way I'll add a test for each case and note it in the description.";

interface SeededThread {
  readonly item: InboxItem;
  readonly taskId: string;
}

function uuid(kind: number, index: number): string {
  const hex = (kind * 1_000_000 + index).toString(16).padStart(12, "0");

  return `5eed${kind.toString(16).padStart(4, "0")}-0000-4000-8000-${hex}`;
}

// SAFETY: the seed's rows are built to the wire's shapes, and every one is decoded by the build's own schemas before it is written (`seed`'s checks), so the shape named here is the one the decode confirms.
const at = <T>(list: readonly T[], index: number): T => list[index % list.length] as T;

function planAt(index: number): PlanRow {
  const created = NOW - index * 3 * HOUR;
  const owner = at(PEOPLE, index);
  const assignee = at(PEOPLE, index + 1);
  const open = index < OPEN_HOLDERS;

  return {
    id: uuid(1, index),
    archivedAt: null,
    workspaceId: index % 9 === 0 ? WORKSPACE_OWN : WORKSPACE_TEAM,
    name: `${at(VERBS, index)} the ${at(NOUNS, index)} (${index})`,
    repository: "probe-org/probe-app",
    ownerId: owner.userId,
    ownerName: owner.name,
    assigneeId: assignee.userId,
    assigneeName: assignee.name,
    pinnedAt: null,
    pinPosition: null,
    readThrough: created + HOUR,
    completedAt: open ? null : created + 2 * HOUR,
    createdAt: created,
    updatedAt: created + 2 * HOUR,
    status: open
      ? index % 2 === 0
        ? TASK_STATUS.IN_PROGRESS
        : TASK_STATUS.TODO
      : TASK_STATUS.DONE,
    priority: at([TASK_PRIORITY.NONE, TASK_PRIORITY.HIGH, TASK_PRIORITY.MEDIUM], index),
    number: SCALE.PLANS - index,
    creatorActor: "developer",
    creatorAgentId: index % 3 === 0 ? uuid(2, index + 7) : null,
    parentTaskId: index % 5 === 0 && index + 3 < SCALE.PLANS ? uuid(1, index + 3) : null,
    subTaskCount: index % 5 === 3 ? 1 : 0,
    finishedSubTaskCount: 0,
    blocked: false,
    blockedBy: index % 11 === 0 ? [uuid(1, index + 1)] : [],
    blocks: index % 11 === 1 ? [uuid(1, index - 1)] : [],
    madeByRun: false,
    followerIds: [owner.userId, assignee.userId],
    followerMachines: [true, false],
  };
}

function pullRequest(index: number, number: number) {
  return {
    number,
    title: `${at(VERBS, index)} the ${at(NOUNS, index)} so it holds under load`,
    url: `https://github.com/probe-org/probe-app/pull/${number}`,
    state: index % 7 === 0 ? ("open" as const) : ("merged" as const),
    checks: "passing" as const,
    additions: 120 + (index % 300),
    deletions: 30 + (index % 90),
    changedFiles: 3 + (index % 12),
    headSha: `${uuid(9, index).replaceAll("-", "")}abcd1234`.slice(0, 40),
    author: "probe-author",
    authorAvatarUrl: "https://avatars.githubusercontent.com/u/583231?v=4",
    authorBot: false,
  };
}

function agentAt(index: number): AgentRow {
  const plan = index % SCALE.PLANS;
  const created = NOW - plan * 3 * HOUR + (index >= SCALE.PLANS ? 20 * MINUTE : 0);
  const starter = at(PEOPLE, index);
  const archived = plan >= OPEN_HOLDERS;
  const running = index < 12;

  const prs =
    index % 3 === 0
      ? []
      : [
          pullRequest(index, 9000 + index),
          ...(index % 4 === 0 ? [pullRequest(index + 1, 19000 + index)] : []),
        ];

  // SAFETY: the seed's rows are built to the wire's shapes, and every one is decoded by the build's own schemas before it is written (`seed`'s checks), so the shape named here is the one the decode confirms.
  return {
    id: uuid(2, index),
    taskId: index % 40 === 39 && index >= OPEN_HOLDERS ? null : uuid(1, plan),
    workspaceId: plan % 9 === 0 ? WORKSPACE_OWN : WORKSPACE_TEAM,
    model: "anthropic/claude-opus-5.5",
    effort: "high",
    contextWindow: null,
    title: `${at(VERBS, index + 2)} the ${at(NOUNS, index + 3)} for the release`,
    kind: index % 97 === 0 ? "manager" : "coder",
    brief: AGENT_BRIEF.DESCRIPTION,
    repository: "probe-org/probe-app",
    sandboxVcpus: 4,
    starterId: starter.userId,
    starterName: starter.name,
    startedByAgentId: index % 4 === 0 ? uuid(2, index + 13) : null,
    automationId: null,
    automationName: null,
    runId: null,
    runAutomationId: null,
    archivedAt: archived ? created + DAY : null,
    archivedBy: archived
      ? {
          by: AGENT_ARCHIVER.AGENT,
          userId: starter.userId,
          agentId: uuid(2, index + 13),
          agentName: "Manager",
          reason: "Its pull request merged and its task is done, so nothing is left for it to do.",
          withTask: true,
        }
      : null,
    archiverName: archived ? starter.name : null,
    disabledServers: ["https://mcp.example.com/a", "https://mcp.example.com/b"],
    published: prs[0] ?? null,
    pullRequests: prs,
    startedFrom: null,
    source: null,
    pinnedAt: null,
    pinPosition: null,
    readThrough: created + HOUR,
    markedUnread: false,
    saidAt: null,
    face: null,
    createdAt: created,
    turnId: uuid(3, index),
    turnStatus: running ? "running" : "completed",
    cancelRequested: false,
    turnFailure: null,
    queuedAt: created + MINUTE,
    startedAt: created + 2 * MINUTE,
    settledAt: running ? null : created + 40 * MINUTE,
    waitsUntil: null,
    cancelRequestedAt: null,
    leaseUntil: null,
    turnSessionEnded: !running,
    awaitingLineAt: null,
    lastSettledAt: created + 40 * MINUTE,
    runtime: "claude-code",
    machine: "vercel",
    deviceId: null,
    deviceName: null,
    sandboxOpen: false,
    permissionMode: "full_access",
    pendingApprovals: [],
    sandboxState: archived ? "off" : "running",
    sandboxStateAt: created + 41 * MINUTE,
  } as AgentRow;
}

function said(
  n: number,
  ago: number,
  author: "agent" | "member",
  ask?: InboxMessage["ask"],
): InboxMessage {
  // SAFETY: the seed's rows are built to the wire's shapes, and every one is decoded by the build's own schemas before it is written (`seed`'s checks), so the shape named here is the one the decode confirms.
  return {
    id: uuid(5, n),
    author: author === "agent" ? INBOX_MESSAGE_AUTHOR.AGENT : INBOX_MESSAGE_AUTHOR.MEMBER,
    ...(author === "member" ? { member: ME } : undefined),
    text:
      author === "agent"
        ? `${WORDS}\n\n${WORDS}`
        : "Round to even, as the ledger does. Say why in the PR.",
    ...(ask === undefined ? undefined : { ask }),
    createdAt: NOW - ago,
  } as InboxMessage;
}

function inboxAt(n: number): SeededThread {
  const old = n >= OPEN_HOLDERS;
  const plan = old ? SCALE.PLANS + (n - OPEN_HOLDERS) : n;
  const ago = (n + 1) * 40 * MINUTE;

  const thread = [
    said(n * 10, ago, "agent"),
    said(n * 10 + 1, ago - 10 * MINUTE, "member"),
    said(n * 10 + 2, ago - 20 * MINUTE, "agent"),
    said(n * 10 + 3, ago - 25 * MINUTE, "member"),
    said(n * 10 + 5, ago - 27 * MINUTE, "agent"),
    said(n * 10 + 6, ago - 28 * MINUTE, "agent"),
    said(n * 10 + 7, ago - 29 * MINUTE, "agent"),
    said(n * 10 + 4, ago - 30 * MINUTE, "agent", {
      type: INBOX_ASK.ANSWER,
      status: INBOX_ASK_STATUS.OPEN,
    }),
  ];

  // SAFETY: the seed's rows are built to the wire's shapes, and every one is decoded by the build's own schemas before it is written (`seed`'s checks), so the shape named here is the one the decode confirms.
  const item = {
    id: uuid(4, n),
    agentId: old ? uuid(2, SCALE.AGENTS + (n - OPEN_HOLDERS)) : uuid(2, plan),
    key: `busy-${n}`,
    revision: thread.length,
    version: INBOX_WIRE_VERSION,
    title: `Thread ${n + 1}: decide how a partial cent rounds in the ${at(NOUNS, n)}`,
    needsReply: true,
    status: n % 3 === 0 ? INBOX_STATUS.ANSWERED : INBOX_STATUS.OPEN,
    startedBy: ME,
    waitsOn: ME,
    thread,
    postedAt: NOW - ago,
    updatedAt: NOW - ago + 30 * MINUTE,
  } as InboxItem;

  return { item, taskId: uuid(1, plan) };
}

const WORKSPACES = [
  {
    id: WORKSPACE_TEAM,
    name: "Analytical Engines",
    slug: "engines",
    role: "member",
    github: null,
    memberCount: 4,
  },
  {
    id: WORKSPACE_OWN,
    name: "Ada's workspace",
    slug: "ada",
    role: "owner",
    github: null,
    memberCount: 1,
  },
];

const BUSY_SYNC = { TASKS_KEPT: 1000, INBOX: 2000 } as const;

const KEPT_INBOX_CHARACTERS = 1_000_000;

function sealedPart(name: string, rows: readonly unknown[], sync: { past?: string; next: string }) {
  return {
    capability: "busy-account",
    queryFingerprint: name,
    expiresAt: 4_000_000_000_000,
    digest: `busy-${sync.next}`,
    rows,
    sync,
    ...(sync.past === undefined ? undefined : { gone: [] }),
  };
}

function checkRows<Encoded>(
  what: string,
  read: {
    readonly answer: Schema.Codec<unknown, Encoded>;
    readonly rows: Schema.Codec<unknown, unknown>;
  },
  body: Encoded,
  written: { readonly [part: string]: number },
): void {
  // SAFETY: an answer's decode holds each part's rows as an array, which the read's own answer schema confirms.
  const back = Schema.decodeUnknownSync(read.answer)(body) as {
    readonly queries: { readonly [part: string]: { readonly rows: readonly unknown[] } };
  };

  // SAFETY: a read's rows decode holds each part as an array of its rows, which the read's own rows schema confirms.
  const rows = Schema.decodeUnknownSync(read.rows)(
    Object.fromEntries(Object.entries(back.queries).map(([part, query]) => [part, query.rows])),
  ) as { readonly [part: string]: readonly unknown[] };

  for (const [part, count] of Object.entries(written)) {
    const decoded = rows[part]?.length ?? 0;

    if (decoded !== count) {
      throw new Error(`busy account: ${what} lost rows of ${part}: ${decoded}/${count}`);
    }
  }
}

const INBOX_THREADS_A_PAGE = 25;

function inboxWholeBody(inbox: readonly SeededThread[]): string {
  return inboxBody(inbox, { next: String(BUSY_SYNC.INBOX) });
}

function inboxPageBodies(inbox: readonly SeededThread[]): readonly string[] {
  const newestFirst = inbox.toSorted(
    (one, other) =>
      other.item.updatedAt - one.item.updatedAt || (other.item.id < one.item.id ? -1 : 1),
  );

  const count = Math.ceil(newestFirst.length / INBOX_THREADS_A_PAGE);
  const next = String(BUSY_SYNC.INBOX);

  return Array.from({ length: count }, (_, n) => {
    const threads = newestFirst.slice(n * INBOX_THREADS_A_PAGE, (n + 1) * INBOX_THREADS_A_PAGE);

    // SAFETY: the body is the one `inboxBody` encoded through the build's own answer schema, whose parts each carry `sync`.
    const body = JSON.parse(inboxBody(threads, { next })) as {
      queries: Record<string, { sync: Record<string, string>; snapshot?: string }>;
    };

    const last = n === count - 1;

    for (const part of Object.values(body.queries)) {
      if (last) part.snapshot = `${next}:${next}:`;
      else part.sync.page = String(n + 1);
    }

    // SAFETY: the body is the read's own encoded answer, parsed back, with only its page or its snapshot written onto each part, which the answer schema reads.
    checkRows(`the Inbox's page ${n}`, INBOX_ITEMS_READ, body as never, {
      stamps: threads.length,
      items: threads.length,
      messages: threads.reduce((sum, { item }) => sum + (item.thread ?? []).length, 0),
    });

    return JSON.stringify(body);
  });
}

function inboxBody(inbox: readonly SeededThread[], sync: { readonly next: string }): string {
  const stamps = inbox.map(({ item, taskId }) => ({
    id: item.id,
    taskId,
    agentId: item.agentId,
    revision: item.revision,
    version: item.version,
    status: item.status,
    updatedAt: item.updatedAt,
    unread: false,
    remindAt: null,
    waitsOn: ME.userId,
    messages: (item.thread ?? []).length,
  }));

  const items = inbox.map(({ item }) => {
    const { thread, startedBy: _startedBy, waitsOn: _waitsOn, ...rest } = item;
    const openAsk = (thread ?? []).find((message) => message.ask?.status === INBOX_ASK_STATUS.OPEN);

    return {
      ...rest,
      startedBy: ME.userId,
      startedByName: ME.name,
      waitsOn: ME.userId,
      waitsOnName: ME.name,
      answeredBy: null,
      answeredByName: null,
      closedReason: null,
      closedBy: null,
      closedByName: null,
      openAskMessageId: openAsk?.id ?? null,
      settledAt: null,
      unread: false,
      remindAt: null,
    };
  });

  const messages = inbox.flatMap(({ item }) =>
    (item.thread ?? []).map((message) => {
      // SAFETY: the seed's rows are built to the wire's shapes, and every one is decoded by the build's own schemas before it is written (`seed`'s checks), so the shape named here is the one the decode confirms.
      const member = (message as { member?: { userId: string; name: string } }).member;

      return {
        id: message.id,
        itemId: item.id,
        author: message.author,
        userId: member?.userId ?? null,
        name: member?.name ?? null,
        text: message.text,
        ask: message.ask ?? null,
        answers: null,
        clientKey: null,
        createdAt: message.createdAt,
      };
    }),
  );

  const answer = {
    url: LIVE_POLL_URL,
    queries: {
      stamps: sealedPart("stamps", stamps, sync),
      items: sealedPart("items", items, sync),
      messages: sealedPart("messages", messages, sync),
      files: sealedPart("files", [], sync),
    },
  };

  // SAFETY: the seed's rows are built to the wire's shapes, and every one is decoded by the build's own schemas before it is written (`seed`'s checks), so the shape named here is the one the decode confirms.
  const body = Schema.encodeSync(INBOX_ITEMS_READ.answer)(answer as never) as {
    queries: { readonly [part: string]: { readonly rows: string } };
  };

  // SAFETY: the seed's rows are built to the wire's shapes, and every one is decoded by the build's own schemas before it is written (`seed`'s checks), so the shape named here is the one the decode confirms.
  const back = Schema.decodeUnknownSync(INBOX_ITEMS_READ.answer)(body) as {
    queries: Record<string, { rows: readonly unknown[] }>;
  };

  // SAFETY: the seed's rows are built to the wire's shapes, and every one is decoded by the build's own schemas before it is written (`seed`'s checks), so the shape named here is the one the decode confirms.
  const rows = Schema.decodeUnknownSync(INBOX_ITEMS_READ.rows)(
    Object.fromEntries(Object.entries(back.queries).map(([part, query]) => [part, query.rows])),
  ) as {
    stamps: readonly unknown[];
    items: readonly unknown[];
    messages: readonly unknown[];
    files: readonly unknown[];
  };

  // SAFETY: the seed's rows are built to the wire's shapes, and every one is decoded by the build's own schemas before it is written (`seed`'s checks), so the shape named here is the one the decode confirms.
  const joined = inboxOfLiveRows(rows as never);

  if (
    rows.stamps.length !== stamps.length ||
    rows.items.length !== items.length ||
    rows.messages.length !== messages.length ||
    joined.length !== inbox.length ||
    joined.some((item) => item.thread?.length !== 8)
  ) {
    throw new Error(
      `busy account: the Inbox answer lost rows: ${rows.stamps.length}/${stamps.length} stamps, ${rows.items.length}/${items.length} items, ${rows.messages.length}/${messages.length} messages, ${joined.length} joined`,
    );
  }

  return JSON.stringify(body);
}

function oldPlanAt(k: number): PlanRow {
  const plan = planAt(SCALE.PLANS + k);
  const at = NOW - 45 * DAY - k * HOUR;

  // SAFETY: the seed's rows are built to the wire's shapes, and every one is decoded by the build's own schemas before it is written (`seed`'s checks), so the shape named here is the one the decode confirms.
  return {
    ...plan,
    number: SCALE.PLANS + k + 1,
    status: TASK_STATUS.DONE,
    completedAt: at,
    updatedAt: at,
  } as PlanRow;
}

function oldAgentAt(k: number): AgentRow {
  const agent = agentAt(SCALE.AGENTS + k);
  const plan = oldPlanAt(k);

  // SAFETY: the seed's rows are built to the wire's shapes, and every one is decoded by the build's own schemas before it is written (`seed`'s checks), so the shape named here is the one the decode confirms.
  return {
    ...agent,
    id: uuid(2, SCALE.AGENTS + k),
    taskId: plan.id,
    workspaceId: plan.workspaceId,
  } as AgentRow;
}

function whatWaitsBody(inbox: readonly SeededThread[], olds = 0): string {
  const sync = { next: "1" };
  const byTask = new Map<string, { items: number; updatedAt: number }>();

  for (const { item, taskId } of inbox) {
    const held = byTask.get(taskId) ?? { items: 0, updatedAt: 0 };
    byTask.set(taskId, {
      items: held.items + 1,
      updatedAt: Math.max(held.updatedAt, item.updatedAt),
    });
  }

  const tasks = [...byTask].map(([taskId, { items, updatedAt }]) => ({
    taskId,
    items,
    toDo: items,
    updatedAt,
  }));

  const answer = {
    url: LIVE_POLL_URL,
    queries: {
      items: sealedPart("items", [], sync),
      taskless: sealedPart("taskless", [], sync),
      tasks: sealedPart("tasks", tasks, sync),
      automations: sealedPart("automations", [], sync),
      agents: sealedPart("agents", [], sync),
      failedRuns: sealedPart("failedRuns", [], sync),
      outsideTasks: sealedPart(
        "outsideTasks",
        Array.from({ length: olds }, (_, k) => oldPlanAt(k)),
        sync,
      ),
      outsideAgents: sealedPart(
        "outsideAgents",
        Array.from({ length: olds }, (_, k) => oldAgentAt(k)),
        sync,
      ),
    },
  };

  // SAFETY: the seed's rows are built to the wire's shapes, and every one is decoded by the build's own schemas before it is written (`seed`'s checks), so the shape named here is the one the decode confirms.
  const body = Schema.encodeSync(ACCOUNT_INBOX_READ.answer)(answer as never);

  checkRows("what waits", ACCOUNT_INBOX_READ, body, {
    tasks: tasks.length,
    outsideTasks: olds,
    outsideAgents: olds,
  });

  return JSON.stringify(body);
}

function taskRowsBody(k: number): string {
  const sync = { next: "1" };

  const answer = {
    url: LIVE_POLL_URL,
    queries: {
      tasks: sealedPart("tasks", [oldPlanAt(k)], sync),
      agents: sealedPart("agents", [oldAgentAt(k)], sync),
    },
  };

  // SAFETY: the seed's rows are built to the wire's shapes, and every one is decoded by the build's own schemas before it is written (`seed`'s checks), so the shape named here is the one the decode confirms.
  const body = Schema.encodeSync(TASK_ROWS_READ.answer)(answer as never);
  checkRows(`old task ${k}`, TASK_ROWS_READ, body, { tasks: 1, agents: 1 });

  return JSON.stringify(body);
}

function movingAgentsBody(agents: readonly AgentRow[]): string {
  const sync = { past: "1", next: "2" };

  const answer = {
    url: LIVE_POLL_URL,
    queries: {
      tasks: sealedPart("tasks", [], sync),
      agents: sealedPart("agents", agents.slice(0, 200), sync),
      issues: sealedPart("issues", [], sync),
    },
    taskWorkspaces: [WORKSPACE_TEAM, WORKSPACE_OWN],
  };

  // SAFETY: the seed's rows are built to the wire's shapes, and every one is decoded by the build's own schemas before it is written (`seed`'s checks), so the shape named here is the one the decode confirms.
  const body = Schema.encodeSync(TASK_LIST_READ.answer)(answer as never) as {
    queries: { agents: { rows: string } };
  };

  return body.queries.agents.rows;
}

function inboxMovesBody(inboxBody: string): string {
  // SAFETY: the seed's rows are built to the wire's shapes, and every one is decoded by the build's own schemas before it is written (`seed`'s checks), so the shape named here is the one the decode confirms.
  const encoded = JSON.parse(inboxBody) as {
    queries: { readonly [part: string]: { readonly rows: string } };
  };

  const rowsOf = (name: string): readonly WireRecord[] => {
    const part = encoded.queries[name];

    // SAFETY: the seed's rows are built to the wire's shapes, and every one is decoded by the build's own schemas before it is written (`seed`'s checks), so the shape named here is the one the decode confirms.
    return part === undefined ? [] : (JSON.parse(part.rows) as WireRecord[]);
  };

  const raw = { stamps: rowsOf("stamps"), items: rowsOf("items"), messages: rowsOf("messages") };

  const moves = Array.from({ length: 100 }, (_, n) => {
    const index = (n * 7) % raw.items.length;
    // SAFETY: the seed's rows are built to the wire's shapes, and every one is decoded by the build's own schemas before it is written (`seed`'s checks), so the shape named here is the one the decode confirms.
    const item = raw.items[index] as WireRecord;

    // SAFETY: the seed's rows are built to the wire's shapes, and every one is decoded by the build's own schemas before it is written (`seed`'s checks), so the shape named here is the one the decode confirms.
    const last = raw.messages.find((message) => message.itemId === item.id) as WireRecord;

    return {
      index,
      stamp: raw.stamps[index],
      item,
      message: { ...last, id: uuid(9, n) },
    };
  });

  return JSON.stringify(moves);
}

const TASK_PLANS_A_PAGE = 80;

function tasksBody(plans: readonly PlanRow[], agents: readonly AgentRow[]): string {
  const sync = { next: String(BUSY_SYNC.TASKS_KEPT) };

  const answer = {
    url: LIVE_POLL_URL,
    queries: {
      tasks: sealedPart("tasks", plans, sync),
      agents: sealedPart("agents", agents, sync),
      issues: sealedPart("issues", [], sync),
    },
    taskWorkspaces: [WORKSPACE_TEAM, WORKSPACE_OWN],
  };

  // SAFETY: the seed's rows are built to the wire's shapes, and every one is decoded by the build's own schemas before it is written (`seed`'s checks), so the shape named here is the one the decode confirms.
  const body = Schema.encodeSync(TASK_LIST_READ.answer)(answer as never);
  checkRows("the task list", TASK_LIST_READ, body, { tasks: plans.length, agents: agents.length });

  return JSON.stringify(body);
}

function tasksPageBodies(
  plans: readonly PlanRow[],
  agents: readonly AgentRow[],
): readonly string[] {
  const newestFirst = plans.toSorted(
    (one, other) => other.createdAt - one.createdAt || (other.id < one.id ? -1 : 1),
  );

  const count = Math.ceil(newestFirst.length / TASK_PLANS_A_PAGE);
  const next = String(BUSY_SYNC.TASKS_KEPT);

  return Array.from({ length: count }, (_, n) => {
    const page = newestFirst.slice(n * TASK_PLANS_A_PAGE, (n + 1) * TASK_PLANS_A_PAGE);
    const ids = new Set(page.map((plan) => plan.id));

    const ofPage = agents.filter((agent) =>
      agent.taskId === null ? n === 0 : ids.has(agent.taskId),
    );

    // SAFETY: the body is the one `tasksBody` encoded through the build's own answer schema, whose parts each carry `sync`.
    const body = JSON.parse(tasksBody(page, ofPage)) as {
      queries: Record<string, { sync: Record<string, string>; snapshot?: string }>;
    };

    const last = n === count - 1;

    for (const part of Object.values(body.queries)) {
      if (last) part.snapshot = `${next}:${next}:`;
      else part.sync.page = String(n + 1);
    }

    // SAFETY: the body is the read's own encoded answer, parsed back, with only its page or its snapshot written onto each part, which the answer schema reads.
    checkRows(`the task list's page ${n}`, TASK_LIST_READ, body as never, {
      tasks: page.length,
      agents: ofPage.length,
    });

    return JSON.stringify(body);
  });
}

function tasksDeltaBody(agents: readonly AgentRow[]): string {
  const sync = { past: String(BUSY_SYNC.TASKS_KEPT), next: String(BUSY_SYNC.TASKS_KEPT + 1) };
  const moved = agents.slice(0, 5).map((agent) => ({ ...agent, saidAt: NOW - MINUTE }));

  const answer = {
    url: LIVE_POLL_URL,
    queries: {
      tasks: sealedPart("tasks", [], sync),
      agents: sealedPart("agents", moved, sync),
      issues: sealedPart("issues", [], sync),
    },
    taskWorkspaces: [WORKSPACE_TEAM, WORKSPACE_OWN],
  };

  // SAFETY: the seed's rows are built to the wire's shapes, and every one is decoded by the build's own schemas before it is written (`seed`'s checks), so the shape named here is the one the decode confirms.
  const body = Schema.encodeSync(TASK_LIST_READ.answer)(answer as never) as object;

  // SAFETY: the seed's rows are built to the wire's shapes, and every one is decoded by the build's own schemas before it is written (`seed`'s checks), so the shape named here is the one the decode confirms.
  const back = Schema.decodeUnknownSync(TASK_LIST_READ.answer)(body) as {
    queries: Record<string, { rows: readonly unknown[] }>;
  };

  // SAFETY: the seed's rows are built to the wire's shapes, and every one is decoded by the build's own schemas before it is written (`seed`'s checks), so the shape named here is the one the decode confirms.
  const rows = Schema.decodeUnknownSync(TASK_LIST_READ.rows)(
    Object.fromEntries(Object.entries(back.queries).map(([part, query]) => [part, query.rows])),
  ) as { agents: readonly unknown[] };

  if (rows.agents.length !== moved.length)
    throw new Error(
      `busy account: the task list delta lost rows: ${rows.agents.length}/${moved.length}`,
    );

  return JSON.stringify(body);
}

function nodeWordsDatabase(file: string): KeptWordsDatabase {
  const database = new DatabaseSync(file);

  return {
    exec: async (sql) => {
      database.exec(sql);
    },
    run: async (sql, params) => {
      database.prepare(sql).run(...params);
    },
    all: async (sql, params) => database.prepare(sql).all(...params),
    close: async () => {
      database.close();
    },
  };
}

const keepWords = (file: string, inbox: readonly SeededThread[]) =>
  Effect.promise(async () => {
    const database = nodeWordsDatabase(file);
    const words = await keptWordsIn(database);
    await words.replaced(inbox.flatMap(({ item }) => messageWordsOf(item)));
    await database.close();
  });

const NEWEST_THREADS = 50;

interface Timings {
  longest: number;
  calls: number;
  overFrame: number;
  stalled: number;
}

const FRAME_MILLISECONDS = 4;

const PLACE = { HERE: "here", APART: "apart" } as const;

type Place = (typeof PLACE)[keyof typeof PLACE];

function timings(): Timings {
  return { longest: 0, calls: 0, overFrame: 0, stalled: 0 };
}

const stallsInto = (into: Timings) =>
  Effect.acquireRelease(
    Effect.sync(() => {
      let last = performance.now();

      const gap = () => {
        const now = performance.now();
        into.stalled = Math.max(into.stalled, now - last);
        last = now;
      };

      return { gap, ticking: setInterval(gap, 1) };
    }),
    ({ gap, ticking }) =>
      Effect.sync(() => {
        gap();
        clearInterval(ticking);
      }),
  );

const threadSpawn: SpawnKeptStoreProcess = (listeners) => {
  const thread = new Worker(new URL("./kept-sqlite-thread.ts", import.meta.url), {
    execArgv: ["--import", "tsx"],
  });

  thread.on("message", listeners.onMessage);
  thread.on("exit", listeners.onExit);

  return {
    send: (message) => thread.postMessage(message),
    kill: () => {
      void thread.terminate();
    },
  };
};

const timedInto = (into: Timings) => (milliseconds: number) => {
  into.calls += 1;
  into.longest = Math.max(into.longest, milliseconds);

  if (milliseconds > FRAME_MILLISECONDS) into.overFrame += 1;
};

const STORED_PLAN: RowKind<PlanRow, never> = {
  key: (row) => row.id,
  stored: { name: "plan", version: 1 },
  drawn: () => undefined,
};

const STORED_AGENT: RowKind<AgentRow, never> = {
  key: (row) => row.id,
  stored: { name: "agent", version: 1 },
  drawn: () => undefined,
};

const openedCollections = (file: string, timed: Timings, place: Place) =>
  Effect.acquireRelease(
    Effect.promise(async () =>
      keptCollectionsOver(
        place === PLACE.HERE
          ? await keptSqliteStore(nodeSqlitePrimitives(file, timedInto(timed)), {
              budgetBytes: DESKTOP_COLLECTIONS_BUDGET_BYTES,
            })
          : await portedKeptStore(threadSpawn, file, DESKTOP_COLLECTIONS_BUDGET_BYTES),
      ),
    ),
    (database) => Effect.promise(() => database.close()),
  );

const pooledOver = (file: string, timed: Timings, place: Place = PLACE.HERE) =>
  Effect.gen(function* () {
    yield* stallsInto(timed);
    const database = yield* openedCollections(file, timed, place);
    const collections = { keep: database.keep, scope: yield* Effect.scope, heldRows: undefined };

    return yield* entityPool({
      mintKey: () => "busy-account",
      replayedForMs: Number.POSITIVE_INFINITY,
      replayRefused: Effect.void,
      store: { collections: () => collections },
    });
  });

function usedBytes(file: string): number {
  const database = new DatabaseSync(file, { readOnly: true });
  const pragma = (name: string) => Number(database.prepare(`PRAGMA ${name}`).get()?.[name] ?? 0);
  const used = (pragma("page_count") - pragma("freelist_count")) * pragma("page_size");
  database.close();

  return used;
}

const readBack = (pool: EntityPool, took?: Timings) =>
  Effect.gen(function* () {
    const started = performance.now();
    const threads = yield* pool.collection(INBOX_THREAD);
    const messages = yield* pool.collection(INBOX_MESSAGE);
    threads.createIndex((row) => row.updatedAt, { indexType: BasicIndex });

    return yield* Effect.promise(async () => {
      const newest = createLiveQueryCollection({
        query: (q) =>
          q
            .from({ row: threads })
            .orderBy(({ row }) => row.updatedAt, "desc")
            .limit(NEWEST_THREADS),
        startSync: true,
        gcTime: 0,
      });

      await newest.preload();

      if (took !== undefined) took.calls = performance.now() - started;

      const all = createLiveQueryCollection({
        query: (q) => q.from({ row: messages }),
        startSync: true,
        gcTime: 0,
      });

      await all.preload();
      const read = { threads: newest.size, messages: all.size };
      await Promise.all([newest.cleanup(), all.cleanup()]);

      if (took !== undefined) took.longest = performance.now() - started;

      return read;
    });
  });

const NEWEST_FIRST: RowKind<PlacedInboxRow, InboxChange> = {
  ...INBOX_THREAD,
  indexed: [{ field: (row) => row.updatedAt }],
  first: (rows) =>
    createLiveQueryCollection({
      query: (q) =>
        q
          .from({ row: rows })
          .orderBy(({ row }) => row.updatedAt, "desc")
          .limit(NEWEST_THREADS),
      startSync: true,
    }),
};

interface Pressed {
  readonly open: number;
  readonly cold: number;
  readonly warm: number;
  readonly held: number;
}

const pressedOnce = (
  collection: RowCollection<PlacedInboxRow, string>,
  started = performance.now(),
) =>
  Effect.promise(async () => {
    const newest = createLiveQueryCollection({
      query: (q) =>
        q
          .from({ row: collection })
          .orderBy(({ row }) => row.updatedAt, "desc")
          .limit(NEWEST_THREADS),
      startSync: true,
      gcTime: 0,
    });

    await newest.preload();
    const took = performance.now() - started;
    await newest.cleanup();

    return took;
  });

const pressed = (file: string) =>
  Effect.scoped(
    Effect.gen(function* () {
      const started = performance.now();
      const database = yield* openedCollections(file, timings(), PLACE.APART);
      const open = performance.now() - started;
      const collections = { keep: database.keep, scope: yield* Effect.scope, heldRows: undefined };

      const pool = yield* entityPool({
        mintKey: () => "busy-account",
        replayedForMs: Number.POSITIVE_INFINITY,
        replayRefused: Effect.void,
        store: { collections: () => collections },
      });

      const collection = yield* pool.collection(NEWEST_FIRST);
      const cold = (yield* pressedOnce(collection, started)) - open;
      const warm = yield* pressedOnce(collection);
      yield* pool.warm(NEWEST_FIRST);
      const held = yield* pressedOnce(collection);

      return { open, cold, warm, held } satisfies Pressed;
    }),
  );

const spanOf = (values: readonly number[]) =>
  `${Math.min(...values).toFixed(1)}–${Math.max(...values).toFixed(1)} ms`;

const measuredTasks = (
  file: string,
  plans: readonly PlanRow[],
  agents: readonly AgentRow[],
  timed: Timings,
) =>
  Effect.gen(function* () {
    yield* Effect.scoped(
      Effect.gen(function* () {
        const pool = yield* pooledOver(file, timed);

        const read = {
          redraw: () => Effect.void,
          confirmation: () => undefined,
          owns: true as const,
        };

        const planRows = yield* pool.stand(STORED_PLAN, {
          ...read,
          kept: ephemeral(NOT_KEPT.KIND),
        });

        const agentRows = yield* pool.stand(STORED_AGENT, {
          ...read,
          kept: ephemeral(NOT_KEPT.KIND),
        });

        yield* planRows.answer(plans);
        yield* agentRows.answer(agents);
      }),
    );

    return usedBytes(file);
  });

const keepInboxWhole = (
  file: string,
  inbox: readonly SeededThread[],
  timed: Timings,
  place: Place = PLACE.HERE,
) =>
  Effect.gen(function* () {
    yield* Effect.scoped(
      Effect.gen(function* () {
        const pool = yield* pooledOver(file, timed, place);

        const threads = yield* pool.stand(INBOX_THREAD, {
          owns: true,
          kept: { ...KEPT_LIST.INBOX, row: ROWS_IN_COLLECTION },
          redraw: () => Effect.void,
          confirmation: () => undefined,
        });

        const messages = yield* pool.stand(INBOX_MESSAGE, {
          owns: true,
          kept: ephemeral(NOT_KEPT.KIND),
          redraw: () => Effect.void,
          confirmation: () => undefined,
        });

        yield* messages.answer(inbox.flatMap(({ item }) => threadMessagesOf(item)));

        yield* threads.answer(
          inbox.map(({ item, taskId }) => placedRow(item, taskId)),
          { cursor: { at: String(BUSY_SYNC.INBOX) } },
        );
      }),
    );
  });

const platform = Layer.mergeAll(NodeFileSystem.layer, NodePath.layer, nodeSqliteDriverLayer);

const seed = Effect.gen(function* () {
  const root = ARGS.out;
  const plans = Array.from({ length: SCALE.PLANS }, (_, index) => planAt(index));

  const agents = Array.from({ length: SCALE.AGENTS }, (_, index) => agentAt(index)).sort(
    (one, other) => other.createdAt - one.createdAt,
  );

  const inbox = Array.from({ length: SCALE.INBOX }, (_, n) => inboxAt(n));
  const olds = Math.max(0, SCALE.INBOX - OPEN_HOLDERS);

  const planById = new Map(
    [...plans, ...Array.from({ length: olds }, (_, k) => oldPlanAt(k))].map((plan) => [
      plan.id,
      plan,
    ]),
  );

  const taskOf = new Map(inbox.map(({ item, taskId }) => [item.id, taskId]));
  let keptChars = 0;

  const keptInbox = inboxInOrder(inbox.map(({ item }) => item))
    .filter((item) => {
      keptChars += JSON.stringify(item).length;

      return keptChars <= KEPT_INBOX_CHARACTERS;
    })
    .flatMap((item) => {
      const taskId = taskOf.get(item.id);

      return taskId === undefined ? [] : [{ item, taskId }];
    });

  Schema.decodeUnknownSync(TASK_LIST_READ.rows)({ tasks: plans, agents, issues: [] });

  for (const { item } of inbox) Schema.decodeUnknownSync(inboxItemSchema)(item);

  for (const workspace of WORKSPACES) Schema.decodeUnknownSync(workspaceSchema)(workspace);

  yield* Effect.scoped(
    Effect.gen(function* () {
      const rows = localRows(yield* openLocalDatabase(root, ARGS.account));

      const write = (
        kept: { readonly name: string; readonly kind: string },
        keyed: readonly { readonly key: string; readonly row: unknown }[],
        cursor: Parameters<typeof rows.answered>[0]["cursor"],
      ) =>
        Effect.gen(function* () {
          const name = { read: kept.name, kind: kept.kind, workspace: undefined };

          yield* rows.answered({
            ...name,
            upserted: keyed,
            deleted: [],
            held: { every: keyed.map(({ key }) => key) },
            cursor,
          });

          const stored = yield* rows.loaded(name);

          if (stored?.rows.length !== keyed.length) {
            return yield* Effect.die(
              new Error(
                `busy account: the local copy kept ${stored?.rows.length ?? 0} of ${keyed.length} rows of ${kept.name}`,
              ),
            );
          }
        });

      yield* write(
        KEPT_LIST.WORKSPACES,
        WORKSPACES.map((row) => ({ key: row.id, row })),
        undefined,
      );

      const listKept = {
        at: String(BUSY_SYNC.TASKS_KEPT),
        taskWorkspaces: [WORKSPACE_TEAM, WORKSPACE_OWN],
      };

      yield* write(
        KEPT_LIST.TASK_LIST_PLANS,
        plans.map((row) => ({ key: row.id, row })),
        listKept,
      );
      yield* write(
        KEPT_LIST.TASK_LIST_AGENTS,
        agents
          .filter(leadingAgent)
          .concat(agents.filter((row) => !leadingAgent(row)))
          .map((row) => ({ key: row.id, row })),
        listKept,
      );
      yield* write(
        KEPT_LIST.INBOX,
        keptInbox.map(({ item }) => ({ key: item.id, row: item })),
        {
          plans: Object.fromEntries(keptInbox.map(({ item, taskId }) => [item.id, taskId])),
          holders: [...new Set(keptInbox.map(({ taskId }) => taskId))]
            .slice(0, 250)
            .flatMap((taskId) => {
              const plan = planById.get(taskId);

              return plan === undefined ? [] : [taskSummaryOf(plan, undefined)];
            }),
        },
      );
    }),
  );

  const collectionsFile = `${root}/accounts/${ARGS.account}/collections.sqlite`;
  const written = timings();
  yield* keepInboxWhole(collectionsFile, inbox, written);
  const inboxBytes = usedBytes(collectionsFile);
  const reading = timings();

  const readRows = yield* Effect.scoped(
    Effect.flatMap(pooledOver(collectionsFile, reading), readBack),
  );

  const scratch = mkdtempSync(`${tmpdir()}/busy-account-`);
  const apartFile = `${scratch}/collections-apart.sqlite`;
  const apartWritten = timings();
  yield* keepInboxWhole(apartFile, inbox, apartWritten, PLACE.APART);
  const apartReading = timings();
  const apartRead = timings();
  yield* Effect.scoped(
    Effect.flatMap(pooledOver(apartFile, apartReading, PLACE.APART), (pool) =>
      readBack(pool, apartRead),
    ),
  );
  const presses: Pressed[] = [];

  for (let round = 0; round < 3; round += 1) presses.push(yield* pressed(apartFile));

  const hereRead = timings();
  yield* Effect.scoped(
    Effect.flatMap(pooledOver(collectionsFile, timings()), (pool) => readBack(pool, hereRead)),
  );

  const tasksFile = `${scratch}/tasks-measured.sqlite`;
  const tasksWritten = timings();
  const tasksBytes = yield* measuredTasks(tasksFile, plans, agents, tasksWritten);

  rmSync(scratch, { recursive: true, force: true });
  const messageCount = inbox.reduce((sum, { item }) => sum + (item.thread?.length ?? 0), 0);
  yield* keepWords(`${root}/accounts/${ARGS.account}/words.sqlite`, inbox);

  const answers = `${root}/busy-account`;
  mkdirSync(`${answers}/task-rows`, { recursive: true });
  const inboxBody = inboxWholeBody(inbox);
  writeFileSync(`${answers}/inbox-whole.json`, inboxBody);
  mkdirSync(`${answers}/inbox-pages`, { recursive: true });

  for (const [n, page] of inboxPageBodies(inbox).entries()) {
    writeFileSync(`${answers}/inbox-pages/${n}.json`, page);
  }

  writeFileSync(`${answers}/tasks-delta.json`, tasksDeltaBody(agents));
  writeFileSync(`${answers}/tasks-whole.json`, tasksBody(plans, agents));
  mkdirSync(`${answers}/tasks-pages`, { recursive: true });

  for (const [n, page] of tasksPageBodies(plans, agents).entries()) {
    writeFileSync(`${answers}/tasks-pages/${n}.json`, page);
  }

  writeFileSync(`${answers}/what-waits.json`, whatWaitsBody(inbox));
  const outsideBody = whatWaitsBody(inbox, olds);
  writeFileSync(`${answers}/what-waits-outside.json`, outsideBody);
  writeFileSync(`${answers}/moving-agents.json`, movingAgentsBody(agents));
  writeFileSync(`${answers}/inbox-moves.json`, inboxMovesBody(inboxBody));

  for (let k = 0; k < olds; k += 1) {
    writeFileSync(`${answers}/task-rows/${uuid(1, SCALE.PLANS + k)}.json`, taskRowsBody(k));
  }

  process.stdout.write(
    [
      `collections.sqlite: ${inboxBytes} bytes in use for ${inbox.length} threads and ${messageCount} messages, ${Math.round(inboxBytes / (inbox.length + messageCount))} a row`,
      `  writing on the main thread: ${written.calls} node:sqlite calls, longest ${written.longest.toFixed(2)} ms, ${written.overFrame} over ${FRAME_MILLISECONDS} ms; the loop stalled at most ${written.stalled.toFixed(1)} ms`,
      `  reading the newest ${readRows.threads} threads and all ${readRows.messages} messages on demand on the main thread: ${reading.calls} calls, longest ${reading.longest.toFixed(2)} ms, ${reading.overFrame} over ${FRAME_MILLISECONDS} ms; the loop stalled at most ${reading.stalled.toFixed(1)} ms`,
      `  apart, through the kept-collections port: no node:sqlite call on the main thread; writing stalled its loop at most ${apartWritten.stalled.toFixed(1)} ms, reading ${apartReading.stalled.toFixed(1)} ms; the newest ${NEWEST_THREADS} threads read in ${apartRead.calls.toFixed(0)} ms against ${hereRead.calls.toFixed(0)} ms here, and with every message in ${apartRead.longest.toFixed(0)} ms against ${hereRead.longest.toFixed(0)} ms`,
      `  a press of the newest ${NEWEST_THREADS} threads through the port, three launches: cold, from opening the store, ${spanOf(presses.map((each) => each.cold))} after its open of ${spanOf(presses.map((each) => each.open))} here; warm, the store open and the collection made, ${spanOf(presses.map((each) => each.warm))}; warm and held, its first window warmed, ${spanOf(presses.map((each) => each.held))}`,
      `tasks as stored kinds: ${tasksBytes} bytes in use for ${plans.length} plans and ${agents.length} agents, ${Math.round(tasksBytes / (plans.length + agents.length))} a row`,
      `  writing on the main thread: ${tasksWritten.calls} calls, longest ${tasksWritten.longest.toFixed(2)} ms, ${tasksWritten.overFrame} over ${FRAME_MILLISECONDS} ms; the loop stalled at most ${tasksWritten.stalled.toFixed(1)} ms`,
      "",
    ].join("\n"),
  );

  process.stdout.write(
    `busy account at ${MULTIPLE}x: ${plans.length} plans, ${agents.length} agents, ${inbox.length} Inbox threads (${olds} on old tasks read alone), ${keptInbox.length} kept; local copy at ${root}/accounts/${ARGS.account}/local.sqlite, answers at ${answers} (Inbox whole ${Math.round(inboxBody.length / 1e5) / 10} MB, what waits with its old tasks' rows ${Math.round(outsideBody.length / 1e5) / 10} MB)\n`,
  );
});

await Effect.runPromise(seed.pipe(Effect.provide(platform)));
