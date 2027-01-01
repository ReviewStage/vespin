import {
  type ChiefExchange,
  LIVED_IN_CHIEF_EXCHANGES,
  LIVED_IN_CHIEF_ROLLUP,
  LIVED_IN_CHIEF_THREADS,
} from "@repo/demo/chief";
import { livedInAgentId, livedInId, livedInTaskId } from "@repo/demo/ids";
import { LIVED_IN_ME, type LivedInPersonKey, refOf } from "@repo/demo/people";
import { LIVED_IN_MEDIA } from "@repo/demo/pictures";
import {
  type InboxSpec,
  LIVED_IN_MANAGER_KEY,
  LIVED_IN_MANAGERS,
  LIVED_IN_QUIET_TASKS,
  LIVED_IN_SOLO_STORIES,
  livedInManagerId,
  type ManagerSpec,
  type StorySpec,
  type TranscriptSpec,
} from "@repo/demo/stories";
import { LIVED_IN_REPOSITORY, LIVED_IN_WORKSPACE_ID } from "@repo/demo/workspace";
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
import {
  MANAGER_CHAT_AUTHOR,
  type ManagerChatAttachment,
  type ManagerChatLiveMessage,
} from "@repo/features/manager-chat-live";
import { MANAGER_FACE_CHARACTER, MANAGER_FACE_COLOR } from "@repo/features/manager-face";
import { TASK_STATUS, type Task, type TaskSummary } from "@repo/features/task-wire";
import type { TasksView } from "@repo/features/tasks-view";
import type {
  AppInboxSlice,
  AppInboxTask,
  AppInboxTaskHolding,
  AppTranscript,
} from "@repo/host/app-state";
import { MESSAGE_CHANNEL, MESSAGE_ROLE, TURN_STATUS, type WireRecord } from "@repo/wire";
import { LIVED_IN_PLAYING, SCRIPTED_AGENT } from "./lived-in-script.js";
import { LIVED_IN_VARIANT, seededShuffle } from "./lived-in-variant.js";

const LANDED = Date.now();
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const SQUEEZED_SPAN = 2 * HOUR;
const SQUEEZE_KNEE = 10 * MINUTE;
const SQUEEZED_OLDEST = 30 * DAY;

function landedAgo(ago: number): number {
  if (ago <= 0) return LANDED - ago;
  const squeezed = Math.log1p(ago / SQUEEZE_KNEE) / Math.log1p(SQUEEZED_OLDEST / SQUEEZE_KNEE);

  return LANDED - Math.min(SQUEEZED_SPAN, SQUEEZED_SPAN * squeezed);
}

const MODEL = "anthropic/claude-opus-5.6";

const CAST_SIZE = 6;

const OPENED_SIZE = 2;

const ME = refOf("DEAN");

const CHIEF_OF_STAFF_ID = livedInId(1, 1);

function agentIdOf(story: StorySpec): string {
  return livedInAgentId(story.n);
}

function taskIdOf(story: StorySpec): string {
  return livedInTaskId(story.n);
}

interface CastStory {
  readonly story: StorySpec;
  readonly manager: ManagerSpec | undefined;
}

interface LivedInCast {
  readonly managers: readonly ManagerSpec[];
  readonly stories: readonly CastStory[];
}

const DEFAULT_CAST = {
  managers: [
    LIVED_IN_MANAGER_KEY.RELEASES,
    LIVED_IN_MANAGER_KEY.BUG_FIXER,
    LIVED_IN_MANAGER_KEY.IOS,
    LIVED_IN_MANAGER_KEY.INFRA,
    LIVED_IN_MANAGER_KEY.PRODUCT,
    LIVED_IN_MANAGER_KEY.CODE_HEALTH,
  ],
  solo: [31, 32, 33],
  quiet: [51, 52, 53, 54, 55],
} as const;

function picked<Item>(
  items: readonly Item[],
  wanted: readonly (string | number)[],
  keyOf: (item: Item) => string | number,
): readonly Item[] {
  return wanted.flatMap((key) => items.filter((item) => keyOf(item) === key));
}

const SOLO_HOMES = [
  LIVED_IN_MANAGER_KEY.PRODUCT,
  LIVED_IN_MANAGER_KEY.AGENT_ERGONOMICS,
  LIVED_IN_MANAGER_KEY.FEEDBACK,
  LIVED_IN_MANAGER_KEY.DEV_REL,
] as const;

function soloHome(managers: readonly ManagerSpec[]): ManagerSpec | undefined {
  const homes = SOLO_HOMES.map((key) => managers.find((manager) => manager.key === key));

  return homes.find((manager) => manager !== undefined) ?? managers.at(-1);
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

  return {
    managers,
    stories: [
      ...managers.flatMap((manager) => manager.stories.map((story) => ({ story, manager }))),
      ...solo.map((story) => ({ story, manager: soloHome(managers) })),
      ...quiet.map((story) => ({ story, manager: undefined })),
    ],
  };
}

const CAST = livedInCast(LIVED_IN_VARIANT ?? LIVED_IN_PLAYING.variant);

function inboxMessage(id: string, line: InboxSpec["thread"][number]): InboxMessage {
  if (line.from !== undefined) {
    return {
      id,
      author: INBOX_MESSAGE_AUTHOR.MEMBER,
      member: refOf(line.from),
      text: line.text,
      createdAt: landedAgo(line.ago),
    };
  }

  return {
    id,
    author: INBOX_MESSAGE_AUTHOR.AGENT,
    text: line.text,
    ...(line.steps === undefined
      ? undefined
      : { ask: { type: INBOX_ASK.DO, steps: line.steps, status: INBOX_ASK_STATUS.OPEN } }),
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
    ...filesOf(line),
    createdAt: landedAgo(line.ago),
  };
}

function filesOf(line: InboxSpec["thread"][number]): Pick<InboxMessage, "files"> | undefined {
  if (line.files === undefined) return undefined;

  return {
    files: line.files.flatMap(({ id, name }) => {
      const media = LIVED_IN_MEDIA.get(id);

      return media === undefined
        ? []
        : [
            {
              attachmentId: id,
              name,
              mediaType: media.mediaType,
              width: media.width,
              height: media.height,
            },
          ];
    }),
  };
}

function inboxItem(
  n: number,
  agentId: string,
  spec: InboxSpec,
  startedBy: LivedInPersonKey,
): InboxItem {
  const thread = spec.thread.map((line, index) => inboxMessage(livedInId(4, n * 16 + index), line));
  const first = thread[0]?.createdAt ?? LANDED;
  const last = thread.at(-1)?.createdAt ?? first;
  const latestPost = thread.findLast((message) => message.author === INBOX_MESSAGE_AUTHOR.AGENT);

  return {
    id: livedInId(5, n),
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

const AGENT_INBOX_ITEMS = {
  [CHIEF_OF_STAFF_ID]: [],
  ...Object.fromEntries(
    CAST.managers.map((manager) => [
      livedInManagerId(manager),
      manager.asks.map((spec, index) =>
        inboxItem(0x800 + manager.n * 8 + index, livedInManagerId(manager), spec, manager.owner),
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

function summaryOf({ story, manager }: CastStory): TaskSummary {
  const { task, agent } = story;
  const assignee = refOf(task.assignee);
  const items = TASK_INBOX_ITEMS.get(taskIdOf(story)) ?? [];
  const settled = task.status === TASK_STATUS.DONE || task.status === TASK_STATUS.CANCELED;

  return {
    id: taskIdOf(story),
    workspaceId: LIVED_IN_WORKSPACE_ID,
    name: task.name,
    createdAt: landedAgo(task.createdAgo),
    updatedAt: landedAgo(task.updatedAgo),
    repository: task.repository ?? LIVED_IN_REPOSITORY.VESPIN,
    status: task.status,
    priority: task.priority,
    number: 14_100 + story.n,
    ownerId: assignee.userId,
    createdBy: assignee,
    assignee,
    blockedBy: [],
    blocks: [],
    ...(manager === undefined
      ? undefined
      : {
          manager: { agentId: livedInManagerId(manager), name: manager.title, face: manager.face },
        }),
    ...(settled ? { completedAt: landedAgo(task.updatedAgo) } : undefined),
    ...(agent === undefined
      ? undefined
      : {
          agents: {
            total: 1,
            working: agent.status === AGENT_STATUS.RUNNING ? 1 : 0,
            activityAt: Math.max(
              landedAgo(task.updatedAgo),
              ...items.map((item) => item.updatedAt),
            ),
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
  const createdAt = landedAgo(agent.startedAgo);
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
            turnId: livedInId(9, story.n),
            turn: { id: livedInId(9, story.n), queuedAt: createdAt, status: TURN_STATUS.RUNNING },
          }
        : { turnId: null }),
      runStartedAt: createdAt,
      ...(agent.milestones === undefined
        ? undefined
        : {
            milestones: agent.milestones.map(({ ago, ...step }) => ({
              ...step,
              at: landedAgo(ago),
            })),
          }),
      startedBy: refOf(agent.startedBy),
      runtime: AGENT_RUNTIME.CLAUDE_CODE,
      repository: story.task.repository ?? LIVED_IN_REPOSITORY.VESPIN,
      saidAt,
      readThrough: saidAt,
      ...(manager === undefined ? undefined : { startedByAgentId: livedInManagerId(manager) }),
      ...(agent.status === AGENT_STATUS.RUNNING ? undefined : { settledAt: saidAt }),
    },
  ];
}

function listedManager(spec: ManagerSpec): ListedAgent {
  const createdAt = landedAgo(spec.createdAgo);
  const saidAt = landedAgo(spec.saidAgo);

  return {
    id: livedInManagerId(spec),
    taskId: null,
    workspaceId: LIVED_IN_WORKSPACE_ID,
    kind: AGENT_KIND.MANAGER,
    face: spec.face,
    model: spec.model,
    effort: spec.effort,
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

const CHIEF_SAID = landedAgo(18 * MINUTE);

const CHIEF_OF_STAFF_CREATED = landedAgo(27 * DAY);

const CHIEF_OF_STAFF: ListedAgent = {
  id: CHIEF_OF_STAFF_ID,
  taskId: null,
  workspaceId: LIVED_IN_WORKSPACE_ID,
  kind: AGENT_KIND.MANAGER,
  managerRole: MANAGER_ROLE.CHIEF_OF_STAFF,
  isPrivate: true,
  face: {
    character: MANAGER_FACE_CHARACTER.GHOST,
    color: MANAGER_FACE_COLOR.ORANGE,
    glyph: "crown",
  },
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

export const LIVED_IN_AGENTS: readonly ListedAgent[] = [
  CHIEF_OF_STAFF,
  ...CAST.managers.map(listedManager),
  ...CAST.stories.flatMap(listedAgent),
];

export const LIVED_IN_PINS: NonNullable<TasksView["taskAgentPins"]> = [];

export const LIVED_IN_SECTIONS: NonNullable<TasksView["taskSections"]> = {
  sections: [],
  entries: [],
  agentEntries: [],
};

export const LIVED_IN_OPENED_MANAGERS: readonly string[] = CAST.managers
  .filter((manager, index) => index < OPENED_SIZE || manager.key === LIVED_IN_MANAGER_KEY.PRODUCT)
  .map(livedInManagerId);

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

export interface LivedInChatLine {
  readonly ago: number;
  readonly text: string;
  readonly from?: LivedInPersonKey | undefined;
  readonly slack?: true | undefined;
  readonly at?: number | undefined;
  readonly clientKey?: string | undefined;
  readonly replies?: readonly LivedInChatLine[] | undefined;
  readonly replyTo?: LivedInChatLine | undefined;
  readonly attachments?: readonly ManagerChatAttachment[] | undefined;
}

function chatLines(
  rowKey: string,
  chatNumber: number,
  agentName: string,
  lines: readonly LivedInChatLine[],
): readonly ManagerChatLiveMessage[] {
  const idPrefix = chatNumber === 0 ? "c0" : `m${chatNumber}`;
  const thread = `${SLACK_ARCHIVE}/p1765900${chatNumber.toString().padStart(3, "0")}000100`;

  const placed = lines.flatMap((line) => [
    { line, root: line.replyTo },
    ...(line.replies ?? []).map((reply) => ({ line: reply, root: line })),
  ]);

  const idOf = (seq: number) => `${idPrefix}${seq.toString(16).padStart(6, "0")}`;
  const rootSeq = new Map<LivedInChatLine, number>();

  return placed.map(({ line, root }, index) => {
    const seq = index + 1;
    const id = idOf(seq);
    const person = line.from === undefined ? undefined : refOf(line.from);
    const rootAt = root === undefined ? undefined : rootSeq.get(root);

    if (root === undefined) rootSeq.set(line, seq);

    return {
      id,
      clientKey: line.clientKey ?? `lived-in-${rowKey}-${seq}`,
      seq,
      authorKind: person === undefined ? MANAGER_CHAT_AUTHOR.AGENT : MANAGER_CHAT_AUTHOR.PERSON,
      authorUserId: person?.userId ?? null,
      authorName: person?.name ?? agentName,
      text: line.text,
      attachments: line.attachments ?? [],
      threadRoot: rootAt === undefined ? null : idOf(rootAt),
      broadcast: false,
      turnId: null,
      lineId: null,
      createdAt: line.at ?? landedAgo(line.ago),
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

function chiefLines(): readonly LivedInChatLine[] {
  return LIVED_IN_CHIEF_THREADS.map((thread) => ({
    ago: thread.ago,
    text: thread.text,
    from: thread.from,
    replies: thread.replies.map((reply) => ({
      ago: reply.ago,
      text: reply.text,
      from: reply.from,
    })),
  }));
}

interface ChatSource {
  readonly rowKey: string;
  readonly n: number;
  readonly name: string;
  readonly lines: readonly LivedInChatLine[];
}

const CHAT_SOURCES: ReadonlyMap<string, ChatSource> = new Map<string, ChatSource>([
  [
    CHIEF_OF_STAFF_ID,
    { rowKey: "chief-of-staff", n: 0, name: "Chief of Staff", lines: chiefLines() },
  ],
  ...CAST.managers.map(
    (manager) =>
      [
        livedInManagerId(manager),
        { rowKey: manager.key, n: manager.n, name: manager.title, lines: manager.chat },
      ] as const,
  ),
]);

export function livedInManagerChats(
  sent: ReadonlyMap<string, readonly LivedInChatLine[]>,
): Readonly<Record<string, { readonly messages: readonly ManagerChatLiveMessage[] }>> {
  return Object.fromEntries(
    [...CHAT_SOURCES].map(([agentId, chat]) => [
      agentId,
      {
        messages: chatLines(chat.rowKey, chat.n, chat.name, [
          ...chat.lines,
          ...(sent.get(agentId) ?? []),
        ]).toReversed(),
      },
    ]),
  );
}

function plainWords(text: string): string {
  return text
    .toLowerCase()
    .replaceAll(/[^\p{L}\p{N}#]+/gu, " ")
    .trim();
}

export function livedInReplyTo(agentId: string, text: string): string | undefined {
  if (agentId !== CHIEF_OF_STAFF_ID) return undefined;
  const asked = plainWords(text);
  const exchange = LIVED_IN_CHIEF_EXCHANGES.find((each) => plainWords(each.ask) === asked);

  return exchange === undefined ? undefined : answerOf(exchange);
}

export function livedInChatAgentId(key: string): string | undefined {
  if (key === SCRIPTED_AGENT.CHIEF_OF_STAFF) return CHIEF_OF_STAFF_ID;
  const manager = CAST.managers.find((each) => each.key === key);

  return manager === undefined ? undefined : livedInManagerId(manager);
}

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
    metadata: { channel: MESSAGE_CHANNEL.TYPED },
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
  const startedAt = landedAgo(startedAgo);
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

export interface LivedInStartedStory {
  readonly agent: ListedAgent;
  readonly task: TaskSummary;
  readonly document: Task;
  readonly transcript: AppTranscript;
  readonly pullRequest: (typeof LIVED_IN_AGENT_PULL_REQUESTS)[number] | undefined;
}

function startedNow(story: StorySpec, at: number): StorySpec {
  const shift = LANDED - at;
  const { task, agent } = story;

  return {
    ...story,
    task: { ...task, createdAgo: task.createdAgo + shift, updatedAgo: task.updatedAgo + shift },
    ...(agent === undefined
      ? undefined
      : { agent: { ...agent, startedAgo: agent.startedAgo + shift } }),
  };
}

export function livedInStartedStory(
  managerKey: string,
  spec: StorySpec,
  at: number,
): LivedInStartedStory | undefined {
  const manager = LIVED_IN_MANAGERS.find((each) => each.key === managerKey);
  const story = startedNow(spec, at);
  const [agent] = listedAgent({ story, manager });

  if (agent === undefined || story.agent === undefined) return undefined;
  const { agents: _agents, ...task } = summaryOf({ story, manager });

  return {
    agent,
    task: summaryOf({ story, manager }),
    document: { ...task, description: { body: story.task.description, assumptions: [] } },
    transcript: transcriptOf(
      agent.id,
      story.agent.title,
      story.agent.status,
      story.agent.startedBy,
      story.agent.startedAgo,
      story.agent.transcript,
    ),
    pullRequest: pullRequestOf({ story, manager })[0],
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
  const firedAt = landedAgo(agoHours * HOUR);

  return {
    id: livedInId(7, n),
    firing: { kind: AUTOMATION_FIRING.SCHEDULE, dueAt: firedAt },
    status: AUTOMATION_RUN_STATUS.STARTED,
    reason: null,
    agent: { id: livedInId(8, n), title, status: AGENT_STATUS.COMPLETED },
    firedAt,
    settledAt: firedAt + 6 * MINUTE,
  };
}

const BUG_FIXER = LIVED_IN_MANAGERS.find(
  (manager) => manager.key === LIVED_IN_MANAGER_KEY.BUG_FIXER,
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
        id: livedInId(6, 0x10 + manager.n),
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
          ? { kind: AUTOMATION_TARGET.SAME_AGENT, agentId: livedInManagerId(manager) }
          : { kind: AUTOMATION_TARGET.NEW_AGENT },
        createdAt: landedAgo(manager.createdAgo - HOUR),
        mine: manager.owner === "DEAN",
        creatorId: refOf(manager.owner).userId,
      },
    ];
  };

  const releases = CAST.managers.find((manager) => manager.key === LIVED_IN_MANAGER_KEY.RELEASES);

  const releaseWork = (manager: ManagerSpec): readonly AutomationSummary[] => {
    const aimed = {
      ...common,
      target: { kind: AUTOMATION_TARGET.SAME_AGENT, agentId: livedInManagerId(manager) },
      mine: manager.owner === "DEAN",
      creatorId: refOf(manager.owner).userId,
      nextRunAt: null,
    } as const;

    return [
      {
        ...aimed,
        id: livedInId(6, 3),
        name: "Failed checks on main",
        trigger: { kind: AUTOMATION_TRIGGER.GITHUB, event: GITHUB_TRIGGER_EVENT.CHECK_FAILED },
        action: {
          kind: AUTOMATION_ACTION.AGENT,
          prompt: "Read the failed check's log and start an agent on the fix.",
        },
        lastRun: automationRun(3, 3, "Fix the failed typecheck"),
        createdAt: landedAgo(12 * DAY),
      },
      {
        ...aimed,
        id: livedInId(6, 4),
        name: "TestFlight build reminder",
        enabled: false,
        trigger: {
          kind: AUTOMATION_TRIGGER.SCHEDULE,
          cron: "0 10 * * 2",
          timezone: "America/New_York",
        },
        action: {
          kind: AUTOMATION_ACTION.AGENT,
          prompt: "Tell me which commits the next TestFlight build would carry.",
        },
        lastRun: null,
        createdAt: landedAgo(8 * DAY),
      },
    ];
  };

  const castBugFixer = CAST.managers.some((manager) => manager === BUG_FIXER);

  return [
    {
      ...common,
      id: livedInId(6, 1),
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
      createdAt: landedAgo(20 * DAY),
      mine: true,
      creatorId: ME.userId,
    },
    ...(BUG_FIXER === undefined ? [] : scheduled(BUG_FIXER, castBugFixer)),
    {
      ...common,
      id: livedInId(6, 2),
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
      createdAt: landedAgo(25 * DAY),
      mine: false,
      creatorId: refOf("CHARLES").userId,
    },
    ...CAST.managers
      .filter((manager) => manager !== BUG_FIXER)
      .flatMap((manager) => scheduled(manager, true)),
    ...(releases === undefined ? [] : releaseWork(releases)),
  ];
}

export const LIVED_IN_ME_REF = { userId: LIVED_IN_ME.userId, name: LIVED_IN_ME.name };
