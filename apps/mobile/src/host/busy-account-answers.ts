import { HOSTED_SERVICE_PATH } from "@repo/features";
import { ACCOUNT_INBOX_OUTSIDE } from "@repo/features/account-inbox-wire";
import { INBOX_ITEMS_READ, inboxOfLiveRows } from "@repo/features/inbox-live";
import { INBOX_STATUS, inboxItemSchema } from "@repo/features/inbox-wire";
import { LIVE_FIRST_PAGE, LIVE_POLL, LIVE_POLL_URL } from "@repo/features/live-wire";
import { markedAs } from "@repo/features/read-mark";
import { TASK_LIST_READ, taskListOfLiveRows } from "@repo/features/task-list-live";
import {
  type TaskSummary,
  taskAnswerSchema,
  taskUpdateRequestSchema,
} from "@repo/features/task-wire";
import { HTTP_METHOD, isLowercaseUuid, type WireRecord, type WireValue } from "@repo/wire";
import { Schema } from "effect";

export interface BusyAnswerFiles {
  readonly text: (name: string) => Promise<string | undefined>;
  readonly textSync: (name: string) => string | undefined;
  readonly write: (name: string, text: string) => void;
}

const BUSY_SYNC = { TASKS_KEPT: 1000, INBOX: 2000 } as const;

const BUSY_WAIT = {
  INBOX_WHOLE: 3000,
  TASKS_DELTA: 300,
  AGENT_EVERY: 1000,
  INBOX_EVERY: 5000,
  TASK_ROWS: 150,
  WAITS_FIRST: 400,
  WAITS_AGAIN: 30_000,
} as const;

const BUSY_RATE = { ROUND_TRIP: 250, BYTES_A_MS: 1600 } as const;

const PAGE_NUMBER = /^\d{1,4}$/;

type InboxMove = {
  readonly stamp: WireRecord;
  readonly item: WireRecord;
  readonly message: WireRecord;
};

type TasksDelta = {
  readonly taskWorkspaces?: readonly string[];
};

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, Math.max(0, ms)));
}

let files: BusyAnswerFiles | undefined;

function answerText(name: string): Promise<string | undefined> {
  if (files === undefined)
    throw new Error("The busy account answered before its files were named.");

  return files.text(name);
}

const parsed = new Map<string, Promise<WireValue>>();

function answerOnce(name: string): Promise<WireValue> {
  const held = parsed.get(name);

  if (held !== undefined) return held;

  const next = answerText(name).then(
    // SAFETY: the file is the seed's, written as this shape by `tools/busy-account/seed.ts` from the same commit as this build, and each row in it was decoded by the build's own schemas as it was written.
    (text) => JSON.parse(text ?? "null") as WireValue,
  );

  parsed.set(name, next);

  return next;
}

function json(body: WireRecord): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

async function answered(name: string, askedAt: number, ms: number): Promise<Response> {
  const text = await answerText(name);
  await wait(ms - (performance.now() - askedAt));

  return text === undefined
    ? new Response(null, { status: 404 })
    : new Response(text, { status: 200, headers: { "content-type": "application/json" } });
}

async function answeredAtRate(name: string, askedAt: number): Promise<Response> {
  const text = await answerText(name);

  if (text === undefined) return new Response(null, { status: 404 });
  await wait(
    BUSY_RATE.ROUND_TRIP + text.length / BUSY_RATE.BYTES_A_MS - (performance.now() - askedAt),
  );

  return new Response(text, { status: 200, headers: { "content-type": "application/json" } });
}

function pageAnswer(folder: string, page: string | null, askedAt: number): Promise<Response> {
  return page === null || PAGE_NUMBER.test(page)
    ? answeredAtRate(`${folder}/${page ?? "0"}.json`, askedAt)
    : Promise.resolve(new Response(null, { status: 404 }));
}

interface Written {
  readonly unread?: boolean;
  readonly status?: string;
  readonly settledAt?: number;
  readonly revision?: number;
  readonly updatedAt?: number;
  readonly carried: boolean;
}

let written: Map<string, Written> | undefined;

const WRITTEN_FILE = "written.json";

function keptWrites(): Record<string, Written> {
  const text = files?.textSync(WRITTEN_FILE);

  if (text === undefined) return {};

  try {
    // SAFETY: the file is this module's own, written by `keepWritten` as this shape.
    return JSON.parse(text) as Record<string, Written>;
  } catch {
    return {};
  }
}

function writtenNow(): Map<string, Written> {
  if (written !== undefined) return written;
  written = new Map(Object.entries(keptWrites()));

  return written;
}

function keepWritten(writes: Map<string, Written>): void {
  files?.write(WRITTEN_FILE, JSON.stringify(Object.fromEntries(writes)));
}

function overWritten(row: WireRecord): WireRecord {
  const write = writtenNow().get(String(row.id));

  if (write === undefined) return row;

  return {
    ...row,
    ...(write.unread === undefined ? undefined : { unread: write.unread }),
    ...(write.unread === undefined || !("settledAt" in row)
      ? undefined
      : { markedUnread: write.unread }),
    ...(write.status === undefined ? undefined : { status: write.status }),
    ...(write.revision === undefined ? undefined : { revision: write.revision }),
    ...(write.updatedAt === undefined ? undefined : { updatedAt: write.updatedAt }),
    ...(write.settledAt === undefined || !("settledAt" in row)
      ? undefined
      : { settledAt: write.settledAt }),
  };
}

type WholeBody = {
  readonly queries: Readonly<Record<string, WireRecord & { readonly rows: string }>>;
};

let wholeParsed: Promise<Readonly<Record<string, readonly WireRecord[]>>> | undefined;

function wholeRows(): Promise<Readonly<Record<string, readonly WireRecord[]>>> {
  wholeParsed ??= answerOnce("inbox-whole.json").then((body) =>
    Object.fromEntries(
      // SAFETY: the file is the seed's, written as this shape by `tools/busy-account/seed.ts` from the same commit as this build, each part's rows a JSON array of rows as the wire writes them.
      Object.entries((body as WholeBody).queries).map(([part, query]) => [
        part,
        JSON.parse(query.rows) as WireRecord[],
      ]),
    ),
  );

  return wholeParsed;
}

async function wholeAnswer(askedAt: number, ms: number): Promise<Response> {
  const writes = writtenNow();

  if (writes.size === 0) return answered("inbox-whole.json", askedAt, ms);
  // SAFETY: the file is the seed's, written as this shape by `tools/busy-account/seed.ts` from the same commit as this build.
  const body = (await answerOnce("inbox-whole.json")) as WholeBody;
  const rows = await wholeRows();

  const queries = Object.fromEntries(
    Object.entries(body.queries).map(([part, query]) => [
      part,
      part === "stamps" || part === "items"
        ? { ...query, rows: JSON.stringify((rows[part] ?? []).map(overWritten)) }
        : query,
    ]),
  );

  for (const [threadId, write] of writes) writes.set(threadId, { ...write, carried: true });
  keepWritten(writes);
  await wait(ms - (performance.now() - askedAt));

  return json({ ...body, queries });
}

async function threadRows(id: string): Promise<Readonly<Record<string, readonly WireRecord[]>>> {
  const rows = await wholeRows();
  const messages = (rows.messages ?? []).filter((message) => message.itemId === id);
  const messageIds = new Set(messages.map((message) => message.id));

  return {
    stamps: (rows.stamps ?? []).filter((stamp) => stamp.id === id).map(overWritten),
    items: (rows.items ?? []).filter((item) => item.id === id).map(overWritten),
    messages,
    files: (rows.files ?? []).filter((file) => messageIds.has(file.messageId)),
  };
}

async function settledItem(id: string): Promise<WireValue | undefined> {
  const rows = await threadRows(id);
  const [item] = inboxOfLiveRows(Schema.decodeUnknownSync(INBOX_ITEMS_READ.rows)(rows));

  return item === undefined ? undefined : Schema.encodeSync(inboxItemSchema)(item);
}

const INBOX_WRITE_PATH = /^\/api\/inbox\/([0-9a-f-]{36})(\/read|\/close)?$/;

function inboxWrite(request: Request, url: URL): Promise<Response> | undefined {
  const matched = INBOX_WRITE_PATH.exec(url.pathname);
  const id = matched?.[1];

  if (id === undefined) return undefined;
  const writes = writtenNow();
  const was = writes.get(id) ?? { carried: true };
  const rest = matched?.[2];

  if (
    rest === "/read" &&
    (request.method === HTTP_METHOD.PUT || request.method === HTTP_METHOD.DELETE)
  ) {
    const unread = request.method === HTTP_METHOD.DELETE;
    writes.set(id, { ...was, unread, carried: false });
    keepWritten(writes);

    return Promise.resolve(json({ id, unread }));
  }

  if (request.method !== HTTP_METHOD.POST || rest === "/read") return undefined;

  return threadRows(id).then(async ({ items }) => {
    const row = items?.[0];

    if (row === undefined) return new Response(null, { status: 404 });
    const at = Date.now();

    writes.set(id, {
      ...was,
      unread: false,
      status: rest === "/close" ? INBOX_STATUS.CLOSED : INBOX_STATUS.ANSWERED,
      settledAt: at,
      updatedAt: at,
      revision: Number(row.revision) + 1,
      carried: false,
    });
    keepWritten(writes);
    const item = await settledItem(id);

    return item === undefined ? new Response(null, { status: 404 }) : json({ item, taken: true });
  });
}

const TASK_WRITE_PATH = /^\/api\/tasks\/([0-9a-f-]{36})$/;

const UNWRITTEN_DESCRIPTION = { body: "", assumptions: [] } as const;

let taskSummaries: Promise<Map<string, TaskSummary>> | undefined;

function taskSummariesNow(): Promise<Map<string, TaskSummary>> {
  taskSummaries ??= answerOnce("tasks-whole.json").then((body) => {
    const rows = Schema.decodeUnknownSync(TASK_LIST_READ.rows)(
      Object.fromEntries(
        // SAFETY: the file is the seed's, written as this shape by `tools/busy-account/seed.ts` from the same commit as this build, each part's rows a JSON array of rows as the wire writes them.
        Object.entries((body as WholeBody).queries).map(([part, query]) => [
          part,
          JSON.parse(query.rows),
        ]),
      ),
    );

    return new Map(taskListOfLiveRows(rows, Date.now()).tasks.map((task) => [task.id, task]));
  });

  return taskSummaries;
}

async function taskReadMarked(request: Request, id: string): Promise<Response> {
  const { readMark } = Schema.decodeUnknownSync(taskUpdateRequestSchema)(await request.json());
  const summaries = await taskSummariesNow();
  const summary = summaries.get(id);

  if (readMark === undefined || summary === undefined) return new Response(null, { status: 404 });
  const marked = { ...summary, ...markedAs(readMark, summary, Date.now()) };
  summaries.set(id, marked);
  await wait(BUSY_RATE.ROUND_TRIP);

  return json(
    Schema.encodeSync(taskAnswerSchema)({
      task: { ...marked, description: UNWRITTEN_DESCRIPTION },
    }),
  );
}

function taskWrite(request: Request, url: URL): Promise<Response> | undefined {
  const id = TASK_WRITE_PATH.exec(url.pathname)?.[1];

  if (request.method !== HTTP_METHOD.PATCH || id === undefined) return undefined;

  return taskReadMarked(request, id);
}

function movedPart(name: string, rows: readonly unknown[], past: number) {
  const sync = { past: String(past), next: String(past + 1) };

  return {
    capability: "busy-account",
    queryFingerprint: name,
    expiresAt: 4_000_000_000_000,
    digest: `busy-${sync.next}`,
    rows: JSON.stringify(rows),
    sync,
    gone: [],
  };
}

async function tasksAnswer(url: URL, askedAt: number): Promise<Response> {
  const past = Number(url.searchParams.get(LIVE_POLL.SYNC));
  const page = url.searchParams.get(LIVE_POLL.PAGE);

  if (page !== null && page !== LIVE_FIRST_PAGE) return pageAnswer("tasks-pages", page, askedAt);

  if (past === BUSY_SYNC.TASKS_KEPT)
    return answered("tasks-delta.json", askedAt, BUSY_WAIT.TASKS_DELTA);

  if (!Number.isInteger(past) || past < BUSY_SYNC.TASKS_KEPT) {
    return page === null
      ? answeredAtRate("tasks-whole.json", askedAt)
      : pageAnswer("tasks-pages", null, askedAt);
  }

  await wait(BUSY_WAIT.AGENT_EVERY);
  // SAFETY: the file is the seed's, written as this shape by `tools/busy-account/seed.ts` from the same commit as this build, and each row in it was decoded by the build's own schemas as it was written.
  const agents = (await answerOnce("moving-agents.json")) as readonly WireRecord[];
  // SAFETY: the file is the seed's, written as this shape by `tools/busy-account/seed.ts` from the same commit as this build, and each row in it was decoded by the build's own schemas as it was written.
  const delta = (await answerOnce("tasks-delta.json")) as TasksDelta;
  const agent = agents[(past - BUSY_SYNC.TASKS_KEPT) % agents.length];

  return json({
    url: LIVE_POLL_URL,
    queries: {
      tasks: movedPart("tasks", [], past),
      agents: movedPart(
        "agents",
        agent === undefined ? [] : [{ ...agent, saidAt: Date.now() }],
        past,
      ),
      issues: movedPart("issues", [], past),
    },
    ...(delta.taskWorkspaces === undefined
      ? undefined
      : { taskWorkspaces: [...delta.taskWorkspaces] }),
  });
}

async function inboxAnswer(url: URL, askedAt: number): Promise<Response> {
  const past = Number(url.searchParams.get(LIVE_POLL.SYNC));
  const page = url.searchParams.get(LIVE_POLL.PAGE);
  const named = page !== null && page !== LIVE_FIRST_PAGE;
  const whole = named || !Number.isInteger(past) || past < BUSY_SYNC.INBOX;

  if (whole && page !== null) return pageAnswer("inbox-pages", named ? page : null, askedAt);

  if (whole) return wholeAnswer(askedAt, BUSY_WAIT.INBOX_WHOLE);

  await wait(BUSY_WAIT.INBOX_EVERY);
  // SAFETY: the file is the seed's, written as this shape by `tools/busy-account/seed.ts` from the same commit as this build, and each row in it was decoded by the build's own schemas as it was written.
  const moves = (await answerOnce("inbox-moves.json")) as readonly InboxMove[];
  const n = past - BUSY_SYNC.INBOX;
  const move = moves[n % moves.length];

  if (move === undefined) return new Response(null, { status: 404 });
  const at = Date.now();
  const writes = writtenNow();
  const fresh = [...writes].flatMap(([threadId, write]) => (write.carried ? [] : [threadId]));
  const carriedRows = await Promise.all(fresh.map((threadId) => threadRows(threadId)));

  for (const threadId of fresh) {
    const write = writes.get(threadId);

    if (write !== undefined) writes.set(threadId, { ...write, carried: true });
  }

  if (fresh.length > 0) keepWritten(writes);
  const id = `${String(move.message.id).slice(0, 24)}${(0x100000 + n).toString(16).padStart(12, "0")}`;

  return json({
    url: LIVE_POLL_URL,
    queries: {
      stamps: movedPart(
        "stamps",
        [
          ...carriedRows.flatMap((rows) => rows.stamps ?? []),
          {
            ...overWritten(move.stamp),
            updatedAt: at,
            messages: Number(move.stamp.messages) + 1 + Math.floor(n / moves.length),
          },
        ],
        past,
      ),
      items: movedPart(
        "items",
        [
          ...carriedRows.flatMap((rows) => rows.items ?? []),
          { ...overWritten(move.item), updatedAt: at },
        ],
        past,
      ),
      messages: movedPart(
        "messages",
        [
          ...carriedRows.flatMap((rows) => rows.messages ?? []),
          { ...move.message, id, createdAt: at },
        ],
        past,
      ),
      files: movedPart(
        "files",
        carriedRows.flatMap((rows) => rows.files ?? []),
        past,
      ),
    },
  });
}

let waitsAsked = 0;

function whatWaitsAnswer(url: URL, askedAt: number): Promise<Response> {
  waitsAsked += 1;

  const outside =
    url.searchParams.get(ACCOUNT_INBOX_OUTSIDE.QUERY) === ACCOUNT_INBOX_OUTSIDE.CARRY &&
    !url.searchParams.has(LIVE_POLL.AFTER);

  return answered(
    outside ? "what-waits-outside.json" : "what-waits.json",
    askedAt,
    waitsAsked === 1 ? BUSY_WAIT.WAITS_FIRST : BUSY_WAIT.WAITS_AGAIN,
  );
}

function taskRowsAnswer(id: string | null, askedAt: number): Promise<Response> {
  return id !== null && isLowercaseUuid(id)
    ? answered(`task-rows/${id}.json`, askedAt, BUSY_WAIT.TASK_ROWS)
    : Promise.resolve(new Response(null, { status: 404 }));
}

function busyAccountAnswer(request: Request): Promise<Response> | undefined {
  const url = new URL(request.url);
  const askedAt = performance.now();

  switch (url.pathname) {
    case HOSTED_SERVICE_PATH.LIVE_WORKSPACES:
      return Promise.resolve(new Response(null, { status: 404 }));
    case HOSTED_SERVICE_PATH.LIVE_INBOX_ITEMS:
      return inboxAnswer(url, askedAt);
    case HOSTED_SERVICE_PATH.LIVE_TASKS:
      return tasksAnswer(url, askedAt);
    case HOSTED_SERVICE_PATH.LIVE_INBOX:
      return whatWaitsAnswer(url, askedAt);
    case HOSTED_SERVICE_PATH.LIVE_TASK_ROWS:
      return taskRowsAnswer(url.searchParams.get("id"), askedAt);
    default:
      return inboxWrite(request, url) ?? taskWrite(request, url);
  }
}

export function busyAccountAnswers(
  answerFiles: BusyAnswerFiles,
): (request: Request) => Promise<Response> | undefined {
  files = answerFiles;

  return busyAccountAnswer;
}
