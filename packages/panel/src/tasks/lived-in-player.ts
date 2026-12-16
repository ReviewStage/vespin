import { AGENT_STATUS, type ListedAgent, PULL_REQUEST_STATE } from "@repo/features/agent-wire";
import {
  INBOX_ASK,
  INBOX_ASK_STATUS,
  INBOX_MESSAGE_AUTHOR,
  INBOX_STATUS,
  INBOX_WIRE_VERSION,
  type InboxItem,
  type InboxMessage,
} from "@repo/features/inbox-wire";
import { TASK_STATUS, type TaskSummary } from "@repo/features/task-wire";
import { TURN_STATUS } from "@repo/wire";
import { fixtureMoved } from "./fixture-moves.js";
import { refOf } from "./lived-in-people.js";
import {
  BEAT_STEP,
  BEAT_TRIGGER,
  type Beat,
  type BeatStep,
  LIVED_IN_BEATS,
  LIVED_IN_OFF_SCRIPT_CHAT_REPLIES,
  LIVED_IN_OFF_SCRIPT_INBOX,
  LIVED_IN_PACE,
  offScriptChat,
} from "./lived-in-script.js";
import type { InboxSpec } from "./lived-in-stories.js";
import {
  LIVED_IN_AGENTS,
  type LivedInChatLine,
  livedInChatAgentId,
  livedInReplyTo,
} from "./lived-in-world.js";

interface Turn {
  readonly id: string;
  readonly queuedAt: number;
  readonly settledAt?: number;
}

interface PlayedPullRequest {
  readonly agentId: string;
  readonly taskId: string;
  readonly pullRequest: { readonly state: string };
}

interface PlayedTaskPullRequests {
  readonly taskId: string;
  readonly pullRequests: readonly { readonly agentId: string; readonly state: string }[];
}

interface Played {
  revision: number;
  made: number;
  offScript: number;
  readonly lines: Map<string, readonly LivedInChatLine[]>;
  readonly turns: Map<string, Turn>;
  readonly asks: Map<string, readonly InboxItem[]>;
  readonly replies: Map<string, readonly InboxMessage[]>;
  readonly merged: Map<string, number>;
}

const played: Played = {
  revision: 0,
  made: 0,
  offScript: 0,
  lines: new Map(),
  turns: new Map(),
  asks: new Map(),
  replies: new Map(),
  merged: new Map(),
};

const ME = refOf("DEAN");

function moved(): void {
  played.revision += 1;
  fixtureMoved();
}

function madeId(series: string): string {
  played.made += 1;

  return `4d1e7a0${series}-5c3b-4e2a-9f1d-${played.made.toString(16).padStart(12, "0")}`;
}

function pause(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function words(text: string): readonly string[] {
  return text
    .toLowerCase()
    .replaceAll(/[^\p{L}\p{N}#]+/gu, " ")
    .trim()
    .split(" ")
    .filter((word) => word !== "");
}

const LINKED = /\[[^\]]*\]\([^)]*\)|https?:\/\/\S+/gu;

function saysGist(text: string, gist: readonly string[]): boolean {
  const said = words(text.replaceAll(LINKED, " "));

  return gist.some((phrase) => {
    const wanted = words(phrase);

    return said.some((_, start) =>
      wanted.every((each, offset) => said[start + offset]?.startsWith(each) === true),
    );
  });
}

function addLine(agentId: string, line: LivedInChatLine): number {
  const held = played.lines.get(agentId) ?? [];
  played.lines.set(agentId, [...held, line]);
  moved();

  return held.length;
}

function replaceLine(agentId: string, at: number, line: LivedInChatLine): void {
  const held = played.lines.get(agentId) ?? [];
  played.lines.set(
    agentId,
    held.map((each, index) => (index === at ? line : each)),
  );
  moved();
}

async function stream(agentId: string, text: string): Promise<void> {
  const pieces = text.split(/(?<=\s)/u);
  const tick = LIVED_IN_PACE.TICK_WORDS;
  const startedAt = Date.now();
  const at = addLine(agentId, { ago: 0, at: startedAt, text: pieces.slice(0, tick).join("") });

  for (let shown = tick; shown < pieces.length; shown += tick) {
    await pause(LIVED_IN_PACE.WORD_MS * tick);
    replaceLine(agentId, at, {
      ago: 0,
      at: startedAt,
      text: pieces.slice(0, shown + tick).join(""),
    });
  }
}

function work(agentId: string): void {
  played.turns.set(agentId, { id: madeId("c"), queuedAt: Date.now() });
  moved();
}

function rest(agentId: string): void {
  const turn = played.turns.get(agentId);

  if (turn === undefined || turn.settledAt !== undefined) return;
  played.turns.set(agentId, { ...turn, settledAt: Date.now() });
  moved();
}

function askMessage(line: InboxSpec["thread"][number], now: number): InboxMessage {
  const id = madeId("b");

  if (line.from !== undefined) {
    return {
      id,
      author: INBOX_MESSAGE_AUTHOR.MEMBER,
      member: refOf(line.from),
      text: line.text,
      createdAt: now - line.ago,
    };
  }

  return {
    id,
    author: INBOX_MESSAGE_AUTHOR.AGENT,
    text: line.text,
    ...(line.options === undefined
      ? undefined
      : {
          ask: {
            type: INBOX_ASK.DECIDE,
            options: line.options.map((label) => ({ label })),
            ...(line.recommended === undefined ? undefined : { recommended: line.recommended }),
            status: INBOX_ASK_STATUS.OPEN,
          },
        }),
    createdAt: now - line.ago,
  };
}

function ask(agentId: string, spec: InboxSpec): void {
  const held = played.asks.get(agentId) ?? [];

  if (held.some((item) => item.title === spec.title)) return;
  const now = Date.now();
  const thread = spec.thread.map((line) => askMessage(line, now));
  const id = madeId("a");

  const item: InboxItem = {
    id,
    agentId,
    key: `lived-in-played-${id}`,
    revision: thread.length,
    version: INBOX_WIRE_VERSION,
    title: spec.title,
    needsReply: thread.some((message) => message.ask !== undefined),
    status: INBOX_STATUS.OPEN,
    startedBy: ME,
    waitsOn: ME,
    thread,
    postedAt: now,
    updatedAt: now,
    unread: true,
  };

  played.asks.set(agentId, [item, ...held]);
  moved();
}

function reply(itemId: string, text: string): void {
  const message: InboxMessage = {
    id: madeId("b"),
    author: INBOX_MESSAGE_AUTHOR.AGENT,
    text,
    createdAt: Date.now(),
  };

  played.replies.set(itemId, [...(played.replies.get(itemId) ?? []), message]);
  moved();
}

function merge(agentId: string): void {
  played.merged.set(agentId, Date.now());
  moved();
}

interface Stage {
  readonly agentId: string;
  readonly itemId?: string;
}

async function playStep(step: BeatStep, stage: Stage): Promise<void> {
  await pause(step.after);

  switch (step.kind) {
    case BEAT_STEP.WORK:
      work(stage.agentId);

      return;
    case BEAT_STEP.SAY:
      await stream(stage.agentId, step.text);

      return;
    case BEAT_STEP.ASK:
      ask(stage.agentId, step.ask);

      return;
    case BEAT_STEP.REPLY:
      if (stage.itemId !== undefined) reply(stage.itemId, step.text);

      return;
    case BEAT_STEP.MERGE:
      merge(stage.agentId);

      return;
    case BEAT_STEP.REST:
      rest(stage.agentId);
  }
}

const playing = new Map<string, Promise<void>>();

async function playSteps(steps: readonly BeatStep[], stage: Stage): Promise<void> {
  try {
    for (const step of steps) await playStep(step, stage);
  } finally {
    rest(stage.agentId);
  }
}

function play(steps: readonly BeatStep[], stage: Stage): void {
  const before = playing.get(stage.agentId) ?? Promise.resolve();
  const next = before.then(() => playSteps(steps, stage));
  playing.set(stage.agentId, next);
  void next.finally(() => {
    if (playing.get(stage.agentId) === next) playing.delete(stage.agentId);
  });
}

function chatBeat(agentId: string, text: string): Beat | undefined {
  return LIVED_IN_BEATS.find(
    ({ when }) =>
      when.kind === BEAT_TRIGGER.CHAT &&
      livedInChatAgentId(when.agent) === agentId &&
      saysGist(text, when.gist),
  );
}

function offScriptReply(agentId: string, text: string): string {
  const seeded = livedInReplyTo(agentId, text);

  if (seeded !== undefined) return seeded;
  const replies = LIVED_IN_OFF_SCRIPT_CHAT_REPLIES;
  const picked = replies[played.offScript % replies.length] ?? "";
  played.offScript += 1;

  return picked;
}

export function playChat(agentId: string, text: string, clientKey: string): void {
  addLine(agentId, { ago: 0, at: Date.now(), text, from: "DEAN", clientKey });
  const beat = chatBeat(agentId, text);
  play(beat?.plays ?? offScriptChat(offScriptReply(agentId, text)), { agentId });
}

export function playInboxAnswer(item: InboxItem, chose: readonly string[]): void {
  const beat = LIVED_IN_BEATS.find(
    ({ when }) =>
      when.kind === BEAT_TRIGGER.INBOX_ANSWER &&
      when.title === item.title &&
      chose.includes(when.chose),
  );

  play(beat?.plays ?? LIVED_IN_OFF_SCRIPT_INBOX, { agentId: item.agentId, itemId: item.id });
}

export function playedRevision(): number {
  return played.revision;
}

export function playedChatLines(): ReadonlyMap<string, readonly LivedInChatLine[]> {
  return played.lines;
}

export function playedAsk(itemId: string): InboxItem | undefined {
  return [...played.asks.values()].flat().find((item) => item.id === itemId);
}

export function playedAgentInboxes(
  inboxes: Readonly<Record<string, readonly InboxItem[]>>,
): Readonly<Record<string, readonly InboxItem[]>> {
  if (played.asks.size === 0) return inboxes;
  const agentIds = new Set([...Object.keys(inboxes), ...played.asks.keys()]);

  return Object.fromEntries(
    [...agentIds].map((agentId) => [
      agentId,
      [...(played.asks.get(agentId) ?? []), ...(inboxes[agentId] ?? [])],
    ]),
  );
}

export function playedItem(item: InboxItem): InboxItem {
  const replies = played.replies.get(item.id);
  const last = replies?.at(-1);

  if (replies === undefined || last === undefined) return item;

  return {
    ...item,
    thread: [...(item.thread ?? []), ...replies],
    revision: item.revision + replies.length,
    updatedAt: Math.max(item.updatedAt, last.createdAt),
  };
}

function playedAgent(agent: ListedAgent): ListedAgent {
  const turn = played.turns.get(agent.id);

  if (turn === undefined) return agent;
  const { settledAt: _settled, ...rest } = agent;

  if (turn.settledAt === undefined) {
    return {
      ...rest,
      status: AGENT_STATUS.RUNNING,
      runStartedAt: turn.queuedAt,
      turnId: turn.id,
      turn: { id: turn.id, queuedAt: turn.queuedAt, status: TURN_STATUS.RUNNING },
    };
  }

  return {
    ...rest,
    status: AGENT_STATUS.COMPLETED,
    runStartedAt: turn.queuedAt,
    turnId: turn.id,
    turn: { id: turn.id, queuedAt: turn.queuedAt, status: TURN_STATUS.SETTLED },
    saidAt: turn.settledAt,
    messagedAt: turn.settledAt,
    readThrough: turn.settledAt,
    settledAt: turn.settledAt,
  };
}

export function playedAgents(agents: readonly ListedAgent[]): readonly ListedAgent[] {
  return played.turns.size === 0 ? agents : agents.map(playedAgent);
}

function mergedTasks(): ReadonlyMap<string, number> {
  return new Map(
    LIVED_IN_AGENTS.flatMap((agent) => {
      const at = played.merged.get(agent.id);

      return at === undefined || agent.taskId === null ? [] : [[agent.taskId, at] as const];
    }),
  );
}

export function playedTasks(tasks: readonly TaskSummary[]): readonly TaskSummary[] {
  if (played.merged.size === 0) return tasks;
  const done = mergedTasks();

  return tasks.map((task) => {
    const at = done.get(task.id);

    return at === undefined
      ? task
      : { ...task, status: TASK_STATUS.DONE, completedAt: at, updatedAt: at };
  });
}

export function playedAgentPullRequests<Each extends PlayedPullRequest>(
  list: readonly Each[],
): readonly Each[] {
  if (played.merged.size === 0) return list;

  return list.map((each) =>
    played.merged.has(each.agentId)
      ? { ...each, pullRequest: { ...each.pullRequest, state: PULL_REQUEST_STATE.MERGED } }
      : each,
  );
}

export function playedTaskPullRequests<Each extends PlayedTaskPullRequests>(
  list: readonly Each[],
): readonly Each[] {
  if (played.merged.size === 0) return list;

  return list.map((each) => ({
    ...each,
    pullRequests: each.pullRequests.map((pullRequest) =>
      played.merged.has(pullRequest.agentId)
        ? { ...pullRequest, state: PULL_REQUEST_STATE.MERGED }
        : pullRequest,
    ),
  }));
}
