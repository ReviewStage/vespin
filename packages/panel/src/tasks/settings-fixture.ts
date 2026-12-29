import { ACCOUNT_PROVIDER, ACCOUNT_STATUS, type AccountSnapshot } from "@repo/credentials/snapshot";
import { LIVED_IN_ME, LIVED_IN_MEMBERS, LIVED_IN_PEOPLE, refOf } from "@repo/demo/people";
import {
  LIVED_IN_ORG,
  LIVED_IN_PERSONAL_WORKSPACE,
  LIVED_IN_WORKSPACE_ID,
} from "@repo/demo/workspace";
import { AGENT_KIND, AGENT_STATUS, type ListedAgent } from "@repo/features/agent-wire";
import type { AllowedCommand } from "@repo/features/allowed-command-wire";
import {
  BILLING_TOKEN_SOURCE,
  type BillingActivityAnswer,
  type BillingDailyUsageAnswer,
  type BillingStatusAnswer,
  type BillingTokensAnswer,
} from "@repo/features/billing-wire";
import { CHAPTERS_MODEL } from "@repo/features/chapters-model-choice";
import {
  type DayRange,
  dayOf,
  monthRange,
  rangeDays,
  rangeThrough,
} from "@repo/features/day-range";
import { DEVICE_ARCH, DEVICE_PLATFORM, HOST_UPDATE } from "@repo/features/device-agent-wire";
import { GITHUB_TOKEN_STATUS } from "@repo/features/github-token-wire";
import {
  type InstalledSkillDraft,
  type InstalledSkillPreview,
  type InstalledSkillSummary,
  SKILL_DRAFT_KIND,
  SKILL_PASTE_KIND,
  UNSUPPORTED_PREVIEW,
} from "@repo/features/installed-skill-route-wire";
import {
  INSTALLED_SKILL_CALL_FAILURE,
  type InstalledSkillLinkParams,
} from "@repo/features/installed-skill-view";
import {
  INSTALLED_SKILL_LINK,
  INSTALLED_SKILL_SCOPE,
  INSTALLED_SKILL_SOURCE,
  type InstalledSkillScope,
} from "@repo/features/installed-skill-wire";
import {
  INTEGRATION_PROVIDER,
  INTEGRATION_PROVIDER_LIST,
  INTEGRATION_STATUS,
  type IntegrationAccount,
  type IntegrationProvider,
  type IntegrationStatus,
} from "@repo/features/integration-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import { MACHINE_COMMAND_MODE } from "@repo/features/machine-command-wire";
import {
  MANAGER_FACE_CHARACTER,
  MANAGER_FACE_COLOR,
  type ManagerFace,
} from "@repo/features/manager-face";
import type { MemorySummary } from "@repo/features/memory-wire";
import { catalogIdOf, providerOf } from "@repo/features/model-label";
import { type CatalogModel, MODEL_PROVIDER, type ModelProvider } from "@repo/features/models-wire";
import { FIRST_PARTY_OAUTH_CLIENT_ID } from "@repo/features/oauth-client-ids";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { PROVIDER_KEY_KIND, PROVIDER_KEY_STATUS } from "@repo/features/provider-key-wire";
import { SENT_PLACE } from "@repo/features/sent-wire";
import { parseSkillPaste } from "@repo/features/skill-paste";
import type { WorkspaceSlackBot, WorkspaceSlackBotChannels } from "@repo/features/slack-bot-wire";
import {
  SLACK_MANAGER_APP_FAILURE,
  SLACK_MANAGER_APP_ROW_STATE,
  type SlackManagerAppRow,
} from "@repo/features/slack-manager-app-wire";
import type { ListedTasksView } from "@repo/features/tasks-view";
import type { WorkspaceVariable } from "@repo/features/workspace-environment-wire";
import {
  RUN_ACTION_AVAILABILITY,
  type RunActionPut,
  type WorkspaceSandboxSetupAnswer,
} from "@repo/features/workspace-sandbox-setup-wire";
import type { WorkspaceSandboxSizeAnswer } from "@repo/features/workspace-sandbox-size-wire";
import {
  WORKSPACE_ROLE,
  type WorkspaceMachine,
  type WorkspaceMember,
} from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import {
  type AppAccountPreferences,
  type AppAllowedCommands,
  type AppDevicePresences,
  type AppGitHubTokens,
  type AppHosts,
  type AppInstalledSkills,
  type AppIntegrations,
  type AppIntegrationTools,
  type AppMachines,
  type AppMcpClients,
  type AppMemories,
  type AppModels,
  type AppProviderKeyList,
  type AppProviderKeys,
  type AppRepositoryLists,
  type AppStateSnapshot,
  type AppTokenRepositories,
  type AppWorkspaceIntegrations,
  type AppWorkspaceInvitations,
  type AppWorkspaceMembers,
  EVERY_WORKSPACE,
  RUN_PROFILE,
  WORKSPACE_OWN_MEMORIES,
} from "@repo/host/app-state";
import {
  CLI_INSTALL_OUTCOME,
  type PortActKind,
  type PortActPayload,
  type PortActResult,
} from "@repo/host/contract";
import { computerUseAppsStored, HOST_CAPABILITY } from "@repo/settings";
import { MICROPHONE_STATUS } from "@repo/settings/microphone";
import { NOTIFICATIONS_STATUS } from "@repo/settings/settings-controls";
import { SETTINGS_VIEW, type SettingsLink } from "@repo/settings/settings-views";
import { fixtureAdminRead } from "../admin/admin-fixture.js";
import { FIXTURE_MANAGER_ID, stagedAutomationRunsDaily } from "./automations-fixture.js";
import { fixtureMoved } from "./fixture-moves.js";

const NOW = Date.parse("2026-10-24T09:00:00Z");
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const WORKSPACE = {
  PERSONAL: LIVED_IN_PERSONAL_WORKSPACE.id,
  STAGE: LIVED_IN_WORKSPACE_ID,
} as const;

const ACCOUNT_ID = LIVED_IN_ME.userId;

const ACCOUNT: AccountSnapshot = {
  status: ACCOUNT_STATUS.SIGNED_IN,
  id: ACCOUNT_ID,
  email: LIVED_IN_ME.email,
  name: LIVED_IN_ME.name,
  pictureUrl: LIVED_IN_ME.pictureUrl,
  provider: ACCOUNT_PROVIDER.GITHUB,
};

const ADMIN_ACCESS = { admin: true } as const;

const STAGED_SENT = [
  {
    id: "7d9f0d64-1d34-4a4e-9a3c-0f3b7b2c1a01",
    place: SENT_PLACE.TRANSCRIPT,
    text: "Run the rounding test a hundred times with the seed printed, then tell me which seeds fail.",
    sentAt: NOW - 4 * MINUTE,
    agentId: "70d19314-5c8e-4fa6-81ce-8d9eafb0c1d7",
    agentTitle: "Find why the rounding test flakes",
    taskId: null,
    taskName: null,
    itemId: null,
    itemTitle: null,
    chatId: null,
    threadRoot: null,
  },
  {
    id: "7d9f0d64-1d34-4a4e-9a3c-0f3b7b2c1a02",
    place: SENT_PLACE.ITEM,
    text: "Charles can review it once the audit log line lands.",
    sentAt: NOW - 52 * MINUTE,
    agentId: "81e2a425-6d3f-4a07-92df-9eafb0c1d2e8",
    agentTitle: "Release manager",
    taskId: null,
    taskName: null,
    itemId: "81e2a425-6d9f-4ab7-92df-00000000003f",
    itemTitle: "Who reviews #128?",
    chatId: null,
    threadRoot: null,
  },
  {
    id: "7d9f0d64-1d34-4a4e-9a3c-0f3b7b2c1a03",
    place: SENT_PLACE.CHAT,
    text: "Can you summarize what changed in the sync engine this week?",
    sentAt: NOW - 3 * HOUR,
    agentId: "d7d8fa7b-bc9e-4f5d-a708-4d5e6f708192",
    agentTitle: "Chief of Staff",
    taskId: null,
    taskName: null,
    itemId: null,
    itemTitle: null,
    chatId: "c-1",
    threadRoot: null,
  },
  {
    id: "7d9f0d64-1d34-4a4e-9a3c-0f3b7b2c1a04",
    place: SENT_PLACE.CHAT,
    text: "Which pull request is it?",
    sentAt: NOW - 26 * HOUR,
    agentId: "81e2a425-6d3f-4a07-92df-9eafb0c1d2e8",
    agentTitle: "Release manager",
    taskId: null,
    taskName: null,
    itemId: null,
    itemTitle: null,
    chatId: "c-2",
    threadRoot: "7b2d40e8",
  },
] as const;

const SLACK_MANAGER_ID = {
  DOCS: "6b1f0c2d-4e3a-4b5c-9d6e-000000000003",
  TRIAGE: "6b1f0c2d-4e3a-4b5c-9d6e-000000000004",
  ALERTS: "6b1f0c2d-4e3a-4b5c-9d6e-000000000005",
} as const;

let stagedSlackManagers: readonly SlackManagerAppRow[] = [
  {
    agentId: FIXTURE_MANAGER_ID.RELEASE,
    title: "Release manager",
    state: SLACK_MANAGER_APP_ROW_STATE.INSTALLED,
    handle: "Release manager",
    slackUrl: "https://slack.com/app_redirect?app=A0FIXTURE1&team=T0FIXTURE1",
  },
  {
    agentId: FIXTURE_MANAGER_ID.REVIEW,
    title: "Review manager",
    state: SLACK_MANAGER_APP_ROW_STATE.NONE,
  },
  {
    agentId: SLACK_MANAGER_ID.DOCS,
    title: "Docs manager",
    state: SLACK_MANAGER_APP_ROW_STATE.INSTALLED,
    handle: "Docs manager",
    slackUrl: "https://slack.com/app_redirect?app=A0FIXTURE3&team=T0FIXTURE1",
  },
  {
    agentId: SLACK_MANAGER_ID.TRIAGE,
    title: "Triage manager",
    state: SLACK_MANAGER_APP_ROW_STATE.CREATED,
    handle: "Triage manager",
  },
  {
    agentId: SLACK_MANAGER_ID.ALERTS,
    title: "Alerts manager",
    state: SLACK_MANAGER_APP_ROW_STATE.NONE,
  },
];

const FIXTURE_HOST = {
  ONLINE: "7d3c2a10-0000-4000-8000-000000000001",
  OLD: "7d3c2a10-0000-4000-8000-000000000002",
  OFFLINE: "7d3c2a10-0000-4000-8000-000000000003",
  MAC: "7d3c2a10-0000-4000-8000-000000000005",
  SETUP_FAILED: "7d3c2a10-0000-4000-8000-000000000006",
  UPDATE_WAITING: "7d3c2a10-0000-4000-8000-000000000007",
  UPDATING: "7d3c2a10-0000-4000-8000-000000000008",
  UPDATE_FAILED: "7d3c2a10-0000-4000-8000-000000000009",
} as const;

const BEATING_HOSTS = [
  FIXTURE_HOST.ONLINE,
  FIXTURE_HOST.OLD,
  FIXTURE_HOST.MAC,
  FIXTURE_HOST.SETUP_FAILED,
  FIXTURE_HOST.UPDATE_WAITING,
  FIXTURE_HOST.UPDATING,
  FIXTURE_HOST.UPDATE_FAILED,
] as const;

const STAGED_INSTALL_SCRIPT = "https://app.test/install.sh";

const SETTINGS_LINKS: ReadonlyMap<string, SettingsLink> = new Map<string, SettingsLink>([
  [RUN_PROFILE.SETTINGS_ACCOUNT, { page: SETTINGS_VIEW.ACCOUNT }],
  [RUN_PROFILE.SETTINGS_PREFERENCES, { page: SETTINGS_VIEW.PREFERENCES }],
  [RUN_PROFILE.SETTINGS_GIT, { page: SETTINGS_VIEW.GIT }],
  [RUN_PROFILE.SETTINGS_WORKSPACE, { page: SETTINGS_VIEW.WORKSPACE, workspaceId: WORKSPACE.STAGE }],
  [RUN_PROFILE.SETTINGS_USAGE, { page: SETTINGS_VIEW.USAGE, workspaceId: WORKSPACE.STAGE }],
  [RUN_PROFILE.SETTINGS_BILLING, { page: SETTINGS_VIEW.BILLING, workspaceId: WORKSPACE.STAGE }],
  [RUN_PROFILE.SETTINGS_AGENTS, { page: SETTINGS_VIEW.AGENTS }],
  [RUN_PROFILE.SETTINGS_HOSTS, { page: SETTINGS_VIEW.HOSTS }],
  [RUN_PROFILE.SETTINGS_THIS_MAC, { page: SETTINGS_VIEW.THIS_MAC }],
  [RUN_PROFILE.SETTINGS_INTEGRATIONS, { page: SETTINGS_VIEW.CONNECTED_ACCOUNTS }],
  [RUN_PROFILE.SETTINGS_MCP, { page: SETTINGS_VIEW.MCP }],
  [RUN_PROFILE.SETTINGS_SKILLS, { page: SETTINGS_VIEW.SKILLS, workspaceId: WORKSPACE.STAGE }],
  [RUN_PROFILE.SETTINGS_MEMORY, { page: SETTINGS_VIEW.MEMORY, workspaceId: WORKSPACE.STAGE }],
]);

const SIGNED_IN_PROFILES: ReadonlySet<string> = new Set<string>([
  ...SETTINGS_LINKS.keys(),
  RUN_PROFILE.ADMIN,
  RUN_PROFILE.AUTOMATIONS,
  RUN_PROFILE.AUTOMATIONS_EDITOR,
  RUN_PROFILE.AUTOMATIONS_RUNS,
  RUN_PROFILE.LIVED_IN,
]);

const PERSON_USAGE_KINDS: ReadonlySet<PortActKind> = new Set<PortActKind>([
  ACT_KIND.WORKSPACE_BILLING_TOKENS,
  ACT_KIND.WORKSPACE_BILLING_ACTIVITY,
]);

const EVERY_PROFILE_KINDS: ReadonlySet<PortActKind> = new Set<PortActKind>([ACT_KIND.SENT_LIST]);

function answersAct(profile: string, kind: PortActKind): boolean {
  return (
    EVERY_PROFILE_KINDS.has(kind) ||
    SIGNED_IN_PROFILES.has(profile) ||
    (profile === RUN_PROFILE.PERSON && PERSON_USAGE_KINDS.has(kind))
  );
}

const ACCOUNT_PROFILES: ReadonlySet<string> = new Set<string>([
  RUN_PROFILE.AGENT_VOICE,
  RUN_PROFILE.AGENT_VOICE_LIVE,
]);

type Person = Pick<WorkspaceMember, "userId" | "name">;

export const FIXTURE_PERSON = {
  DEAN: refOf("DEAN"),
  CHARLES: refOf("CHARLES"),
} as const satisfies Record<string, Person>;

const PERSONAL_MEMBERS: readonly WorkspaceMember[] = [
  { ...LIVED_IN_ME, role: WORKSPACE_ROLE.OWNER },
];

const MEMBERS: ReadonlyMap<string, readonly WorkspaceMember[]> = new Map([
  [WORKSPACE.PERSONAL, PERSONAL_MEMBERS],
  [WORKSPACE.STAGE, LIVED_IN_MEMBERS],
]);

export function settingsTasksView(
  profile: string,
  list: ListedTasksView,
): ListedTasksView | undefined {
  if (!SETTINGS_LINKS.has(profile)) return undefined;

  return {
    ...list,
    ...(profile === RUN_PROFILE.SETTINGS_MEMORY || profile === RUN_PROFILE.SETTINGS_AGENTS
      ? { taskAgents: [...(list.taskAgents ?? []), ...MEMORY_AGENTS] }
      : undefined),
    ...(profile === RUN_PROFILE.SETTINGS_INTEGRATIONS ? { taskAgents: SLACK_MANAGERS } : undefined),
    workspaces: list.workspaces.map((workspace) => ({
      ...workspace,
      memberCount: MEMBERS.get(workspace.id)?.length ?? 1,
    })),
  };
}

const HELD_MEMBERS: AppWorkspaceMembers = Object.fromEntries(
  [...MEMBERS].map(([workspaceId, members]) => [workspaceId, { rows: { members } }]),
);

const HELD_INVITATIONS: AppWorkspaceInvitations = Object.fromEntries(
  [...MEMBERS.keys()].map((workspaceId) => [
    workspaceId,
    {
      rows:
        workspaceId === WORKSPACE.STAGE
          ? [
              {
                id: "invitation-sam",
                email: "sam@example.com",
                role: WORKSPACE_ROLE.MEMBER,
                expiresAt: new Date(NOW + 5 * DAY).toISOString(),
                acceptUrl: "https://vespin.dev/invite/fixture",
              },
            ]
          : [],
    },
  ]),
);

const INTEGRATION_ACCOUNTS: readonly IntegrationAccount[] = [
  integrationAccount(
    INTEGRATION_PROVIDER.GITHUB,
    "github",
    INTEGRATION_STATUS.CONNECTED,
    LIVED_IN_PEOPLE.DEAN.githubLogin,
  ),
  integrationAccount(INTEGRATION_PROVIDER.LINEAR, "linear", INTEGRATION_STATUS.EXPIRED, "Stage"),
  integrationAccount(INTEGRATION_PROVIDER.NOTION, "notion", INTEGRATION_STATUS.CONNECTED, "Work"),
  integrationAccount(
    INTEGRATION_PROVIDER.NOTION,
    "notion-2",
    INTEGRATION_STATUS.CONNECTED,
    "Personal",
  ),
  integrationAccount(
    INTEGRATION_PROVIDER.SENTRY,
    "sentry",
    INTEGRATION_STATUS.CONNECTED,
    "reviewstage",
  ),
  integrationAccount(INTEGRATION_PROVIDER.SLACK, "slack", INTEGRATION_STATUS.CONNECTED, "Stage"),
];

function integrationAccount(
  provider: IntegrationProvider,
  connection: string,
  status: IntegrationStatus,
  label: string,
): IntegrationAccount {
  return { provider, connection, status, label };
}

function integrationStatuses(): Record<IntegrationProvider, IntegrationStatus> {
  // SAFETY: the entries are one per provider in INTEGRATION_PROVIDER_LIST, which lists every IntegrationProvider.
  const statuses = Object.fromEntries(
    INTEGRATION_PROVIDER_LIST.map((provider) => [provider, INTEGRATION_STATUS.DISCONNECTED]),
  ) as Record<IntegrationProvider, IntegrationStatus>;

  for (const account of INTEGRATION_ACCOUNTS) {
    if (account.connection === account.provider) statuses[account.provider] = account.status;
  }

  return statuses;
}

const TOOLS = [
  { name: "search", description: "Find pages, issues, and messages by their words." },
  { name: "read", description: "Read one item whole, by its id or address." },
  { name: "create", description: "Create an item where the account may write." },
] as const;

const MODELS: readonly CatalogModel[] = [
  {
    id: "anthropic/claude-opus-5.5",
    name: "Claude Opus 5.5",
    provider: MODEL_PROVIDER.ANTHROPIC,
    efforts: ["low", "medium", "high", "max"],
  },
  {
    id: "anthropic/claude-sonnet-5.5",
    name: "Claude Sonnet 5.5",
    provider: MODEL_PROVIDER.ANTHROPIC,
    efforts: ["low", "medium", "high"],
  },
  {
    id: "openai/gpt-6.1-sol",
    name: "GPT-6.1 Sol",
    provider: MODEL_PROVIDER.OPENAI,
    efforts: ["low", "medium", "high"],
    credentialMissing: true,
  },
];

const STAGED_ACCOUNT_TOOLS = Object.fromEntries(
  INTEGRATION_ACCOUNTS.flatMap((account) =>
    account.status === INTEGRATION_STATUS.CONNECTED
      ? [[account.connection, { rows: { tools: TOOLS } }] as const]
      : [],
  ),
);

const STAGED_TOOLS: AppIntegrationTools = Object.fromEntries(
  Object.values(WORKSPACE).map((workspaceId) => [workspaceId, STAGED_ACCOUNT_TOOLS]),
);

function skillId(n: number): string {
  return `5d2b7c1e-4a3f-4e8b-9c6d-${String(n).padStart(12, "0")}`;
}

const LINKED_SHA = "9b3e7d1c5a2f48e60d7c1b9a8f3e2d4c6b5a7081";

function linkedSource(repository: string, path: string, link: "live" | "missing") {
  const [owner = "", repo = ""] = repository.split("/");

  return {
    type: INSTALLED_SKILL_SOURCE.GITHUB,
    owner,
    repo,
    path,
    ref: "main",
    sha: LINKED_SHA,
    link,
  } as const;
}

function skills(workspaceId: string): InstalledSkillSummary[] {
  return [
    {
      id: skillId(4),
      scope: INSTALLED_SKILL_SCOPE.WORKSPACE,
      name: "pr-review",
      description: "Review a pull request against the team's standards before asking a person.",
      userInvocable: true,
      source: linkedSource(
        `${LIVED_IN_ORG}/vespin`,
        ".agents/skills/pr-review",
        INSTALLED_SKILL_LINK.LIVE,
      ),
      enabled: true,
      workspaceId,
      installedBy: LIVED_IN_PEOPLE.CHARLES.name,
      manageable: true,
      createdAt: NOW - 6 * DAY,
      updatedAt: NOW - DAY,
    },
    {
      id: skillId(5),
      scope: INSTALLED_SKILL_SCOPE.WORKSPACE,
      name: "rollback",
      description: "Roll a bad deploy back and write up what broke.",
      userInvocable: true,
      source: linkedSource(
        `${LIVED_IN_ORG}/api`,
        ".claude/skills/rollback",
        INSTALLED_SKILL_LINK.MISSING,
      ),
      enabled: true,
      workspaceId,
      installedBy: LIVED_IN_PEOPLE.CHARLES.name,
      manageable: true,
      createdAt: NOW - 9 * DAY,
      updatedAt: NOW - 2 * DAY,
    },
    {
      id: skillId(1),
      scope: INSTALLED_SKILL_SCOPE.WORKSPACE,
      name: "release-notes",
      description:
        "Write the release notes for a tag from the pull requests merged since the last.",
      userInvocable: true,
      source: {
        type: INSTALLED_SKILL_SOURCE.GITHUB,
        owner: LIVED_IN_ORG,
        repo: "agent-skills",
        path: "skills/release-notes",
        ref: "main",
        sha: "4f1c9e2a7b3d5f6081a2c3d4e5f6a7b8c9d0e1f2",
      },
      enabled: true,
      workspaceId,
      installedBy: LIVED_IN_PEOPLE.CHARLES.name,
      manageable: true,
      createdAt: NOW - 20 * DAY,
      updatedAt: NOW - 3 * DAY,
    },
    {
      id: skillId(2),
      scope: INSTALLED_SKILL_SCOPE.WORKSPACE,
      name: "migration-check",
      description: "Check a schema change commutes with the migrations on every open branch.",
      userInvocable: false,
      source: { type: INSTALLED_SKILL_SOURCE.TEXT },
      enabled: true,
      workspaceId,
      installedBy: LIVED_IN_PEOPLE.CHARLES.name,
      manageable: true,
      createdAt: NOW - 12 * DAY,
      updatedAt: NOW - 12 * DAY,
    },
    {
      id: skillId(3),
      scope: INSTALLED_SKILL_SCOPE.PERSONAL,
      name: "plain-words",
      description: "Rewrite a paragraph in short, plain sentences, keeping every fact.",
      userInvocable: true,
      source: { type: INSTALLED_SKILL_SOURCE.TEXT },
      enabled: true,
      installedBy: LIVED_IN_ME.name,
      manageable: true,
      createdAt: NOW - 40 * DAY,
      updatedAt: NOW - 40 * DAY,
    },
  ];
}

function skillContent(id: string) {
  const skill = heldSkills().find((each) => each.id === id);

  if (skill === undefined) return undefined;

  const skillFile = [
    "---",
    `name: ${skill.name}`,
    `description: ${skill.description}`,
    "---",
    "",
    `# ${skill.name}`,
    "",
    skill.description,
    "",
  ].join("\n");

  const script =
    skill.source.type === INSTALLED_SKILL_SOURCE.GITHUB
      ? [{ path: "scripts/merged.sh", bytes: 412 }]
      : [];

  return { id, skillFile, files: [{ path: "SKILL.md", bytes: skillFile.length }, ...script] };
}

const SOURCE_SKILLS = [
  {
    name: "frontend-design",
    description: "Lay out a screen from the team's design tokens.",
    path: "skills/frontend-design",
    instructions:
      "# Frontend design\n\nRead `tokens.css` first, and lay the screen out on its spacing scale.",
    leftOut: 2,
  },
  {
    name: "changelog",
    description: "Write a changelog entry from the commits since the last tag.",
    path: "skills/changelog",
    instructions: "# Changelog\n\nList the commits since the last tag under their kinds.",
    leftOut: 0,
  },
] as const;

const REPOSITORY_SKILLS = [
  {
    name: "migrate",
    description: "Add a database migration and the test that covers it.",
    path: ".agents/skills/migrate",
  },
  {
    name: "pr-review",
    description: "Review a pull request against the team's standards before asking a person.",
    path: ".agents/skills/pr-review",
  },
  {
    name: "write-changelog",
    description: "Write a changelog entry from the commits since the last tag.",
    path: ".agents/skills/write-changelog",
  },
] as const;

const SKILLS_REPOSITORY = `${LIVED_IN_ORG}/vespin`;

let acmeSkills: AppInstalledSkills = { [WORKSPACE.STAGE]: { rows: skills(WORKSPACE.STAGE) } };

function heldSkills(): readonly InstalledSkillSummary[] {
  return acmeSkills[WORKSPACE.STAGE]?.rows ?? [];
}

function holdSkills(rows: readonly InstalledSkillSummary[]): void {
  acmeSkills = { [WORKSPACE.STAGE]: { rows } };
  fixtureMoved();
}

function repositorySkills(repository: string) {
  return {
    repository,
    branch: "main",
    sha: LINKED_SHA,
    skills: repository === SKILLS_REPOSITORY ? [...REPOSITORY_SKILLS] : [],
  };
}

function installSkills(named: readonly string[] = [], scope: InstalledSkillScope) {
  return {
    skills: SOURCE_SKILLS.flatMap((found, at) => {
      const written = named.includes(found.name)
        ? writtenSkill(skillId(20 + at), found.name, found.description, scope)
        : undefined;

      return written === undefined || !("skill" in written) ? [] : [written.skill];
    }),
  };
}

function linkSkills({ scope, repository, skills: asked }: InstalledSkillLinkParams) {
  const held = heldSkills();

  const taken = asked.find((each) =>
    held.some((skill) => skill.scope === scope && skill.name === each.name),
  );

  if (taken !== undefined) {
    return { failure: INSTALLED_SKILL_CALL_FAILURE.NAME_TAKEN, skillName: taken.name };
  }

  const made = REPOSITORY_SKILLS.flatMap((found, at): InstalledSkillSummary[] =>
    asked.some((each) => each.path === found.path)
      ? [
          {
            id: skillId((scope === INSTALLED_SKILL_SCOPE.WORKSPACE ? 30 : 40) + at),
            scope,
            name: found.name,
            description: found.description,
            userInvocable: true,
            source: linkedSource(repository, found.path, INSTALLED_SKILL_LINK.LIVE),
            enabled: true,
            ...(scope === INSTALLED_SKILL_SCOPE.WORKSPACE
              ? { workspaceId: WORKSPACE.STAGE }
              : undefined),
            installedBy: LIVED_IN_ME.name,
            manageable: true,
            createdAt: NOW,
            updatedAt: NOW,
          },
        ]
      : [],
  );

  holdSkills([...made, ...held]);

  return { skills: made };
}

function skillDraft(text: string, chosen: string | undefined): InstalledSkillDraft {
  const paste = parseSkillPaste(text);
  const asked = paste.kind === SKILL_PASTE_KIND.SOURCE ? paste.skills : [];
  const named = SOURCE_SKILLS.filter((each) => asked.includes(each.name));
  const offered = named.length === 0 ? SOURCE_SKILLS : named;

  const unasked = named.length === 0 && asked.length > 0;

  const found =
    chosen === undefined
      ? offered.length === 1 && !unasked
        ? offered[0]
        : undefined
      : SOURCE_SKILLS.find((each) => each.name === chosen);

  if (found === undefined) {
    return {
      kind: SKILL_DRAFT_KIND.CHOOSE,
      owner: LIVED_IN_ORG,
      repo: "agent-skills",
      skills: offered.map(({ name, description, path }) => ({ name, description, path })),
    };
  }

  return {
    kind: SKILL_DRAFT_KIND.DRAFT,
    form: {
      name: found.name,
      description: found.description,
      instructions: found.instructions,
    },
    leftOut: found.leftOut,
  };
}

function skillPreview(text: string): InstalledSkillPreview {
  const paste = parseSkillPaste(text);

  if (paste.kind !== SKILL_PASTE_KIND.SOURCE) return UNSUPPORTED_PREVIEW;

  return {
    kind: SKILL_PASTE_KIND.SOURCE,
    owner: LIVED_IN_ORG,
    repo: "agent-skills",
    ref: "main",
    sha: "4f1c9e2b7d3a8f6e5c4b3a29180716253443e2d1",
    skills: SOURCE_SKILLS.map(({ name, description, path, leftOut }) => ({
      name,
      description,
      path,
      bytes: 2048,
      selected: paste.skills.includes(name),
      fileCount: leftOut + 1,
      problems: [],
    })),
    missing: [],
  };
}

function writtenSkill(
  id: string,
  name: string,
  description: string,
  scope: InstalledSkillSummary["scope"] | undefined,
) {
  const held = skills(WORKSPACE.STAGE);
  const base = held.find((each) => each.id === id) ?? held.find((each) => each.scope === scope);

  if (base === undefined) return { failure: INSTALLED_SKILL_CALL_FAILURE.UNANSWERED };

  return {
    skill: { ...base, id, name, description, source: { type: INSTALLED_SKILL_SOURCE.TEXT } },
  };
}

function memory(
  n: number,
  text: string,
  keptBy: MemorySummary["keptBy"],
  agoDays: number,
  patch: Partial<MemorySummary> = {},
): MemorySummary {
  return {
    id: `7a3e5c9b-2d4f-4b6a-8e1c-${String(n).padStart(12, "0")}`,
    text,
    keptBy,
    forgettable: true,
    createdAt: NOW - agoDays * DAY,
    updatedAt: NOW - agoDays * DAY,
    source: null,
    recalls30d: 0,
    lastRecalledAt: null,
    ...patch,
  };
}

const { DEAN, CHARLES } = FIXTURE_PERSON;

const USAGE_ALERTS = { taskId: "2b8c4e6a-0d3f-4a51-9c79-3e4f5a6b7c82", taskName: "Usage alerts" };

const MEMORY_AGENT = {
  CLAUDE: "5d9f3b7c-2e4a-4f6b-8c0d-3e5f7a9b1c2d",
  CODEX: "6e0b4c8d-3f5a-4a7c-9d1e-4f6b8a0c2d3e",
  MANAGER: "8a2c6e0f-5b7d-4c9e-8f3a-6b8d0f2a4c5e",
} as const;

function memoryAgent(id: string, title: string, model: string, agoDays: number): ListedAgent {
  return {
    id,
    taskId: USAGE_ALERTS.taskId,
    model,
    effort: "high",
    title,
    createdAt: NOW - agoDays * DAY,
    status: AGENT_STATUS.COMPLETED,
    turnId: null,
    workspaceId: WORKSPACE.STAGE,
    repository: "ReviewStage/vespin",
    settledAt: NOW - agoDays * DAY + HOUR,
  };
}

const MEMORY_AGENTS: readonly ListedAgent[] = [
  memoryAgent(
    MEMORY_AGENT.CLAUDE,
    "feat(service): usage alerts at 80%",
    "anthropic/claude-opus-5.5",
    2,
  ),
  memoryAgent(
    MEMORY_AGENT.CODEX,
    "fix(billing): retry the nightly export",
    "openai/gpt-6.1-sol",
    10,
  ),
];

const SLACK_MANAGER_FACES: ReadonlyMap<string, ManagerFace> = new Map([
  [
    FIXTURE_MANAGER_ID.RELEASE,
    { character: MANAGER_FACE_CHARACTER.MUG, color: MANAGER_FACE_COLOR.ORANGE },
  ],
  [
    FIXTURE_MANAGER_ID.REVIEW,
    { character: MANAGER_FACE_CHARACTER.GHOST, color: MANAGER_FACE_COLOR.PURPLE },
  ],
  [
    SLACK_MANAGER_ID.DOCS,
    { character: MANAGER_FACE_CHARACTER.PLANET, color: MANAGER_FACE_COLOR.GREEN },
  ],
  [
    SLACK_MANAGER_ID.TRIAGE,
    { character: MANAGER_FACE_CHARACTER.MUG, color: MANAGER_FACE_COLOR.BLUE },
  ],
  [
    SLACK_MANAGER_ID.ALERTS,
    { character: MANAGER_FACE_CHARACTER.GHOST, color: MANAGER_FACE_COLOR.YELLOW },
  ],
]);

const SLACK_MANAGERS: readonly ListedAgent[] = stagedSlackManagers.map(({ agentId, title }) => {
  const face = SLACK_MANAGER_FACES.get(agentId);

  return {
    ...memoryAgent(agentId, title ?? "Manager", "anthropic/claude-opus-5.5", 24),
    taskId: null,
    kind: AGENT_KIND.MANAGER,
    ...(face === undefined ? undefined : { face }),
  };
});

const MEMORIES: readonly MemorySummary[] = [
  memory(
    7,
    "Usage alerts fire once per threshold per billing period: the 80% alert sets `alerted_80_at` on the subscription row, and the job skips any row where it is already set, so a retried job never mails a customer twice. Reset both columns when the period rolls over.",
    CHARLES,
    0.5,
    {
      source: {
        ...USAGE_ALERTS,
        agentId: MEMORY_AGENT.CLAUDE,
        messageId: "7f1b5d9e-4a6c-4b8d-8e2f-5a7c9b1d3e4f",
      },
    },
  ),
  memory(
    1,
    "Migrations are generated with `pnpm db:generate`, never written by hand.",
    CHARLES,
    1,
    {
      source: {
        ...USAGE_ALERTS,
        agentId: MEMORY_AGENT.CLAUDE,
        messageId: "6e0a4c8d-3f5b-4a7c-9d1e-4f6a8b0c2d3e",
      },
      recalls30d: 31,
      lastRecalledAt: NOW - 2 * HOUR,
    },
  ),
  memory(2, "Invite links expire after 7 days; an accepted one is never reused.", DEAN, 2, {
    managerSource: {
      agentId: MEMORY_AGENT.MANAGER,
      messageId: "9b3d7f1a-6c8e-4d0f-9a4b-7c9e1a3b5d6f",
      name: "Release desk",
    },
  }),
  memory(
    3,
    "Pull requests are reviewed in the morning; one asked after noon waits a day.",
    DEAN,
    4,
    {
      recalls30d: 6,
      lastRecalledAt: NOW - DAY,
    },
  ),
  memory(
    8,
    "Every request to the payments provider goes through `billing/client.ts`, which retries a 409 or a 5xx three times with jittered backoff and adds an idempotency key derived from the export row's id. Never call the provider's SDK directly from a job or a route.",
    CHARLES,
    6,
    {
      source: { ...USAGE_ALERTS, agentId: MEMORY_AGENT.CODEX, messageId: null },
      recalls30d: 4,
      lastRecalledAt: NOW - 5 * HOUR,
    },
  ),
  memory(4, "The billing export runs nightly at 02:00 UTC and must finish by 04:00.", CHARLES, 9, {
    source: { ...USAGE_ALERTS, agentId: MEMORY_AGENT.CODEX, messageId: null },
    recalls30d: 12,
    lastRecalledAt: NOW - 3 * DAY,
    pinned: true,
  }),
  memory(
    9,
    "The web app's end-to-end suite runs against a seeded Postgres in Docker (`pnpm e2e:db`), never the shared staging database; a test that needs a customer makes one through the factories in `tests/support/` and deletes nothing it did not create.",
    CHARLES,
    21,
    { recalls30d: 22, lastRecalledAt: NOW - 6 * HOUR },
  ),
  memory(5, "Staging deploys pause on Fridays after 3 PM Pacific.", DEAN, 40, {
    lastRecalledAt: NOW - 36 * DAY,
    pinned: true,
  }),
  memory(6, "Feature flags live in `src/flags.ts`, one constant per flag.", null, 45),
  memory(
    10,
    'Release notes are written in the present tense from the customer\'s side ("Exports finish faster"), one line per change, grouped under New, Improved, and Fixed, and never name an internal ticket or a teammate.',
    DEAN,
    62,
    { lastRecalledAt: NOW - 48 * DAY },
  ),
];

function acmeRepository(name: string, daysAgo: number) {
  return {
    owner: LIVED_IN_ORG,
    name,
    fullName: `${LIVED_IN_ORG}/${name}`,
    defaultBranch: "main",
    private: true,
    updatedAt: Date.parse("2026-10-06T11:00:00Z") - daysAgo * DAY,
  };
}

const ACME_REPOSITORIES = [
  acmeRepository("vespin", 0),
  acmeRepository("web", 1),
  acmeRepository("api", 2),
];

const ACME_UNCHECKED = [acmeRepository("docs", 3), acmeRepository("infra", 4)];

const acmeSlackBot: WorkspaceSlackBot = {
  configured: true,
  team: { id: "T0STAGE", name: "Stage" },
  notifications: true,
};

const acmeSlackChannels: WorkspaceSlackBotChannels = {
  channels: [
    "alerts",
    "announcements",
    "code-review",
    "customer-love",
    "customers",
    "engineering",
    "feedback",
    "general",
    "incidents",
    "releases",
    "support",
  ].map((name, index) => ({
    id: `C0FIXTURE${index}`,
    name,
    private: false,
    joined: index % 3 === 0,
  })),
};

let acmeVariables: readonly WorkspaceVariable[] = [
  {
    name: "DATABASE_URL",
    secret: true,
    createdAt: NOW - 20 * DAY,
    updatedAt: NOW - 3 * DAY,
    createdBy: FIXTURE_PERSON.CHARLES,
    updatedBy: FIXTURE_PERSON.DEAN,
  },
  {
    name: "LOG_LEVEL",
    secret: false,
    value: "debug",
    createdAt: NOW - 12 * DAY,
    updatedAt: NOW - 5 * HOUR,
    createdBy: FIXTURE_PERSON.CHARLES,
    updatedBy: FIXTURE_PERSON.CHARLES,
  },
  {
    name: "NODE_ENV",
    secret: false,
    value: "production",
    createdAt: NOW - 30 * DAY,
    updatedAt: NOW - 30 * DAY,
    createdBy: FIXTURE_PERSON.DEAN,
  },
  {
    name: "OPENAI_API_KEY",
    secret: true,
    createdAt: NOW - DAY,
    updatedAt: NOW - DAY,
    createdBy: FIXTURE_PERSON.DEAN,
  },
  { name: "SENTRY_AUTH_TOKEN", secret: true, createdAt: NOW - 9 * DAY, updatedAt: NOW - 2 * HOUR },
];

const STAGED_USAGE_SHARES = [
  {
    userId: FIXTURE_PERSON.CHARLES.userId,
    amountMicroUsd: 6_100_000,
    weights: [3, 5, 8, 2, 0, 0, 6, 9, 7],
  },
  { userId: FIXTURE_PERSON.DEAN.userId, amountMicroUsd: 4_250_000, weights: [4, 3, 4, 5, 1, 1, 4] },
  { userId: null, amountMicroUsd: 250_000, weights: [0, 0, 0, 0, 1] },
] as const;

function spread(total: number, weights: readonly number[], days: number): number[] {
  const shares = Array.from({ length: days }, (_, at): number => weights[at % weights.length] ?? 0);
  const sum = shares.reduce((all, share) => all + share, 0);
  const amounts = shares.map((share) => Math.floor((total * share) / sum));
  const last = shares.findLastIndex((share) => share > 0);

  amounts[last] = (amounts[last] ?? 0) + total - amounts.reduce((all, each) => all + each, 0);

  return amounts;
}

function stagedDailyUsage(month: string, through: number, scale: number) {
  const first = Date.parse(`${month}-01T00:00:00Z`);
  const days = Math.floor((through - first) / DAY) + 1;

  return STAGED_USAGE_SHARES.flatMap(({ userId, amountMicroUsd, weights }) => {
    const total = Math.round(amountMicroUsd * scale);

    return spread(total, weights, days).flatMap((amount, at) =>
      amount === 0
        ? []
        : [
            {
              day: new Date(first + at * DAY).toISOString().slice(0, 10),
              userId,
              amountMicroUsd: amount,
            },
          ],
    );
  });
}

const STAGED_BILLING_STATUS: BillingStatusAnswer = {
  live: true,
  setUp: false,
  blocked: false,
  usage: [{ kind: "sandbox_session", amountMicroUsd: 12_400_000 }],
  includedMicroUsd: 10_000_000,
  owedMicroUsd: 2_400_000,
};

function stagedBillingDaily(month: string): BillingDailyUsageAnswer {
  return {
    live: true,
    month,
    months: ["2026-10", "2026-09", "2026-08"],
    generatedAt: NOW,
    days:
      month === "2026-10"
        ? stagedDailyUsage(month, NOW, 1)
        : stagedDailyUsage(month, Date.parse(`${month}-01T00:00:00Z`) + 29 * DAY, 2.6),
  };
}

function stagedAgent(
  index: number,
  title: string,
  repository: string,
  person: Person,
  amountMicroUsd: number,
) {
  return {
    agentId: `7a1c0e00-0000-4000-8000-00000000000${index}`,
    title,
    taskId: null,
    repository,
    userId: person.userId,
    amountMicroUsd,
    sessions: Math.round(amountMicroUsd / 260_000),
    billedMinutes: Math.round(amountMicroUsd / 5_600),
  };
}

function stagedTokens(
  person: Person,
  model: string,
  turns: number,
  inputTokens: number,
  cachedInputTokens: number,
  outputTokens: number,
  listPriceMicroUsd: number | null,
) {
  return {
    userId: person.userId,
    model,
    turns,
    inputTokens,
    outputTokens,
    cachedInputTokens,
    cacheWriteTokens: 0,
    reasoningTokens: 0,
    listPriceMicroUsd,
  };
}

const STAGED_USAGE_SCALE: ReadonlyMap<string, number> = new Map([
  ["2026-10", 1],
  ["2026-09", 0.82],
  ["2026-08", 0.64],
  ["2026-07", 0.47],
  ["2026-06", 0.3],
  ["2026-05", 0.12],
]);

const STAGED_USAGE_MONTHS = [...STAGED_USAGE_SCALE.keys()];

const STAGED_TOKEN_ROWS = [
  stagedTokens(
    FIXTURE_PERSON.CHARLES,
    "anthropic/claude-opus-5.5",
    214,
    48_200_000,
    41_300_000,
    910_000,
    18_640_000,
  ),
  stagedTokens(
    FIXTURE_PERSON.CHARLES,
    "openai/gpt-6-astra",
    63,
    9_700_000,
    7_100_000,
    240_000,
    2_910_000,
  ),
  stagedTokens(
    FIXTURE_PERSON.DEAN,
    "anthropic/claude-sonnet-5.5",
    158,
    22_400_000,
    19_800_000,
    520_000,
    5_380_000,
  ),
  stagedTokens(FIXTURE_PERSON.DEAN, "cursor/composer-2.5", 37, 3_100_000, 2_600_000, 110_000, null),
];

const STAGED_TOKEN_REPOSITORY_SHARES = [
  { repository: "ReviewStage/vespin", share: 0.53 },
  { repository: "ReviewStage/web", share: 0.3 },
  { repository: "ReviewStage/api", share: 0.16 },
  { repository: null, share: 0.01 },
] as const;

const STAGED_TOKEN_SOURCE_SHARES = [
  { source: BILLING_TOKEN_SOURCE.INTERACTIVE, share: 0.64, agents: 24 },
  { source: BILLING_TOKEN_SOURCE.MANAGER, share: 0.24, agents: 3 },
  { source: BILLING_TOKEN_SOURCE.AUTOMATION, share: 0.12, agents: 11 },
] as const;

const STAGED_SANDBOX_MINUTES = [
  { userId: FIXTURE_PERSON.CHARLES.userId, minutes: 1_380 },
  { userId: FIXTURE_PERSON.DEAN.userId, minutes: 810 },
] as const;

const STAGED_TOKEN_AGENTS = [
  {
    title: "Fix the relay's reconnect backoff",
    repository: "ReviewStage/vespin",
    person: FIXTURE_PERSON.CHARLES,
    share: 0.234,
  },
  {
    title: "Usage alerts",
    repository: "ReviewStage/vespin",
    person: FIXTURE_PERSON.DEAN,
    share: 0.14,
  },
  {
    title: "Move checkout to the new pricing table",
    repository: "ReviewStage/web",
    person: FIXTURE_PERSON.CHARLES,
    share: 0.127,
  },
  {
    title: "Flaky export test",
    repository: "ReviewStage/api",
    person: FIXTURE_PERSON.CHARLES,
    share: 0.087,
  },
  {
    title: "Dark mode for the dashboard",
    repository: "ReviewStage/web",
    person: FIXTURE_PERSON.DEAN,
    share: 0.069,
  },
] as const;

const CALENDAR_DAYS = 371;

const CALENDAR_FIRST_ACTIVE = Date.parse("2026-05-04T00:00:00Z");

function usageScale(month: string): number {
  return STAGED_USAGE_SCALE.get(month) ?? 0;
}

function monthLength(month: string): number {
  const [year = 0, index = 1] = month.split("-").map(Number);

  return new Date(Date.UTC(year, index, 0)).getUTCDate();
}

function stagedRange(asked: { month?: string; from?: string; to?: string }): DayRange {
  if (asked.from !== undefined && asked.to !== undefined) return { from: asked.from, to: asked.to };

  return rangeThrough(monthRange(asked.month ?? "2026-10"), dayOf(new Date(NOW)));
}

function rangeScale(days: readonly string[]): number {
  return days.reduce((sum, day) => {
    const month = day.slice(0, 7);

    return sum + usageScale(month) / monthLength(month);
  }, 0);
}

function scaledCounts(
  counts: { inputTokens: number; outputTokens: number; cachedInputTokens: number },
  scale: number,
) {
  return {
    inputTokens: Math.round(counts.inputTokens * scale),
    outputTokens: Math.round(counts.outputTokens * scale),
    cachedInputTokens: Math.round(counts.cachedInputTokens * scale),
  };
}

function stagedTokenDays(days: readonly string[], rows: typeof STAGED_TOKEN_ROWS) {
  return rows.flatMap((row) => {
    const weights = STAGED_USAGE_SHARES.find((share) => share.userId === row.userId)?.weights ?? [
      1,
    ];

    return spread(row.inputTokens + row.outputTokens, weights, days.length).flatMap((tokens, at) =>
      tokens === 0 ? [] : [{ day: days[at] ?? "", userId: row.userId, model: row.model, tokens }],
    );
  });
}

function stagedSandboxDays(
  days: readonly string[],
  scale: number,
  member: string | undefined,
): NonNullable<BillingTokensAnswer["sandboxDays"]> {
  if (days.length === 0) return [];

  const rows =
    member === undefined
      ? STAGED_SANDBOX_MINUTES
      : STAGED_SANDBOX_MINUTES.filter((row) => row.userId === member);

  return rows.flatMap(({ userId, minutes }) => {
    const weights = STAGED_USAGE_SHARES.find((share) => share.userId === userId)?.weights ?? [1];
    const total = Math.round(minutes * scale);

    if (total === 0) return [];

    return STAGED_TOKEN_SOURCE_SHARES.flatMap(({ source, share }) =>
      spread(Math.round(total * share), weights, days.length).flatMap((billedMinutes, at) =>
        billedMinutes === 0 ? [] : [{ day: days[at] ?? "", userId, source, billedMinutes }],
      ),
    );
  });
}

function stagedTokensAnswer(
  range: DayRange,
  member: string | undefined,
  provider: ModelProvider | undefined,
): BillingTokensAnswer {
  const days = rangeDays(range);
  const scale = rangeScale(days);

  const allRows = STAGED_TOKEN_ROWS.map((row) => ({
    ...row,
    ...scaledCounts(row, scale),
    turns: Math.round(row.turns * scale),
    listPriceMicroUsd:
      row.listPriceMicroUsd === null ? null : Math.round(row.listPriceMicroUsd * scale),
  }));

  const rows = allRows.filter(
    (row) =>
      (member === undefined || row.userId === member) &&
      (provider === undefined || providerOf(catalogIdOf(row.model)) === provider),
  );

  const sumRows = (list: typeof allRows) => ({
    inputTokens: list.reduce((sum, row) => sum + row.inputTokens, 0),
    outputTokens: list.reduce((sum, row) => sum + row.outputTokens, 0),
    cachedInputTokens: list.reduce((sum, row) => sum + row.cachedInputTokens, 0),
  });

  const allTotal = sumRows(allRows);
  const total = sumRows(rows);
  const hasTokens = total.inputTokens + total.outputTokens > 0;
  const allTurns = allRows.reduce((sum, row) => sum + row.turns, 0);
  const totalTurns = rows.reduce((sum, row) => sum + row.turns, 0);

  const filterShare =
    member === undefined && provider === undefined ? 1 : totalTurns / Math.max(1, allTurns);

  const activeUsers = new Set(rows.map((row) => row.userId));
  const agentBase = provider === undefined ? allTotal : total;

  return {
    month: range.to.slice(0, 7),
    from: range.from,
    to: range.to,
    months: STAGED_USAGE_MONTHS,
    generatedAt: NOW,
    days: stagedTokenDays(days, rows),
    sandboxDays: stagedSandboxDays(days, scale, member),
    repositories: hasTokens
      ? STAGED_TOKEN_REPOSITORY_SHARES.map(({ repository, share }) => ({
          repository,
          ...scaledCounts(total, share),
        }))
      : [],
    sources: hasTokens
      ? STAGED_TOKEN_SOURCE_SHARES.map(({ source, share, agents }) => ({
          source,
          agents: Math.max(1, Math.round(agents * scale * filterShare)),
          turns: Math.max(1, Math.round(totalTurns * share)),
          ...scaledCounts(total, share),
        }))
      : [],
    agents: !hasTokens
      ? []
      : STAGED_TOKEN_AGENTS.flatMap(({ title, repository, person, share }, index) =>
          (member !== undefined && person.userId !== member) || !activeUsers.has(person.userId)
            ? []
            : [
                {
                  agentId: `7a1c0e00-0000-4000-8000-00000000001${index}`,
                  title,
                  repository,
                  userId: person.userId,
                  ...scaledCounts(agentBase, share),
                },
              ],
        ),
    rows,
  };
}

function stagedCalendarCount(at: number, day: number): number {
  if (day < CALENDAR_FIRST_ACTIVE) return 0;
  const ramp = 0.4 + (day - CALENDAR_FIRST_ACTIVE) / (NOW - CALENDAR_FIRST_ACTIVE);
  const weekend = [0, 6].includes(new Date(day).getUTCDay());
  const noise = (at * 7_919) % 5;

  return Math.round(((weekend ? 0.2 : 1.4) + noise * (weekend ? 0.15 : 0.7)) * ramp);
}

function stagedCalendar(seed: number): BillingActivityAnswer["calendar"] {
  const today = Math.floor(NOW / DAY) * DAY;

  return Array.from({ length: CALENDAR_DAYS }, (_, at) => {
    const day = today - (CALENDAR_DAYS - 1 - at) * DAY;

    return {
      day: new Date(day).toISOString().slice(0, 10),
      agentsStarted: stagedCalendarCount(at + seed, day),
    };
  });
}

function stagedActivityAnswer(range: DayRange, member: string | undefined): BillingActivityAnswer {
  const scale = rangeScale(rangeDays(range));
  const scaled = (count: number) => Math.round(count * scale);

  const counts = (agentsStarted: number, pullRequestsMerged: number) => ({
    agentsStarted: scaled(agentsStarted),
    pullRequestsMerged: scaled(pullRequestsMerged),
  });

  const members = [
    { userId: FIXTURE_PERSON.CHARLES.userId, ...counts(17, 11) },
    { userId: FIXTURE_PERSON.DEAN.userId, ...counts(14, 8) },
  ];

  const at = members.findIndex((each) => each.userId === member);
  const theirs = members[at];
  const allCounts = counts(38, 21);

  const shown =
    member === undefined ? allCounts : (theirs ?? { agentsStarted: 0, pullRequestsMerged: 0 });

  const repoScale =
    member === undefined
      ? 1
      : theirs === undefined
        ? 0
        : theirs.agentsStarted / Math.max(1, allCounts.agentsStarted);

  const repoCounts = (agentsStarted: number, pullRequestsMerged: number) => ({
    agentsStarted: Math.round(scaled(agentsStarted) * repoScale),
    pullRequestsMerged: Math.round(scaled(pullRequestsMerged) * repoScale),
  });

  return {
    month: range.to.slice(0, 7),
    from: range.from,
    to: range.to,
    agentsStarted: shown.agentsStarted,
    pullRequestsMerged: shown.pullRequestsMerged,
    generatedAt: NOW,
    calendar:
      member !== undefined && theirs === undefined
        ? stagedCalendar(0).map((each) => ({ ...each, agentsStarted: 0 }))
        : stagedCalendar(at + 1),
    members: member === undefined ? members : theirs === undefined ? [] : [theirs],
    repositories:
      repoScale === 0
        ? []
        : [
            { repository: "ReviewStage/vespin", ...repoCounts(19, 12) },
            { repository: "ReviewStage/web", ...repoCounts(11, 6) },
            { repository: "ReviewStage/api", ...repoCounts(7, 3) },
            { repository: null, ...repoCounts(1, 0) },
          ],
  };
}

function variablesAnswer(variables: readonly WorkspaceVariable[]) {
  acmeVariables = [...variables].sort((one, other) => one.name.localeCompare(other.name));

  return { variables: acmeVariables };
}

function writtenVariable(
  name: string,
  value: string,
  secret: boolean | undefined,
): WorkspaceVariable {
  const was = acmeVariables.find((variable) => variable.name === name);

  const isSecret = was === undefined ? (secret ?? true) : was.secret !== false || secret === true;

  const kept = isSecret ? {} : { value };

  if (was === undefined) {
    return {
      name,
      secret: isSecret,
      createdAt: NOW,
      updatedAt: NOW,
      createdBy: FIXTURE_PERSON.DEAN,
      ...kept,
    };
  }

  const { value: _value, ...rest } = was;

  return { ...rest, secret: isSecret, updatedAt: NOW, updatedBy: FIXTURE_PERSON.DEAN, ...kept };
}

const SETUP_RUN_AGENT = {
  LOGIN: {
    id: "8f0c5a1e-3b7d-4c2a-9e61-5d4f2b8a7c10",
    taskId: "1d2e3f40-5a6b-4c7d-8e9f-0a1b2c3d4e5f",
    name: "Fix the login redirect",
  },
  RELAY: {
    id: "2b9e7d4c-6a1f-4e3b-8c5d-7f0a9e2b1c64",
    taskId: "6f7e8d9c-0b1a-4c2d-9e3f-4a5b6c7d8e9f",
    name: "Retry the relay's webhooks",
  },
} as const;

let acmeSandboxSize: WorkspaceSandboxSizeAnswer = { vcpus: 4 };

let acmeSandboxSetup: WorkspaceSandboxSetupAnswer = {
  install: {
    script: [
      "sudo apt-get update",
      "sudo apt-get install -y postgresql-client redis-tools",
      "curl -fsSL https://bun.sh/install | bash",
    ].join("\n"),
    updatedAt: NOW - 4 * DAY,
    lastRun: { ranAt: NOW - 2 * HOUR, exitCode: 0, agent: SETUP_RUN_AGENT.LOGIN },
  },
  setups: [
    {
      repository: "ReviewStage/api",
      script: "uv sync\ndocker compose pull",
      updatedAt: NOW - DAY,
      lastRun: { ranAt: NOW - 2 * HOUR, exitCode: 1, agent: SETUP_RUN_AGENT.LOGIN },
    },
    {
      repository: "ReviewStage/vespin",
      script: "pnpm install\ncp .env.example .env\ndocker compose up -d --wait",
      updatedAt: NOW - 2 * HOUR,
      lastRun: { ranAt: NOW - 3 * DAY, exitCode: 0, agent: SETUP_RUN_AGENT.RELAY },
    },
  ],
  archives: [],
  runActions: [
    {
      repository: "ReviewStage/vespin",
      actions: [
        { id: "5b7c1e1a-3f0d-4c55-9a52-0d7f2b9e6a01", label: "Dev server", command: "pnpm dev" },
        {
          id: "5b7c1e1a-3f0d-4c55-9a52-0d7f2b9e6a02",
          label: "Storybook",
          command: "cd packages/ui && pnpm storybook",
          availableIn: RUN_ACTION_AVAILABILITY.LOCAL,
        },
      ],
      updatedAt: NOW - HOUR,
    },
  ],
};

function runActionsAnswer(repository: string, actions: readonly RunActionPut[]) {
  const others = (acmeSandboxSetup.runActions ?? []).filter(
    (each) => each.repository.toLowerCase() !== repository.toLowerCase(),
  );

  const keepable = new Set(
    (acmeSandboxSetup.runActions ?? [])
      .filter((each) => each.repository.toLowerCase() === repository.toLowerCase())
      .flatMap((each) => each.actions.map((action) => action.id)),
  );

  const named = actions.map(({ id, label, command, availableIn }) => ({
    id: id !== undefined && keepable.delete(id) ? id : crypto.randomUUID(),
    label,
    command,
    ...(availableIn === undefined ? undefined : { availableIn }),
  }));

  const lists =
    named.length === 0 ? others : [...others, { repository, actions: named, updatedAt: NOW }];

  acmeSandboxSetup = {
    ...acmeSandboxSetup,
    runActions: lists.sort((one, other) =>
      one.repository.toLowerCase().localeCompare(other.repository.toLowerCase()),
    ),
  };

  return acmeSandboxSetup;
}

function sandboxSetupAnswer(repository: string | undefined, script: string) {
  const removes = script.trim() === "";

  if (repository === undefined) {
    acmeSandboxSetup = {
      ...acmeSandboxSetup,
      install: removes ? null : { ...acmeSandboxSetup.install, script, updatedAt: NOW },
    };

    return acmeSandboxSetup;
  }

  const named = (each: { readonly repository: string }) =>
    each.repository.toLowerCase() === repository.toLowerCase();

  const others = acmeSandboxSetup.setups.filter((each) => !named(each));
  const lastRun = acmeSandboxSetup.setups.find(named)?.lastRun;

  const saved = {
    repository,
    script,
    updatedAt: NOW,
    ...(lastRun === undefined ? undefined : { lastRun }),
  };

  const scripts = removes ? others : [...others, saved];
  acmeSandboxSetup = {
    ...acmeSandboxSetup,
    setups: scripts.sort((one, other) =>
      one.repository.toLowerCase().localeCompare(other.repository.toLowerCase()),
    ),
  };

  return acmeSandboxSetup;
}

type StagedAnswer<Kind extends PortActKind> = (
  payload: PortActPayload<Kind>,
) => PortActResult<Kind>;

type StagedAnswers = { readonly [Kind in PortActKind]?: StagedAnswer<Kind> };

const ANSWERS: StagedAnswers = {
  [ACT_KIND.HOSTS_ALLOWED_APPS]: () => ({
    machines: [
      {
        deviceId: FIXTURE_HOST.MAC,
        name: "studio-mini",
        apps: STAGED_ALLOWED_APPS.map((app) => app.bundleId),
        looks: STAGED_ALLOWED_APPS.map((app) => ({ app: app.bundleId, name: app.name })),
      },
    ],
  }),
  [ACT_KIND.COMPUTER_USE_STATUS]: () => ({
    permissions: { screenRecording: true, accessibility: false, fullDiskAccess: false },
  }),
  [ACT_KIND.CLAUDE_LOGIN_START]: () => ({
    authorizeUrl: "https://claude.com/cai/oauth/authorize?state=fixture",
    challengeToken: "fixture-claude-challenge",
  }),
  [ACT_KIND.HOSTS_PAIRING_READ]: () => ({
    name: "fra-02",
    platform: DEVICE_PLATFORM.LINUX,
    arch: DEVICE_ARCH.X64,
    ip: "203.0.113.24",
    expiresAt: NOW + 15 * MINUTE,
  }),
  [ACT_KIND.SLACK_CONFIG_TOKEN_READ]: () => ({ saved: true }),
  [ACT_KIND.SLACK_MEMBER_TOKEN_READ]: () => ({ connected: true, throughAgents: true as const }),
  [ACT_KIND.SLACK_MEMBER_TOKEN_CONNECT]: () => undefined,
  [ACT_KIND.SLACK_MEMBER_TOKEN_DISCONNECT]: () => ({ connected: false }),
  [ACT_KIND.SENT_LIST]: () => ({ messages: STAGED_SENT }),
  [ACT_KIND.SLACK_MANAGER_APP_LIST]: () => ({
    managers: stagedSlackManagers,
    channelNames: ["general", "releases", "review-manager"],
  }),
  [ACT_KIND.SLACK_MANAGER_APP_RENAME]: ({ agentId, handle }) => {
    stagedSlackManagers = stagedSlackManagers.map((manager) =>
      manager.agentId === agentId ? { ...manager, handle } : manager,
    );

    return { handle };
  },
  [ACT_KIND.SLACK_MANAGER_APP_INSTALL_URL]: () => ({
    url: null,
    failure: SLACK_MANAGER_APP_FAILURE.TOKEN_REFUSED,
  }),
  [ACT_KIND.WORKSPACE_ENVIRONMENT_PUT]: ({ name, value }) =>
    variablesAnswer([
      ...acmeVariables.filter((variable) => variable.name !== name),
      writtenVariable(name, value, undefined),
    ]),
  [ACT_KIND.WORKSPACE_ENVIRONMENT_SAVE]: ({ variables, secret }) => {
    const written = variables.map(({ name, value }) => writtenVariable(name, value, secret));
    const names = new Set(variables.map((variable) => variable.name));

    return variablesAnswer([
      ...acmeVariables.filter((variable) => !names.has(variable.name)),
      ...written,
    ]);
  },
  [ACT_KIND.WORKSPACE_ENVIRONMENT_DELETE]: ({ name }) =>
    variablesAnswer(acmeVariables.filter((variable) => variable.name !== name)),
  [ACT_KIND.WORKSPACE_MACHINES_READ]: ({ userId }) => ({
    machines: STAGED_WORKSPACE_MACHINES.filter(
      (machine) => userId === undefined || machine.userId === userId,
    ),
  }),
  [ACT_KIND.WORKSPACE_SANDBOX_SETUP_READ]: () => acmeSandboxSetup,
  [ACT_KIND.WORKSPACE_BILLING_STATUS]: () => STAGED_BILLING_STATUS,
  [ACT_KIND.WORKSPACE_BILLING_MEMBERS]: () => ({
    live: true,
    members: [
      { userId: FIXTURE_PERSON.CHARLES.userId, amountMicroUsd: 6_100_000 },
      { userId: FIXTURE_PERSON.DEAN.userId, amountMicroUsd: 4_250_000 },
      { userId: null, amountMicroUsd: 250_000 },
    ],
  }),
  [ACT_KIND.WORKSPACE_BILLING_DAILY]: ({ month = "2026-10" }) => stagedBillingDaily(month),
  [ACT_KIND.WORKSPACE_BILLING_BREAKDOWN]: ({ month = "2026-10" }) => ({
    month,
    repositories: [
      {
        repository: "ReviewStage/vespin",
        amountMicroUsd: 6_850_000,
        sessions: 41,
        billedMinutes: 1_212,
      },
      {
        repository: "ReviewStage/web",
        amountMicroUsd: 3_300_000,
        sessions: 23,
        billedMinutes: 604,
      },
      {
        repository: "ReviewStage/api",
        amountMicroUsd: 2_000_000,
        sessions: 12,
        billedMinutes: 361,
      },
      { repository: null, amountMicroUsd: 250_000, sessions: 1, billedMinutes: 48 },
    ],
    agents: [
      stagedAgent(
        0,
        "Fix the relay's reconnect backoff",
        "ReviewStage/vespin",
        FIXTURE_PERSON.CHARLES,
        2_400_000,
      ),
      stagedAgent(1, "Usage alerts", "ReviewStage/vespin", FIXTURE_PERSON.DEAN, 1_900_000),
      stagedAgent(
        2,
        "Move checkout to the new pricing table",
        "ReviewStage/web",
        FIXTURE_PERSON.CHARLES,
        1_550_000,
      ),
      stagedAgent(3, "Flaky export test", "ReviewStage/api", FIXTURE_PERSON.CHARLES, 1_200_000),
      stagedAgent(
        4,
        "Dark mode for the dashboard",
        "ReviewStage/web",
        FIXTURE_PERSON.DEAN,
        980_000,
      ),
    ],
  }),
  [ACT_KIND.WORKSPACE_BILLING_TOKENS]: (asked) =>
    stagedTokensAnswer(stagedRange(asked), asked.userId, asked.provider),
  [ACT_KIND.WORKSPACE_BILLING_ACTIVITY]: (asked) =>
    stagedActivityAnswer(stagedRange(asked), asked.userId),
  [ACT_KIND.AUTOMATIONS_RUNS_DAILY]: (asked) => stagedAutomationRunsDaily(asked),
  [ACT_KIND.WORKSPACE_SLACK_BOT_INSTALL]: () => undefined,
  [ACT_KIND.WORKSPACE_SLACK_CHANNELS_READ]: () => acmeSlackChannels,
  [ACT_KIND.WORKSPACE_SANDBOX_SIZE_READ]: () => acmeSandboxSize,
  [ACT_KIND.WORKSPACE_SANDBOX_SIZE_PUT]: ({ vcpus }) => {
    acmeSandboxSize = { ...acmeSandboxSize, vcpus };

    return acmeSandboxSize;
  },
  [ACT_KIND.WORKSPACE_INSTALL_SCRIPT_PUT]: ({ script }) => sandboxSetupAnswer(undefined, script),
  [ACT_KIND.WORKSPACE_REPOSITORY_SETUP_PUT]: ({ repository, script }) =>
    sandboxSetupAnswer(repository, script),
  [ACT_KIND.WORKSPACE_RUN_ACTIONS_PUT]: ({ repository, actions }) =>
    runActionsAnswer(repository, actions),
  [ACT_KIND.INSTALLED_SKILLS_READ]: ({ skillId: id }) =>
    skillContent(id) ?? { failure: INSTALLED_SKILL_CALL_FAILURE.NOT_FOUND },
  [ACT_KIND.INSTALLED_SKILLS_DRAFT]: ({ text, skill }) => skillDraft(text, skill),
  [ACT_KIND.INSTALLED_SKILLS_PREVIEW]: (from) =>
    "repository" in from ? repositorySkills(from.repository) : skillPreview(from.text),
  [ACT_KIND.INSTALLED_SKILLS_INSTALL]: (request) =>
    "repository" in request ? linkSkills(request) : installSkills(request.skills, request.scope),
  [ACT_KIND.INSTALLED_SKILLS_REMOVE]: ({ skillId: id }) => {
    holdSkills(heldSkills().filter((skill) => skill.id !== id));

    return { id };
  },
  [ACT_KIND.INSTALLED_SKILLS_CREATE]: ({ form, scope }) =>
    writtenSkill(skillId(9), form.name, form.description, scope),
  [ACT_KIND.INSTALLED_SKILLS_UPDATE]: ({ skillId: id, form }) =>
    writtenSkill(id, form.name, form.description, undefined),
  [ACT_KIND.CLI_INSTALL]: () => ({
    outcome: CLI_INSTALL_OUTCOME.INSTALLED,
    version: "0.1.0",
    onPath: true,
  }),
  [ACT_KIND.ADMIN_READ]: fixtureAdminRead,
};

export function settingsLaunchLink(profile: string): SettingsLink | undefined {
  return SETTINGS_LINKS.get(profile);
}

const STAGED_MCP_CLIENTS: AppMcpClients = {
  [ACCOUNT_ID]: {
    rows: {
      serverUrl: "https://app.example.com/api/mcp",
      clients: [
        {
          clientId: "https://claude.example/.well-known/oauth-client-metadata.json",
          name: "Claude Code",
          redirectUris: ["http://localhost:51703/callback"],
          allowedAt: NOW - 2 * DAY,
          lastRefreshedAt: NOW - 3 * HOUR,
        },
        {
          clientId: "dcr-7f3a9c2e",
          name: "ChatGPT",
          redirectUris: ["https://chatgpt.example/connector/oauth/callback"],
          allowedAt: NOW - 9 * DAY,
          lastRefreshedAt: null,
        },
        {
          clientId: FIRST_PARTY_OAUTH_CLIENT_ID.CLI,
          name: `${PRODUCT_NAME} CLI`,
          redirectUris: ["http://127.0.0.1/callback"],
          allowedAt: NOW - 4 * DAY,
          lastRefreshedAt: NOW - 20 * MINUTE,
        },
      ],
    },
  },
};

const STAGED_KEY_ROWS: AppProviderKeyList = {
  keys: [],
  workspaceKeys: [
    {
      provider: MODEL_PROVIDER.ANTHROPIC,
      hint: "…5c1e",
      addedAt: NOW - 6 * DAY,
      status: PROVIDER_KEY_STATUS.VERIFIED,
      statusAt: NOW - HOUR,
      id: "workspace-key-claude",
      position: 0,
    },
  ],
  subscriptions: [
    {
      provider: MODEL_PROVIDER.ANTHROPIC,
      kind: PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN,
      hint: "…41d0",
      addedAt: NOW - 21 * DAY,
      status: PROVIDER_KEY_STATUS.VERIFIED,
      statusAt: NOW - HOUR,
      forAgents: true,
      id: "subscription-claude",
      position: 0,
      stopAtPercent: 80,
      usageWindows: [
        { usedPercent: 38, windowMins: 5 * 60, resetsAt: NOW + 2 * HOUR + 14 * MINUTE },
        { usedPercent: 61, windowMins: 7 * 24 * 60, resetsAt: NOW + 3 * DAY + 5 * HOUR },
      ],
      usageHeardAt: NOW - 4 * MINUTE,
    },
    {
      provider: MODEL_PROVIDER.ANTHROPIC,
      kind: PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN,
      hint: "…8a52",
      label: "Team",
      addedAt: NOW - 9 * DAY,
      status: PROVIDER_KEY_STATUS.VERIFIED,
      statusAt: NOW - HOUR,
      forAgents: true,
      id: "subscription-claude-team",
      position: 1,
      stopAtPercent: 80,
      usageWindows: [
        { usedPercent: 86, windowMins: 5 * 60, resetsAt: NOW + 1 * HOUR + 20 * MINUTE },
        { usedPercent: 52, windowMins: 7 * 24 * 60, resetsAt: NOW + 4 * DAY + 2 * HOUR },
      ],
      usageHeardAt: NOW - 4 * MINUTE,
    },
    {
      provider: MODEL_PROVIDER.OPENAI,
      kind: PROVIDER_KEY_KIND.CHATGPT_OAUTH,
      hint: "…9b3e",
      addedAt: NOW - 45 * DAY,
      status: PROVIDER_KEY_STATUS.INVALID,
      statusAt: NOW - 3 * DAY,
      forAgents: true,
      id: "subscription-chatgpt",
      position: 0,
      email: "dev@example.com",
    },
  ],
};

let stagedKeys: AppProviderKeys | undefined;

function keysStaged(): AppProviderKeys {
  if (stagedKeys !== undefined) return stagedKeys;
  const shift = Date.now() - NOW;

  const rows: AppProviderKeyList = {
    ...STAGED_KEY_ROWS,
    subscriptions: (STAGED_KEY_ROWS.subscriptions ?? []).map((plan) => ({
      ...plan,
      ...(plan.usageHeardAt === undefined
        ? undefined
        : { usageHeardAt: plan.usageHeardAt + shift }),
      ...(plan.usageWindows === undefined
        ? undefined
        : {
            usageWindows: plan.usageWindows.map((window) => ({
              ...window,
              ...(window.resetsAt === undefined
                ? undefined
                : { resetsAt: window.resetsAt + shift }),
            })),
          }),
    })),
  };

  stagedKeys = {
    [ACCOUNT_ID]: Object.fromEntries(
      Object.values(WORKSPACE).map((workspaceId) => [workspaceId, { rows }]),
    ),
  };

  return stagedKeys;
}

const STAGED_MODELS: AppModels = {
  [ACCOUNT_ID]: Object.fromEntries(
    Object.values(WORKSPACE).map((workspaceId) => [workspaceId, { rows: { models: MODELS } }]),
  ),
};

const STAGED_PREFERENCE_ROWS = {
  rows: {
    agent: { model: "anthropic/claude-opus-5.5", effort: "high" },
    chaptersModel: CHAPTERS_MODEL.SONNET,
    sounds: { list: [], choices: { finish: undefined, ask: undefined } },
  },
} as const;

const STAGED_PREFERENCES: AppAccountPreferences = {
  [ACCOUNT_ID]: Object.fromEntries(
    Object.values(WORKSPACE).map((workspaceId) => [workspaceId, STAGED_PREFERENCE_ROWS]),
  ),
};

const STAGED_REPOSITORIES: AppRepositoryLists = Object.fromEntries(
  [WORKSPACE.PERSONAL, WORKSPACE.STAGE, EVERY_WORKSPACE].map((workspace) => [
    workspace,
    {
      rows: {
        installed: true,
        repositories: workspace === WORKSPACE.STAGE ? ACME_REPOSITORIES : [],
        unchecked: workspace === WORKSPACE.STAGE ? ACME_UNCHECKED : [],
        installationUrl: "https://github.com/apps/vespin-agent/installations/new",
      },
    },
  ]),
);

const STAGED_HOSTS: AppHosts = {
  [ACCOUNT_ID]: {
    rows: {
      hosts: [
        { id: FIXTURE_HOST.ONLINE, name: "fra-01" },
        { id: FIXTURE_HOST.MAC, name: "studio-mini", platform: DEVICE_PLATFORM.DARWIN },
        { id: FIXTURE_HOST.SETUP_FAILED, name: "hel-01" },
        { id: FIXTURE_HOST.OLD, name: "sgp-01" },
        { id: FIXTURE_HOST.UPDATE_WAITING, name: "ams-01", update: HOST_UPDATE.WAITING },
        { id: FIXTURE_HOST.UPDATING, name: "ord-01", update: HOST_UPDATE.UPDATING },
        { id: FIXTURE_HOST.UPDATE_FAILED, name: "nrt-01", update: HOST_UPDATE.FAILED },
        { id: FIXTURE_HOST.OFFLINE, name: "sfo-02" },
      ],
      installScriptUrl: STAGED_INSTALL_SCRIPT,
    },
  },
};

const STAGED_ALLOWED_APPS = [
  { bundleId: "com.apple.Notes", name: "Notes" },
  { bundleId: "com.apple.calculator", name: "Calculator" },
  { bundleId: "com.apple.reminders", name: "Reminders" },
  { bundleId: "com.apple.iCal", name: "Calendar" },
  { bundleId: "com.apple.Preview", name: "Preview" },
  { bundleId: "com.apple.iphonesimulator", name: "Simulator" },
  { bundleId: "com.apple.dt.Xcode", name: "Xcode" },
  { bundleId: "com.apple.Safari", name: "Safari" },
  { bundleId: "com.apple.iWork.Keynote", name: "Keynote" },
] as const;

const DESKTOP_CAPABILITIES = [
  HOST_CAPABILITY.MACHINE_COMMANDS,
  HOST_CAPABILITY.MICROPHONE,
  HOST_CAPABILITY.DESKTOP_APP,
];

const STAGED_LAPTOP = "7d3c2a10-0000-4000-8000-0000000000a1";

const STAGED_MACHINES: AppMachines = {
  [ACCOUNT_ID]: {
    rows: [
      {
        id: FIXTURE_HOST.MAC,
        name: "studio-mini",
        platform: DEVICE_PLATFORM.DARWIN,
        host: true,
        listening: true,
        isDefault: true,
        settings: {
          commandMode: MACHINE_COMMAND_MODE.ASK,
          computerUse: true,
          alwaysAllowedApps: STAGED_ALLOWED_APPS.map((app) => app.bundleId),
        },
      },
      {
        id: STAGED_LAPTOP,
        name: "MacBook Air",
        platform: DEVICE_PLATFORM.DARWIN,
        host: false,
        listening: false,
        isDefault: false,
        settings: {
          commandMode: MACHINE_COMMAND_MODE.NEVER,
          computerUse: false,
          alwaysAllowedApps: [],
        },
      },
    ],
  },
};

const TEAMMATE_MAC = "7d3c2a10-0000-4000-8000-0000000000b1";

const STAGED_WORKSPACE_MACHINES: readonly WorkspaceMachine[] = [
  {
    id: FIXTURE_HOST.ONLINE,
    name: "fra-01",
    platform: DEVICE_PLATFORM.LINUX,
    userId: ACCOUNT_ID,
    online: true,
  },
  {
    id: STAGED_LAPTOP,
    name: "MacBook Air",
    platform: DEVICE_PLATFORM.DARWIN,
    userId: ACCOUNT_ID,
    online: false,
  },
  {
    id: TEAMMATE_MAC,
    name: "MacBook Pro",
    platform: DEVICE_PLATFORM.DARWIN,
    userId: FIXTURE_PERSON.CHARLES.userId,
    online: true,
  },
  {
    id: FIXTURE_HOST.MAC,
    name: "studio-mini",
    platform: DEVICE_PLATFORM.DARWIN,
    userId: ACCOUNT_ID,
    online: true,
  },
];

const UNLISTED_AGENT = "7f1c5d9e-4a6b-4b8d-0e2f-5a7c9b1d3e4f";

const stagedCommands: readonly AllowedCommand[] = [
  {
    id: "8a2d6e0f-5b7c-4c9e-8f3a-6b8d0c2e4f5a",
    prefix: ["gh", "pr", "view"],
    agentId: UNLISTED_AGENT,
    addedAt: NOW - 21 * DAY,
  },
  {
    id: "9b3e7f1a-6c8d-4dae-9a4b-7c9e1d3f5a6b",
    prefix: ["cargo", "check"],
    agentId: MEMORY_AGENT.CLAUDE,
    addedAt: NOW - 9 * DAY,
  },
  {
    id: "ac4f8a2b-7d9e-4ebf-8b5c-8daf2e4a6b7c",
    prefix: ["git", "status"],
    agentId: null,
    addedAt: NOW - 3 * DAY,
  },
  {
    id: "bd5a9b3c-8eaf-4fc0-9c6d-9eb03f5b7c8d",
    prefix: ["pnpm", "typecheck"],
    agentId: MEMORY_AGENT.CLAUDE,
    addedAt: NOW - 2 * HOUR,
  },
];

function heldCommands(commands: readonly AllowedCommand[]): AppAllowedCommands {
  return { [ACCOUNT_ID]: { rows: { commands } } };
}

const stagedAllowedCommands = heldCommands(stagedCommands);

const STAGED_GITHUB_TOKEN: AppGitHubTokens = {
  [ACCOUNT_ID]: {
    rows: {
      token: {
        login: LIVED_IN_PEOPLE.DEAN.githubLogin,
        hint: "…7f2c",
        status: GITHUB_TOKEN_STATUS.VERIFIED,
        statusAt: NOW - 2 * DAY,
        addedAt: NOW - 30 * DAY,
        expiresAt: NOW + 60 * DAY,
      },
    },
  },
};

const STAGED_TOKEN_REPOSITORIES: AppTokenRepositories = {
  [WORKSPACE.STAGE]: {
    rows: [
      {
        fullName: "charleslpan/stage-scripts",
        addedBy: LIVED_IN_PEOPLE.CHARLES.name,
        addedAt: NOW - 6 * DAY,
        removable: true,
      },
    ],
  },
  [WORKSPACE.PERSONAL]: { rows: [] },
};

let stagedMemories: AppMemories | undefined;

function memoriesStaged(): AppMemories {
  if (stagedMemories !== undefined) return stagedMemories;
  const shift = Date.now() - NOW;

  const rows = MEMORIES.map((each) => ({
    ...each,
    createdAt: each.createdAt + shift,
    updatedAt: each.updatedAt + shift,
    lastRecalledAt: each.lastRecalledAt === null ? null : each.lastRecalledAt + shift,
  }));

  stagedMemories = { [WORKSPACE.STAGE]: { [WORKSPACE_OWN_MEMORIES]: { rows } } };

  return stagedMemories;
}

const STAGED_WORKSPACE_INTEGRATIONS: AppWorkspaceIntegrations = {
  [WORKSPACE.STAGE]: {
    rows: {
      linear: {
        configured: true,
        organizations: [{ organizationId: "linear-stage", name: "Stage" }],
      },
      sentry: {
        configured: true,
        installations: [{ installationId: "sentry-stage", account: "reviewstage" }],
      },
      slack: {
        configured: acmeSlackBot.configured,
        ...(acmeSlackBot.team === undefined ? undefined : { team: acmeSlackBot.team }),
      },
      discordConnected: true,
    },
  },
  [WORKSPACE.PERSONAL]: {
    rows: {
      linear: { configured: true, organizations: [] },
      sentry: { configured: true, installations: [] },
      slack: {
        configured: true,
        team: { id: "T0DEAN", name: "Dean Stratakos" },
      },
    },
  },
};

let stagedBeats: AppDevicePresences | undefined;

function beatsStaged(): AppDevicePresences {
  if (stagedBeats !== undefined) return stagedBeats;
  const at = Date.now();
  stagedBeats = {
    [ACCOUNT_ID]: {
      rows: { beats: BEATING_HOSTS.map((deviceId) => ({ deviceId, beatAt: at })), askedAt: at },
    },
  };

  return stagedBeats;
}

const STAGED_INTEGRATIONS_READ = {
  rows: {
    integrations: integrationStatuses(),
    accounts: INTEGRATION_ACCOUNTS,
    addable: [INTEGRATION_PROVIDER.NOTION, INTEGRATION_PROVIDER.SLACK],
  },
};

const STAGED_INTEGRATIONS: AppIntegrations = Object.fromEntries(
  Object.values(WORKSPACE).map((workspaceId) => [workspaceId, STAGED_INTEGRATIONS_READ]),
);

export function settingsAppState(profile: string, state: AppStateSnapshot): AppStateSnapshot {
  const held = {
    ...state,
    [LIVE_READ.WORKSPACE_MEMBERS]: HELD_MEMBERS,
    ...(profile === RUN_PROFILE.INBOX ? { [LIVE_READ.PROVIDER_KEYS]: keysStaged() } : undefined),
  };

  if (ACCOUNT_PROFILES.has(profile)) return { ...held, account: ACCOUNT };

  if (!SIGNED_IN_PROFILES.has(profile)) return held;

  return {
    ...held,
    ...(profile === RUN_PROFILE.SETTINGS_THIS_MAC ? thisMacStaged(held) : undefined),
    account: ACCOUNT,
    access: ADMIN_ACCESS,
    [LIVE_READ.ACCOUNT_PREFERENCES]: STAGED_PREFERENCES,
    [LIVE_READ.DEVICE_PRESENCE]: beatsStaged(),
    [LIVE_READ.HOSTS]: STAGED_HOSTS,
    [LIVE_READ.MACHINES]: STAGED_MACHINES,
    [LIVE_READ.INSTALLED_SKILLS]: acmeSkills,
    [LIVE_READ.INTEGRATIONS]: STAGED_INTEGRATIONS,
    [LIVE_READ.WORKSPACE_INVITATIONS]: HELD_INVITATIONS,
    [LIVE_READ.INTEGRATION_TOOLS]: STAGED_TOOLS,
    [LIVE_READ.MEMORIES]: memoriesStaged(),
    [LIVE_READ.MODELS]: STAGED_MODELS,
    [LIVE_READ.WORKSPACE_INTEGRATIONS]: STAGED_WORKSPACE_INTEGRATIONS,
    [LIVE_READ.PROVIDER_KEYS]: keysStaged(),
    [LIVE_READ.GITHUB_TOKEN]: STAGED_GITHUB_TOKEN,
    [LIVE_READ.ALLOWED_COMMANDS]: stagedAllowedCommands,
    [LIVE_READ.TOKEN_REPOSITORIES]: STAGED_TOKEN_REPOSITORIES,
    [LIVE_READ.MCP_CLIENTS]: STAGED_MCP_CLIENTS,
    [LIVE_READ.REPOSITORY_LISTS]: STAGED_REPOSITORIES,
    [LIVE_READ.WORKSPACE_BILLING]: { [WORKSPACE.STAGE]: { rows: STAGED_BILLING_STATUS } },
    [LIVE_READ.WORKSPACE_SANDBOX_SIZE]: { [WORKSPACE.STAGE]: { rows: acmeSandboxSize } },
    [LIVE_READ.WORKSPACE_SANDBOX_SETUP]: { [WORKSPACE.STAGE]: { rows: acmeSandboxSetup } },
    [LIVE_READ.WORKSPACE_ENVIRONMENT]: { [WORKSPACE.STAGE]: { rows: acmeVariables } },
    [LIVE_READ.WORKSPACE_BILLING_USAGE]: {
      [WORKSPACE.STAGE]: { rows: stagedBillingDaily("2026-10") },
    },
  };
}

function thisMacStaged(state: AppStateSnapshot): Partial<AppStateSnapshot> {
  const settings = state.settings;

  return {
    run: {
      ...state.run,
      capabilities: [...new Set([...state.run.capabilities, ...DESKTOP_CAPABILITIES])],
    },
    audio: { ...state.audio, microphoneStatus: MICROPHONE_STATUS.GRANTED },
    notifications: { ...state.notifications, status: NOTIFICATIONS_STATUS.ON },
    [LIVE_READ.COMPUTER_USE_STATUS]: {
      [ACCOUNT_ID]: {
        rows: {
          permissions: { screenRecording: true, accessibility: false, fullDiskAccess: false },
        },
      },
    },
    ...(settings === undefined
      ? undefined
      : {
          settings: {
            ...settings,
            stored: {
              ...settings.stored,
              computerUse: true,
              computerUseApps: computerUseAppsStored(
                STAGED_ALLOWED_APPS.map((app) => app.bundleId),
              ),
            },
          },
        }),
  };
}

export function settingsActAnswer(
  profile: string,
  kind: PortActKind,
  payload: PortActPayload<PortActKind>,
): { readonly answer: PortActResult<PortActKind> } | undefined {
  if (!answersAct(profile, kind)) return undefined;
  // SAFETY: the table is keyed by kind, each answer taking that kind's payload and answering its result.
  const answer = ANSWERS[kind] as StagedAnswer<PortActKind> | undefined;

  return answer === undefined ? undefined : { answer: answer(payload) };
}
