import {
  LIVED_IN_ORG,
  LIVED_IN_PERSONAL_WORKSPACE,
  LIVED_IN_WORKSPACE,
} from "@repo/demo/workspace";
import { AGENT_BRIEF, AGENT_STATUS, type AgentSummary } from "@repo/features/agent-wire";
import {
  DESCRIPTION_COMMENT_ACTOR,
  DESCRIPTION_COMMENT_ENTRY,
  DESCRIPTION_COMMENT_SCOPE,
  DESCRIPTION_COMMENT_STATUS,
  type DescriptionCommentEntry,
  type DescriptionCommentThread,
  type DescriptionCommentWriter,
} from "@repo/features/description-comment-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import {
  DESCRIPTION_ACTOR,
  type Description,
  type DescriptionRevisionLine,
  type DescriptionRevisionsAnswer,
  TASK_PRIORITY,
  TASK_STATUS,
  type Task,
  type TaskStatus,
  type TaskSummary,
} from "@repo/features/task-wire";
import {
  COMMENT_SUBJECT,
  type ListedTasksView,
  TASK_CALL_FAILURE,
  TASKS_READ,
  type TasksView,
} from "@repo/features/tasks-view";
import type { Workspace } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import {
  type AppDescriptionComments,
  type AppHeldById,
  type AppHeldTasks,
  type AppHistories,
  type AppRepositoryLists,
  type AppStateSnapshot,
  EVERY_WORKSPACE,
  RUN_PROFILE,
} from "@repo/host/app-state";
import type { PortActKind, PortActPayload, PortActResult } from "@repo/host/contract";
import { customMcpActAnswer } from "@repo/host/fixture-custom-mcp";
import { FIXTURE_IDS, FIXTURE_TASK_NAME, fixtureStageUnanswered } from "@repo/host/fixture-stage";
import type { SettingsLink } from "@repo/settings/settings-views";
import { agentColumnTab, agentSidePanel } from "./agent-fixture.js";
import {
  automationsAppState,
  automationsLaunchPlace,
  automationsTasksView,
} from "./automations-fixture.js";
import type { AutomationsPlace } from "./automations-place.js";
import { inboxPullRequestAppState } from "./inbox-pull-request-fixture.js";
import {
  opensTasks,
  openTasksActAnswer,
  openTasksAppState,
  openTasksView,
} from "./open-tasks-fixture.js";
import {
  FIXTURE_PERSON,
  settingsActAnswer,
  settingsAppState,
  settingsLaunchLink,
  settingsTasksView,
} from "./settings-fixture.js";
import { MAIN_TAB, SIDE_PANEL_TABS, SIDE_PANEL_WIDTH } from "./task-tab-model.js";
import type { MainTab } from "./use-main-tabs.js";
import type { SidePanelState, StagedSidePanel } from "./use-side-panel.js";

const FIXTURE_FIRST: Workspace = LIVED_IN_WORKSPACE;

const FIXTURE_TEAM: Workspace = LIVED_IN_PERSONAL_WORKSPACE;

const FIXTURE_WORKSPACES: readonly Workspace[] = [FIXTURE_FIRST, FIXTURE_TEAM];

export const FIXTURE_WORKSPACE_IDS: readonly string[] = FIXTURE_WORKSPACES.map(({ id }) => id);

const FIXTURE_SECTIONS = [
  "## Context",
  "Only an admin can add someone to a workspace, by creating their account by hand, so " +
    "members wait on an admin to bring a teammate in.",
  "## Goal",
  "- A member invites a teammate by email.\n" +
    "- The teammate joins the workspace by opening the link.",
  "## Approach",
  "- Model an invite as a `memberships` row with `state = pending` " +
    "(`src/db/schema/memberships.ts`), so removal covers invites and members alike.\n" +
    "- `src/members/invite.ts` (new) sends an invite and accepts one, following " +
    "`src/members/remove.ts`.",
  "## Interfaces",
  "`src/members/invite.ts`",
  "```ts\n" +
    "export function inviteMember(workspaceId: string, email: string): Promise<Membership>;\n" +
    "export function acceptInvite(token: string): Promise<Membership>;\n" +
    "```",
  "## Alternatives",
  "- A separate `invitations` table: lost because removing a member would then have to " +
    "clear two tables.",
  "## Hard parts",
  "- A withdrawn or accepted invite link is opened again: the page reads " +
    '"This invite is no longer valid" and grants nothing.',
  "## Not doing",
  "- Inviting someone by a link anyone can open: every invite names one email address.",
  "## Testing",
  "- When a member invites an address, then one email with a link reaches it.",
  "## Open questions",
  "- Who can withdraw an invite: the member who sent it, any admin, or both?",
  "## Assumptions",
  "- Invites reuse memberships with a pending state.\n" +
    "- Members and admins can both invite.\n" +
    "- An invite expires after 7 days.",
];

const FIXTURE_TEXT = FIXTURE_SECTIONS.join("\n\n");

const CALL_AT = Date.parse("2026-10-07T16:40:00Z");
const HOUR = 60 * 60_000;
const MINUTE = 60_000;
const DAY = 24 * HOUR;

export const FIXTURE_TASK_ID = FIXTURE_IDS.TASK;

const FIXTURE_TASK: Task = {
  id: FIXTURE_TASK_ID,
  workspaceId: FIXTURE_FIRST.id,
  name: FIXTURE_TASK_NAME,
  createdAt: CALL_AT - 2 * DAY - 2 * HOUR,
  updatedAt: CALL_AT,
  repository: "ReviewStage/vespin",
  createdBy: FIXTURE_PERSON.DEAN,
  status: TASK_STATUS.IN_PROGRESS,
  priority: TASK_PRIORITY.HIGH,
  number: 42,
  description: { body: `${FIXTURE_TEXT}\n`, assumptions: [] },
};

function draftOf(sections: number): Description {
  return { body: `${FIXTURE_SECTIONS.slice(0, sections * 2).join("\n\n")}\n`, assumptions: [] };
}

const FIXTURE_HISTORY: readonly {
  readonly line: DescriptionRevisionLine;
  readonly description: Description;
}[] = [
  {
    line: {
      seq: 5,
      lastEdit: {
        actor: DESCRIPTION_ACTOR.DEVELOPER,
        by: FIXTURE_PERSON.DEAN,
        at: CALL_AT,
        duringCall: false,
      },
      startedAt: CALL_AT - 20 * 60_000,
      changes: 3,
    },
    description: FIXTURE_TASK.description,
  },
  {
    line: {
      seq: 4,
      lastEdit: {
        actor: DESCRIPTION_ACTOR.AGENT,
        label: "Invite emails",
        at: CALL_AT - 2 * HOUR,
        duringCall: false,
      },
      startedAt: CALL_AT - 2 * HOUR - 10 * 60_000,
      changes: 2,
    },
    description: draftOf(10),
  },
  {
    line: {
      seq: 3,
      lastEdit: {
        actor: DESCRIPTION_ACTOR.DEVELOPER,
        by: FIXTURE_PERSON.DEAN,
        at: CALL_AT - 5 * HOUR,
        duringCall: false,
      },
      startedAt: CALL_AT - 5 * HOUR - 25 * 60_000,
      changes: 9,
    },
    description: draftOf(7),
  },
  {
    line: {
      seq: 2,
      lastEdit: {
        actor: DESCRIPTION_ACTOR.DEVELOPER,
        by: FIXTURE_PERSON.CHARLES,
        at: CALL_AT - DAY,
        duringCall: false,
      },
      startedAt: CALL_AT - DAY - 30 * 60_000,
      changes: 4,
    },
    description: draftOf(4),
  },
  {
    line: {
      seq: 1,
      lastEdit: {
        actor: DESCRIPTION_ACTOR.DEVELOPER,
        by: FIXTURE_PERSON.DEAN,
        at: FIXTURE_TASK.createdAt,
        duringCall: false,
      },
      startedAt: FIXTURE_TASK.createdAt,
      changes: 1,
    },
    description: draftOf(2),
  },
];

function historyPage(before: number | undefined): DescriptionRevisionsAnswer {
  return {
    revisions: FIXTURE_HISTORY.flatMap(({ line }) =>
      before === undefined || line.seq < before ? [line] : [],
    ),
  };
}

function historyActAnswer(
  kind: PortActKind,
  payload: PortActPayload<PortActKind>,
): { readonly answer: PortActResult<PortActKind> } | undefined {
  if (kind === ACT_KIND.TASKS_REVISIONS) {
    // SAFETY: the guard above names this payload's kind.
    const page = payload as PortActPayload<typeof ACT_KIND.TASKS_REVISIONS>;

    if (page.taskId !== FIXTURE_TASK_ID) return undefined;

    return { answer: historyPage(page.before) };
  }

  if (kind !== ACT_KIND.TASKS_REVISION) return undefined;
  // SAFETY: the guard above names this payload's kind.
  const { taskId, seq } = payload as PortActPayload<typeof ACT_KIND.TASKS_REVISION>;

  if (taskId !== FIXTURE_TASK_ID) return undefined;
  const at = FIXTURE_HISTORY.findIndex(({ line }) => line.seq === seq);

  if (at === -1) {
    return { answer: { failure: TASK_CALL_FAILURE.UNANSWERED } };
  }

  const revision = {
    seq,
    description: FIXTURE_HISTORY[at]?.description ?? draftOf(0),
    previous: FIXTURE_HISTORY[at + 1]?.description ?? null,
  };

  return { answer: { revision } };
}

const FIXTURE_OTHER_TASKS: readonly TaskSummary[] = [
  {
    id: "1a7b3d5f-9c2e-4f40-8b68-2d3e4f5a6b71",
    workspaceId: FIXTURE_FIRST.id,
    name: "Billing export",
    createdAt: CALL_AT - 4 * DAY - 6 * HOUR,
    updatedAt: CALL_AT - DAY - 2 * HOUR,
    repository: "ReviewStage/ledger",
    createdBy: FIXTURE_PERSON.CHARLES,
  },
  {
    id: "2b8c4e6a-0d3f-4a51-9c79-3e4f5a6b7c82",
    workspaceId: FIXTURE_TEAM.id,
    name: "Usage alerts",
    createdAt: CALL_AT - 3 * DAY - 7 * HOUR,
    updatedAt: CALL_AT - DAY - 5 * HOUR,
    repository: "ReviewStage/vespin",
    createdBy: FIXTURE_PERSON.CHARLES,
  },
];

function fixtureRepository(owner: string, name: string, updatedAt: string) {
  return {
    owner,
    name,
    fullName: `${owner}/${name}`,
    defaultBranch: "main",
    private: true,
    updatedAt: Date.parse(updatedAt),
  };
}

const FIXTURE_REPOSITORIES = new Map([
  [
    FIXTURE_FIRST.id,
    [
      fixtureRepository(LIVED_IN_ORG, "vespin", "2026-10-07T16:20:00Z"),
      fixtureRepository(LIVED_IN_ORG, "ledger", "2026-10-01T09:00:00Z"),
    ],
  ],
  [FIXTURE_TEAM.id, [fixtureRepository(LIVED_IN_ORG, "vespin", "2026-10-06T11:00:00Z")]],
]);

const FIXTURE_REPOSITORY_LISTS: AppRepositoryLists = Object.fromEntries(
  [...FIXTURE_WORKSPACE_IDS, EVERY_WORKSPACE].map((workspace) => [
    workspace,
    {
      rows: {
        installed: true,
        repositories:
          FIXTURE_REPOSITORIES.get(workspace === EVERY_WORKSPACE ? FIXTURE_FIRST.id : workspace) ??
          [],
        installationUrl: "https://github.com/apps/vespin-agent/installations/new",
      },
    },
  ]),
);

const STAGED_LISTS = new WeakMap<AppRepositoryLists, AppRepositoryLists>();

function repositoriesAppState(state: AppStateSnapshot): AppStateSnapshot {
  const held = state[LIVE_READ.REPOSITORY_LISTS];
  const staged = STAGED_LISTS.get(held) ?? { ...FIXTURE_REPOSITORY_LISTS, ...held };
  STAGED_LISTS.set(held, staged);

  return { ...state, [LIVE_READ.REPOSITORY_LISTS]: staged };
}

const FIXTURE_TASK_LIST: ListedTasksView = {
  tasks: [
    {
      id: FIXTURE_TASK.id,
      workspaceId: FIXTURE_FIRST.id,
      name: FIXTURE_TASK.name,
      createdAt: FIXTURE_TASK.createdAt,
      updatedAt: FIXTURE_TASK.updatedAt,
      repository: FIXTURE_TASK.repository,
      createdBy: FIXTURE_PERSON.DEAN,
      status: TASK_STATUS.IN_PROGRESS,
      priority: TASK_PRIORITY.HIGH,
      number: 42,
    },
    ...FIXTURE_OTHER_TASKS,
  ],
  listStatus: TASKS_READ.READY,
  listAnswered: true,
  workspaces: FIXTURE_WORKSPACES,
  github: { connected: true, login: null },
  taskAgents: [],
  listed: true,
};

const FIXTURE_OPEN_TASK: ListedTasksView = {
  ...FIXTURE_TASK_LIST,
  activeTaskId: FIXTURE_TASK.id,
};

function subTask(
  id: string,
  name: string,
  status: TaskStatus,
  number: number,
  updatedAgo: number,
): TaskSummary {
  return {
    id,
    workspaceId: FIXTURE_FIRST.id,
    name,
    createdAt: CALL_AT - 2 * DAY,
    updatedAt: CALL_AT - updatedAgo,
    repository: "ReviewStage/vespin",
    createdBy: FIXTURE_PERSON.DEAN,
    assignee: FIXTURE_PERSON.DEAN,
    status,
    priority: TASK_PRIORITY.NONE,
    number,
    parentTaskId: FIXTURE_TASK_ID,
    ...(status === TASK_STATUS.DONE ? { completedAt: CALL_AT - updatedAgo } : undefined),
  };
}

const FIXTURE_SUB_TASKS: readonly TaskSummary[] = [
  subTask(
    "3c9d5f7b-1e40-4b62-8d8a-4f5a6b7c8d93",
    "Pending memberships schema",
    TASK_STATUS.DONE,
    63,
    2 * DAY,
  ),
  subTask(
    "4dae6a8c-2f51-4c73-9e9b-5a6b7c8d9ea4",
    "Invite and accept endpoints",
    TASK_STATUS.DONE,
    64,
    DAY,
  ),
  subTask("5ebf7b9d-3a62-4d84-8fac-6b7c8d9eafb5", "Accept page", TASK_STATUS.IN_PROGRESS, 65, DAY),
  subTask(
    "6fc08cae-4b73-4e95-9abd-7c8d9eafb0c6",
    "Invite emails through Postmark",
    TASK_STATUS.TODO,
    66,
    DAY,
  ),
  subTask(
    "7ad19dbf-5c84-4fa6-8bce-8d9eafb0c1d7",
    "Expire invite links after 7 days",
    TASK_STATUS.TODO,
    68,
    DAY,
  ),
];

const OVERVIEW_AGENTS: readonly AgentSummary[] = [
  {
    id: FIXTURE_IDS.AGENT,
    taskId: FIXTURE_TASK_ID,
    model: "anthropic/claude-opus-5.5",
    effort: "high",
    title: "Add teammate invitations",
    createdAt: CALL_AT - 16 * MINUTE,
    status: AGENT_STATUS.COMPLETED,
    turnId: null,
    brief: AGENT_BRIEF.PROMPT,
  },
  {
    id: "8be2aec0-6d95-4ab7-9cdf-9eafb0c1d2e8",
    taskId: FIXTURE_TASK_ID,
    model: "openai/gpt-6.1-sol",
    effort: "high",
    title: "Invite emails",
    createdAt: CALL_AT - 10 * MINUTE,
    status: AGENT_STATUS.COMPLETED,
    turnId: null,
    brief: AGENT_BRIEF.PROMPT,
  },
];

const FIXTURE_OVERVIEW_TASK: ListedTasksView = {
  ...FIXTURE_OPEN_TASK,
  tasks: [
    ...FIXTURE_OPEN_TASK.tasks.map((task) =>
      task.id === FIXTURE_TASK_ID
        ? {
            ...task,
            assignee: FIXTURE_PERSON.DEAN,
            agents: {
              total: OVERVIEW_AGENTS.length,
              working: 0,
              activityAt: CALL_AT - 10 * MINUTE,
              pullRequestTotal: 0,
            },
          }
        : task,
    ),
    ...FIXTURE_SUB_TASKS,
  ],
  taskAgents: OVERVIEW_AGENTS.map((agent) => ({
    ...agent,
    workspaceId: FIXTURE_FIRST.id,
    repository: "ReviewStage/vespin",
    settledAt: agent.createdAt,
  })),
};

function comment(
  id: string,
  writer: DescriptionCommentWriter,
  at: number,
  words: string,
): DescriptionCommentEntry {
  return { id, kind: DESCRIPTION_COMMENT_ENTRY.COMMENT, writer, words, at };
}

function memberWrote(
  by: (typeof FIXTURE_PERSON)[keyof typeof FIXTURE_PERSON],
): DescriptionCommentWriter {
  return { actor: DESCRIPTION_COMMENT_ACTOR.MEMBER, by };
}

function thread(input: {
  readonly id: string;
  readonly scope: DescriptionCommentThread["scope"];
  readonly quote: string;
  readonly section: string;
  readonly status: DescriptionCommentThread["status"];
  readonly entries: readonly DescriptionCommentEntry[];
}): DescriptionCommentThread {
  const from = FIXTURE_TASK.description.body.indexOf(input.quote);

  if (from < 0) throw new Error(`The fixture's description holds no "${input.quote}"`);
  const times = input.entries.map((entry) => entry.at);

  return {
    ...input,
    anchor: { from, to: from + input.quote.length },
    createdAt: Math.min(...times),
    updatedAt: Math.max(...times),
    revision: input.entries.length,
  };
}

const FIXTURE_THREADS: readonly DescriptionCommentThread[] = [
  thread({
    id: "8c1d3e5f-7a9b-4c2d-8e4f-6a8b0c2d4e61",
    scope: DESCRIPTION_COMMENT_SCOPE.WORDS,
    quote: "so removal covers invites and members alike",
    section: "Approach",
    status: DESCRIPTION_COMMENT_STATUS.OPEN,
    entries: [
      comment(
        "8c1d3e5f-7a9b-4c2d-8e4f-6a8b0c2d4e62",
        memberWrote(FIXTURE_PERSON.CHARLES),
        CALL_AT - 5 * HOUR,
        "Does removing a pending invite also kill its link? Otherwise a withdrawn invite could still be opened.",
      ),
      {
        ...comment(
          "8c1d3e5f-7a9b-4c2d-8e4f-6a8b0c2d4e63",
          memberWrote(FIXTURE_PERSON.DEAN),
          CALL_AT - 4 * HOUR,
          "Yes: the link finds its invite through the membership row, so deleting the row is enough.",
        ),
        reactions: [
          { kind: "thumbsup::skin-tone-4", emoji: "👍🏽", by: FIXTURE_PERSON.CHARLES },
          { kind: "tada", emoji: "🎉", by: FIXTURE_PERSON.CHARLES },
          { kind: "tada", emoji: "🎉", by: FIXTURE_PERSON.DEAN },
        ],
      },
      comment(
        "8c1d3e5f-7a9b-4c2d-8e4f-6a8b0c2d4e64",
        { actor: DESCRIPTION_COMMENT_ACTOR.AGENT, agentId: FIXTURE_IDS.AGENT },
        CALL_AT - 4 * HOUR + 2 * 60_000,
        'Added under Hard parts: a withdrawn link reads "This invite is no longer valid" and grants nothing.',
      ),
    ],
  }),
  thread({
    id: "9d2e4f6a-8b0c-4d3e-9f5a-7b9c1d3e5f71",
    scope: DESCRIPTION_COMMENT_SCOPE.WORDS,
    quote: "The teammate joins the workspace by opening the link.",
    section: "Goal",
    status: DESCRIPTION_COMMENT_STATUS.OPEN,
    entries: [
      comment(
        "9d2e4f6a-8b0c-4d3e-9f5a-7b9c1d3e5f72",
        { actor: DESCRIPTION_COMMENT_ACTOR.AGENT, agentId: FIXTURE_IDS.AGENT },
        CALL_AT - 20 * 60_000,
        "A teammate with no account yet has nothing to join with. Should opening the link start sign-up first, then join?",
      ),
    ],
  }),
  thread({
    id: "ae3f5a7b-9c1d-4e4f-8a6b-8c0d2e4f6a81",
    scope: DESCRIPTION_COMMENT_SCOPE.BLOCK,
    quote:
      "Only an admin can add someone to a workspace, by creating their account by hand, so " +
      "members wait on an admin to bring a teammate in.",
    section: "Context",
    status: DESCRIPTION_COMMENT_STATUS.OPEN,
    entries: [
      comment(
        "ae3f5a7b-9c1d-4e4f-8a6b-8c0d2e4f6a82",
        memberWrote(FIXTURE_PERSON.DEAN),
        CALL_AT - 2 * HOUR,
        "Support hears this about twice a week, so it's worth saying here who asked for it.",
      ),
    ],
  }),
  thread({
    id: "bf4a6b8c-0d2e-4f5a-9b7c-9d1e3f5a7b91",
    scope: DESCRIPTION_COMMENT_SCOPE.WORDS,
    quote: "lost because removing a member would then have to clear two tables",
    section: "Alternatives",
    status: DESCRIPTION_COMMENT_STATUS.RESOLVED,
    entries: [
      comment(
        "bf4a6b8c-0d2e-4f5a-9b7c-9d1e3f5a7b92",
        memberWrote(FIXTURE_PERSON.DEAN),
        CALL_AT - DAY,
        "A separate table would make invite counts easier to chart.",
      ),
      comment(
        "bf4a6b8c-0d2e-4f5a-9b7c-9d1e3f5a7b93",
        memberWrote(FIXTURE_PERSON.DEAN),
        CALL_AT - DAY + HOUR,
        "The chart can count memberships by state. Keeping one table.",
      ),
      {
        id: "bf4a6b8c-0d2e-4f5a-9b7c-9d1e3f5a7b94",
        kind: DESCRIPTION_COMMENT_ENTRY.RESOLVED,
        writer: memberWrote(FIXTURE_PERSON.DEAN),
        at: CALL_AT - DAY + HOUR + 60_000,
      },
    ],
  }),
].sort((older, newer) => older.createdAt - newer.createdAt);

const STAGED_COMMENTS = new WeakMap<AppDescriptionComments, AppDescriptionComments>();

function commentsAppState(state: AppStateSnapshot): AppStateSnapshot {
  if (state.run.profile !== RUN_PROFILE.TASKS_COMMENTS) return state;
  const held = state[LIVE_READ.DESCRIPTION_COMMENTS];
  let staged = STAGED_COMMENTS.get(held);

  if (staged === undefined) {
    staged = {
      ...held,
      [COMMENT_SUBJECT.DESCRIPTION]: {
        ...held[COMMENT_SUBJECT.DESCRIPTION],
        [FIXTURE_TASK_ID]: { rows: FIXTURE_THREADS },
      },
    };
    STAGED_COMMENTS.set(held, staged);
  }

  return { ...state, [LIVE_READ.DESCRIPTION_COMMENTS]: staged };
}

const FIXTURE_OPEN_PANEL: SidePanelState = {
  open: true,
  tabs: SIDE_PANEL_TABS,
  width: SIDE_PANEL_WIDTH.DEFAULT,
};

const FIXTURE_CLOSED_PANEL: SidePanelState = { ...FIXTURE_OPEN_PANEL, open: false };

export function fixtureTasksView(run: {
  readonly fixtureMode: boolean;
  readonly profile: string;
  readonly fixtureStage?: string | undefined;
}): ListedTasksView | undefined {
  if (!run.fixtureMode) return undefined;

  if (run.profile === RUN_PROFILE.TASKS || run.profile === RUN_PROFILE.TASKS_COMMENTS)
    return FIXTURE_OVERVIEW_TASK;

  if (run.profile === RUN_PROFILE.TASKS_TRANSCRIPT) return FIXTURE_OPEN_TASK;

  if (run.profile === RUN_PROFILE.TASKS_WORK) return FIXTURE_OPEN_TASK;

  return (
    settingsTasksView(run.profile, FIXTURE_TASK_LIST) ??
    openTasksView(run.profile, automationsTasksView(run.profile, FIXTURE_TASK_LIST))
  );
}

export function fixtureSidePanel(run: {
  readonly fixtureMode: boolean;
  readonly profile: string;
}): StagedSidePanel | undefined {
  if (!run.fixtureMode) return undefined;

  return agentSidePanel(run.profile, FIXTURE_OPEN_PANEL) ?? FIXTURE_CLOSED_PANEL;
}

export function fixtureColumnTab(run: {
  readonly fixtureMode: boolean;
  readonly profile: string;
}): MainTab | undefined {
  if (!run.fixtureMode) return undefined;

  return run.profile === RUN_PROFILE.TASKS_COMMENTS
    ? MAIN_TAB.OVERVIEW
    : agentColumnTab(run.profile);
}

function emptyTaskAnswer(
  kind: PortActKind,
): { readonly answer: PortActResult<PortActKind> } | undefined {
  if (kind === ACT_KIND.AGENTS_LIST) return { answer: { agents: [] } };

  if (kind === ACT_KIND.TASKS_MARK_READ) return { answer: true };

  if (kind === ACT_KIND.POOL_TURNS_OLDER) return { answer: { more: false } };

  return undefined;
}

export function fixtureActAnswer(
  run: { readonly profile: string; readonly fixtureStage?: string | undefined },
  kind: PortActKind,
  payload: PortActPayload<PortActKind>,
): { readonly answer: PortActResult<PortActKind> } | undefined {
  if (fixtureStageUnanswered(run, kind)) return undefined;

  return (
    openTasksActAnswer(run.profile, kind, payload) ??
    historyActAnswer(kind, payload) ??
    settingsActAnswer(run.profile, kind, payload) ??
    customMcpActAnswer(kind, payload) ??
    emptyTaskAnswer(kind)
  );
}

const STAGED_DESCRIPTIONS = new WeakMap<AppHeldTasks, AppHeldTasks>();

const STAGED_HISTORIES = new WeakMap<AppHistories, AppHistories>();

function stagedOn<Rows>(
  staged: WeakMap<AppHeldById<Rows>, AppHeldById<Rows>>,
  held: AppHeldById<Rows>,
  rows: Rows,
): AppHeldById<Rows> {
  const kept = staged.get(held);

  if (kept !== undefined) return kept;
  const laid = { ...held, [FIXTURE_TASK_ID]: { rows } };
  staged.set(held, laid);

  return laid;
}

function plannedAppState(state: AppStateSnapshot): AppStateSnapshot {
  if (fixtureTasksView(state.run)?.activeTaskId !== FIXTURE_TASK_ID) return state;

  return {
    ...state,
    [LIVE_READ.HELD_TASK]: stagedOn(STAGED_DESCRIPTIONS, state[LIVE_READ.HELD_TASK], {
      task:
        state.run.profile === RUN_PROFILE.TASKS
          ? { ...FIXTURE_TASK, assignee: FIXTURE_PERSON.DEAN }
          : FIXTURE_TASK,
    }),
    [LIVE_READ.HISTORY]: stagedOn(
      STAGED_HISTORIES,
      state[LIVE_READ.HISTORY],
      historyPage(undefined),
    ),
  };
}

export function fixtureAppState(state: AppStateSnapshot): AppStateSnapshot {
  return workspacesAppState(
    repositoriesAppState(
      commentsAppState(
        openTasksAppState(
          automationsAppState(
            inboxPullRequestAppState(settingsAppState(state.run.profile, plannedAppState(state))),
            FIXTURE_WORKSPACE_IDS,
          ),
        ),
      ),
    ),
  );
}

const STAGED_WORKSPACES = new WeakMap<TasksView, TasksView>();

function workspacesAppState(state: AppStateSnapshot): AppStateSnapshot {
  const fixture = fixtureTasksView(state.run);

  if (fixture === undefined) return state;
  const held = STAGED_WORKSPACES.get(state.tasks);

  if (held !== undefined) return { ...state, tasks: held };
  const laid = { ...state.tasks, workspaces: fixture.workspaces };
  STAGED_WORKSPACES.set(state.tasks, laid);

  return { ...state, tasks: laid };
}

export function fixtureOpensTasks(run: {
  readonly fixtureMode: boolean;
  readonly profile: string;
}): boolean {
  return run.fixtureMode && opensTasks(run.profile);
}

export type FixturePlace =
  | { readonly settings: SettingsLink }
  | { readonly admin: true }
  | { readonly automations: AutomationsPlace };

export function fixturePlace(run: {
  readonly fixtureMode: boolean;
  readonly profile: string;
}): FixturePlace | undefined {
  if (!run.fixtureMode) return undefined;

  if (run.profile === RUN_PROFILE.ADMIN) return { admin: true };
  const settings = settingsLaunchLink(run.profile);

  if (settings !== undefined) return { settings };
  const automations = automationsLaunchPlace(run.profile);

  return automations === undefined ? undefined : { automations };
}
