import { refOf } from "@repo/demo/people";
import { LIVED_IN_MEDIA } from "@repo/demo/pictures";
import type { InboxSpec, StorySpec } from "@repo/demo/stories";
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
import type { ManagerChatAttachment } from "@repo/features/manager-chat-live";
import { RECORDING_COMPARISON_LABEL } from "@repo/features/recording-wire";
import { TASK_STATUS, type Task, type TaskSummary } from "@repo/features/task-wire";
import type { AppTranscript } from "@repo/host/app-state";
import { TURN_STATUS } from "@repo/wire";
import { fixtureMoved } from "./fixture-moves.js";
import {
  BEAT_STEP,
  BEAT_TRIGGER,
  type Beat,
  type BeatStep,
  LIVED_IN_OFF_SCRIPT_CHAT_REPLIES,
  LIVED_IN_OFF_SCRIPT_INBOX,
  LIVED_IN_PLAYING,
  offScriptChat,
  SCRIPTED_AGENT,
  type ScriptedPicture,
  STORY_CLOCK,
} from "./lived-in-script.js";
import {
  LIVED_IN_AGENT_PULL_REQUESTS,
  LIVED_IN_AGENTS,
  LIVED_IN_TASK_PULL_REQUESTS,
  type LivedInChatLine,
  type LivedInStartedStory,
  livedInChatAgentId,
  livedInManagerChats,
  livedInReplyTo,
  livedInStartedStory,
} from "./lived-in-world.js";

interface Turn {
  readonly id: string;
  readonly queuedAt: number;
  readonly settledAt?: number;
}

type AgentPullRequestRow = (typeof LIVED_IN_AGENT_PULL_REQUESTS)[number];

type TaskPullRequestRow = (typeof LIVED_IN_TASK_PULL_REQUESTS)[number];

interface Started {
  readonly manager: string;
  readonly story: StorySpec;
  readonly at: number;
  readonly finishedAt?: number;
}

interface Played {
  revision: number;
  made: number;
  offScript: number;
  skew: number;
  readonly lines: Map<string, readonly LivedInChatLine[]>;
  readonly turns: Map<string, Turn>;
  readonly asks: Map<string, readonly InboxItem[]>;
  readonly askRoots: Map<string, LivedInChatLine>;
  readonly replies: Map<string, readonly InboxMessage[]>;
  readonly merged: Map<string, number>;
  readonly started: Map<number, Started>;
}

const played: Played = {
  revision: 0,
  made: 0,
  offScript: 0,
  skew: 0,
  lines: new Map(),
  turns: new Map(),
  asks: new Map(),
  askRoots: new Map(),
  replies: new Map(),
  merged: new Map(),
  started: new Map(),
};

const ME = refOf("DEAN");

const WORK_STARTS_MS = 1500;

const MINUTE_MS = 60_000;

function storyNow(): number {
  return Date.now() + played.skew;
}

function shown(at: number): number {
  return at - played.skew;
}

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

const JOINED = /(?<=\p{L})[-\u2010\u2011]+(?=\p{L})|(?<=\bre)\s+(?=\p{L})/giu;

function saysGist(text: string, gist: readonly string[]): boolean {
  const typed = text.replaceAll(LINKED, " ");
  const readings = [words(typed), words(typed.replaceAll(JOINED, ""))];

  return gist.some((phrase) => {
    const wanted = words(phrase);

    return readings.some((said) =>
      said.some((_, start) =>
        wanted.every((each, offset) => said[start + offset]?.startsWith(each) === true),
      ),
    );
  });
}

function addLine(agentId: string, line: LivedInChatLine): void {
  played.lines.set(agentId, [...(played.lines.get(agentId) ?? []), line]);
  moved();
}

function attachmentsOf(pictures: readonly ScriptedPicture[]): readonly ManagerChatAttachment[] {
  return pictures.flatMap((picture) => {
    const media = LIVED_IN_MEDIA.get(picture.id);

    if (media === undefined) return [];

    return [
      {
        id: picture.id,
        mediaType: media.mediaType,
        caption: picture.caption,
        width: media.width,
        height: media.height,
        byteCount: Math.round((media.base64.length * 3) / 4),
        ...(picture.before === undefined
          ? undefined
          : {
              comparison: {
                beforeId: picture.before,
                beforeLabel: RECORDING_COMPARISON_LABEL.BEFORE,
                afterLabel: RECORDING_COMPARISON_LABEL.AFTER,
              },
            }),
      },
    ];
  });
}

function chatMessageId(agentId: string, clientKey: string): string | undefined {
  return livedInManagerChats(played.lines)[agentId]?.messages.find(
    (message) => message.clientKey === clientKey,
  )?.id;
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

  if (line.setup !== undefined) {
    return {
      id,
      author: INBOX_MESSAGE_AUTHOR.AGENT,
      text: line.text,
      ask: { type: INBOX_ASK.SETUP, ...line.setup, status: INBOX_ASK_STATUS.OPEN },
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

function ask(agentId: string, spec: InboxSpec, key?: string): string | undefined {
  const held = played.asks.get(agentId) ?? [];

  if (held.some((item) => item.title === spec.title)) return undefined;
  const now = storyNow();
  const thread = spec.thread.map((line) => askMessage(line, now));
  const id = madeId("a");

  const item: InboxItem = {
    id,
    agentId,
    key: key ?? `lived-in-played-${id}`,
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

  return id;
}

function reply(itemId: string, text: string): void {
  const message: InboxMessage = {
    id: madeId("b"),
    author: INBOX_MESSAGE_AUTHOR.AGENT,
    text,
    createdAt: storyNow(),
  };

  played.replies.set(itemId, [...(played.replies.get(itemId) ?? []), message]);
  moved();
}

function merge(agentIds: readonly string[]): void {
  const now = storyNow();

  for (const agentId of agentIds) played.merged.set(agentId, now);
  moved();
}

interface Stage {
  readonly agentId: string;
  readonly itemId?: string;
  readonly root?: LivedInChatLine;
}

function say(stage: Stage, step: Extract<BeatStep, { readonly kind: typeof BEAT_STEP.SAY }>): void {
  const clientKey = madeId("d");
  const root = step.apart === true ? undefined : stage.root;

  addLine(stage.agentId, {
    ago: 0,
    at: storyNow(),
    text: step.text,
    clientKey,
    ...(root === undefined ? undefined : { replyTo: root }),
    ...(step.pictures === undefined ? undefined : { attachments: attachmentsOf(step.pictures) }),
  });

  if (step.ask === undefined) return;
  const itemId = ask(stage.agentId, step.ask, chatMessageId(stage.agentId, clientKey));

  if (itemId !== undefined && root !== undefined) played.askRoots.set(itemId, root);
}

function start(manager: string, story: StorySpec): void {
  played.started.set(story.n, { manager, story, at: storyNow() });
  const managerId = livedInChatAgentId(manager);
  const turn = managerId === undefined ? undefined : played.turns.get(managerId);

  const idle = turn === undefined || turn.settledAt !== undefined;

  if (managerId !== undefined && idle) work(managerId);
  moved();
}

function finish(n: number): void {
  const held = played.started.get(n);

  if (held === undefined) return;
  played.started.set(n, { ...held, finishedAt: storyNow() });

  const managerId = livedInChatAgentId(held.manager);

  const stillWorking = [...played.started.values()].some(
    (each) => each.manager === held.manager && each.finishedAt === undefined,
  );

  if (managerId !== undefined && !stillWorking) rest(managerId);
  moved();
}

function managersClosing(stories: readonly number[]): void {
  const now = Date.now();

  for (const manager of new Set(
    stories.flatMap((n) => {
      const held = played.started.get(n);

      return held === undefined ? [] : [held.manager];
    }),
  )) {
    const managerId = livedInChatAgentId(manager);

    if (managerId !== undefined) {
      played.turns.set(managerId, { id: madeId("c"), queuedAt: now, settledAt: now });
    }
  }
}

function storyAgentIds(stories: readonly number[]): readonly string[] {
  return startedRows().flatMap(({ n, rows }) => (stories.includes(n) ? [rows.agent.id] : []));
}

async function playStep(step: BeatStep, stage: Stage): Promise<void> {
  await pause(step.after);

  switch (step.kind) {
    case BEAT_STEP.WORK:
      work(stage.agentId);

      return;
    case BEAT_STEP.SAY:
      say(stage, step);

      return;
    case BEAT_STEP.ASK:
      ask(stage.agentId, step.ask);

      return;
    case BEAT_STEP.REPLY:
      if (stage.itemId !== undefined) reply(stage.itemId, step.text);

      return;
    case BEAT_STEP.START:
      start(step.manager, step.story);

      return;
    case BEAT_STEP.FINISH:
      finish(step.story);

      return;
    case BEAT_STEP.MERGE:
      if (step.stories !== undefined) managersClosing(step.stories);
      merge(step.stories === undefined ? [stage.agentId] : storyAgentIds(step.stories));

      return;
    case BEAT_STEP.REST:
      rest(stage.agentId);

      return;
    case BEAT_STEP.LATER:
      if (LIVED_IN_PLAYING.storyClock !== STORY_CLOCK.STEPPED) return;
      played.skew += step.minutes * MINUTE_MS;
      moved();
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
  return LIVED_IN_PLAYING.beats.find(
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

function instantly(steps: readonly BeatStep[]): readonly BeatStep[] {
  return steps.flatMap((step) => (step.kind === BEAT_STEP.WORK ? [] : [{ ...step, after: 0 }]));
}

export function playChat(agentId: string, text: string, clientKey: string, now = false): void {
  const line: LivedInChatLine = { ago: 0, at: storyNow(), text, from: "DEAN", clientKey };
  addLine(agentId, line);
  const beat = chatBeat(agentId, text);
  const steps = beat?.plays ?? offScriptChat(offScriptReply(agentId, text));
  play(now ? instantly(steps) : steps, { agentId, root: line });
}

const opening = LIVED_IN_PLAYING.opening;

if (opening !== undefined) {
  const chiefId = livedInChatAgentId(SCRIPTED_AGENT.CHIEF_OF_STAFF);

  if (chiefId !== undefined) playChat(chiefId, opening, madeId("d"), true);
}

export function playInboxAnswer(item: InboxItem, chose: readonly string[]): void {
  const beat = LIVED_IN_PLAYING.beats.find(
    ({ when }) =>
      when.kind === BEAT_TRIGGER.INBOX_ANSWER &&
      when.title === item.title &&
      chose.includes(when.chose),
  );

  const root = played.askRoots.get(item.id);
  const setup = item.thread?.some((message) => message.ask?.type === INBOX_ASK.SETUP) === true;

  if (beat === undefined && setup) return;

  play(beat?.plays ?? LIVED_IN_OFF_SCRIPT_INBOX, {
    agentId: item.agentId,
    itemId: item.id,
    ...(root === undefined ? undefined : { root }),
  });
}

export function playedRevision(): number {
  return played.revision;
}

interface ShownCache<Value> {
  readonly revision: number;
  readonly value: Value;
}

let shownLinesCache: ShownCache<ReadonlyMap<string, readonly LivedInChatLine[]>> = {
  revision: -1,
  value: new Map(),
};

function shownLines(lines: readonly LivedInChatLine[]): readonly LivedInChatLine[] {
  const made = new Map<LivedInChatLine, LivedInChatLine>();

  return lines.map((line) => {
    const root = line.replyTo === undefined ? undefined : (made.get(line.replyTo) ?? line.replyTo);

    const next: LivedInChatLine = {
      ...line,
      ...(line.at === undefined ? undefined : { at: shown(line.at) }),
      ...(root === undefined ? undefined : { replyTo: root }),
    };

    made.set(line, next);

    return next;
  });
}

export function playedChatLines(): ReadonlyMap<string, readonly LivedInChatLine[]> {
  if (played.skew === 0) return played.lines;

  if (shownLinesCache.revision === played.revision) return shownLinesCache.value;
  const value = new Map([...played.lines].map(([agentId, lines]) => [agentId, shownLines(lines)]));

  shownLinesCache = { revision: played.revision, value };

  return value;
}

function shownMessage(message: InboxMessage): InboxMessage {
  return { ...message, createdAt: shown(message.createdAt) };
}

function shownAsk(item: InboxItem): InboxItem {
  return {
    ...item,
    postedAt: shown(item.postedAt),
    updatedAt: shown(item.updatedAt),
    ...(item.thread === undefined ? undefined : { thread: item.thread.map(shownMessage) }),
  };
}

export function playedAsk(itemId: string): InboxItem | undefined {
  const item = [...played.asks.values()].flat().find((each) => each.id === itemId);

  return item === undefined ? undefined : shownAsk(item);
}

export function playedAgentInboxes(
  inboxes: Readonly<Record<string, readonly InboxItem[]>>,
): Readonly<Record<string, readonly InboxItem[]>> {
  if (played.asks.size === 0) return inboxes;
  const agentIds = new Set([...Object.keys(inboxes), ...played.asks.keys()]);

  return Object.fromEntries(
    [...agentIds].map((agentId) => [
      agentId,
      [...(played.asks.get(agentId) ?? []).map(shownAsk), ...(inboxes[agentId] ?? [])],
    ]),
  );
}

export function playedItem(item: InboxItem): InboxItem {
  const replies = played.replies.get(item.id)?.map(shownMessage);
  const last = replies?.at(-1);

  if (replies === undefined || last === undefined) return item;

  return {
    ...item,
    thread: [...(item.thread ?? []), ...replies],
    revision: item.revision + replies.length,
    updatedAt: Math.max(item.updatedAt, last.createdAt),
  };
}

interface StartedRows {
  readonly n: number;
  readonly finishedAt: number | undefined;
  readonly rows: LivedInStartedStory;
}

interface StartedCache {
  readonly revision: number;
  readonly rows: readonly StartedRows[];
}

let startedCache: StartedCache = { revision: -1, rows: [] };

function storyAt(story: StorySpec, finished: boolean): StorySpec {
  const { agent } = story;

  if (agent === undefined) return story;

  if (finished) return { ...story, agent: { ...agent, status: AGENT_STATUS.COMPLETED } };
  const [command, description] = agent.transcript.test;

  return {
    ...story,
    agent: {
      ...agent,
      transcript: { ...agent.transcript, test: [command, description], wrapUp: "" },
    },
  };
}

function retimed(
  transcript: AppTranscript,
  at: number,
  finishedAt: number | undefined,
): AppTranscript {
  return {
    ...transcript,
    messages: transcript.messages.map((message) => {
      if (message.startedAt === undefined) return message;
      const { finishedAt: _planned, ...rest } = message;

      return {
        ...rest,
        startedAt: at + WORK_STARTS_MS,
        ...(finishedAt === undefined ? undefined : { finishedAt }),
      };
    }),
  };
}

function startedRows(): readonly StartedRows[] {
  if (startedCache.revision === played.revision) return startedCache.rows;

  const rows = [...played.started.values()].flatMap(({ manager, story, at, finishedAt }) => {
    const startedAt = shown(at);
    const doneAt = finishedAt === undefined ? undefined : shown(finishedAt);
    const built = livedInStartedStory(manager, storyAt(story, doneAt !== undefined), startedAt);

    return built === undefined
      ? []
      : [
          {
            n: story.n,
            finishedAt: doneAt,
            rows: { ...built, transcript: retimed(built.transcript, startedAt, doneAt) },
          },
        ];
  });

  startedCache = { revision: played.revision, rows };

  return rows;
}

function startedAgent({ finishedAt, rows }: StartedRows): ListedAgent {
  if (finishedAt === undefined) return rows.agent;

  return {
    ...rows.agent,
    saidAt: finishedAt,
    messagedAt: finishedAt,
    readThrough: finishedAt,
    settledAt: finishedAt,
  };
}

function startedTask({ finishedAt, rows }: StartedRows): TaskSummary {
  const { task } = rows;

  if (finishedAt === undefined || task.agents === undefined) return task;

  return {
    ...task,
    updatedAt: finishedAt,
    agents: { ...task.agents, working: 0, activityAt: finishedAt, pullRequestTotal: 1 },
  };
}

export function playedTranscripts(): ReadonlyMap<string, AppTranscript> {
  return new Map(startedRows().map(({ rows }) => [rows.agent.id, rows.transcript]));
}

export function playedDocuments(): ReadonlyMap<string, Task> {
  return new Map(startedRows().map(({ rows }) => [rows.task.id, rows.document]));
}

export function playedPicture(
  pictureId: string,
): { readonly contentType: string; readonly base64: string } | undefined {
  const media = LIVED_IN_MEDIA.get(pictureId);

  return media === undefined ? undefined : { contentType: media.mediaType, base64: media.base64 };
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
  if (played.turns.size === 0 && played.started.size === 0) return agents;

  return [...startedRows().map(startedAgent), ...agents.map(playedAgent)];
}

function mergedTasks(): ReadonlyMap<string, number> {
  return new Map(
    [...LIVED_IN_AGENTS, ...startedRows().map(({ rows }) => rows.agent)].flatMap((agent) => {
      const at = played.merged.get(agent.id);

      return at === undefined || agent.taskId === null ? [] : [[agent.taskId, shown(at)] as const];
    }),
  );
}

export function playedTasks(listed: readonly TaskSummary[]): readonly TaskSummary[] {
  if (played.merged.size === 0 && played.started.size === 0) return listed;
  const done = mergedTasks();
  const tasks = [...startedRows().map(startedTask), ...listed];

  return tasks.map((task) => {
    const at = done.get(task.id);

    return at === undefined
      ? task
      : { ...task, status: TASK_STATUS.DONE, completedAt: at, updatedAt: at };
  });
}

function startedPullRequests(): readonly AgentPullRequestRow[] {
  return startedRows().flatMap(({ finishedAt, rows }) =>
    finishedAt === undefined || rows.pullRequest === undefined ? [] : [rows.pullRequest],
  );
}

export function playedAgentPullRequests(): readonly AgentPullRequestRow[] {
  const listed = LIVED_IN_AGENT_PULL_REQUESTS;

  if (played.merged.size === 0 && played.started.size === 0) return listed;
  const list = [...startedPullRequests(), ...listed];

  return list.map((each) =>
    played.merged.has(each.agentId)
      ? { ...each, pullRequest: { ...each.pullRequest, state: PULL_REQUEST_STATE.MERGED } }
      : each,
  );
}

export function playedTaskPullRequests(): readonly TaskPullRequestRow[] {
  const listed = LIVED_IN_TASK_PULL_REQUESTS;

  if (played.merged.size === 0 && played.started.size === 0) return listed;

  const list: readonly TaskPullRequestRow[] = [
    ...startedPullRequests().map(({ agentId, taskId, pullRequest }) => ({
      taskId,
      pullRequests: [{ ...pullRequest, agentId }],
    })),
    ...listed,
  ];

  return list.map((each) => ({
    ...each,
    pullRequests: each.pullRequests.map((pullRequest) =>
      played.merged.has(pullRequest.agentId)
        ? { ...pullRequest, state: PULL_REQUEST_STATE.MERGED }
        : pullRequest,
    ),
  }));
}
