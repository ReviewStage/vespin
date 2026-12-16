import { AGENT_TOOL } from "@repo/features/agent-tools";
import {
  AGENT_KIND,
  AGENT_RUNTIME,
  AGENT_SENDER,
  AGENT_STATUS,
  type AgentTranscriptMessage,
  type ListedAgent,
  MANAGER_ROLE,
  PULL_REQUEST_STATE,
} from "@repo/features/agent-wire";
import {
  AUTOMATION_ACTION,
  AUTOMATION_DEFAULT_GUARDS,
  AUTOMATION_FIRING,
  AUTOMATION_RUN_STATUS,
  AUTOMATION_SCOPE,
  AUTOMATION_TARGET,
  AUTOMATION_TRIGGER,
  type AutomationRunSummary,
  type AutomationSummary,
  GITHUB_TRIGGER_EVENT,
} from "@repo/features/automation-wire";
import {
  INBOX_ASK,
  INBOX_ASK_STATUS,
  INBOX_MESSAGE_AUTHOR,
  INBOX_STATUS,
  INBOX_WIRE_VERSION,
  type InboxItem,
  type InboxMessage,
} from "@repo/features/inbox-wire";
import { MANAGER_CHAT_AUTHOR, type ManagerChatLiveMessage } from "@repo/features/manager-chat-live";
import { MANAGER_FACE_CHARACTER, MANAGER_FACE_COLOR } from "@repo/features/manager-face";
import { TASK_SECTION_GLYPH, TASK_SECTION_ICON_KIND } from "@repo/features/task-section-wire";
import { TASK_STATUS, type Task, type TaskSummary } from "@repo/features/task-wire";
import type { TasksView } from "@repo/features/tasks-view";
import type {
  AppInboxSlice,
  AppInboxTask,
  AppInboxTaskHolding,
  AppTranscript,
} from "@repo/host/app-state";
import { MESSAGE_ROLE, TURN_STATUS, type WireRecord } from "@repo/wire";
import {
  type ChiefExchange,
  LIVED_IN_CHIEF_EXCHANGES,
  LIVED_IN_CHIEF_MERGEABLE,
  LIVED_IN_CHIEF_ROLLUP,
} from "./lived-in-chief.js";
import {
  LIVED_IN_ME,
  LIVED_IN_REPOSITORY,
  LIVED_IN_WORKSPACE_ID,
  type LivedInPersonKey,
  refOf,
} from "./lived-in-people.js";
import {
  type InboxSpec,
  LIVED_IN_MANAGER_KEY,
  LIVED_IN_MANAGERS,
  LIVED_IN_QUIET_TASKS,
  LIVED_IN_SECTION,
  LIVED_IN_SOLO_STORIES,
  type LivedInSectionKey,
  type ManagerSpec,
  type StorySpec,
  type TranscriptSpec,
} from "./lived-in-stories.js";
import { LIVED_IN_VARIANT, seededShuffle } from "./lived-in-variant.js";

const LANDED = Date.now();
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const MODEL = "anthropic/claude-opus-5.5";

const CAST_SIZE = 4;

function livedId(series: number, n: number): string {
  return `4d1e7a0${series}-5c3b-4e2a-9f1d-${n.toString(16).padStart(12, "0")}`;
}

const ME = refOf("NORA");

const CHIEF_OF_STAFF_ID = livedId(1, 1);

function managerIdOf(spec: ManagerSpec): string {
  return livedId(1, 0x10 + spec.n);
}

function agentIdOf(story: StorySpec): string {
  return livedId(1, 0x100 + story.n);
}

function taskIdOf(story: StorySpec): string {
  return livedId(2, story.n);
}

interface CastStory {
  readonly story: StorySpec;
  readonly manager: ManagerSpec | undefined;
}

interface LivedInCast {
  readonly managers: readonly ManagerSpec[];
  readonly stories: readonly CastStory[];
  readonly chief: readonly ChiefExchange[];
}

const DEFAULT_CAST = {
  managers: [
    LIVED_IN_MANAGER_KEY.RELEASE,
    LIVED_IN_MANAGER_KEY.BUG_TRIAGE,
    LIVED_IN_MANAGER_KEY.INFRA,
    LIVED_IN_MANAGER_KEY.MOBILE,
  ],
  solo: [31, 9, 32, 33, 34],
  quiet: [51, 52, 53, 54, 55],
  chief: [LIVED_IN_CHIEF_ROLLUP, LIVED_IN_CHIEF_MERGEABLE],
} as const;

function picked<Item>(
  items: readonly Item[],
  wanted: readonly (string | number)[],
  keyOf: (item: Item) => string | number,
): readonly Item[] {
  return wanted.flatMap((key) => items.filter((item) => keyOf(item) === key));
}

function chiefPair(managers: readonly ManagerSpec[], variant: number): readonly ChiefExchange[] {
  const fits = seededShuffle(LIVED_IN_CHIEF_EXCHANGES, variant + 303).filter(
    (exchange) =>
      exchange.requires === undefined ||
      managers.some((manager) => manager.key === exchange.requires),
  );

  const newer = fits.find((exchange) => exchange.recent === true);
  const older = fits.find((exchange) => exchange.recent !== true);

  return [older, newer].filter((exchange) => exchange !== undefined);
}

function livedInCast(variant: number): LivedInCast {
  const managers =
    variant === 0
      ? picked(LIVED_IN_MANAGERS, DEFAULT_CAST.managers, (each) => each.key)
      : seededShuffle(LIVED_IN_MANAGERS, variant).slice(0, CAST_SIZE);

  const solo =
    variant === 0
      ? picked(
          [...LIVED_IN_SOLO_STORIES, ...LIVED_IN_MANAGERS.flatMap((manager) => manager.stories)],
          DEFAULT_CAST.solo,
          (each) => each.n,
        )
      : seededShuffle(LIVED_IN_SOLO_STORIES, variant + 101).slice(0, 3 + (variant % 2));

  const quiet =
    variant === 0
      ? picked(LIVED_IN_QUIET_TASKS, DEFAULT_CAST.quiet, (each) => each.n)
      : seededShuffle(LIVED_IN_QUIET_TASKS, variant + 202).slice(0, 4);

  const chief =
    variant === 0
      ? picked(LIVED_IN_CHIEF_EXCHANGES, DEFAULT_CAST.chief, (each) => each.key)
      : chiefPair(managers, variant);

  return {
    managers,
    stories: [
      ...managers.flatMap((manager) => manager.stories.map((story) => ({ story, manager }))),
      ...solo.map((story) => ({ story, manager: undefined })),
      ...quiet.map((story) => ({ story, manager: undefined })),
    ],
    chief,
  };
}

const CAST = livedInCast(LIVED_IN_VARIANT);

function inboxMessage(id: string, line: InboxSpec["thread"][number]): InboxMessage {
  if (line.from !== undefined) {
    return {
      id,
      author: INBOX_MESSAGE_AUTHOR.MEMBER,
      member: refOf(line.from),
      text: line.text,
      createdAt: LANDED - line.ago,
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
    createdAt: LANDED - line.ago,
  };
}

function inboxItem(
  n: number,
  agentId: string,
  spec: InboxSpec,
  startedBy: LivedInPersonKey,
): InboxItem {
  const thread = spec.thread.map((line, index) => inboxMessage(livedId(4, n * 16 + index), line));
  const first = thread[0]?.createdAt ?? LANDED;
  const last = thread.at(-1)?.createdAt ?? first;
  const latestPost = thread.findLast((message) => message.author === INBOX_MESSAGE_AUTHOR.AGENT);

  return {
    id: livedId(5, n),
    agentId,
    key: `lived-in-${n}`,
    revision: thread.length,
    version: INBOX_WIRE_VERSION,
    title: spec.title,
    needsReply: latestPost?.ask !== undefined,
    status: INBOX_STATUS.OPEN,
    startedBy: refOf(startedBy),
    waitsOn: ME,
    thread,
    postedAt: first,
    updatedAt: last,
    unread: spec.read !== true,
  };
}

const TASK_INBOX_ITEMS: ReadonlyMap<string, readonly InboxItem[]> = new Map(
  CAST.stories.flatMap(({ story }) => {
    const specs = story.inbox ?? [];
    const agentId = agentIdOf(story);
    const startedBy = story.agent?.startedBy ?? story.task.assignee;

    return specs.length === 0
      ? []
      : [
          [
            taskIdOf(story),
            specs.map((spec, index) => inboxItem(story.n * 8 + index, agentId, spec, startedBy)),
          ] as const,
        ];
  }),
);

const CHIEF_ASKS: readonly InboxItem[] = CAST.chief.flatMap((exchange, index) =>
  exchange.opens === undefined
    ? []
    : [inboxItem(0xf00 + index, CHIEF_OF_STAFF_ID, exchange.opens, "NORA")],
);

const AGENT_INBOX_ITEMS = {
  [CHIEF_OF_STAFF_ID]: CHIEF_ASKS,
  ...Object.fromEntries(
    CAST.managers.map((manager) => [
      managerIdOf(manager),
      manager.asks.map((spec, index) =>
        inboxItem(0x800 + manager.n * 8 + index, managerIdOf(manager), spec, manager.owner),
      ),
    ]),
  ),
};

export function livedInTaskInboxes(): ReadonlyMap<string, readonly InboxItem[]> {
  return TASK_INBOX_ITEMS;
}

export function livedInAgentInboxes() {
  return AGENT_INBOX_ITEMS;
}

function asking(item: InboxItem): boolean {
  return (
    item.status === INBOX_STATUS.OPEN &&
    (item.thread ?? []).some((message) => message.ask?.status === INBOX_ASK_STATUS.OPEN)
  );
}

function holdingsOf(
  inboxes: ReadonlyMap<string, readonly InboxItem[]>,
): readonly AppInboxTaskHolding[] {
  return [...inboxes]
    .map(([taskId, items]) => ({
      taskId,
      items: items.length,
      toDo: items.filter((each) => each.status === INBOX_STATUS.OPEN).length,
      updatedAt: Math.max(...items.map((each) => each.updatedAt)),
    }))
    .toSorted((one, other) => other.updatedAt - one.updatedAt);
}

function waitingOf(
  inboxes: ReadonlyMap<string, readonly InboxItem[]>,
  holdings: readonly AppInboxTaskHolding[],
): readonly AppInboxTask[] {
  return holdings.map(({ taskId }) => ({
    taskId,
    items: (inboxes.get(taskId) ?? [])
      .filter((each) => each.status === INBOX_STATUS.OPEN)
      .map((each) => ({
        id: each.id,
        agentId: each.agentId,
        title: each.title,
        postedAt: each.postedAt,
        asking: asking(each),
      })),
  }));
}

export function livedInInbox(
  inbox: AppInboxSlice,
  inboxes: ReadonlyMap<string, readonly InboxItem[]>,
): AppInboxSlice {
  const holdings = holdingsOf(inboxes);

  return { ...inbox, waiting: waitingOf(inboxes, holdings), tasks: holdings };
}

export function livedInItem(itemId: string): InboxItem | undefined {
  return [...TASK_INBOX_ITEMS.values(), ...Object.values(AGENT_INBOX_ITEMS)]
    .flat()
    .find((each) => each.id === itemId);
}

function summaryOf({ story }: CastStory): TaskSummary {
  const { task, agent } = story;
  const assignee = refOf(task.assignee);
  const items = TASK_INBOX_ITEMS.get(taskIdOf(story)) ?? [];
  const settled = task.status === TASK_STATUS.DONE || task.status === TASK_STATUS.CANCELED;

  return {
    id: taskIdOf(story),
    workspaceId: LIVED_IN_WORKSPACE_ID,
    name: task.name,
    createdAt: LANDED - task.createdAgo,
    updatedAt: LANDED - task.updatedAgo,
    repository: task.repository ?? LIVED_IN_REPOSITORY.VESPIN,
    status: task.status,
    priority: task.priority,
    number: 14_100 + story.n,
    ownerId: assignee.userId,
    createdBy: assignee,
    assignee,
    blockedBy: [],
    blocks: [],
    ...(settled ? { completedAt: LANDED - task.updatedAgo } : undefined),
    ...(agent === undefined
      ? undefined
      : {
          agents: {
            total: 1,
            working: agent.status === AGENT_STATUS.RUNNING ? 1 : 0,
            activityAt: Math.max(LANDED - task.updatedAgo, ...items.map((item) => item.updatedAt)),
            pullRequestTotal: agent.pullRequest === undefined ? 0 : 1,
          },
        }),
  };
}

export const LIVED_IN_TASKS: readonly TaskSummary[] = CAST.stories.map(summaryOf);

export function livedInDocument(taskId: string): Task | undefined {
  const cast = CAST.stories.find(({ story }) => taskIdOf(story) === taskId);
  const listed = LIVED_IN_TASKS.find((task) => task.id === taskId);

  if (cast === undefined || listed === undefined) return undefined;
  const { agents: _agents, ...task } = listed;

  return { ...task, description: { body: cast.story.task.description, assumptions: [] } };
}

const WORKING = CAST.stories.filter(({ story }) => story.agent?.status === AGENT_STATUS.RUNNING);

function listedAgent({ story, manager }: CastStory): readonly ListedAgent[] {
  const agent = story.agent;

  if (agent === undefined) return [];
  const createdAt = LANDED - agent.startedAgo;
  const items = TASK_INBOX_ITEMS.get(taskIdOf(story)) ?? [];
  const saidAt = Math.max(createdAt, ...items.map((item) => item.updatedAt));

  return [
    {
      id: agentIdOf(story),
      taskId: taskIdOf(story),
      workspaceId: LIVED_IN_WORKSPACE_ID,
      model: MODEL,
      effort: "high",
      title: agent.title,
      createdAt,
      status: agent.status,
      ...(agent.status === AGENT_STATUS.RUNNING
        ? {
            turnId: livedId(9, story.n),
            turn: { id: livedId(9, story.n), queuedAt: createdAt, status: TURN_STATUS.RUNNING },
          }
        : { turnId: null }),
      runStartedAt: createdAt,
      startedBy: refOf(agent.startedBy),
      runtime: AGENT_RUNTIME.CLAUDE_CODE,
      repository: story.task.repository ?? LIVED_IN_REPOSITORY.VESPIN,
      messagedAt: saidAt,
      saidAt,
      readThrough: saidAt,
      ...(manager === undefined ? undefined : { startedByAgentId: managerIdOf(manager) }),
      ...(agent.status === AGENT_STATUS.RUNNING ? undefined : { settledAt: saidAt }),
    },
  ];
}

function listedManager(spec: ManagerSpec): ListedAgent {
  const createdAt = LANDED - spec.createdAgo;
  const saidAt = LANDED - spec.saidAgo;

  return {
    id: managerIdOf(spec),
    taskId: null,
    workspaceId: LIVED_IN_WORKSPACE_ID,
    kind: AGENT_KIND.MANAGER,
    face: spec.face,
    model: MODEL,
    effort: "high",
    title: spec.title,
    createdAt,
    status: AGENT_STATUS.COMPLETED,
    turnId: null,
    runStartedAt: createdAt,
    startedBy: refOf(spec.owner),
    runtime: AGENT_RUNTIME.CLAUDE_CODE,
    repository: null,
    saidAt,
    readThrough: saidAt,
    settledAt: saidAt,
  };
}

const CHIEF_SAID = LANDED - 18 * MINUTE;

const CHIEF_OF_STAFF_CREATED = LANDED - 27 * DAY;

const CHIEF_OF_STAFF: ListedAgent = {
  id: CHIEF_OF_STAFF_ID,
  taskId: null,
  workspaceId: LIVED_IN_WORKSPACE_ID,
  kind: AGENT_KIND.MANAGER,
  managerRole: MANAGER_ROLE.CHIEF_OF_STAFF,
  face: { character: MANAGER_FACE_CHARACTER.GHOST, color: MANAGER_FACE_COLOR.BLUE },
  model: MODEL,
  effort: "high",
  title: "Chief of Staff",
  createdAt: CHIEF_OF_STAFF_CREATED,
  status: AGENT_STATUS.COMPLETED,
  turnId: null,
  runStartedAt: CHIEF_OF_STAFF_CREATED,
  startedBy: ME,
  runtime: AGENT_RUNTIME.CLAUDE_CODE,
  repository: null,
  saidAt: CHIEF_SAID,
  readThrough: CHIEF_SAID,
  settledAt: CHIEF_SAID,
};

export const LIVED_IN_AGENT = {
  CHIEF_OF_STAFF: CHIEF_OF_STAFF_ID,
} as const;

export const LIVED_IN_AGENTS: readonly ListedAgent[] = [
  CHIEF_OF_STAFF,
  ...CAST.managers.map(listedManager),
  ...CAST.stories.flatMap(listedAgent),
];

const FIRST_MANAGER = CAST.managers[0];
const FIRST_SOLO_AT_WORK = WORKING.find(({ manager }) => manager === undefined);

export const LIVED_IN_PINS = [
  ...(FIRST_MANAGER === undefined
    ? []
    : [{ agentId: managerIdOf(FIRST_MANAGER), taskId: null, pinnedAt: LANDED - 20 * DAY }]),
  ...(FIRST_SOLO_AT_WORK === undefined
    ? []
    : [
        {
          agentId: agentIdOf(FIRST_SOLO_AT_WORK.story),
          taskId: null,
          pinnedAt: LANDED - 50 * MINUTE,
        },
      ]),
];

interface SectionLooks {
  readonly n: number;
  readonly title: string;
  readonly icon: NonNullable<TasksView["taskSections"]>["sections"][number]["icon"];
  readonly createdAgo: number;
}

const SECTION_LOOKS = {
  [LIVED_IN_SECTION.RELEASE]: {
    n: 1,
    title: "v0.64.0",
    icon: { kind: TASK_SECTION_ICON_KIND.GLYPH, glyph: TASK_SECTION_GLYPH.ROCKET },
    createdAgo: 2 * DAY,
  },
  [LIVED_IN_SECTION.RELIABILITY]: {
    n: 2,
    title: "Reliability",
    icon: { kind: TASK_SECTION_ICON_KIND.GLYPH, glyph: TASK_SECTION_GLYPH.ZAP },
    createdAgo: 24 * DAY,
  },
  [LIVED_IN_SECTION.INBOX]: {
    n: 3,
    title: "Inbox & Search",
    icon: { kind: TASK_SECTION_ICON_KIND.GLYPH, glyph: TASK_SECTION_GLYPH.FLAG },
    createdAgo: 12 * DAY,
  },
  [LIVED_IN_SECTION.IOS]: {
    n: 4,
    title: "iOS",
    icon: { kind: TASK_SECTION_ICON_KIND.EMOJI, emoji: "📱" },
    createdAgo: 21 * DAY,
  },
} as const satisfies Record<LivedInSectionKey, SectionLooks>;

const SECTIONED = CAST.stories.flatMap(({ story }) =>
  story.section === undefined || story.agent === undefined
    ? []
    : [{ story, section: story.section, agent: story.agent }],
);

const USED_SECTIONS = [...new Set(SECTIONED.map(({ section }) => section))];

export const LIVED_IN_SECTIONS: NonNullable<TasksView["taskSections"]> = {
  sections: USED_SECTIONS.map((key) => {
    const looks = SECTION_LOOKS[key];

    return {
      id: livedId(3, looks.n),
      workspaceId: LIVED_IN_WORKSPACE_ID,
      title: looks.title,
      icon: looks.icon,
      createdAt: LANDED - looks.createdAgo,
    };
  }),
  entries: [],
  agentEntries: SECTIONED.map(({ story, section, agent }) => ({
    agentId: agentIdOf(story),
    sectionId: livedId(3, SECTION_LOOKS[section].n),
    addedAt: LANDED - agent.startedAgo + MINUTE,
  })),
};

function pullRequestOf({ story }: CastStory) {
  const pullRequest = story.agent?.pullRequest;

  if (pullRequest === undefined) return [];
  const repository = story.task.repository ?? LIVED_IN_REPOSITORY.VESPIN;

  return [
    {
      agentId: agentIdOf(story),
      taskId: taskIdOf(story),
      pullRequest: {
        number: pullRequest.number,
        title: pullRequest.title,
        url: `https://github.com/${repository}/pull/${pullRequest.number}`,
        state:
          story.task.status === TASK_STATUS.DONE
            ? PULL_REQUEST_STATE.MERGED
            : PULL_REQUEST_STATE.OPEN,
        checks: pullRequest.checks,
        additions: pullRequest.additions,
        deletions: pullRequest.deletions,
        changedFiles: pullRequest.changedFiles,
      },
    },
  ];
}

export const LIVED_IN_AGENT_PULL_REQUESTS = CAST.stories.flatMap(pullRequestOf);

export const LIVED_IN_TASK_PULL_REQUESTS = LIVED_IN_AGENT_PULL_REQUESTS.map(
  ({ agentId, taskId, pullRequest }) => ({ taskId, pullRequests: [{ ...pullRequest, agentId }] }),
);

const SLACK_ARCHIVE = "https://stage-example.slack.com/archives/C0STAGEENG";

interface ChatLine {
  readonly ago: number;
  readonly text: string;
  readonly from?: LivedInPersonKey | undefined;
  readonly slack?: true | undefined;
}

function chatLines(
  rowKey: string,
  chatNumber: number,
  agentName: string,
  lines: readonly ChatLine[],
): readonly ManagerChatLiveMessage[] {
  const idPrefix = chatNumber === 0 ? "c0" : `m${chatNumber}`;
  const thread = `${SLACK_ARCHIVE}/p1765900${chatNumber.toString().padStart(3, "0")}000100`;

  return lines.map((line, index) => {
    const seq = index + 1;
    const id = `${idPrefix}${seq.toString(16).padStart(6, "0")}`;
    const person = line.from === undefined ? undefined : refOf(line.from);

    return {
      id,
      clientKey: `lived-in-${rowKey}-${seq}`,
      seq,
      authorKind: person === undefined ? MANAGER_CHAT_AUTHOR.AGENT : MANAGER_CHAT_AUTHOR.PERSON,
      authorUserId: person?.userId ?? null,
      authorName: person?.name ?? agentName,
      text: line.text,
      attachments: [],
      threadRoot: null,
      broadcast: false,
      turnId: null,
      lineId: null,
      createdAt: LANDED - line.ago,
      editedAt: null,
      ...(line.slack === true
        ? person === undefined
          ? { slackMirrored: true, slackThreadUrl: thread, slackMessageUrl: `${thread}?reply=1` }
          : { slackMirrored: true, slackThreadUrl: thread, slackWritten: true }
        : undefined),
    };
  });
}

function rollupAnswer(): string {
  const waiting = CAST.managers.filter((manager) => manager.asks.length > 0);
  const lines = CAST.managers.map((manager) => manager.doing);
  const names = waiting.map((manager) => manager.title);

  const named =
    names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;

  return [
    `You have ${CAST.managers.length} Managers, and ${WORKING.filter(({ manager }) => manager !== undefined).length} of their agents are at work.`,
    ...lines,
    ...(waiting.length === 0
      ? []
      : [
          `${named} ${waiting.length === 1 ? "is" : "are"} waiting on you; ${waiting.length === 1 ? "its ask is" : "their asks are"} in your Inbox.`,
        ]),
  ].join("\n\n");
}

function answerOf(exchange: ChiefExchange): string {
  return exchange.key === LIVED_IN_CHIEF_ROLLUP ? rollupAnswer() : exchange.answer;
}

const NUMBER_WORDS = ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine"];

function standupAnswer(): string {
  const asks = [...TASK_INBOX_ITEMS.values(), ...Object.values(AGENT_INBOX_ITEMS)]
    .flat()
    .filter(asking);

  const lead = CAST.managers[0]?.stories.flatMap((story) => story.inbox ?? [])[0];
  const first = lead?.title ?? asks[0]?.title;
  const count = NUMBER_WORDS[asks.length] ?? String(asks.length);

  return `${count} things wait in your Inbox${first === undefined ? "" : `, "${first}" first`}. ${WORKING.length} agents are at work.`;
}

function chiefLines(): readonly ChatLine[] {
  const [older, newer] = CAST.chief;
  const [lead, second] = CAST.managers;

  return [
    ...(lead === undefined
      ? []
      : [
          { ago: 6 * DAY, text: lead.setup[0], from: "NORA" as const },
          { ago: 6 * DAY - 2 * MINUTE, text: lead.setup[1] },
        ]),
    ...(older === undefined
      ? []
      : [
          { ago: 2 * DAY, text: older.ask, from: "NORA" as const },
          { ago: 2 * DAY - 3 * MINUTE, text: answerOf(older) },
        ]),
    ...(second === undefined
      ? []
      : [
          { ago: 5 * HOUR, text: second.chief[0], from: "NORA" as const },
          { ago: 5 * HOUR - 2 * MINUTE, text: second.chief[1] },
        ]),
    ...(newer === undefined
      ? []
      : [
          { ago: 66 * MINUTE, text: newer.ask, from: "NORA" as const },
          { ago: 64 * MINUTE, text: answerOf(newer) },
        ]),
    { ago: 20 * MINUTE, text: "Anything need me before standup?", from: "NORA" },
    { ago: 18 * MINUTE, text: standupAnswer() },
  ];
}

const CHIEF_LINES = chatLines("chief-of-staff", 0, "Chief of Staff", chiefLines());

export const LIVED_IN_CHIEF_CHAT = {
  messages: CHIEF_LINES.toReversed(),
};

export const LIVED_IN_MANAGER_CHATS: Readonly<
  Record<string, { readonly messages: readonly ManagerChatLiveMessage[] }>
> = Object.fromEntries(
  CAST.managers.map((manager) => [
    managerIdOf(manager),
    { messages: chatLines(manager.key, manager.n, manager.title, manager.chat).toReversed() },
  ]),
);

function asked(
  id: string,
  at: number,
  text: string,
  who: LivedInPersonKey,
): AgentTranscriptMessage {
  const sender = refOf(who);

  return {
    id,
    role: MESSAGE_ROLE.USER,
    parts: [{ type: "text", text }],
    sentAt: at,
    sentBy: { kind: AGENT_SENDER.MEMBER, userId: sender.userId, name: sender.name },
  };
}

function bash(callId: string, command: string, description: string, stdout?: string): WireRecord {
  return stdout === undefined
    ? {
        type: `tool-${AGENT_TOOL.BASH}`,
        toolCallId: callId,
        state: "input-available",
        input: { command, description },
      }
    : {
        type: `tool-${AGENT_TOOL.BASH}`,
        toolCallId: callId,
        state: "output-available",
        input: { command, description },
        output: { stdout, stderr: "", exitCode: 0 },
      };
}

function transcriptOf(
  id: string,
  title: string,
  status: ListedAgent["status"],
  startedBy: LivedInPersonKey,
  startedAgo: number,
  story: TranscriptSpec,
): AppTranscript {
  const startedAt = LANDED - startedAgo;
  const running = status === AGENT_STATUS.RUNNING;
  const followed = story.followUp !== undefined;

  const messages: readonly AgentTranscriptMessage[] = [
    asked(`${id}-ask`, startedAt, story.brief, startedBy),
    {
      id: `${id}-work`,
      role: MESSAGE_ROLE.ASSISTANT,
      parts: [
        { type: "step-start" },
        bash(`${id}-search`, ...story.search),
        { type: "text", text: story.finding },
        bash(`${id}-test`, ...story.test),
        ...(story.wrapUp === "" ? [] : [{ type: "text", text: story.wrapUp }]),
      ],
      startedAt: startedAt + MINUTE,
      ...(running && !followed ? undefined : { finishedAt: startedAt + 12 * MINUTE }),
    },
    ...(story.followUp === undefined
      ? []
      : [
          asked(`${id}-follow`, startedAt + 20 * MINUTE, story.followUp[1], story.followUp[0]),
          {
            id: `${id}-followed`,
            role: MESSAGE_ROLE.ASSISTANT,
            parts: [{ type: "step-start" }, { type: "text", text: story.followUp[2] }],
            startedAt: startedAt + 21 * MINUTE,
            ...(running ? undefined : { finishedAt: startedAt + 22 * MINUTE }),
          },
        ]),
  ];

  return {
    messages,
    cursor: `${messages.length}:0`,
    word: { status, runStartedAt: startedAt, title, caughtUp: true },
    pages: 1,
  };
}

export const LIVED_IN_TRANSCRIPTS: ReadonlyMap<string, AppTranscript> = new Map(
  CAST.stories.flatMap(({ story }) =>
    story.agent === undefined
      ? []
      : [
          [
            agentIdOf(story),
            transcriptOf(
              agentIdOf(story),
              story.agent.title,
              story.agent.status,
              story.agent.startedBy,
              story.agent.startedAgo,
              story.agent.transcript,
            ),
          ] as const,
        ],
  ),
);

function automationRun(n: number, agoHours: number, title: string): AutomationRunSummary {
  const firedAt = LANDED - agoHours * HOUR;

  return {
    id: livedId(7, n),
    firing: { kind: AUTOMATION_FIRING.SCHEDULE, dueAt: firedAt },
    status: AUTOMATION_RUN_STATUS.STARTED,
    reason: null,
    agent: { id: livedId(8, n), title, status: AGENT_STATUS.COMPLETED },
    firedAt,
    settledAt: firedAt + 6 * MINUTE,
  };
}

const BUG_TRIAGE = LIVED_IN_MANAGERS.find(
  (manager) => manager.key === LIVED_IN_MANAGER_KEY.BUG_TRIAGE,
);

export function livedInAutomations(): readonly AutomationSummary[] {
  const common = {
    taskId: null,
    taskName: null,
    workspaceId: LIVED_IN_WORKSPACE_ID,
    enabled: true,
    pausedReason: null,
    guards: AUTOMATION_DEFAULT_GUARDS,
    scope: AUTOMATION_SCOPE.WORKSPACE,
    repositories: [LIVED_IN_REPOSITORY.VESPIN],
  } as const;

  const scheduled = (manager: ManagerSpec, inCast: boolean): readonly AutomationSummary[] => {
    const spec = manager.automation;

    if (spec === undefined) return [];

    return [
      {
        ...common,
        id: livedId(6, 0x10 + manager.n),
        name: spec.name,
        trigger: {
          kind: AUTOMATION_TRIGGER.SCHEDULE,
          cron: spec.cron,
          timezone: "America/New_York",
        },
        action: { kind: AUTOMATION_ACTION.AGENT, prompt: spec.prompt },
        nextRunAt: LANDED + spec.nextRunHours * HOUR,
        lastRun: automationRun(0x10 + manager.n, spec.lastRunHoursAgo, spec.lastRun),
        target: inCast
          ? { kind: AUTOMATION_TARGET.SAME_AGENT, agentId: managerIdOf(manager) }
          : { kind: AUTOMATION_TARGET.NEW_AGENT },
        createdAt: LANDED - manager.createdAgo + HOUR,
        mine: manager.owner === "NORA",
        creatorId: refOf(manager.owner).userId,
      },
    ];
  };

  const castBugTriage = CAST.managers.some((manager) => manager === BUG_TRIAGE);

  return [
    {
      ...common,
      id: livedId(6, 1),
      name: "Morning standup notes",
      trigger: {
        kind: AUTOMATION_TRIGGER.SCHEDULE,
        cron: "30 8 * * 1-5",
        timezone: "America/New_York",
      },
      action: {
        kind: AUTOMATION_ACTION.AGENT,
        prompt: "Tell me what merged yesterday, what's blocked, and what waits on me.",
      },
      nextRunAt: LANDED + 14 * HOUR,
      lastRun: automationRun(1, 10, "Standup notes for Wednesday"),
      target: { kind: AUTOMATION_TARGET.SAME_AGENT, agentId: CHIEF_OF_STAFF_ID },
      createdAt: LANDED - 20 * DAY,
      mine: true,
      creatorId: ME.userId,
    },
    ...(BUG_TRIAGE === undefined ? [] : scheduled(BUG_TRIAGE, castBugTriage)),
    {
      ...common,
      id: livedId(6, 2),
      name: "Review pull requests",
      trigger: {
        kind: AUTOMATION_TRIGGER.GITHUB,
        event: GITHUB_TRIGGER_EVENT.PULL_REQUEST_UPDATED,
        drafts: false,
      },
      action: {
        kind: AUTOMATION_ACTION.AGENT,
        prompt: "Review the pull request and comment on the lines that need a change.",
      },
      nextRunAt: null,
      lastRun: automationRun(2, 1, "Review #15196"),
      target: { kind: AUTOMATION_TARGET.NEW_AGENT },
      createdAt: LANDED - 25 * DAY,
      mine: false,
      creatorId: refOf("MARCUS").userId,
    },
    ...CAST.managers
      .filter((manager) => manager !== BUG_TRIAGE)
      .flatMap((manager) => scheduled(manager, true)),
  ];
}

export const LIVED_IN_ME_REF = { userId: LIVED_IN_ME.userId, name: LIVED_IN_ME.name };
