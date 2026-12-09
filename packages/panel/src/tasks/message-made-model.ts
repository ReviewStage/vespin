import type { FromMessage } from "@repo/features/agent-wire";

export const MADE_KIND = {
  TASK: "task",
  AGENT: "agent",
  PULL_REQUEST: "pullRequest",
} as const;

export interface MadeFolded {
  readonly workers: number;
  readonly tasks: number;
}

export type MadeThing =
  | {
      readonly kind: typeof MADE_KIND.TASK;
      readonly taskId: string;
      readonly workspaceId: string;
      readonly folded?: MadeFolded;
    }
  | {
      readonly kind: typeof MADE_KIND.AGENT;
      readonly agentId: string;
      readonly workspaceId: string;
      readonly folded?: MadeFolded;
    }
  | { readonly kind: typeof MADE_KIND.PULL_REQUEST; readonly url: string };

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

export interface MadePullRequest {
  readonly url: string;
  readonly agentId: string | undefined;
  readonly taskId: string | null;
}

interface MessageMadeRows {
  readonly managerId: string;
  readonly tasks: readonly MadeTaskRow[];
  readonly agents: readonly MadeAgentRow[];
  readonly pullRequests: readonly MadePullRequest[];
}

export const NOTHING_MADE: MessagesMade = new Map();

const NONE_FOLDED: MadeFolded = { workers: 0, tasks: 0 };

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

function chatOf(row: MadeRow, managerId: string): string | undefined {
  return row.fromMessage?.agentId === managerId ? row.fromMessage.chatId : undefined;
}

function chatsOf(rows: MessageMadeRows): ReadonlyMap<string, Chat> {
  const chats = new Map<string, Chat>();

  const chatAt = (chatId: string): Chat => {
    const held = chats.get(chatId) ?? { tasks: new Map(), agents: new Map() };

    chats.set(chatId, held);

    return held;
  };

  for (const task of rows.tasks.toSorted(oldestFirst)) {
    const chatId = chatOf(task, rows.managerId);

    if (chatId !== undefined) chatAt(chatId).tasks.set(task.id, task);
  }

  for (const agent of rows.agents.toSorted(oldestFirst)) {
    const chatId = chatOf(agent, rows.managerId);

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

function foldedOf(chat: Chat): ReadonlyMap<string, MadeFolded> {
  const folded = new Map<string, MadeFolded>();

  const subjects: readonly Subject[] = [
    ...[...chat.tasks.values()].map((row) => ({ kind: MADE_KIND.TASK, row }) as const),
    ...[...chat.agents.values()].map((row) => ({ kind: MADE_KIND.AGENT, row }) as const),
  ];

  for (const subject of subjects) {
    const host = hostOf(chat, subject);

    if (host.row.id === subject.row.id) continue;
    const was = folded.get(host.row.id) ?? NONE_FOLDED;

    if (subject.kind === MADE_KIND.TASK) folded.set(host.row.id, { ...was, tasks: was.tasks + 1 });
    else if (isWorker(chat, subject.row)) {
      folded.set(host.row.id, { ...was, workers: was.workers + 1 });
    }
  }

  return folded;
}

function chipsOf(chat: Chat): MadeThing[] {
  const folded = foldedOf(chat);
  const drawn = (subject: Subject) => hostOf(chat, subject).row.id === subject.row.id;

  const withFolded = (id: string) => {
    const held = folded.get(id);

    return held === undefined ? undefined : { folded: held };
  };

  return [
    ...[...chat.tasks.values()].flatMap((row): MadeThing[] =>
      drawn({ kind: MADE_KIND.TASK, row })
        ? [
            {
              kind: MADE_KIND.TASK,
              taskId: row.id,
              workspaceId: row.workspaceId,
              ...withFolded(row.id),
            },
          ]
        : [],
    ),
    ...[...chat.agents.values()].flatMap((row): MadeThing[] =>
      drawn({ kind: MADE_KIND.AGENT, row })
        ? [
            {
              kind: MADE_KIND.AGENT,
              agentId: row.id,
              workspaceId: row.workspaceId,
              ...withFolded(row.id),
            },
          ]
        : [],
    ),
  ];
}

function adding(made: Map<string, MadeThing[]>, chatId: string, thing: MadeThing): void {
  const held = made.get(chatId);

  if (held === undefined) made.set(chatId, [thing]);
  else held.push(thing);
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

export function messagesMade(rows: MessageMadeRows): MessagesMade {
  const made = new Map<string, MadeThing[]>();
  const taskChats = new Map<string, string>();
  const agentChats = new Map<string, string>();

  for (const [chatId, chat] of chatsOf(rows)) {
    for (const taskId of chat.tasks.keys()) taskChats.set(taskId, chatId);

    for (const agentId of chat.agents.keys()) agentChats.set(agentId, chatId);
    const chips = chipsOf(chat);

    if (chips.length > 0) made.set(chatId, chips);
  }

  const drawn = new Map<string, Set<string>>();

  for (const pullRequest of rows.pullRequests) {
    for (const chatId of chatsOfPullRequest(pullRequest, agentChats, taskChats)) {
      const urls = drawn.get(chatId) ?? new Set<string>();

      if (urls.has(pullRequest.url)) continue;
      urls.add(pullRequest.url);
      drawn.set(chatId, urls);
      adding(made, chatId, { kind: MADE_KIND.PULL_REQUEST, url: pullRequest.url });
    }
  }

  return made.size === 0 ? NOTHING_MADE : made;
}
