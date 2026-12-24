import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { createServer, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { parentPort, workerData } from "node:worker_threads";
import { Schema } from "effect";
import { AGENT_ARCHIVER, AGENT_BRIEF } from "../../../packages/features/src/agent-wire.js";
import { INBOX_ITEMS_READ } from "../../../packages/features/src/inbox-live.js";
import {
  INBOX_ASK,
  INBOX_ASK_STATUS,
  INBOX_MESSAGE_AUTHOR,
  INBOX_STATUS,
  INBOX_WIRE_VERSION,
} from "../../../packages/features/src/inbox-wire.js";
import type { AnyLiveRead } from "../../../packages/features/src/live-read.js";
import { LIVE_POLL, LIVE_POLL_URL } from "../../../packages/features/src/live-wire.js";
import { TASK_LIST_READ } from "../../../packages/features/src/task-list-live.js";
import { TASK_PRIORITY, TASK_STATUS } from "../../../packages/features/src/task-wire.js";
import { WORKSPACES_READ } from "../../../packages/features/src/workspace-live.js";
import { WORKSPACE_ROLE } from "../../../packages/features/src/workspace-wire.js";
import type { AgentRow } from "../../../packages/host/src/task-list-rows.js";
import type { WireRecord } from "../../../packages/wire/src/index.js";
import { seedRows } from "../host-seed.js";
import { ACCOUNT, type AccountSize } from "./account.js";

export interface ServiceOptions {
  readonly size: AccountSize;
  readonly dist: string | undefined;
  readonly latencyMs: number;
}

export interface ServiceReady {
  readonly origin: string;
  readonly pages: number;
  readonly bytes: number;
}

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const LIVE_DAYS = 28;

const TASKS_A_PAGE = 80;
const ITEMS_A_PAGE = 100;

const EXPIRES_AT = 4_000_000_000_000;
const STOOD_AT = "1";

const CONTENT_TYPES = new Map([
  [".html", "text/html"],
  [".js", "text/javascript"],
  [".wasm", "application/wasm"],
]);

const WORDS =
  "I read the rounding rules the description settles, and two of the cases disagree with what the tests expect. ";

// SAFETY: `run.ts` starts this worker with the options `ServiceOptions` names.
const { size, dist, latencyMs } = workerData as ServiceOptions;

const now = Date.now();

type Parts = Readonly<Record<string, readonly WireRecord[]>>;

function uuid(kind: number, index: number): string {
  const hex = (kind * 1_000_000 + index).toString(16).padStart(12, "0");

  return `5eed${kind.toString(16).padStart(4, "0")}-0000-4000-8000-${hex}`;
}

interface Beside {
  readonly taskWorkspaces?: readonly string[];
  readonly liveSince?: number;
  readonly settledSince?: number;
}

interface Standing {
  readonly sync: { readonly next: string; readonly page?: string };
  readonly snapshot?: string;
}

function answer(read: AnyLiveRead, parts: Parts, beside: Beside, standing?: Standing): string {
  const queries = Object.fromEntries(
    Object.keys(read.parts).map((part) => [
      part,
      {
        capability: "first-sync",
        queryFingerprint: part,
        expiresAt: EXPIRES_AT,
        digest: `${part}-1`,
        rows: parts[part] ?? [],
        ...standing,
      },
    ]),
  );

  return JSON.stringify(
    Schema.encodeUnknownSync(read.answer)({ url: LIVE_POLL_URL, queries, ...beside }),
  );
}

function checked(read: AnyLiveRead, body: string, parts: Parts): void {
  // SAFETY: an answer's decode holds each part's rows as an array, which the read's own answer schema confirms.
  const back = Schema.decodeUnknownSync(read.answer)(JSON.parse(body)) as {
    readonly queries: Readonly<Record<string, { readonly rows?: readonly WireRecord[] }>>;
  };

  const carried = Object.fromEntries(
    Object.entries(back.queries).map(([part, query]) => [part, query.rows ?? []]),
  );

  // SAFETY: a read's rows decode holds each part as an array of its rows, which its own rows schema confirms.
  const rows = Schema.decodeUnknownSync(read.rows as Schema.Codec<unknown, unknown>)(
    carried,
  ) as Parts;

  for (const [part, written] of Object.entries(parts)) {
    if (rows[part]?.length !== written.length) {
      throw new Error(`${read.name}'s ${part} lost rows: ${rows[part]?.length}/${written.length}`);
    }
  }
}

function pagesOf(read: AnyLiveRead, pages: readonly Parts[], beside: Beside): readonly string[] {
  return pages.map((parts, index) => {
    const last = index === pages.length - 1;

    const body = answer(read, parts, beside, {
      sync: { next: STOOD_AT, ...(last ? undefined : { page: String(index + 1) }) },
      ...(last ? { snapshot: `${STOOD_AT}:${STOOD_AT}:` } : undefined),
    });

    checked(read, body, parts);

    return body;
  });
}

function slices<Row>(rows: readonly Row[], count: number): readonly (readonly Row[])[] {
  return Array.from({ length: Math.ceil(rows.length / count) }, (_, index) =>
    rows.slice(index * count, (index + 1) * count),
  );
}

const seeded = seedRows(
  {
    agentArchiver: AGENT_ARCHIVER,
    agentBrief: AGENT_BRIEF,
    taskPriority: TASK_PRIORITY,
    taskStatus: TASK_STATUS,
  },
  size.agents,
  {
    plans: size.tasks,
    openPlans: size.openTasks,
    now: now - DAY,
    spacing: Math.floor((LIVE_DAYS * DAY) / size.tasks),
  },
);

function taskPages(): readonly Parts[] {
  const held = new Map<string | null, AgentRow[]>();

  for (const agent of seeded.agents) {
    const beside = held.get(agent.taskId);

    if (beside === undefined) held.set(agent.taskId, [agent]);
    else beside.push(agent);
  }

  return slices(seeded.plans, TASKS_A_PAGE).map((plans, index) => ({
    tasks: plans,
    agents: [
      ...(index === 0 ? (held.get(null) ?? []) : []),
      ...plans.flatMap((plan) => held.get(plan.id) ?? []),
    ],
  }));
}

function inboxRows(index: number) {
  const open = index < size.inboxOpen;
  const agent = seeded.agents[index % seeded.agents.length];
  const id = uuid(10, index);
  const updatedAt = now - index * 10 * MINUTE;
  const agentId = agent?.id ?? uuid(2, 0);

  const messages = Array.from({ length: size.messagesAThread }, (_, at) => {
    const last = at === size.messagesAThread - 1;
    const member = !last && at % 2 === 1;

    return {
      id: uuid(11, index * 100 + at),
      itemId: id,
      author: member ? INBOX_MESSAGE_AUTHOR.MEMBER : INBOX_MESSAGE_AUTHOR.AGENT,
      userId: member ? ACCOUNT.ID : null,
      name: member ? "Dana" : null,
      text: WORDS.repeat(Math.ceil(size.messageCharacters / WORDS.length)).slice(
        0,
        size.messageCharacters,
      ),
      ask: open && last ? { type: INBOX_ASK.ANSWER, status: INBOX_ASK_STATUS.OPEN } : null,
      answers: null,
      createdAt: updatedAt - (size.messagesAThread - at) * MINUTE,
    };
  });

  const shared = {
    id,
    agentId,
    revision: messages.length,
    version: INBOX_WIRE_VERSION,
    status: open ? INBOX_STATUS.OPEN : INBOX_STATUS.CLOSED,
    updatedAt,
    unread: open,
    waitsOn: ACCOUNT.ID,
  };

  return {
    stamp: { ...shared, taskId: agent?.taskId ?? null, messages: messages.length },
    item: {
      ...shared,
      key: `ask-${index}`,
      title: `Decide how a partial cent rounds (${index})`,
      needsReply: open,
      postedAt: updatedAt - 10 * MINUTE,
      startedBy: ACCOUNT.ID,
      startedByName: "Dana",
      waitsOnName: "Dana",
      answeredBy: null,
      answeredByName: null,
      closedReason: null,
      closedBy: null,
      closedByName: null,
      openAskMessageId: open ? (messages.at(-1)?.id ?? null) : null,
      settledAt: open ? null : updatedAt,
    },
    messages,
  };
}

function inboxPages(): readonly Parts[] {
  const items = Array.from({ length: size.inboxOpen + size.inboxSettled }, (_, index) =>
    inboxRows(index),
  );

  return slices(items, ITEMS_A_PAGE).map((page) => ({
    stamps: page.map(({ stamp }) => stamp),
    items: page.map(({ item }) => item),
    messages: page.flatMap(({ messages }) => messages),
  }));
}

const workspaces = {
  workspaces: [...new Set(seeded.plans.map((plan) => plan.workspaceId))].map((id, index) => ({
    id,
    name: `Workspace ${index + 1}`,
    slug: `workspace-${index + 1}`,
    own: index > 0,
    personal: index > 0,
    role: WORKSPACE_ROLE.OWNER,
    memberCount: 3,
    photoVersion: null,
    ownerImage: null,
  })),
} satisfies Parts;

const paged = new Map<string, readonly string[]>([
  [
    TASK_LIST_READ.path,
    pagesOf(TASK_LIST_READ, taskPages(), {
      taskWorkspaces: workspaces.workspaces.map((workspace) => workspace.id),
      liveSince: now - 30 * DAY,
    }),
  ],
  [
    INBOX_ITEMS_READ.path,
    pagesOf(INBOX_ITEMS_READ, inboxPages(), { settledSince: now - 30 * DAY }),
  ],
]);

const workspacesBody = answer(WORKSPACES_READ, workspaces, {});

checked(WORKSPACES_READ, workspacesBody, workspaces);

function fileOf(asked: string): string | undefined {
  if (dist === undefined) return undefined;
  const file = path.join(dist, asked === "/" ? "index.html" : asked);

  if (!existsSync(file) || !statSync(file).isFile()) return undefined;

  return realpathSync(file).startsWith(`${realpathSync(dist)}${path.sep}`) ? file : undefined;
}

function said(response: ServerResponse, body: string): void {
  setTimeout(() => {
    response.writeHead(200, { "content-type": "application/json" }).end(body);
  }, latencyMs);
}

const server = createServer((request, response) => {
  const url = new URL(request.url ?? "/", "http://localhost");
  const pages = paged.get(url.pathname);

  if (pages !== undefined) {
    const page = url.searchParams.get(LIVE_POLL.PAGE) ?? "";

    if (page === "" && (url.searchParams.get(LIVE_POLL.SYNC) ?? "") !== "") return;
    const body = pages[Number(page)];

    if (body === undefined) response.writeHead(400).end();
    else said(response, body);

    return;
  }

  if (url.pathname === WORKSPACES_READ.path) {
    if (!url.searchParams.has(LIVE_POLL.QUERY)) said(response, workspacesBody);

    return;
  }

  const file = fileOf(url.pathname);

  if (file === undefined) {
    response.writeHead(503).end();

    return;
  }

  response.writeHead(200, {
    "content-type": CONTENT_TYPES.get(path.extname(file)) ?? "application/octet-stream",
  });
  response.end(readFileSync(file));
});

server.listen(0, "127.0.0.1", () => {
  // SAFETY: a server listening on a TCP port answers its address as an AddressInfo.
  const { port } = server.address() as AddressInfo;
  const bodies = [...paged.values()].flat();

  parentPort?.postMessage({
    origin: `http://127.0.0.1:${port}`,
    pages: bodies.length,
    bytes: bodies.reduce((sum, body) => sum + Buffer.byteLength(body), 0),
  } satisfies ServiceReady);
});
