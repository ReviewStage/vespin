import { INBOX_SCOPE_KIND } from "./agent-view.js";
import type { FromMessage } from "./agent-wire.js";

export const MADE_LEAD_WORDS = "Started";
export const MADE_LINES_BEFORE_MORE = 4;

export const MADE_KIND = {
  TASK: "task",
  AGENT: "agent",
  PULL_REQUEST: "pullRequest",
  THREAD: "thread",
} as const;

export const MADE_TREE = {
  NESTED: "nested",
  FLAT: "flat",
} as const;

type MadeTree = (typeof MADE_TREE)[keyof typeof MADE_TREE];

export type MadeThing =
  | {
      readonly kind: typeof MADE_KIND.TASK;
      readonly taskId: string;
      readonly workspaceId: string;
      readonly under?: readonly MadeThing[];
    }
  | {
      readonly kind: typeof MADE_KIND.AGENT;
      readonly agentId: string;
      readonly workspaceId: string;
      readonly under?: readonly MadeThing[];
    }
  | { readonly kind: typeof MADE_KIND.PULL_REQUEST; readonly url: string }
  | {
      readonly kind: typeof MADE_KIND.THREAD;
      readonly itemId: string;
      readonly title: string;
      readonly agentId: string;
      readonly taskId: string | null;
      readonly workspaceId: string;
    };

type MadeLeaf = Extract<
  MadeThing,
  { readonly kind: typeof MADE_KIND.PULL_REQUEST | typeof MADE_KIND.THREAD }
>;

type MadeHolder = Exclude<MadeThing, MadeLeaf>;

export type MessagesMade = ReadonlyMap<string, readonly MadeThing[]>;

interface MadeRow {
  readonly id: string;
  readonly workspaceId: string;
  readonly createdAt: number;
  readonly fromMessage?: FromMessage | undefined;
}

export interface MadeTaskRow extends MadeRow {
  readonly parentTaskId?: string | undefined;
  readonly creatorAgentId?: string | undefined;
}

export interface MadeAgentRow extends MadeRow {
  readonly taskId: string | null;
  readonly startedByAgentId?: string | undefined;
}

export interface MadeThreadRow extends MadeRow {
  readonly title: string;
  readonly agentId: string;
  readonly taskId: string | null;
}

export interface MadePullRequest {
  readonly url: string;
  readonly agentId: string | undefined;
  readonly taskId: string | null;
}

export interface MessageMadeRows {
  readonly managerId: string;
  readonly rolled?: boolean;
  readonly tree?: MadeTree;
  readonly tasks: readonly MadeTaskRow[];
  readonly agents: readonly MadeAgentRow[];
  readonly pullRequests: readonly MadePullRequest[];
  readonly threads?: readonly MadeThreadRow[];
}

export const NOTHING_MADE: MessagesMade = new Map();

interface Chat {
  readonly tasks: Map<string, MadeTaskRow>;
  readonly agents: Map<string, MadeAgentRow>;
}

type Subject =
  | { readonly kind: typeof MADE_KIND.TASK; readonly row: MadeTaskRow }
  | { readonly kind: typeof MADE_KIND.AGENT; readonly row: MadeAgentRow };

function oldestFirst(a: MadeRow, b: MadeRow): number {
  if (a.createdAt !== b.createdAt) return a.createdAt - b.createdAt;

  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

function chatOf(row: MadeRow, rows: MessageMadeRows): string | undefined {
  const from = row.fromMessage?.agentId === rows.managerId ? row.fromMessage : undefined;

  return rows.rolled === true ? (from?.threadRoot ?? from?.chatId) : from?.chatId;
}

function chatsOf(rows: MessageMadeRows): ReadonlyMap<string, Chat> {
  const chats = new Map<string, Chat>();

  const chatAt = (chatId: string): Chat => {
    const held = chats.get(chatId) ?? { tasks: new Map(), agents: new Map() };

    chats.set(chatId, held);

    return held;
  };

  for (const task of rows.tasks.toSorted(oldestFirst)) {
    const chatId = chatOf(task, rows);

    if (chatId !== undefined) chatAt(chatId).tasks.set(task.id, task);
  }

  for (const agent of rows.agents.toSorted(oldestFirst)) {
    const chatId = chatOf(agent, rows);

    if (chatId !== undefined) chatAt(chatId).agents.set(agent.id, agent);
  }

  return chats;
}

function taskIn(chat: Chat, taskId: string | null | undefined): Subject | undefined {
  const row = taskId == null ? undefined : chat.tasks.get(taskId);

  return row === undefined ? undefined : { kind: MADE_KIND.TASK, row };
}

function agentIn(chat: Chat, agentId: string | undefined): Subject | undefined {
  const row = agentId === undefined ? undefined : chat.agents.get(agentId);

  return row === undefined ? undefined : { kind: MADE_KIND.AGENT, row };
}

function isWorker(chat: Chat, agent: MadeAgentRow): boolean {
  return agentIn(chat, agent.startedByAgentId) !== undefined;
}

function aboveOf(chat: Chat, subject: Subject): Subject | undefined {
  if (subject.kind === MADE_KIND.TASK) {
    return taskIn(chat, subject.row.parentTaskId) ?? agentIn(chat, subject.row.creatorAgentId);
  }

  return agentIn(chat, subject.row.startedByAgentId) ?? taskIn(chat, subject.row.taskId);
}

function isTopTask(chat: Chat, subject: Subject): boolean {
  return subject.kind === MADE_KIND.TASK && taskIn(chat, subject.row.parentTaskId) === undefined;
}

function cycleHostOf(chat: Chat, met: Subject, cycle: readonly Subject[]): Subject {
  const oldest = cycle.toSorted((a, b) => oldestFirst(a.row, b.row));

  return oldest.find((subject) => isTopTask(chat, subject)) ?? oldest[0] ?? met;
}

function hostOf(chat: Chat, subject: Subject): Subject {
  const path: Subject[] = [subject];
  const at = new Map<string, number>([[subject.row.id, 0]]);

  for (let above = aboveOf(chat, subject); above !== undefined; above = aboveOf(chat, above)) {
    const met = at.get(above.row.id);

    if (met !== undefined) return cycleHostOf(chat, above, path.slice(met));
    at.set(above.row.id, path.length);
    path.push(above);
  }

  return path[path.length - 1] ?? subject;
}

function isShown(chat: Chat, subject: Subject, host: Subject): boolean {
  return (
    host.row.id === subject.row.id || subject.kind === MADE_KIND.TASK || isWorker(chat, subject.row)
  );
}

function nestAboveOf(chat: Chat, subject: Subject): Subject | undefined {
  if (subject.kind === MADE_KIND.TASK) {
    return taskIn(chat, subject.row.parentTaskId) ?? agentIn(chat, subject.row.creatorAgentId);
  }

  return taskIn(chat, subject.row.taskId) ?? agentIn(chat, subject.row.startedByAgentId);
}

function shownAboveOf(chat: Chat, subject: Subject, tree: MadeTree): Subject {
  const host = hostOf(chat, subject);

  if (tree === MADE_TREE.FLAT) return host;
  const seen = new Set<string>([subject.row.id]);

  for (let above = nestAboveOf(chat, subject); above !== undefined; ) {
    if (seen.has(above.row.id) || hostOf(chat, above).row.id !== host.row.id) return host;

    if (isShown(chat, above, hostOf(chat, above))) return above;
    seen.add(above.row.id);
    above = nestAboveOf(chat, above);
  }

  return host;
}

function reachesHost(
  parents: ReadonlyMap<string, Subject>,
  subject: Subject,
  host: Subject,
): boolean {
  let at: Subject | undefined = subject;

  for (let steps = 0; at !== undefined && steps <= parents.size; steps++) {
    if (at.row.id === host.row.id) return true;
    at = parents.get(at.row.id);
  }

  return false;
}

function madeOf(subject: Subject, under: readonly MadeThing[]): MadeThing {
  const more = under.length === 0 ? undefined : { under };

  return subject.kind === MADE_KIND.TASK
    ? {
        kind: MADE_KIND.TASK,
        taskId: subject.row.id,
        workspaceId: subject.row.workspaceId,
        ...more,
      }
    : {
        kind: MADE_KIND.AGENT,
        agentId: subject.row.id,
        workspaceId: subject.row.workspaceId,
        ...more,
      };
}

function chipsOf(chat: Chat, tree: MadeTree): MadeThing[] {
  const subjects: readonly Subject[] = [
    ...[...chat.tasks.values()].map((row) => ({ kind: MADE_KIND.TASK, row }) as const),
    ...[...chat.agents.values()].map((row) => ({ kind: MADE_KIND.AGENT, row }) as const),
  ].toSorted((a, b) => oldestFirst(a.row, b.row));

  const tops: Subject[] = [];
  const parents = new Map<string, Subject>();
  const hosts = new Map<string, Subject>();

  for (const subject of subjects) {
    const host = hostOf(chat, subject);

    hosts.set(subject.row.id, host);

    if (host.row.id === subject.row.id) tops.push(subject);
    else if (isShown(chat, subject, host))
      parents.set(subject.row.id, shownAboveOf(chat, subject, tree));
  }

  const children = new Map<string, Subject[]>();

  for (const subject of subjects) {
    const parent = parents.get(subject.row.id);
    const host = hosts.get(subject.row.id);

    if (parent === undefined || host === undefined) continue;
    const at = reachesHost(parents, subject, host) ? parent : host;
    const held = children.get(at.row.id) ?? [];

    held.push(subject);
    children.set(at.row.id, held);
  }

  const build = (subject: Subject): MadeThing =>
    madeOf(subject, (children.get(subject.row.id) ?? []).map(build));

  return tops
    .toSorted((a, b) =>
      a.kind === b.kind ? oldestFirst(a.row, b.row) : a.kind === MADE_KIND.TASK ? -1 : 1,
    )
    .map(build);
}

function chatsOfPullRequest(
  pullRequest: MadePullRequest,
  agentChats: ReadonlyMap<string, string>,
  taskChats: ReadonlyMap<string, string>,
): ReadonlySet<string> {
  const chats = [
    pullRequest.agentId === undefined ? undefined : agentChats.get(pullRequest.agentId),
    pullRequest.taskId === null ? undefined : taskChats.get(pullRequest.taskId),
  ];

  return new Set(chats.filter((chatId) => chatId !== undefined));
}

interface PlacedLeaf {
  readonly chip: MadeLeaf;
  readonly agentId: string | undefined;
  readonly taskId: string | null;
}

function isLeaf(thing: MadeThing): thing is MadeLeaf {
  return thing.kind === MADE_KIND.PULL_REQUEST || thing.kind === MADE_KIND.THREAD;
}

function holderId(thing: MadeHolder): string {
  return thing.kind === MADE_KIND.TASK ? thing.taskId : thing.agentId;
}

function drawnIds(things: readonly MadeThing[], ids: Set<string>): ReadonlySet<string> {
  for (const thing of things) {
    if (isLeaf(thing)) continue;
    ids.add(holderId(thing));
    drawnIds(thing.under ?? [], ids);
  }

  return ids;
}

function anchorOf(leaf: PlacedLeaf, drawn: ReadonlySet<string>): string | undefined {
  if (leaf.agentId !== undefined && drawn.has(leaf.agentId)) return leaf.agentId;

  return leaf.taskId !== null && drawn.has(leaf.taskId) ? leaf.taskId : undefined;
}

function withLeaves(
  things: readonly MadeThing[],
  anchored: ReadonlyMap<string, readonly MadeThing[]>,
): readonly MadeThing[] {
  return things.map((thing) => {
    if (isLeaf(thing)) return thing;

    const under = [
      ...(anchored.get(holderId(thing)) ?? []),
      ...withLeaves(thing.under ?? [], anchored),
    ];

    return under.length === 0 ? thing : { ...thing, under };
  });
}

function placedLeaves(
  chips: readonly MadeThing[],
  leaves: readonly PlacedLeaf[],
): readonly MadeThing[] {
  const drawn = drawnIds(chips, new Set());
  const anchored = new Map<string, MadeThing[]>();
  const loose: MadeThing[] = [];

  for (const leaf of leaves) {
    const anchor = anchorOf(leaf, drawn);

    if (anchor === undefined) loose.push(leaf.chip);
    else anchored.set(anchor, [...(anchored.get(anchor) ?? []), leaf.chip]);
  }

  return [...withLeaves(chips, anchored), ...loose];
}

function pullRequestLeaf(pullRequest: MadePullRequest): PlacedLeaf {
  return {
    chip: { kind: MADE_KIND.PULL_REQUEST, url: pullRequest.url },
    agentId: pullRequest.agentId,
    taskId: pullRequest.taskId,
  };
}

function threadLeaf(thread: MadeThreadRow): PlacedLeaf {
  return {
    chip: {
      kind: MADE_KIND.THREAD,
      itemId: thread.id,
      title: thread.title,
      agentId: thread.agentId,
      taskId: thread.taskId,
      workspaceId: thread.workspaceId,
    },
    agentId: thread.agentId,
    taskId: thread.taskId,
  };
}

function leavesOf(
  rows: MessageMadeRows,
  agentChats: ReadonlyMap<string, string>,
  taskChats: ReadonlyMap<string, string>,
): ReadonlyMap<string, readonly PlacedLeaf[]> {
  const leaves = new Map<string, PlacedLeaf[]>();
  const placed = new Map<string, Set<string>>();

  const add = (chatId: string, key: string, leaf: PlacedLeaf) => {
    const keys = placed.get(chatId) ?? new Set<string>();

    if (keys.has(key)) return;
    keys.add(key);
    placed.set(chatId, keys);
    leaves.set(chatId, [...(leaves.get(chatId) ?? []), leaf]);
  };

  for (const pullRequest of rows.pullRequests) {
    for (const chatId of chatsOfPullRequest(pullRequest, agentChats, taskChats)) {
      add(chatId, pullRequest.url, pullRequestLeaf(pullRequest));
    }
  }

  for (const thread of (rows.threads ?? []).toSorted(oldestFirst)) {
    const chatId = chatOf(thread, rows);

    if (chatId !== undefined) add(chatId, thread.id, threadLeaf(thread));
  }

  return leaves;
}

export function messagesMade(rows: MessageMadeRows): MessagesMade {
  const chats = chatsOf(rows);
  const taskChats = new Map<string, string>();
  const agentChats = new Map<string, string>();

  for (const [chatId, chat] of chats) {
    for (const taskId of chat.tasks.keys()) taskChats.set(taskId, chatId);

    for (const agentId of chat.agents.keys()) agentChats.set(agentId, chatId);
  }

  const leaves = leavesOf(rows, agentChats, taskChats);
  const made = new Map<string, readonly MadeThing[]>();

  for (const chatId of new Set([...chats.keys(), ...leaves.keys()])) {
    const chat = chats.get(chatId);
    const chips = chat === undefined ? [] : chipsOf(chat, rows.tree ?? MADE_TREE.NESTED);
    const placed = placedLeaves(chips, leaves.get(chatId) ?? []);

    if (placed.length > 0) made.set(chatId, placed);
  }

  return made.size === 0 ? NOTHING_MADE : made;
}

export interface MadeLine {
  readonly thing: MadeThing;
  readonly follows: readonly MadeThing[];
}

function linesOf(thing: MadeThing, drawn: (thing: MadeThing) => boolean): readonly MadeLine[] {
  if (isLeaf(thing)) return drawn(thing) ? [{ thing, follows: [] }] : [];
  const under = thing.under ?? [];
  const leaves = under.filter((each) => isLeaf(each) && drawn(each));
  const nested = under.filter((each) => !isLeaf(each)).flatMap((each) => linesOf(each, drawn));

  if (drawn(thing)) return [{ thing, follows: leaves }, ...nested];

  return [...leaves.map((leaf) => ({ thing: leaf, follows: [] })), ...nested];
}

export function madeLines(
  made: readonly MadeThing[],
  drawn: (thing: MadeThing) => boolean,
): readonly MadeLine[] {
  return made.flatMap((thing) => linesOf(thing, drawn));
}

const KIND_ORDER = [
  MADE_KIND.TASK,
  MADE_KIND.AGENT,
  MADE_KIND.PULL_REQUEST,
  MADE_KIND.THREAD,
] as const;

const KIND_COUNT_WORDS = {
  [MADE_KIND.TASK]: { one: "task", many: "tasks" },
  [MADE_KIND.AGENT]: { one: "agent", many: "agents" },
  [MADE_KIND.PULL_REQUEST]: { one: "PR", many: "PRs" },
  [MADE_KIND.THREAD]: { one: "ask", many: "asks" },
} as const satisfies Record<MadeThing["kind"], { one: string; many: string }>;

export function madeCountsWords(every: readonly MadeThing[]): string {
  return KIND_ORDER.flatMap((kind) => {
    const count = every.filter((thing) => thing.kind === kind).length;
    const words = KIND_COUNT_WORDS[kind];

    return count === 0 ? [] : [`${count} ${count === 1 ? words.one : words.many}`];
  }).join(", ");
}

export interface MadeThreadSource {
  readonly id: string;
  readonly title: string;
  readonly postedAt: number;
  readonly fromMessage?: FromMessage | undefined;
  readonly agentId: string;
  readonly taskId: string | null;
}

type PostedThread = Omit<MadeThreadSource, "taskId">;

interface PostedThreads {
  readonly [INBOX_SCOPE_KIND.TASK]: Readonly<Record<string, readonly PostedThread[]>>;
  readonly agents?: Readonly<Record<string, readonly PostedThread[]>>;
}

const NO_THREADS: readonly MadeThreadSource[] = [];

export function madeThreadsAmong(
  rows: readonly MadeThreadSource[],
  managerId: string,
): readonly MadeThreadSource[] {
  const threads = rows.filter((row) => row.fromMessage?.agentId === managerId);

  return threads.length === 0 ? NO_THREADS : threads;
}

export function madeThreadsIn(
  posted: PostedThreads | undefined,
  managerId: string | undefined,
): readonly MadeThreadSource[] {
  if (posted === undefined || managerId === undefined) return NO_THREADS;

  const placed = (items: readonly PostedThread[], taskId: string | null) =>
    items.flatMap((item) => (item.fromMessage?.agentId === managerId ? [{ ...item, taskId }] : []));

  const threads = [
    ...Object.entries(posted[INBOX_SCOPE_KIND.TASK]).flatMap(([taskId, items]) =>
      placed(items, taskId),
    ),
    ...Object.values(posted.agents ?? {}).flatMap((items) => placed(items, null)),
  ];

  return threads.length === 0 ? NO_THREADS : threads;
}

export function madeThreadRowsOf(
  posted: readonly MadeThreadSource[],
  taskWorkspaces: ReadonlyMap<string, string>,
  agentWorkspaces: ReadonlyMap<string, string>,
  managerWorkspace: string | undefined,
): readonly MadeThreadRow[] {
  return posted.flatMap((thread) => {
    const workspaceId =
      (thread.taskId === null ? undefined : taskWorkspaces.get(thread.taskId)) ??
      agentWorkspaces.get(thread.agentId) ??
      managerWorkspace;

    return workspaceId === undefined
      ? []
      : [
          {
            id: thread.id,
            title: thread.title,
            workspaceId,
            createdAt: thread.postedAt,
            fromMessage: thread.fromMessage,
            agentId: thread.agentId,
            taskId: thread.taskId,
          },
        ];
  });
}

export function madeThingKey(thing: MadeThing): string {
  switch (thing.kind) {
    case MADE_KIND.TASK:
      return thing.taskId;
    case MADE_KIND.AGENT:
      return thing.agentId;
    case MADE_KIND.PULL_REQUEST:
      return thing.url;
    case MADE_KIND.THREAD:
      return thing.itemId;
  }
}
