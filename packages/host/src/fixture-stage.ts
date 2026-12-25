import { ACCOUNT_STATUS } from "@repo/credentials/snapshot";
import { LIVED_IN_WORKSPACE_ID } from "@repo/demo/workspace";
import { INBOX_SCOPE_KIND } from "@repo/features/agent-view";
import type { AgentAttachment } from "@repo/features/agent-wire";
import { COMPOSER_DRAFT_PLACE, type ComposerDraftPlace } from "@repo/features/composer-draft-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import { PAGE_SHOWER, type PageVersion } from "@repo/features/page-wire";
import {
  type ListedTasksView,
  TASK_CALL_FAILURE,
  type TasksPageAnswer,
  type TasksPageParams,
  type TasksView,
} from "@repo/features/tasks-view";
import { WORKSPACE_ROLE } from "@repo/features/workspace-wire";
import {
  APP_SETTING_DEFAULTS,
  SETUP_AUDIENCE,
  SETUP_STEP,
  setupPlaceStored,
  setupSteps,
} from "@repo/settings";
import { ACT_KIND } from "./acts.js";
import { type AppStateSnapshot, RUN_PROFILE, type RunProfile } from "./app-state.js";
import type { PortActKind } from "./contract/kinds.js";
import { FIXTURE_FALLBACKS_PAGE } from "./fixture-fallbacks-agent.js";

export const FIXTURE_IDS = {
  WORKSPACE: LIVED_IN_WORKSPACE_ID,
  TASK: "0f6a2c4e-8b1d-4e3f-9a57-1c2b3d4e5f60",
  AGENT: "4c8e2a6b-1d3f-4e5a-9b7c-2d4e6f8a0b1c",
  PAGE: "7a1c3e5b-9d2f-4a6c-8e0b-5f7a9c1e3b5d",
  MANAGER_PAGE: "2b8d4f6a-0c1e-4d3b-9a5f-7e9c1b3d5f7a",
  MANAGER: "81e2a425-6d3f-4a07-92df-9eafb0c1d2e8",
  CHIEF_OF_STAFF: "d7d8fa7b-bc9e-4f5d-a708-4d5e6f708192",
} as const;

export const FIXTURE_TASK_NAME = "Teammate invitations";

function funnelPage(version: number, at: string, steps: readonly (readonly [string, number])[]) {
  const rows = steps.map(([step, invites]) => `<tr><td>${step}</td><td>${invites}</td></tr>`);

  return {
    id: FIXTURE_IDS.PAGE,
    title: "Invite funnel",
    version,
    at: Date.parse(at),
    shownBy: { kind: PAGE_SHOWER.AGENT, agentId: FIXTURE_IDS.AGENT },
    html: [
      "<!doctype html><html><head><meta charset='utf-8'><title>Invite funnel</title><style>",
      "body{font:var(--app-text-size) / var(--app-text-leading) var(--app-font-sans);color:var(--app-foreground)}",
      "table{border-collapse:collapse;margin-top:12px}td,th{padding:6px 12px;border-bottom:1px solid var(--app-border);text-align:left}",
      "td:last-child{text-align:right;font-variant-numeric:tabular-nums}",
      "</style></head><body>",
      "<p>Invites sent in the staging workspace over seven days, and how far each got.</p>",
      "<table><tr><th>Step</th><th>Invites</th></tr>",
      ...rows,
      "</table></body></html>",
    ].join(""),
  } satisfies PageVersion;
}

const FIXTURE_PAGE_FIRST = funnelPage(1, "2026-10-07T16:47:00Z", [
  ["Sent", 120],
  ["Opened", 94],
  ["Accepted", 71],
]);

export const FIXTURE_PAGE: PageVersion = funnelPage(2, "2026-10-07T16:51:00Z", [
  ["Sent", 120],
  ["Opened", 94],
  ["Accepted", 71],
  ["Expired", 9],
]);

export const FIXTURE_MANAGER_PAGE: PageVersion = {
  id: FIXTURE_IDS.MANAGER_PAGE,
  title: "Release plan",
  version: 1,
  at: Date.parse("2026-10-07T17:05:00Z"),
  shownBy: { kind: PAGE_SHOWER.AGENT, agentId: FIXTURE_IDS.MANAGER },
  html: [
    "<!doctype html><html><head><meta charset='utf-8'><title>Release plan</title><style>",
    "html,body{margin:0;padding:0}",
    "body{font:var(--app-text-size) / var(--app-text-leading) var(--app-font-sans);color:var(--app-foreground)}",
    "ol{padding-left:20px}li{margin:6px 0}.done{color:var(--app-muted-foreground);text-decoration:line-through}",
    ".cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:12px;margin:16px 0}",
    ".card{background:var(--app-surface);border:1px solid var(--app-border);border-radius:var(--app-radius);padding:12px}",
    "</style></head><body>",
    "<p>What ships in the invitations release, in the order it lands.</p><ol>",
    "<li class='done'>Invite a teammate by email</li>",
    "<li>Resend button on pending invites</li>",
    "<li>Audit log line for each invite</li>",
    "</ol><div class='cards'>",
    "<div class='card' style='grid-column:span 2'><strong>Rollout window</strong><br>Ship behind the workspace flag first, then open to everyone.</div>",
    "<div class='card'><strong>Web</strong><br>Invite and resend actions live in team settings.</div>",
    "<div class='card'><strong>iOS</strong><br>Pending invites show a resend action in <code>invitations/resend-sheet.tsx</code>.</div>",
    "</div></body></html>",
  ].join(""),
};

const FIXTURE_PAGE_VERSIONS: readonly PageVersion[] = [
  FIXTURE_PAGE_FIRST,
  FIXTURE_PAGE,
  FIXTURE_FALLBACKS_PAGE,
  FIXTURE_MANAGER_PAGE,
];

export function fixturePage(page: TasksPageParams): TasksPageAnswer {
  const version = FIXTURE_PAGE_VERSIONS.find(
    (each) => each.id === page.pageId && each.version === page.version,
  );

  return version === undefined ? { failure: TASK_CALL_FAILURE.UNANSWERED } : { page: version };
}

export function fixtureNewestPage(pageId: string): TasksPageAnswer {
  const newest = FIXTURE_PAGE_VERSIONS.filter(({ id }) => id === pageId).at(-1);

  return newest === undefined ? { failure: TASK_CALL_FAILURE.UNANSWERED } : { page: newest };
}

export const FIXTURE_STAGE = {
  THREAD_DRAFT: "thread-draft",
  TIPS: "tips",
  OFFLINE: "offline",
  USAGE_ACTIVITY_UNREAD: "usage-activity-unread",
  PUBLIC_DEMO: "public-demo",
  GITHUB_APPROVAL: "github-approval",
  SETUP_GITHUB_APPROVAL: "setup-github-approval",
  SETUP_GITHUB_HELD: "setup-github-held",
  SETUP_GITHUB: "setup-github",
  SLACK_UNCONNECTED: "slack-unconnected",
  SLACK_UNCONNECTED_MEMBER: "slack-unconnected-member",
} as const;

export type FixtureStage = (typeof FIXTURE_STAGE)[keyof typeof FIXTURE_STAGE];

export const PUBLIC_DEMO_RUN = {
  profile: RUN_PROFILE.LIVED_IN,
  fixtureStage: FIXTURE_STAGE.PUBLIC_DEMO,
} as const;

export interface FixtureStageDefinition {
  readonly name: FixtureStage;
  readonly profiles: readonly RunProfile[];
  readonly description: string;
  readonly apply: (state: AppStateSnapshot) => AppStateSnapshot;
  readonly unanswered?: readonly PortActKind[];
  readonly tasksView?: (view: ListedTasksView) => ListedTasksView;
}

type FixtureComposerDraftPlace = Extract<
  ComposerDraftPlace,
  { readonly kind: typeof COMPOSER_DRAFT_PLACE.AGENT | typeof COMPOSER_DRAFT_PLACE.INBOX }
>;

export interface FixtureComposerDraft {
  readonly place: FixtureComposerDraftPlace;
  readonly text: string;
  readonly attachments: readonly AgentAttachment[];
  readonly updatedAt: number;
}

const THREAD_DRAFT_TEXT = "Ship the expired-invite copy behind a quick smoke check first.";

export function stagedThreadDraft(state: AppStateSnapshot): FixtureComposerDraft | undefined {
  if (
    state.run.fixtureStage !== FIXTURE_STAGE.THREAD_DRAFT ||
    !fixtureStageApplies(FIXTURE_STAGE.THREAD_DRAFT, state.run.profile) ||
    state.account.status !== ACCOUNT_STATUS.SIGNED_IN
  ) {
    return undefined;
  }

  const taskInboxes = state[LIVE_READ.INBOX_ITEMS].rows?.[INBOX_SCOPE_KIND.TASK];

  if (taskInboxes === undefined) return undefined;

  const firstEntry = Object.entries(taskInboxes).find(([, items]) => items.length > 0);
  const firstItem = firstEntry?.[1][0];

  if (firstEntry === undefined || firstItem === undefined) return undefined;

  const [taskId] = firstEntry;

  return {
    place: {
      kind: COMPOSER_DRAFT_PLACE.INBOX,
      taskId,
      agentId: firstItem.agentId,
      itemId: firstItem.id,
    },
    text: THREAD_DRAFT_TEXT,
    attachments: [],
    updatedAt: firstItem.updatedAt + 60_000,
  };
}

function applyTips(state: AppStateSnapshot): AppStateSnapshot {
  const settings = state.settings ?? {
    stored: APP_SETTING_DEFAULTS,
    experiments: {},
    accountRead: true,
  };

  return {
    ...state,
    settings: {
      ...settings,
      accountRead: true,
    },
  };
}

function applyOffline(state: AppStateSnapshot): AppStateSnapshot {
  return { ...state, network: { ...state.network, online: false } };
}

const GITHUB_APPROVAL_REQUESTED_AT = Date.UTC(2026, 9, 7, 15);

function githubApprovalView<View extends TasksView>(view: View): View {
  return {
    ...view,
    workspaces: view.workspaces.map((workspace) => ({
      ...workspace,
      github: null,
      githubInstallations: [],
      githubApprovalRequestedAt: GITHUB_APPROVAL_REQUESTED_AT,
    })),
  };
}

function applyGitHubApproval(state: AppStateSnapshot): AppStateSnapshot {
  const lists = Object.entries(state[LIVE_READ.REPOSITORY_LISTS]).map(([workspace, held]) => [
    workspace,
    held.rows === undefined
      ? held
      : { ...held, rows: { ...held.rows, installed: false, repositories: [] } },
  ]);

  return {
    ...state,
    tasks: githubApprovalView(state.tasks),
    [LIVE_READ.REPOSITORY_LISTS]: Object.fromEntries(lists),
  };
}

function openedOnSetupGitHub(state: AppStateSnapshot): AppStateSnapshot {
  const audience = SETUP_AUDIENCE.TEAM;
  const at = setupSteps(audience).indexOf(SETUP_STEP.GITHUB);

  const settings = state.settings ?? { experiments: {}, stored: APP_SETTING_DEFAULTS };

  return {
    ...state,
    settings: {
      ...settings,
      accountRead: true,
      stored: {
        ...settings.stored,
        setupFinished: false,
        setupPlace: setupPlaceStored({ audience, at, team: FIXTURE_IDS.WORKSPACE }),
      },
    },
  };
}

function githubHeldView<View extends TasksView>(view: View): View {
  const held = {
    github: { login: "acme-org", active: true },
    githubInstallations: [{ installationId: 101, login: "acme-org", active: true }],
  };

  const hasOther = view.workspaces.some((workspace) => workspace.id !== FIXTURE_IDS.WORKSPACE);

  const workspaces = [
    ...view.workspaces.map((workspace) =>
      workspace.id === FIXTURE_IDS.WORKSPACE
        ? { ...workspace, role: WORKSPACE_ROLE.OWNER, github: null, githubInstallations: [] }
        : { ...workspace, role: WORKSPACE_ROLE.OWNER, ...held },
    ),
    ...(hasOther
      ? []
      : [
          {
            id: "workspace-personal-held",
            name: "Personal",
            role: WORKSPACE_ROLE.OWNER,
            personal: true as const,
            ...held,
          },
        ]),
  ];

  return { ...view, workspaces };
}

function applySetupGitHubHeld(state: AppStateSnapshot): AppStateSnapshot {
  const audience = SETUP_AUDIENCE.TEAM;
  const at = setupSteps(audience).indexOf(SETUP_STEP.GITHUB);

  const lists = Object.entries(state[LIVE_READ.REPOSITORY_LISTS]).map(([workspace, held]) => [
    workspace,
    held.rows === undefined
      ? held
      : { ...held, rows: { ...held.rows, installed: false, repositories: [] } },
  ]);

  const settings = state.settings ?? { experiments: {}, stored: APP_SETTING_DEFAULTS };

  return {
    ...state,
    tasks: githubHeldView(state.tasks),
    [LIVE_READ.REPOSITORY_LISTS]: Object.fromEntries(lists),
    settings: {
      ...settings,
      accountRead: true,
      stored: {
        ...settings.stored,
        setupFinished: false,
        setupPlace: setupPlaceStored({ audience, at, team: FIXTURE_IDS.WORKSPACE }),
      },
    },
  };
}

function applySetupGitHubApproval(state: AppStateSnapshot): AppStateSnapshot {
  return openedOnSetupGitHub(applyGitHubApproval(state));
}

function applySetupGitHub(state: AppStateSnapshot): AppStateSnapshot {
  const lists = Object.entries(state[LIVE_READ.REPOSITORY_LISTS]).map(([workspace, held]) => [
    workspace,
    held.rows === undefined
      ? held
      : { ...held, rows: { ...held.rows, repositories: [], unchecked: held.rows.repositories } },
  ]);

  return openedOnSetupGitHub({
    ...state,
    [LIVE_READ.REPOSITORY_LISTS]: Object.fromEntries(lists),
  });
}

function applySlackUnconnected(state: AppStateSnapshot): AppStateSnapshot {
  const integrations = Object.entries(state[LIVE_READ.WORKSPACE_INTEGRATIONS]).map(
    ([workspace, held]) => [
      workspace,
      held.rows === undefined
        ? held
        : { ...held, rows: { ...held.rows, slack: { configured: true } } },
    ],
  );

  return { ...state, [LIVE_READ.WORKSPACE_INTEGRATIONS]: Object.fromEntries(integrations) };
}

function memberView<View extends TasksView>(view: View): View {
  return {
    ...view,
    workspaces: view.workspaces.map((workspace) => ({
      ...workspace,
      role: WORKSPACE_ROLE.MEMBER,
    })),
  };
}

function applySlackUnconnectedMember(state: AppStateSnapshot): AppStateSnapshot {
  const unconnected = applySlackUnconnected(state);

  return { ...unconnected, tasks: memberView(unconnected.tasks) };
}

export const FIXTURE_STAGES = {
  [FIXTURE_STAGE.THREAD_DRAFT]: {
    name: FIXTURE_STAGE.THREAD_DRAFT,
    profiles: [RUN_PROFILE.INBOX, RUN_PROFILE.INBOX_LARGE],
    description: "Pre-populate an unsent reply draft on the top Inbox thread",
    apply: (state) => state,
  },
  [FIXTURE_STAGE.TIPS]: {
    name: FIXTURE_STAGE.TIPS,
    profiles: [RUN_PROFILE.TASKS, RUN_PROFILE.PERSON, RUN_PROFILE.INBOX],
    description: "Show the sidebar's tip card at once, from the first tip in the list",
    apply: applyTips,
  },
  [FIXTURE_STAGE.OFFLINE]: {
    name: FIXTURE_STAGE.OFFLINE,
    profiles: [RUN_PROFILE.SETTINGS_INTEGRATIONS, RUN_PROFILE.TASKS],
    description: "Draw the window as if the service can't be reached",
    apply: applyOffline,
  },
  [FIXTURE_STAGE.USAGE_ACTIVITY_UNREAD]: {
    name: FIXTURE_STAGE.USAGE_ACTIVITY_UNREAD,
    profiles: [RUN_PROFILE.SETTINGS_USAGE],
    description:
      "Leave the Usage page's activity read unanswered, so its agent and merge tiles fail",
    apply: (state) => state,
    unanswered: [ACT_KIND.WORKSPACE_BILLING_ACTIVITY],
  },
  [FIXTURE_STAGE.PUBLIC_DEMO]: {
    name: FIXTURE_STAGE.PUBLIC_DEMO,
    profiles: [RUN_PROFILE.LIVED_IN],
    description: "Draw the window as the public /demo: the demo banner, and writes refused",
    apply: (state) => state,
  },
  [FIXTURE_STAGE.GITHUB_APPROVAL]: {
    name: FIXTURE_STAGE.GITHUB_APPROVAL,
    profiles: [RUN_PROFILE.INBOX, RUN_PROFILE.SETTINGS_WORKSPACE],
    description: "Leave the workspace's GitHub waiting on an organization owner's approval",
    apply: applyGitHubApproval,
    tasksView: githubApprovalView,
  },
  [FIXTURE_STAGE.SETUP_GITHUB_APPROVAL]: {
    name: FIXTURE_STAGE.SETUP_GITHUB_APPROVAL,
    profiles: [RUN_PROFILE.INBOX],
    description: "Open setup on Connect GitHub, waiting on an organization owner's approval",
    apply: applySetupGitHubApproval,
    tasksView: githubApprovalView,
  },
  [FIXTURE_STAGE.SETUP_GITHUB_HELD]: {
    name: FIXTURE_STAGE.SETUP_GITHUB_HELD,
    profiles: [RUN_PROFILE.INBOX],
    description: "Open setup on Connect GitHub with an account connected to another workspace",
    apply: applySetupGitHubHeld,
    tasksView: githubHeldView,
  },
  [FIXTURE_STAGE.SETUP_GITHUB]: {
    name: FIXTURE_STAGE.SETUP_GITHUB,
    profiles: [RUN_PROFILE.INBOX],
    description: "Open setup on Connect GitHub, the App installed and no repository checked",
    apply: applySetupGitHub,
  },
  [FIXTURE_STAGE.SLACK_UNCONNECTED]: {
    name: FIXTURE_STAGE.SLACK_UNCONNECTED,
    profiles: [RUN_PROFILE.AUTOMATIONS_EDITOR],
    description: "Leave the workspace's Slack unconnected, for an owner who can connect it",
    apply: applySlackUnconnected,
  },
  [FIXTURE_STAGE.SLACK_UNCONNECTED_MEMBER]: {
    name: FIXTURE_STAGE.SLACK_UNCONNECTED_MEMBER,
    profiles: [RUN_PROFILE.AUTOMATIONS_EDITOR],
    description: "Leave the workspace's Slack unconnected, for a member who can't connect it",
    apply: applySlackUnconnectedMember,
    tasksView: memberView,
  },
} as const satisfies Record<FixtureStage, FixtureStageDefinition>;

export function fixtureStageNamed(name: string | null | undefined): FixtureStage | undefined {
  if (name === null || name === undefined) return undefined;

  return Object.values(FIXTURE_STAGE).find((stage) => stage === name);
}

export function fixtureStageApplies(stage: FixtureStage, profile: string): boolean {
  return FIXTURE_STAGES[stage].profiles.some((supported) => supported === profile);
}

export function fixtureStageUnanswered(
  run: { readonly profile: string; readonly fixtureStage?: string | undefined },
  kind: PortActKind,
): boolean {
  const stage = fixtureStageNamed(run.fixtureStage);

  if (stage === undefined || !fixtureStageApplies(stage, run.profile)) return false;
  const definition: FixtureStageDefinition = FIXTURE_STAGES[stage];

  return definition.unanswered?.includes(kind) === true;
}

const STAGED_VIEWS = new WeakMap<ListedTasksView, ListedTasksView>();

export function fixtureStageTasksView(
  run: { readonly profile: string; readonly fixtureStage?: string | undefined },
  view: ListedTasksView,
): ListedTasksView {
  const stage = fixtureStageNamed(run.fixtureStage);

  if (stage === undefined || !fixtureStageApplies(stage, run.profile)) return view;
  const { tasksView }: FixtureStageDefinition = FIXTURE_STAGES[stage];

  if (tasksView === undefined) return view;
  const staged = STAGED_VIEWS.get(view) ?? tasksView(view);
  STAGED_VIEWS.set(view, staged);

  return staged;
}

export function applyFixtureStage(state: AppStateSnapshot): AppStateSnapshot {
  const stage = fixtureStageNamed(state.run.fixtureStage);

  if (stage === undefined || !fixtureStageApplies(stage, state.run.profile)) return state;

  return FIXTURE_STAGES[stage].apply(state);
}
