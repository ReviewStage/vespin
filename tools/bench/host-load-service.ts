import { parentPort, workerData } from "node:worker_threads";
import { Schema } from "effect";
import { ACCOUNT_PREFERENCES_READ } from "../../packages/features/src/account-preferences-live.js";
import { AGENT_TRANSCRIPT_READ } from "../../packages/features/src/agent-transcript-live.js";
import {
  AGENT_ARCHIVER,
  AGENT_BOUNDS,
  AGENT_BRIEF,
  AGENT_STATUS,
  MESSAGE_SENDER,
} from "../../packages/features/src/agent-wire.js";
import { INBOX_ITEMS_READ } from "../../packages/features/src/inbox-live.js";
import { INBOX_MESSAGE_AUTHOR, INBOX_STATUS } from "../../packages/features/src/inbox-wire.js";
import { type AnyLiveRead, LIVE_MODE } from "../../packages/features/src/live-read.js";
import { LIVE_POLL, LIVE_POLL_URL } from "../../packages/features/src/live-wire.js";
import { MANAGER_CHAT_AUTHOR } from "../../packages/features/src/manager-chat-live.js";
import {
  MANAGER_THREADS_PAGE,
  MANAGER_THREADS_READ,
} from "../../packages/features/src/manager-threads-live.js";
import { SIDEBAR_READ } from "../../packages/features/src/sidebar-live.js";
import { TASK_LIST_READ } from "../../packages/features/src/task-list-live.js";
import { TASK_PRIORITY, TASK_STATUS } from "../../packages/features/src/task-wire.js";
import { VIEW_CHOICES_READ } from "../../packages/features/src/view-choice-live.js";
import { WORKSPACES_READ } from "../../packages/features/src/workspace-live.js";
import { WORKSPACE_ROLE } from "../../packages/features/src/workspace-wire.js";
import type { AgentRow, PlanRow } from "../../packages/host/src/task-list-rows.js";
import { MESSAGE_ROLE, TURN_STATUS, type WireRecord } from "../../packages/wire/src/index.js";
import {
  SERVICE_HEARS,
  SERVICE_SAYS,
  type ServiceAsk,
  type ServiceMessage,
  type ServiceOptions,
} from "./host-load-wire.js";
import { NOW, SEED, seedRows } from "./host-seed.js";

const HOLD_MS = 25_000;

const UNAVAILABLE = 503;

const NOT_FOUND = 404;

const OK = 200;

const EXPIRES_AT = 4_000_000_000_000;

const CURSOR_START = "0:0";

const WINDOW = 100;

const ME = { userId: "user-dana", name: "Dana Scully" } as const;

const WORKSPACE_TEAM = "1b4e28ba-2fa1-41d2-883f-0016d3cca427";

const WORKSPACE_OWN = "6fa459ea-ee8a-4ca4-894e-db77e160355e";

const PATH = {
  NEWEST: /^\/api\/agents\/([^/]+)\/messages\/newest$/u,
  NOW: /^\/api\/agents\/([^/]+)\/messages$/u,
} as const;

const LOAD = {
  STREAM_MIN_MS: 100,
  STREAM_MAX_MS: 300,
  ROWS_EVERY_MS: 1_000,
  INBOX_EVERY_MS: 8_000,
  THREAD_EVERY_MS: 5_000,
  NEW_MESSAGE_CHANCE: 0.1,
} as const;

const WORDS =
  "the change keeps each row where the list drew it and moves only what the answer named so a window redraws less ".split(
    " ",
  );

const options: ServiceOptions = workerData;

function random(seed: number): () => number {
  let state = seed >>> 0;

  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;

    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296;
  };
}

const chance = random(7);

function between(low: number, high: number): number {
  return Math.floor(low + chance() * (high - low));
}

function prose(bytes: number): string {
  const words: string[] = [];
  let length = 0;

  while (length < bytes) {
    const word = WORDS[between(0, WORDS.length)] ?? "row";
    words.push(word);
    length += word.length + 1;
  }

  return words.join(" ");
}

function uuid(kind: number, index: number): string {
  const hex = (kind * 1_000_000 + index).toString(16).padStart(12, "0");

  return `5eed${kind.toString(16).padStart(4, "0")}-0000-4000-8000-${hex}`;
}

type Row = WireRecord;

interface SealedBeside {
  readonly digest?: string;
  readonly gone?: readonly string[];
  readonly sync?: { readonly past?: string; readonly next: string };
  readonly cursor?: { readonly past?: string; readonly next: string };
}

interface Sealed extends SealedBeside {
  readonly capability: string;
  readonly queryFingerprint: string;
  readonly expiresAt: number;
  readonly rows: readonly Row[];
}

interface LiveAnswer {
  readonly url: string;
  readonly queries: Readonly<Record<string, Sealed>>;
}

function sealed(name: string, rows: readonly Row[], extra: SealedBeside): Sealed {
  return {
    capability: "host-load",
    queryFingerprint: name,
    expiresAt: EXPIRES_AT,
    rows,
    ...extra,
  };
}

function encoded(read: AnyLiveRead, answer: LiveAnswer): string {
  return JSON.stringify(Schema.encodeUnknownSync(read.answer)(answer));
}

function checked(read: AnyLiveRead, body: string, written: Readonly<Record<string, number>>) {
  // SAFETY: an answer's decode holds each part's rows as an array, which the read's own answer schema confirms.
  const back = Schema.decodeUnknownSync(read.answer)(JSON.parse(body)) as {
    readonly queries: Readonly<Record<string, { readonly rows?: readonly Row[] }>>;
  };

  const carried = Object.fromEntries(
    Object.entries(back.queries).map(([part, query]) => [part, query.rows ?? []]),
  );

  // SAFETY: a read's rows decode holds each part as an array of its rows, which its own rows schema confirms.
  const rows = Schema.decodeUnknownSync(read.rows as Schema.Codec<unknown, unknown>)(
    carried,
  ) as Readonly<Record<string, readonly unknown[]>>;

  for (const [part, count] of Object.entries(written)) {
    if ((rows[part]?.length ?? 0) !== count) {
      throw new Error(
        `host-load: ${read.name}'s ${part} lost rows: ${rows[part]?.length}/${count}`,
      );
    }
  }
}

interface Held {
  readonly row: Row;
  readonly at: number;
}

class Waiters {
  readonly #waiting = new Set<() => void>();

  wake(): void {
    const woken = [...this.#waiting];
    this.#waiting.clear();
    queueMicrotask(() => {
      for (const one of woken) one();
    });
  }

  until(signal: AbortSignal): Promise<void> {
    return new Promise((resolve) => {
      const done = () => {
        clearTimeout(timer);
        this.#waiting.delete(done);
        signal.removeEventListener("abort", done);
        resolve();
      };

      const timer = setTimeout(done, HOLD_MS);
      this.#waiting.add(done);
      signal.addEventListener("abort", done, { once: true });
    });
  }
}

class DeltaTable {
  version = 1;
  readonly waiters = new Waiters();
  readonly #parts: ReadonlyMap<string, Map<string, Held>>;

  constructor(
    readonly read: AnyLiveRead,
    parts: readonly string[],
  ) {
    this.#parts = new Map(parts.map((part) => [part, new Map<string, Held>()]));
  }

  put(part: string, key: string, row: Row): void {
    this.#parts.get(part)?.set(key, { row, at: this.version + 1 });
  }

  moved(): void {
    this.version += 1;
    this.waiters.wake();
  }

  rows(part: string): readonly Row[] {
    return [...(this.#parts.get(part)?.values() ?? [])].map((held) => held.row);
  }

  whole(): string {
    const sync = { next: String(this.version) };

    return encoded(this.read, {
      url: LIVE_POLL_URL,
      queries: Object.fromEntries(
        [...this.#parts.keys()].map((part) => [
          part,
          sealed(part, this.rows(part), { sync, digest: `${part}-${this.version}` }),
        ]),
      ),
    });
  }

  since(past: number): string {
    const sync = { past: String(past), next: String(this.version) };

    return encoded(this.read, {
      url: LIVE_POLL_URL,
      queries: Object.fromEntries(
        [...this.#parts].map(([part, held]) => [
          part,
          sealed(
            part,
            [...held.values()].flatMap((one) => (one.at > past ? [one.row] : [])),
            { sync, gone: [], digest: `${part}-${this.version}` },
          ),
        ]),
      ),
    });
  }
}

type TranscriptPart = WireRecord;

interface Said {
  readonly id: string;
  readonly seq: number;
  readonly role: string;
  readonly parts: TranscriptPart[];
  readonly createdAt: number;
  at: number;
}

class Transcript {
  revision = 1;
  readonly waiters = new Waiters();
  readonly messages: Said[] = [];
  readonly conversationId: string;

  constructor(
    readonly agentId: string,
    readonly index: number,
    count: number,
  ) {
    this.conversationId = uuid(7, index);

    for (let seq = 1; seq <= count; seq += 1) this.say();
  }

  say(): void {
    const seq = this.messages.length + 1;
    const user = seq % 12 === 1;
    const tool = !user && seq % 3 === 0;

    const parts: TranscriptPart[] = user
      ? [{ type: "text", text: prose(between(60, 400)) }]
      : [
          { type: "text", text: prose(between(200, 3_000)) },
          ...(tool
            ? [
                {
                  type: "tool-bash",
                  toolCallId: `call-${this.index}-${seq}`,
                  state: "output-available",
                  input: { command: "pnpm exec vitest run" },
                  output: { stdout: prose(between(500, 4_000)) },
                },
              ]
            : []),
        ];

    this.messages.push({
      id: uuid(8, this.index * 100_000 + seq),
      seq,
      role: user ? MESSAGE_ROLE.USER : MESSAGE_ROLE.ASSISTANT,
      parts,
      createdAt: NOW + seq * 1_000,
      at: this.revision,
    });
  }

  stream(): void {
    const last = this.messages.at(-1);
    const text = last?.parts[0];

    if (
      last === undefined ||
      last.role === MESSAGE_ROLE.USER ||
      chance() < LOAD.NEW_MESSAGE_CHANCE
    ) {
      this.revision += 1;
      this.say();
    } else if (text !== undefined) {
      this.revision += 1;
      last.parts[0] = { ...text, text: `${String(text.text)} ${prose(between(20, 120))}` };
      last.at = this.revision;
    }

    this.waiters.wake();
  }

  #cursor(): string {
    return `${this.messages.length}:${this.revision}`;
  }

  #message(said: Said) {
    return {
      id: said.id,
      role: said.role,
      parts: said.parts,
      clientId: said.id,
      sentAt: said.createdAt,
      ...(said.role === MESSAGE_ROLE.ASSISTANT ? { startedAt: said.createdAt } : undefined),
    };
  }

  #standing() {
    return { status: AGENT_STATUS.RUNNING, title: `Transcript ${this.index}` };
  }

  newest(): string {
    const page = this.messages.slice(-AGENT_BOUNDS.NEWEST_PAGE);
    const lowest = page[0]?.seq ?? 1;

    return JSON.stringify({
      ...this.#standing(),
      messages: page.map((said) => this.#message(said)),
      cursor: this.#cursor(),
      ...(lowest > 1 ? { before: String(lowest) } : undefined),
    });
  }

  after(cursor: string): string {
    const [seq = "0", revision = "0"] = cursor.split(":");

    const matched = this.messages.filter(
      (said) => said.seq > Number(seq) || said.at > Number(revision),
    );

    const moved = matched.slice(0, AGENT_BOUNDS.MESSAGES_PAGE);
    const last = moved.at(-1);

    const through =
      matched.length > moved.length && last !== undefined
        ? `${last.seq}:${Math.max(Number(revision), ...moved.map((said) => said.at))}`
        : this.#cursor();

    return JSON.stringify({
      ...this.#standing(),
      messages: moved.map((said) => this.#message(said)),
      cursor: through,
      holds: false,
    });
  }

  #windowRow(said: Said) {
    const user = said.role === MESSAGE_ROLE.USER;

    return {
      id: said.id,
      seq: said.seq,
      clientId: said.id,
      turnId: uuid(9, this.index * 100_000 + said.seq),
      role: said.role,
      partCount: said.parts.length,
      metadata: null,
      placedAt: said.createdAt,
      finishedAt: null,
      sender: user ? MESSAGE_SENDER.MEMBER : null,
      senderName: null,
      senderModel: null,
      memberId: user ? ME.userId : null,
      memberName: user ? ME.name : null,
      agentId: null,
      agentTaskId: null,
      journalId: null,
      afterStep: null,
      turnStartedAt: said.createdAt,
      turnStatus: "completed",
      turnModel: null,
      turnEffort: null,
      turnUsage: null,
      turnFailure: null,
      turnFastRefused: null,
    };
  }

  live(cursor: string): string {
    const past = cursor === CURSOR_START ? undefined : Number(cursor);
    const shown = this.messages.slice(-WINDOW);
    const moved = past === undefined ? shown : shown.filter((said) => said.at > past);

    const window = {
      ...(past === undefined ? undefined : { past: cursor }),
      next: String(this.revision),
    };

    const digest = `t-${this.revision}`;

    return encoded(AGENT_TRANSCRIPT_READ, {
      url: LIVE_POLL_URL,
      queries: {
        turns: sealed(
          "turns",
          [{ status: TURN_STATUS.RUNNING, rows: 1, stopped: 0, changedAt: NOW }],
          { digest },
        ),
        conversation: sealed(
          "conversation",
          [{ id: this.conversationId, title: `Transcript ${this.index}`, revision: this.revision }],
          { digest },
        ),
        agent: sealed("agent", [{ id: this.agentId, title: `Transcript ${this.index}` }], {
          digest,
        }),
        workers: sealed("workers", [], { digest }),
        window: sealed(
          "window",
          moved.map((said) => this.#windowRow(said)),
          { cursor: window },
        ),
        windowParts: sealed(
          "windowParts",
          moved.flatMap((said) =>
            said.parts.map((part, index) => ({
              messageId: said.id,
              index,
              part,
              cutField: null,
              bytes: null,
              head: null,
              tail: null,
            })),
          ),
          { cursor: window },
        ),
      },
    });
  }
}

const constants = {
  agentArchiver: AGENT_ARCHIVER,
  agentBrief: AGENT_BRIEF,
  taskPriority: TASK_PRIORITY,
  taskStatus: TASK_STATUS,
};

const seeded = seedRows(constants, 5_400);
const tasks = new DeltaTable(TASK_LIST_READ, ["tasks", "agents"]);

for (const plan of seeded.plans) tasks.put("tasks", plan.id, plan);

for (const agent of seeded.agents) tasks.put("agents", agent.id, agent);

const followedAgents = seeded.agents
  .filter((agent) => agent.archivedAt === null && agent.taskId !== null)
  .slice(0, options.transcripts);

const transcripts = new Map(
  followedAgents.map((agent, index) => {
    const span = Math.max(1, followedAgents.length - 1);

    const count = Math.round(
      options.minMessages + ((options.maxMessages - options.minMessages) * index) / span,
    );

    return [agent.id, new Transcript(agent.id, index, count)] as const;
  }),
);

const inbox = new DeltaTable(INBOX_ITEMS_READ, ["stamps", "items", "messages", "files"]);
let inboxCount = 0;

function inboxArrives(): void {
  const n = inboxCount;
  inboxCount += 1;
  const agent = seeded.agents[n % 400];
  const id = uuid(10, n);
  const at = NOW + n * 60_000;

  const thread = [0, 1].map((m) => ({
    id: uuid(11, n * 10 + m),
    itemId: id,
    author: m === 0 ? INBOX_MESSAGE_AUTHOR.AGENT : INBOX_MESSAGE_AUTHOR.MEMBER,
    userId: m === 0 ? null : ME.userId,
    name: m === 0 ? null : ME.name,
    text: prose(between(120, 600)),
    ask: null,
    answers: null,
    clientKey: null,
    createdAt: at + m,
  }));

  inbox.put("stamps", id, {
    id,
    taskId: agent?.taskId ?? null,
    agentId: agent?.id ?? uuid(2, 0),
    revision: 1,
    version: 1,
    status: INBOX_STATUS.OPEN,
    updatedAt: at,
    unread: true,
    waitsOn: ME.userId,
    messages: thread.length,
  });
  inbox.put("items", id, {
    id,
    agentId: agent?.id ?? uuid(2, 0),
    key: `ask-${n}`,
    revision: 1,
    version: 1,
    title: prose(40),
    needsReply: n % 3 === 0,
    status: INBOX_STATUS.OPEN,
    postedAt: at,
    updatedAt: at,
    startedBy: ME.userId,
    startedByName: ME.name,
    waitsOn: ME.userId,
    waitsOnName: ME.name,
    answeredBy: null,
    answeredByName: null,
    closedReason: null,
    closedBy: null,
    closedByName: null,
    openAskMessageId: null,
    settledAt: null,
    unread: true,
  });

  for (const message of thread) inbox.put("messages", message.id, message);
}

for (let n = 0; n < options.inboxItems; n += 1) inboxArrives();

const managers = seeded.agents.filter((agent) => agent.archivedAt === null).slice(0, 5);
const threads = new DeltaTable(MANAGER_THREADS_READ, ["threads", "messages"]);
let managerSeq = 0;

function managerSays(agent: AgentRow, root: string | null): string {
  managerSeq += 1;
  const id = uuid(12, managerSeq);
  const person = managerSeq % 2 === 0;

  threads.put("messages", id, {
    agentId: agent.id,
    id,
    seq: managerSeq,
    clientKey: `key-${managerSeq}`,
    authorKind: person ? MANAGER_CHAT_AUTHOR.PERSON : MANAGER_CHAT_AUTHOR.AGENT,
    authorUserId: person ? ME.userId : null,
    authorName: person ? ME.name : "Manager",
    text: prose(between(80, 700)),
    attachments: [],
    threadRoot: root,
    broadcast: false,
    turnId: null,
    lineId: null,
    createdAt: NOW + managerSeq * 1_000,
    editedAt: null,
  });

  return id;
}

interface Thread {
  readonly agent: AgentRow;
  readonly rootId: string;
  readonly rootSeq: number;
  replies: number;
}

const standingThreads: Thread[] = [];

function threadMoved(thread: Thread): void {
  threads.put("threads", String(thread.rootSeq), {
    agentId: thread.agent.id,
    rootId: thread.rootId,
    rootSeq: thread.rootSeq,
    latestSeq: managerSeq,
    replyCount: thread.replies,
    managerTitle: thread.agent.title,
    managerFace: null,
    lastActivityAt: NOW + managerSeq * 1_000,
    unread: false,
    readThrough: null,
    markedUnread: false,
    remindAt: null,
    remindThrough: null,
  });
}

for (let n = 0; n < options.managerThreads; n += 1) {
  const agent = managers[n % managers.length];

  if (agent === undefined) break;
  const rootId = managerSays(agent, null);
  const thread: Thread = { agent, rootId, rootSeq: managerSeq, replies: 0 };

  for (let reply = 0; reply < 3; reply += 1) {
    managerSays(agent, rootId);
    thread.replies += 1;
  }

  standingThreads.push(thread);
  threadMoved(thread);
}

function threadsAnswer(): string {
  const shown = threads
    .rows("threads")
    .toSorted(
      (one, other) =>
        // SAFETY: every thread row is written by `threadMoved` with its `latestSeq`.
        (other as { latestSeq: number }).latestSeq - (one as { latestSeq: number }).latestSeq,
    )
    .slice(0, MANAGER_THREADS_PAGE);

  // SAFETY: every thread row is written by `threadMoved` with its `rootId`.
  const roots = new Set(shown.map((row) => (row as { rootId: string }).rootId));

  const messages = threads.rows("messages").filter((row) => {
    // SAFETY: every message row is written by `managerSays` with its id and its thread's root.
    const message = row as { id: string; threadRoot: string | null };

    return roots.has(message.threadRoot ?? message.id);
  });

  const digest = `m-${threads.version}`;

  return encoded(MANAGER_THREADS_READ, {
    url: LIVE_POLL_URL,
    queries: {
      threads: sealed("threads", shown, { digest }),
      messages: sealed("messages", messages, { digest }),
    },
  });
}

const WORKSPACE_ROWS = [
  { id: WORKSPACE_TEAM, name: "Bench team", slug: "bench-team", own: false, personal: false },
  { id: WORKSPACE_OWN, name: "Dana", slug: "dana", own: true, personal: true },
].map((workspace) => ({
  ...workspace,
  role: WORKSPACE_ROLE.OWNER,
  memberCount: 3,
  photoVersion: null,
  ownerImage: null,
}));

function emptyAnswer(read: AnyLiveRead, filled: Readonly<Record<string, readonly Row[]>> = {}) {
  const extra =
    read.mode === LIVE_MODE.DELTA ? { sync: { next: "1" }, digest: "e-1" } : { digest: "e-1" };

  return encoded(read, {
    url: LIVE_POLL_URL,
    queries: Object.fromEntries(
      Object.keys(read.parts).map((part) => [part, sealed(part, filled[part] ?? [], extra)]),
    ),
  });
}

const STANDING_EMPTY = new Map<string, string>();

for (const [read, filled] of [
  [WORKSPACES_READ, { workspaces: WORKSPACE_ROWS }],
  [SIDEBAR_READ, {}],
  [ACCOUNT_PREFERENCES_READ, {}],
  [VIEW_CHOICES_READ, {}],
] as const) {
  try {
    STANDING_EMPTY.set(read.path, emptyAnswer(read, filled));
  } catch {
    STANDING_EMPTY.set(read.path, "");
  }
}

checked(TASK_LIST_READ, tasks.whole(), {
  tasks: seeded.plans.length,
  agents: seeded.agents.length,
});

checked(INBOX_ITEMS_READ, inbox.whole(), {
  stamps: options.inboxItems,
  items: options.inboxItems,
  messages: options.inboxItems * 2,
});

checked(MANAGER_THREADS_READ, threadsAnswer(), {
  threads: Math.min(options.managerThreads, MANAGER_THREADS_PAGE),
});

for (const transcript of transcripts.values()) {
  checked(AGENT_TRANSCRIPT_READ, transcript.live(CURSOR_START), {
    window: Math.min(WINDOW, transcript.messages.length),
  });
}

const counts = new Map<string, number>();
const inFlight = new Map<number, AbortController>();

function counted(path: string): void {
  const kind = path.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/gu, ":id");
  counts.set(kind, (counts.get(kind) ?? 0) + 1);
}

async function heldDelta(table: DeltaTable, url: URL, signal: AbortSignal): Promise<string> {
  const sync = url.searchParams.get(LIVE_POLL.SYNC);

  if (sync === null || !/^\d+$/u.test(sync)) return table.whole();
  const past = Number(sync);

  if (past === table.version && url.searchParams.get(LIVE_POLL.QUERY) === LIVE_POLL.ON) {
    await table.waiters.until(signal);
  }

  return table.since(past);
}

async function heldThreads(url: URL, signal: AbortSignal): Promise<string> {
  if (url.searchParams.has("before")) {
    return encoded(MANAGER_THREADS_READ, {
      url: LIVE_POLL_URL,
      queries: {
        threads: sealed("threads", [], { digest: "older" }),
        messages: sealed("messages", [], { digest: "older" }),
      },
    });
  }

  const after = url.searchParams.get(LIVE_POLL.AFTER);

  if (after?.includes(`m-${threads.version}`) === true) await threads.waiters.until(signal);

  return threadsAnswer();
}

async function heldTranscript(url: URL, signal: AbortSignal): Promise<string | undefined> {
  const transcript = transcripts.get(url.searchParams.get("id") ?? "");

  if (transcript === undefined) return undefined;
  const cursor = url.searchParams.get(LIVE_POLL.CURSOR) ?? CURSOR_START;

  if (
    cursor === String(transcript.revision) &&
    url.searchParams.get(LIVE_POLL.QUERY) === LIVE_POLL.ON
  ) {
    await transcript.waiters.until(signal);
  }

  return transcript.live(cursor);
}

async function heldStanding(url: URL, signal: AbortSignal, body: string): Promise<string> {
  if (url.searchParams.get(LIVE_POLL.QUERY) === LIVE_POLL.ON) {
    await new Waiters().until(signal);
  }

  return body;
}

async function answerOf(url: URL, signal: AbortSignal): Promise<string | undefined> {
  const standing = STANDING_EMPTY.get(url.pathname);
  const newest = PATH.NEWEST.exec(url.pathname)?.[1];
  const now = PATH.NOW.exec(url.pathname)?.[1];

  if (newest !== undefined) return transcripts.get(newest)?.newest();

  if (now !== undefined) {
    return transcripts.get(now)?.after(url.searchParams.get(LIVE_POLL.AFTER) ?? CURSOR_START);
  }

  switch (url.pathname) {
    case TASK_LIST_READ.path:
      return heldDelta(tasks, url, signal);
    case INBOX_ITEMS_READ.path:
      return heldDelta(inbox, url, signal);
    case MANAGER_THREADS_READ.path:
      return heldThreads(url, signal);
    case AGENT_TRANSCRIPT_READ.path:
      return heldTranscript(url, signal);
    default:
      return standing === undefined || standing === ""
        ? undefined
        : heldStanding(url, signal, standing);
  }
}

function say(message: ServiceMessage): void {
  parentPort?.postMessage(message);
}

async function asked(id: number, address: string): Promise<void> {
  const url = new URL(address);
  const controller = new AbortController();
  inFlight.set(id, controller);
  counted(url.pathname);

  try {
    const body = await answerOf(url, controller.signal);

    const known =
      transcripts.has(url.searchParams.get("id") ?? "") ||
      !url.pathname.includes("agent-transcript");

    const status = body === undefined ? (known ? UNAVAILABLE : NOT_FOUND) : OK;
    say({ kind: SERVICE_SAYS.ANSWER, id, status, body: body ?? "" });
  } finally {
    inFlight.delete(id);
  }
}

const streaming = [...transcripts.values()].slice(0, options.streaming);
const timers = new Set<NodeJS.Timeout>();
let rowTick = 0;

function every(ms: () => number, act: () => void): void {
  const next = () => {
    const timer = setTimeout(() => {
      timers.delete(timer);
      act();
      next();
    }, ms());

    timers.add(timer);
  };

  next();
}

function rowsMove(): void {
  rowTick += 1;
  const at = NOW + 3_600_000 + rowTick * 1_000;

  for (const transcript of streaming) {
    const agent = seeded.agents.find((one) => one.id === transcript.agentId);

    if (agent !== undefined) {
      tasks.put("agents", agent.id, {
        ...agent,
        saidAt: at,
        lastSettledAt: at,
        settledAt: rowTick % 2 === 0 ? at : null,
      });
    }
  }

  const plan: PlanRow | undefined = seeded.plans[rowTick % SEED.OPEN_PLANS];

  if (plan !== undefined) tasks.put("tasks", plan.id, { ...plan, updatedAt: at });
  tasks.moved();
}

function threadReplies(): void {
  const thread = standingThreads[between(0, standingThreads.length)];

  if (thread === undefined) return;
  managerSays(thread.agent, thread.rootId);
  thread.replies += 1;
  threadMoved(thread);
  threads.moved();
}

function load(on: boolean): void {
  if (!on) {
    for (const timer of timers) clearTimeout(timer);
    timers.clear();

    return;
  }

  for (const transcript of streaming) {
    every(
      () => between(LOAD.STREAM_MIN_MS, LOAD.STREAM_MAX_MS),
      () => transcript.stream(),
    );
  }

  every(() => LOAD.ROWS_EVERY_MS, rowsMove);
  every(
    () => LOAD.INBOX_EVERY_MS,
    () => {
      inboxArrives();
      inbox.moved();
    },
  );
  every(() => LOAD.THREAD_EVERY_MS, threadReplies);
}

parentPort?.on("message", (message: ServiceAsk) => {
  switch (message.kind) {
    case SERVICE_HEARS.ASK:
      void asked(message.id, message.url);
      break;
    case SERVICE_HEARS.CANCEL:
      inFlight.get(message.id)?.abort();
      break;
    case SERVICE_HEARS.LOAD:
      load(message.on);
      break;
    case SERVICE_HEARS.COUNTS:
      say({
        kind: SERVICE_SAYS.LOADED,
        counts: Object.fromEntries(counts),
        messages: [...transcripts.values()].map((transcript) => transcript.messages.length),
      });
      break;
  }
});

for (const table of [tasks, inbox, threads]) table.moved();

say({ kind: SERVICE_SAYS.READY, followed: [...transcripts.keys()] });
