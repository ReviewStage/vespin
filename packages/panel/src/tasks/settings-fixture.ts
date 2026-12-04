/**
 * settings-fixture.ts -- the synthetic account a fixture run's Settings, Admin, and Automations profiles sign in as, and the answers its pages read in place of the service's.
 *
 * A fixture run signs in to nothing, so Settings draws its signed-out line on
 * every page that reads the account, and Admin and Automations stand nowhere.
 * Under one of these profiles the window's document holds a synthetic
 * account instead, the owner of the fixture's first workspace and an admin of
 * Acme, signed in and an admin of the service, with the experiments its pages stand
 * behind turned on; the window opens on the page the profile names; and each
 * read those pages ask is answered here, through the act door (`act.ts`), as
 * main would answer it with the service behind it. The workspaces' members
 * are held under every profile, laid on the document as the host lays them,
 * since the window reads them wherever it stands, and a task names its
 * creator from the same people. Every person, address,
 * and repository here is invented, and no credential, token, or key is: a
 * stored key is drawn by its hint alone, as the service only ever answers it,
 * and an expired sign-in by its status, which carries nothing secret.
 */

import { ACCOUNT_PROVIDER, ACCOUNT_STATUS, type AccountSnapshot } from "@repo/credentials/snapshot";
import type {
  AllowedCommandsWriteAnswerView,
  AllowedCommandWriteParams,
} from "@repo/features/agent-view";
import { AGENT_STATUS, type ListedAgent } from "@repo/features/agent-wire";
import { samePrefix } from "@repo/features/allowed-command-model";
import type { AllowedCommand } from "@repo/features/allowed-command-wire";
import { CHAPTERS_MODEL } from "@repo/features/chapters-model-choice";
import { DEVICE_ARCH, DEVICE_PLATFORM, HOST_UPDATE } from "@repo/features/device-agent-wire";
import { GITHUB_TOKEN_STATUS } from "@repo/features/github-token-wire";
import {
  type InstalledSkillDraft,
  type InstalledSkillSummary,
  SKILL_DRAFT_KIND,
} from "@repo/features/installed-skill-route-wire";
import { INSTALLED_SKILL_CALL_FAILURE } from "@repo/features/installed-skill-view";
import { INSTALLED_SKILL_SCOPE, INSTALLED_SKILL_SOURCE } from "@repo/features/installed-skill-wire";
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
import type { MemorySummary } from "@repo/features/memory-wire";
import { type CatalogModel, MODEL_PROVIDER } from "@repo/features/models-wire";
import { FIRST_PARTY_OAUTH_CLIENT_ID } from "@repo/features/oauth-client-ids";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { PROVIDER_KEY_KIND, PROVIDER_KEY_STATUS } from "@repo/features/provider-key-wire";
import type { WorkspaceSlackBot } from "@repo/features/slack-bot-wire";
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
  type AppProviderKeys,
  type AppRepositoryLists,
  type AppSlackChannels,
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
import { computerUseAppsStored, EXPERIMENT, HOST_CAPABILITY } from "@repo/settings";
import { MICROPHONE_STATUS } from "@repo/settings/microphone";
import { SETTINGS_VIEW, type SettingsLink } from "@repo/settings/settings-views";
import { fixtureAdminRead } from "../admin/admin-fixture.js";
import { appStateQuery } from "../use-app-state.js";
import { fixtureClient } from "./tasks-fixture-loader.js";

/** When the fixture stands, from which every instant here is counted: a fixed one, never the clock. */
const NOW = Date.parse("2026-10-24T09:00:00Z");
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** The fixture's workspaces, by the ids `tasks-fixture.ts` gives them. */
const WORKSPACE = { PERSONAL: "workspace-personal", ACME: "workspace-acme" } as const;

/** The account signed in: the owner of the fixture's first workspace, which is named for it. */
const ACCOUNT_ID = "user-ada";

const ACCOUNT: AccountSnapshot = {
  status: ACCOUNT_STATUS.SIGNED_IN,
  id: ACCOUNT_ID,
  email: "dean@example.com",
  name: "Dean Stratakos",
  provider: ACCOUNT_PROVIDER.GITHUB,
};

/** An admin of the service, read, so Admin stands rather than waiting on the read. */
const ADMIN_ACCESS = { admin: true } as const;

/** The account's own experiments the staged pages stand behind: Rewind restores files', Turn changes', and Computer use's. Memory's is its workspaces' (`tasks-fixture.ts`). */
const STAGED_EXPERIMENTS = {
  [EXPERIMENT.REWIND_FILES]: true,
  [EXPERIMENT.TURN_CHANGES]: true,
  [EXPERIMENT.COMPUTER_USE]: true,
} as const;

/** The staged hosts, by id. */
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

/** The staged hosts that beat just now, so they read online: every one but the one staged offline. */
const BEATING_HOSTS = [
  FIXTURE_HOST.ONLINE,
  FIXTURE_HOST.OLD,
  FIXTURE_HOST.MAC,
  FIXTURE_HOST.SETUP_FAILED,
  FIXTURE_HOST.UPDATE_WAITING,
  FIXTURE_HOST.UPDATING,
  FIXTURE_HOST.UPDATE_FAILED,
] as const;

/** Where the staged install commands fetch their script. */
const STAGED_INSTALL_SCRIPT = "https://app.test/install.sh";

/** The page each Settings profile opens on, and the workspace it shows where that is not the sidebar's first. */
const SETTINGS_LINKS: ReadonlyMap<string, SettingsLink> = new Map<string, SettingsLink>([
  [RUN_PROFILE.SETTINGS_ACCOUNT, { page: SETTINGS_VIEW.ACCOUNT }],
  [RUN_PROFILE.SETTINGS_PREFERENCES, { page: SETTINGS_VIEW.PREFERENCES }],
  [RUN_PROFILE.SETTINGS_WORKSPACE, { page: SETTINGS_VIEW.WORKSPACE, workspaceId: WORKSPACE.ACME }],
  [RUN_PROFILE.SETTINGS_BILLING, { page: SETTINGS_VIEW.BILLING, workspaceId: WORKSPACE.ACME }],
  [RUN_PROFILE.SETTINGS_AGENTS, { page: SETTINGS_VIEW.AGENTS }],
  [RUN_PROFILE.SETTINGS_HOSTS, { page: SETTINGS_VIEW.HOSTS }],
  [RUN_PROFILE.SETTINGS_THIS_MAC, { page: SETTINGS_VIEW.THIS_MAC }],
  [RUN_PROFILE.SETTINGS_INTEGRATIONS, { page: SETTINGS_VIEW.INTEGRATIONS }],
  [RUN_PROFILE.SETTINGS_MCP, { page: SETTINGS_VIEW.MCP }],
  [RUN_PROFILE.SETTINGS_SKILLS, { page: SETTINGS_VIEW.SKILLS, workspaceId: WORKSPACE.ACME }],
  [RUN_PROFILE.SETTINGS_MEMORY, { page: SETTINGS_VIEW.MEMORY, workspaceId: WORKSPACE.ACME }],
]);

/** Every profile the account is signed in under: Settings', Admin's, and Automations'. */
const SIGNED_IN_PROFILES: ReadonlySet<string> = new Set<string>([
  ...SETTINGS_LINKS.keys(),
  RUN_PROFILE.ADMIN,
  RUN_PROFILE.AUTOMATIONS,
  RUN_PROFILE.AUTOMATIONS_EDITOR,
  RUN_PROFILE.AUTOMATIONS_RUNS,
]);

/** The profiles the account is signed in under and nothing more is staged for: the voice profiles', whose teammate's call is told from the reader's own by the account. */
const ACCOUNT_PROFILES: ReadonlySet<string> = new Set<string>([
  RUN_PROFILE.AGENT_VOICE,
  RUN_PROFILE.AGENT_VOICE_LIVE,
]);

/* ----- Settings › Workspace ----- */

/** Someone by id and name, as a task names its creator and a member is listed. */
type Person = Pick<WorkspaceMember, "userId" | "name">;

/**
 * The fixture's people, by id and the name their account holds, as a task
 * names who created it: the account, and the teammates its workspaces share.
 */
export const FIXTURE_PERSON = {
  ADA: { userId: ACCOUNT_ID, name: "Dean Stratakos" },
  MAYA: { userId: "user-maya", name: "Dana Moreno" },
  THEO: { userId: "user-theo", name: "Theo Walsh" },
  PRIYA: { userId: "user-priya", name: "Priya Raman" },
} as const satisfies Record<string, Person>;

/** A member of a fixture workspace, with no picture, as the service answers one who signed in without one. */
function member(person: Person, role: WorkspaceMember["role"]): WorkspaceMember {
  return { ...person, email: `${person.userId.replace("user-", "")}@example.com`, role };
}

/** The account's own workspace: the account, and two teammates it brought in. */
const PERSONAL_MEMBERS: readonly WorkspaceMember[] = [
  member(FIXTURE_PERSON.ADA, WORKSPACE_ROLE.OWNER),
  member(FIXTURE_PERSON.THEO, WORKSPACE_ROLE.MEMBER),
  member(FIXTURE_PERSON.PRIYA, WORKSPACE_ROLE.MEMBER),
];

/** Acme's team, whose owner is someone else and whose admin the account is. */
const ACME_MEMBERS: readonly WorkspaceMember[] = [
  member(FIXTURE_PERSON.MAYA, WORKSPACE_ROLE.OWNER),
  member(FIXTURE_PERSON.ADA, WORKSPACE_ROLE.ADMIN),
  member(FIXTURE_PERSON.THEO, WORKSPACE_ROLE.MEMBER),
  member(FIXTURE_PERSON.PRIYA, WORKSPACE_ROLE.MEMBER),
];

/** Each workspace's members: the account's own and Acme's team. */
const MEMBERS: ReadonlyMap<string, readonly WorkspaceMember[]> = new Map([
  [WORKSPACE.PERSONAL, PERSONAL_MEMBERS],
  [WORKSPACE.ACME, ACME_MEMBERS],
]);

/**
 * The workspaces as the Settings profiles list them, from the list the tasks
 * profiles draw: each counting its members.
 */
export function settingsTasksView(
  profile: string,
  list: ListedTasksView,
): ListedTasksView | undefined {
  if (!SETTINGS_LINKS.has(profile)) return undefined;

  return {
    ...list,
    // Note that Memory's page and Agents' Always allowed name the agents that kept their memories and commands, so the list carries them, as it carries every task's agents.
    ...(profile === RUN_PROFILE.SETTINGS_MEMORY || profile === RUN_PROFILE.SETTINGS_AGENTS
      ? { taskAgents: [...(list.taskAgents ?? []), ...MEMORY_AGENTS] }
      : undefined),
    workspaces: list.workspaces.map((workspace) => ({
      ...workspace,
      memberCount: MEMBERS.get(workspace.id)?.length ?? 1,
    })),
  };
}

/** Each workspace's members as the host holds them read (`LIVE_READ.WORKSPACE_MEMBERS`), one object for every delivery. */
const HELD_MEMBERS: AppWorkspaceMembers = Object.fromEntries(
  [...MEMBERS].map(([workspaceId, members]) => [workspaceId, { rows: { members } }]),
);

/** Each workspace's pending invitations as the host holds them read (`LIVE_READ.WORKSPACE_INVITATIONS`): one in Acme, none elsewhere, one object for every delivery. */
const HELD_INVITATIONS: AppWorkspaceInvitations = Object.fromEntries(
  [...MEMBERS.keys()].map((workspaceId) => [
    workspaceId,
    {
      rows:
        workspaceId === WORKSPACE.ACME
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

/* ----- Settings › Integrations ----- */

/** Where each account stands: GitHub, Notion's two, and Sentry connected; Linear's and Slack's sign-ins expired. */
const INTEGRATION_ACCOUNTS: readonly IntegrationAccount[] = [
  integrationAccount(INTEGRATION_PROVIDER.GITHUB, "github", INTEGRATION_STATUS.CONNECTED, "ada"),
  integrationAccount(INTEGRATION_PROVIDER.LINEAR, "linear", INTEGRATION_STATUS.CONNECTED, "Acme"),
  integrationAccount(INTEGRATION_PROVIDER.NOTION, "notion", INTEGRATION_STATUS.CONNECTED, "Work"),
  integrationAccount(
    INTEGRATION_PROVIDER.NOTION,
    "notion-2",
    INTEGRATION_STATUS.CONNECTED,
    "Personal",
  ),
  integrationAccount(INTEGRATION_PROVIDER.SENTRY, "sentry", INTEGRATION_STATUS.CONNECTED, "acme"),
  integrationAccount(INTEGRATION_PROVIDER.SLACK, "slack", INTEGRATION_STATUS.CONNECTED, "Acme"),
];

function integrationAccount(
  provider: IntegrationProvider,
  connection: string,
  status: IntegrationStatus,
  label: string,
): IntegrationAccount {
  return { provider, connection, status, label };
}

/** Each provider's first account's word, which a provider with none answers disconnected. */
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

/** The tools a connected server lists, a few of each, as its server describes them. */
const TOOLS = [
  { name: "search", description: "Find pages, issues, and messages by their words." },
  { name: "read", description: "Read one item whole, by its id or address." },
  { name: "create", description: "Create an item where the account may write." },
] as const;

/* ----- Settings › Agents ----- */

/** The models the service offers, Claude's and Codex's. */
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

/** Every connected staged server's tools, as the host holds them for the windows. */
const STAGED_TOOLS: AppIntegrationTools = Object.fromEntries(
  INTEGRATION_ACCOUNTS.flatMap((account) =>
    account.status === INTEGRATION_STATUS.CONNECTED
      ? [[account.connection, { rows: { tools: TOOLS } }] as const]
      : [],
  ),
);

/* ----- Settings › Skills ----- */

function skillId(n: number): string {
  return `5d2b7c1e-4a3f-4e8b-9c6d-${String(n).padStart(12, "0")}`;
}

/** A workspace's skills as its members see them: its own, then the account's. */
function skills(workspaceId: string): InstalledSkillSummary[] {
  return [
    {
      id: skillId(1),
      scope: INSTALLED_SKILL_SCOPE.WORKSPACE,
      name: "release-notes",
      description:
        "Write the release notes for a tag from the pull requests merged since the last.",
      userInvocable: true,
      source: {
        type: INSTALLED_SKILL_SOURCE.GITHUB,
        owner: "acme",
        repo: "agent-skills",
        path: "skills/release-notes",
        ref: "main",
        sha: "4f1c9e2a7b3d5f6081a2c3d4e5f6a7b8c9d0e1f2",
      },
      enabled: true,
      workspaceId,
      installedBy: "Dana Moreno",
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
      installedBy: "Theo Walsh",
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
      installedBy: "Dean Stratakos",
      manageable: true,
      createdAt: NOW - 40 * DAY,
      updatedAt: NOW - 40 * DAY,
    },
  ];
}

/** One staged skill read whole: its `SKILL.md`, its frontmatter naming it, and its one file; none for an id no staged skill has. */
function skillContent(id: string) {
  const skill = skills("").find((each) => each.id === id);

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

  // Note that a skill read from GitHub carries a script beside it, as one installed before skills kept their SKILL.md alone does.
  const script =
    skill.source.type === INSTALLED_SKILL_SOURCE.GITHUB
      ? [{ path: "scripts/merged.sh", bytes: 412 }]
      : [];

  return { id, skillFile, files: [{ path: "SKILL.md", bytes: skillFile.length }, ...script] };
}

/** The skills the fixture's pasted source holds, each with the words a draft of it fills in. */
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

/** What Create skill's Fill drafts of a source: the skill chosen, or the one its line names, filled in; else the source's skills to choose from. */
function skillDraft(text: string, chosen: string | undefined): InstalledSkillDraft {
  const named = chosen ?? /--skill\s+(\S+)/u.exec(text)?.[1];
  const found = SOURCE_SKILLS.find((each) => each.name === named);

  if (found === undefined) {
    return {
      kind: SKILL_DRAFT_KIND.CHOOSE,
      owner: "acme",
      repo: "agent-skills",
      skills: SOURCE_SKILLS.map(({ name, description, path }) => ({ name, description, path })),
    };
  }

  return {
    kind: SKILL_DRAFT_KIND.DRAFT,
    form: {
      name: found.name,
      description: found.description,
      modelInvocable: true,
      instructions: found.instructions,
    },
    leftOut: found.leftOut,
  };
}

/** A skill Create skill made in the scope asked, or Edit saved over its own, as the service answers it. */
function writtenSkill(
  id: string,
  name: string,
  description: string,
  scope: InstalledSkillSummary["scope"] | undefined,
) {
  const held = skills(WORKSPACE.ACME);
  const base = held.find((each) => each.id === id) ?? held.find((each) => each.scope === scope);

  if (base === undefined) return { failure: INSTALLED_SKILL_CALL_FAILURE.UNANSWERED };

  return {
    skill: { ...base, id, name, description, source: { type: INSTALLED_SKILL_SOURCE.TEXT } },
  };
}

/* ----- Settings › Memory ----- */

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

const { ADA, MAYA, THEO } = FIXTURE_PERSON;

/** The Acme task the agents that kept some of the memories work on (`tasks-fixture.ts`). */
const USAGE_ALERTS = { taskId: "2b8c4e6a-0d3f-4a51-9c79-3e4f5a6b7c82", taskName: "Usage alerts" };

/** The agents that kept some of the memories, by id. */
const MEMORY_AGENT = {
  CLAUDE: "5d9f3b7c-2e4a-4f6b-8c0d-3e5f7a9b1c2d",
  CODEX: "6e0b4c8d-3f5a-4a7c-9d1e-4f6b8a0c2d3e",
  /** A Manager, which works on no task, so the task list names it not and the service does. */
  MANAGER: "8a2c6e0f-5b7d-4c9e-8f3a-6b8d0f2a4c5e",
} as const;

/** An agent on the Usage alerts task, as the task list carries it, which names the memories it kept. */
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
    workspaceId: WORKSPACE.ACME,
    repository: "acme/relay",
    settledAt: NOW - agoDays * DAY + HOUR,
  };
}

/** The agents Memory's page names: one on Claude, one on Codex, so each wears its harness's mark. */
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

/**
 * The workspace's memories, the most recently kept first, as the service
 * lists them: some used by agents often, some kept in the last week, and
 * some no agent has been handed in thirty days, so each of the page's views
 * holds a few; and some run to several sentences, as agents' often do, so a
 * row cuts its words short.
 */
const MEMORIES: readonly MemorySummary[] = [
  memory(
    7,
    "Usage alerts fire once per threshold per billing period: the 80% alert sets `alerted_80_at` on the subscription row, and the job skips any row where it is already set, so a retried job never mails a customer twice. Reset both columns when the period rolls over.",
    THEO,
    0.5,
    {
      source: {
        ...USAGE_ALERTS,
        agentId: MEMORY_AGENT.CLAUDE,
        messageId: "7f1b5d9e-4a6c-4b8d-8e2f-5a7c9b1d3e4f",
      },
    },
  ),
  memory(1, "Migrations are generated with `pnpm db:generate`, never written by hand.", MAYA, 1, {
    source: {
      ...USAGE_ALERTS,
      agentId: MEMORY_AGENT.CLAUDE,
      messageId: "6e0a4c8d-3f5b-4a7c-9d1e-4f6a8b0c2d3e",
    },
    recalls30d: 31,
    lastRecalledAt: NOW - 2 * HOUR,
  }),
  memory(2, "Invite links expire after 7 days; an accepted one is never reused.", ADA, 2, {
    managerSource: {
      agentId: MEMORY_AGENT.MANAGER,
      messageId: "9b3d7f1a-6c8e-4d0f-9a4b-7c9e1a3b5d6f",
      name: "Release desk",
    },
  }),
  memory(
    3,
    "Pull requests are reviewed in the morning; one asked after noon waits a day.",
    ADA,
    4,
    {
      recalls30d: 6,
      lastRecalledAt: NOW - DAY,
    },
  ),
  memory(
    8,
    "Every request to the payments provider goes through `billing/client.ts`, which retries a 409 or a 5xx three times with jittered backoff and adds an idempotency key derived from the export row's id. Never call the provider's SDK directly from a job or a route.",
    MAYA,
    6,
    {
      source: { ...USAGE_ALERTS, agentId: MEMORY_AGENT.CODEX, messageId: null },
      recalls30d: 4,
      lastRecalledAt: NOW - 5 * HOUR,
    },
  ),
  memory(4, "The billing export runs nightly at 02:00 UTC and must finish by 04:00.", THEO, 9, {
    source: { ...USAGE_ALERTS, agentId: MEMORY_AGENT.CODEX, messageId: null },
    recalls30d: 12,
    lastRecalledAt: NOW - 3 * DAY,
  }),
  memory(
    9,
    "The web app's end-to-end suite runs against a seeded Postgres in Docker (`pnpm e2e:db`), never the shared staging database; a test that needs a customer makes one through the factories in `tests/support/` and deletes nothing it did not create.",
    MAYA,
    21,
    { recalls30d: 22, lastRecalledAt: NOW - 6 * HOUR },
  ),
  memory(5, "Staging deploys pause on Fridays after 3 PM Pacific.", ADA, 40, {
    lastRecalledAt: NOW - 36 * DAY,
  }),
  memory(6, "Feature flags live in `src/flags.ts`, one constant per flag.", null, 45),
  memory(
    10,
    'Release notes are written in the present tense from the customer\'s side ("Exports finish faster"), one line per change, grouped under New, Improved, and Fixed, and never name an internal ticket or a teammate.',
    ADA,
    62,
    { lastRecalledAt: NOW - 48 * DAY },
  ),
];

/* ----- Acme's Slack bot ----- */

/** The repositories Acme's GitHub reaches, which the Slack bot's pickers list. */
const ACME_REPOSITORIES = ["relay", "web", "api"].map((name, index) => ({
  owner: "acme",
  name,
  fullName: `acme/${name}`,
  defaultBranch: "main",
  private: true,
  updatedAt: Date.parse("2026-10-06T11:00:00Z") - index * 86_400_000,
}));

/** Acme's Slack bot as the staged page last changed it: connected, a default repository, and the team's channels. */
let acmeSlackBot: WorkspaceSlackBot = {
  configured: true,
  team: { id: "T0ACME", name: "Acme" },
  notifications: true,
  defaultRepository: "acme/relay",
  channels: [
    { id: "C0ENG", name: "eng", private: false, member: true, repository: "acme/ledger" },
    { id: "C0BUGS", name: "bugs", private: false, member: true },
    { id: "G0INCIDENTS", name: "incidents", private: true, member: true },
    { id: "C0DESIGN", name: "design", private: false, member: false },
    { id: "C0GENERAL", name: "general", private: false, member: false },
  ],
};

/* ----- Settings › Cloud environment's Variables ----- */

/** Acme's environment variables, secrets and configs, as an add, an edit, and a delete leave them. */
let acmeVariables: readonly WorkspaceVariable[] = [
  {
    name: "DATABASE_URL",
    secret: true,
    createdAt: NOW - 20 * DAY,
    updatedAt: NOW - 3 * DAY,
    createdBy: FIXTURE_PERSON.MAYA,
    updatedBy: FIXTURE_PERSON.ADA,
  },
  {
    name: "LOG_LEVEL",
    secret: false,
    value: "debug",
    createdAt: NOW - 12 * DAY,
    updatedAt: NOW - 5 * HOUR,
    createdBy: FIXTURE_PERSON.THEO,
    updatedBy: FIXTURE_PERSON.THEO,
  },
  {
    name: "NODE_ENV",
    secret: false,
    value: "production",
    createdAt: NOW - 30 * DAY,
    updatedAt: NOW - 30 * DAY,
    createdBy: FIXTURE_PERSON.ADA,
  },
  {
    name: "OPENAI_API_KEY",
    secret: true,
    createdAt: NOW - DAY,
    updatedAt: NOW - DAY,
    createdBy: FIXTURE_PERSON.PRIYA,
  },
  { name: "SENTRY_AUTH_TOKEN", secret: true, createdAt: NOW - 9 * DAY, updatedAt: NOW - 2 * HOUR },
];

/** Each Acme member's share of a staged month, in micro-dollars, and how it rises and falls over the days: Maya's busy weeks, Dean's steady use, Theo's few, and a drive's one fill. */
const STAGED_USAGE_SHARES = [
  {
    userId: FIXTURE_PERSON.MAYA.userId,
    amountMicroUsd: 6_100_000,
    weights: [3, 5, 8, 2, 0, 0, 6, 9, 7],
  },
  { userId: FIXTURE_PERSON.ADA.userId, amountMicroUsd: 4_250_000, weights: [4, 3, 4, 5, 1, 1, 4] },
  {
    userId: FIXTURE_PERSON.THEO.userId,
    amountMicroUsd: 1_800_000,
    weights: [0, 0, 6, 0, 0, 3, 0, 2],
  },
  { userId: null, amountMicroUsd: 250_000, weights: [0, 0, 0, 0, 1] },
] as const;

/**
 * A staged month of Acme's usage by day: each member's share of `scale` of
 * the month's $12.40 spread over the month's days up to `through`, the last
 * day taking what rounding leaves, so a member's days add up to their row
 * of the usage by member.
 */
function stagedDailyUsage(month: string, through: number, scale: number) {
  const first = Date.parse(`${month}-01T00:00:00Z`);
  const days = Math.floor((through - first) / DAY) + 1;

  return STAGED_USAGE_SHARES.flatMap(({ userId, amountMicroUsd, weights }) => {
    const total = Math.round(amountMicroUsd * scale);

    const shares = Array.from(
      { length: days },
      (_, at): number => weights[at % weights.length] ?? 0,
    );

    const sum = shares.reduce((all, share) => all + share, 0);
    const amounts = shares.map((share) => Math.floor((total * share) / sum));
    const last = shares.findLastIndex((share) => share > 0);

    amounts[last] = (amounts[last] ?? 0) + total - amounts.reduce((all, each) => all + each, 0);

    return amounts.flatMap((amount, at) =>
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

/** One of the staged month's most costly agents: its title, repository, starter, and amount, its sessions and minutes in step with the amount. */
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

/** A member's staged month of tokens on one model: its turns, its input (of which `cached` the cache answered), its output, and its list-price estimate, none where the model has no price. */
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

/** The variables a write leaves, in name order as the service answers them. */
function variablesAnswer(variables: readonly WorkspaceVariable[]) {
  acmeVariables = [...variables].sort((one, other) => one.name.localeCompare(other.name));

  return { variables: acmeVariables };
}

/** A variable as a write by the account leaves it: a new one added now, one that stood changed now; a config's value kept, a secret's never. */
function writtenVariable(
  name: string,
  value: string,
  secret: boolean | undefined,
): WorkspaceVariable {
  const was = acmeVariables.find((variable) => variable.name === name);

  // Note that a new variable is what `secret` says, a secret by default, and one that stood stays a secret once it is one.
  const isSecret = was === undefined ? (secret ?? true) : was.secret !== false || secret === true;

  const kept = isSecret ? {} : { value };

  if (was === undefined) {
    return {
      name,
      secret: isSecret,
      createdAt: NOW,
      updatedAt: NOW,
      createdBy: FIXTURE_PERSON.ADA,
      ...kept,
    };
  }

  const { value: _value, ...rest } = was;

  return { ...rest, secret: isSecret, updatedAt: NOW, updatedBy: FIXTURE_PERSON.ADA, ...kept };
}

/* ----- Settings › Cloud environment's scripts ----- */

/** The agents whose sandboxes Acme's scripts last ran in, as Settings › Cloud setup names them. */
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

/** Acme's sandbox size, as a choice leaves it: four vCPUs. */
let acmeSandboxSize: WorkspaceSandboxSizeAnswer = { vcpus: 4 };

/**
 * Acme's sandbox setup, as a save leaves it: an install script, setup
 * scripts for two of its repositories, and run actions for one, each script
 * with how it last ran: the install script cleanly, `acme/api`'s setup
 * script failing, and `acme/relay`'s saved since its run.
 */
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
      repository: "acme/ledger",
      script: "uv sync\ndocker compose pull",
      updatedAt: NOW - DAY,
      lastRun: { ranAt: NOW - 2 * HOUR, exitCode: 1, agent: SETUP_RUN_AGENT.LOGIN },
    },
    {
      repository: "acme/relay",
      script: "pnpm install\ncp .env.example .env\ndocker compose up -d --wait",
      updatedAt: NOW - 2 * HOUR,
      lastRun: { ranAt: NOW - 3 * DAY, exitCode: 0, agent: SETUP_RUN_AGENT.RELAY },
    },
  ],
  archives: [],
  runActions: [
    {
      repository: "acme/relay",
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

/** The setup a run actions save leaves, an empty list removing the repository's, an action keeping its id only where it is already the repository's and only once, as the service keeps them. */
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

/** The setup a save leaves, an empty script removing it, its repositories in name order as the service answers them. */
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
  // A save keeps the script's last run, which ran before it.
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

/* ----- The act door ----- */

type StagedAnswer<Kind extends PortActKind> = (
  payload: PortActPayload<Kind>,
) => PortActResult<Kind>;

type StagedAnswers = { readonly [Kind in PortActKind]?: StagedAnswer<Kind> };

/** Every read the staged pages ask, answered as the service would answer it for this account. */
const ANSWERS: StagedAnswers = {
  // How the staged Mac names the apps it always allows, as Settings › Machines and an agent's `@` list read them.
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
  // This Mac's computer use as its helper reads it: Screen Recording allowed, Accessibility still to allow.
  [ACT_KIND.COMPUTER_USE_STATUS]: () => ({
    permissions: { screenRecording: true, accessibility: false },
  }),
  // A box waiting on its code, as a pairing's link opened over Settings › Hosts reads it.
  [ACT_KIND.HOSTS_PAIRING_READ]: () => ({
    name: "fra-02",
    platform: DEVICE_PLATFORM.LINUX,
    arch: DEVICE_ARCH.X64,
    ip: "203.0.113.24",
    expiresAt: NOW + 15 * MINUTE,
  }),
  [ACT_KIND.WORKSPACE_SLACK_BOT_NOTIFICATIONS]: ({ notifications }) => {
    acmeSlackBot = { ...acmeSlackBot, notifications };

    return acmeSlackBot;
  },
  [ACT_KIND.WORKSPACE_SLACK_BOT_REPOSITORY]: ({ repository }) => {
    const { defaultRepository: _cleared, ...rest } = acmeSlackBot;
    acmeSlackBot = repository === null ? rest : { ...rest, defaultRepository: repository };

    return acmeSlackBot;
  },
  [ACT_KIND.WORKSPACE_SLACK_BOT_CHANNEL]: ({ channelId, member, repository }) => {
    const channels = (acmeSlackBot.channels ?? []).map((channel) => {
      if (channel.id !== channelId) return channel;
      const { repository: _named, ...plain } = channel;
      const joined = member ?? channel.member;
      // A channel the bot left keeps no repository, as the service forgets it.
      const kept = !joined || repository === null ? undefined : (repository ?? channel.repository);

      return kept === undefined
        ? { ...plain, member: joined }
        : { ...plain, member: joined, repository: kept };
    });

    acmeSlackBot = { ...acmeSlackBot, channels };

    return acmeSlackBot;
  },
  [ACT_KIND.ALLOWED_COMMANDS_WRITE]: (write) => allowedCommandWritten(write),
  [ACT_KIND.WORKSPACE_ENVIRONMENT_LIST]: () => ({ variables: acmeVariables }),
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
  // The workspace's members' machines, by name, or one member's: the account's own as Hosts stages them, and a teammate's Mac.
  [ACT_KIND.WORKSPACE_MACHINES_READ]: ({ userId }) => ({
    machines: STAGED_WORKSPACE_MACHINES.filter(
      (machine) => userId === undefined || machine.userId === userId,
    ),
  }),
  [ACT_KIND.WORKSPACE_SANDBOX_SETUP_READ]: () => acmeSandboxSetup,
  // Billing on, not set up, $12.40 of sandbox usage against the $10 included.
  [ACT_KIND.WORKSPACE_BILLING_STATUS]: () => ({
    live: true,
    setUp: false,
    blocked: false,
    usage: [{ kind: "sandbox_session", amountMicroUsd: 12_400_000 }],
    includedMicroUsd: 10_000_000,
    owedMicroUsd: 2_400_000,
  }),
  // The same $12.40 by member: three of Acme's team, Priya none, and a drive's fill that was no member's.
  [ACT_KIND.WORKSPACE_BILLING_MEMBERS]: () => ({
    live: true,
    members: [
      { userId: FIXTURE_PERSON.MAYA.userId, amountMicroUsd: 6_100_000 },
      { userId: FIXTURE_PERSON.ADA.userId, amountMicroUsd: 4_250_000 },
      { userId: FIXTURE_PERSON.THEO.userId, amountMicroUsd: 1_800_000 },
      { userId: null, amountMicroUsd: 250_000 },
    ],
  }),
  // The same members' October day by day through today, and the two months before it, whole and larger.
  [ACT_KIND.WORKSPACE_BILLING_DAILY]: ({ month = "2026-11" }) => ({
    live: true,
    month,
    months: ["2026-11", "2026-10", "2026-09"],
    generatedAt: Date.parse("2026-11-30T23:00:00Z"),
    days:
      month === "2026-11"
        ? stagedDailyUsage(month, Date.parse("2026-11-30T12:00:00Z"), 1)
        : stagedDailyUsage(month, Date.parse(`${month}-01T00:00:00Z`) + 29 * DAY, 2.6),
  }),
  // The same $12.40 by where it went: Acme's three repositories, a drive's fill under none, and the month's most costly agents.
  [ACT_KIND.WORKSPACE_BILLING_BREAKDOWN]: ({ month = "2026-11" }) => ({
    month,
    repositories: [
      { repository: "acme/relay", amountMicroUsd: 6_850_000, sessions: 41, billedMinutes: 1_212 },
      { repository: "acme/web", amountMicroUsd: 3_300_000, sessions: 23, billedMinutes: 604 },
      { repository: "acme/ledger", amountMicroUsd: 2_000_000, sessions: 12, billedMinutes: 361 },
      { repository: null, amountMicroUsd: 250_000, sessions: 1, billedMinutes: 48 },
    ],
    agents: [
      stagedAgent(
        0,
        "Fix the relay's reconnect backoff",
        "acme/relay",
        FIXTURE_PERSON.MAYA,
        2_400_000,
      ),
      stagedAgent(1, "Usage alerts", "acme/relay", FIXTURE_PERSON.ADA, 1_900_000),
      stagedAgent(
        2,
        "Move checkout to the new pricing table",
        "acme/web",
        FIXTURE_PERSON.MAYA,
        1_550_000,
      ),
      stagedAgent(3, "Flaky export test", "acme/ledger", FIXTURE_PERSON.THEO, 1_200_000),
      stagedAgent(4, "Dark mode for the dashboard", "acme/web", FIXTURE_PERSON.ADA, 980_000),
    ],
  }),
  // The same members' agents' tokens by model, one model the catalog names no price for.
  [ACT_KIND.WORKSPACE_BILLING_TOKENS]: ({ month = "2026-11" }) => ({
    month,
    rows: [
      stagedTokens(
        FIXTURE_PERSON.MAYA,
        "anthropic/claude-opus-5.5",
        214,
        48_200_000,
        41_300_000,
        910_000,
        18_640_000,
      ),
      stagedTokens(
        FIXTURE_PERSON.MAYA,
        "openai/gpt-6-astra",
        63,
        9_700_000,
        7_100_000,
        240_000,
        2_910_000,
      ),
      stagedTokens(
        FIXTURE_PERSON.ADA,
        "anthropic/claude-sonnet-5.5",
        158,
        22_400_000,
        19_800_000,
        520_000,
        5_380_000,
      ),
      stagedTokens(
        FIXTURE_PERSON.ADA,
        "cursor/composer-2.5",
        37,
        3_100_000,
        2_600_000,
        110_000,
        null,
      ),
      stagedTokens(
        FIXTURE_PERSON.THEO,
        "anthropic/claude-opus-5.5",
        41,
        7_900_000,
        6_800_000,
        160_000,
        3_060_000,
      ),
    ],
  }),
  // The same members' work: the agents they started and the pull requests their agents merged, one of them shared by Maya's and Dean's agents.
  [ACT_KIND.WORKSPACE_BILLING_ACTIVITY]: ({ month = "2026-11" }) => ({
    month,
    agentsStarted: 38,
    pullRequestsMerged: 21,
    members: [
      { userId: FIXTURE_PERSON.MAYA.userId, agentsStarted: 17, pullRequestsMerged: 11 },
      { userId: FIXTURE_PERSON.ADA.userId, agentsStarted: 14, pullRequestsMerged: 8 },
      { userId: FIXTURE_PERSON.THEO.userId, agentsStarted: 7, pullRequestsMerged: 3 },
    ],
    repositories: [
      { repository: "acme/relay", agentsStarted: 19, pullRequestsMerged: 12 },
      { repository: "acme/web", agentsStarted: 11, pullRequestsMerged: 6 },
      { repository: "acme/ledger", agentsStarted: 7, pullRequestsMerged: 3 },
      { repository: null, agentsStarted: 1, pullRequestsMerged: 0 },
    ],
  }),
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
  // Note that Create skill's paste is drafted, and its writes answered, as the service would, though nothing here moves.
  [ACT_KIND.INSTALLED_SKILLS_DRAFT]: ({ text, skill }) => skillDraft(text, skill),
  [ACT_KIND.INSTALLED_SKILLS_CREATE]: ({ form, scope }) =>
    writtenSkill(skillId(9), form.name, form.description, scope),
  [ACT_KIND.INSTALLED_SKILLS_UPDATE]: ({ skillId: id, form }) =>
    writtenSkill(id, form.name, form.description, undefined),
  // The command-line tool installed on this Mac, as Settings' MCP page's Install asks, without running the install script: a fixture run reaches no network and installs nothing.
  [ACT_KIND.CLI_INSTALL]: () => ({
    outcome: CLI_INSTALL_OUTCOME.INSTALLED,
    version: "0.1.0",
    onPath: true,
  }),
  [ACT_KIND.ADMIN_READ]: fixtureAdminRead,
};

/**
 * The page a Settings profile opens Settings on at launch, with the
 * workspace it shows where that is not the sidebar's; none under any other.
 */
export function settingsLaunchLink(profile: string): SettingsLink | undefined {
  return SETTINGS_LINKS.get(profile);
}

/** The clients the account allowed: an outside agent on this computer that refreshed lately, one on the web that never has, and the vespin command, signed in. */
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
        // The vespin command, signed in, which Settings › CLI shows and Connected leaves out.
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

/** The account's staged credentials, as the host holds them: no API key, Claude's plan connected, and the ChatGPT sign-in OpenAI no longer honors. */
const STAGED_KEYS: AppProviderKeys = {
  [ACCOUNT_ID]: {
    rows: {
      keys: [],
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
    },
  },
};

/** The models the staged account is offered, as the host holds them. */
const STAGED_MODELS: AppModels = { [ACCOUNT_ID]: { rows: { models: MODELS } } };

/** The staged account's preferences row, as the host holds it: Opus on high, chapters on Sonnet, and Slack notifications on. */
const STAGED_PREFERENCES: AppAccountPreferences = {
  [ACCOUNT_ID]: {
    rows: {
      agent: { model: "anthropic/claude-opus-5.5", effort: "high" },
      chaptersModel: CHAPTERS_MODEL.SONNET,
      slackNotifications: true,
      sounds: { list: [], choices: { finish: undefined, ask: undefined } },
    },
  },
};

/** Each staged workspace's repositories as the host holds them, Acme's its three and every other workspace's none. */
const STAGED_REPOSITORIES: AppRepositoryLists = Object.fromEntries(
  [WORKSPACE.PERSONAL, WORKSPACE.ACME, EVERY_WORKSPACE].map((workspace) => [
    workspace,
    {
      rows: {
        installed: true,
        repositories: workspace === WORKSPACE.ACME ? ACME_REPOSITORIES : [],
        installationUrl: "https://github.com/apps/vespin-agent/installations/new",
      },
    },
  ]),
);

/** The account's staged hosts, as the host holds them for Settings › Hosts: a Mac, a box on each update phase, and one gone quiet. */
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

/** The apps the staged Mac always allows, by bundle id and name: enough of them that the list folds. */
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

/** The desktop's own capabilities, which This Mac's page is drawn by in the profile that opens it. */
const DESKTOP_CAPABILITIES = [
  HOST_CAPABILITY.MACHINE_COMMANDS,
  HOST_CAPABILITY.MICROPHONE,
  HOST_CAPABILITY.DESKTOP_APP,
];

/** A Mac the account signed in on that runs no agents, whose app has gone quiet. */
const STAGED_LAPTOP = "7d3c2a10-0000-4000-8000-0000000000a1";

/**
 * The account's staged machines with their own settings for agents, as the
 * host holds them for Settings › Machines: the Mac that runs its agents,
 * online, asking before each command and always allowing two apps, the
 * default machine, and a laptop that only runs the app, offline, running
 * no commands and using no apps.
 */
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

/** A teammate's Mac, as their profile lists it. */
const TEAMMATE_MAC = "7d3c2a10-0000-4000-8000-0000000000b1";

/** The workspace's members' machines by name, as a profile and the `@` list read them: the account's Linux box and its Mac online, its laptop quiet, and a teammate's Mac online. */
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
    userId: FIXTURE_PERSON.THEO.userId,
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

/** An agent no list the window holds names, as one archived on a task the window never read is, so its command's row draws a plain agent chip. */
const UNLISTED_AGENT = "7f1c5d9e-4a6b-4b8d-0e2f-5a7c9b1d3e4f";

/**
 * The commands the account always allows, earliest first, as the service
 * answers them: two a Claude Code agent kept, one added by hand, and one
 * whose agent no list names, since Codex agents keep none. A staged write lays its answer here.
 */
let stagedCommands: readonly AllowedCommand[] = [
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

/** The commands as the host holds them for the account. */
function heldCommands(commands: readonly AllowedCommand[]): AppAllowedCommands {
  return { [ACCOUNT_ID]: { rows: { commands } } };
}

/** The staged commands as the host holds them, one object until a write moves them. */
let stagedAllowedCommands = heldCommands(stagedCommands);

/** A command added by hand now, as the service keeps one. */
function addedByHand(prefix: readonly string[], id: string = crypto.randomUUID()): AllowedCommand {
  return { id, prefix, agentId: null, addedAt: Date.now() };
}

/**
 * The staged commands after one write, as the service keeps them: an add
 * stands last, unless its words are kept already; an edit takes the new
 * words and stands last as added by hand, or goes where they are kept; and
 * a removal goes.
 */
function allowedCommandWritten(write: AllowedCommandWriteParams): AllowedCommandsWriteAnswerView {
  if ("add" in write) {
    if (!stagedCommands.some((each) => samePrefix(each.prefix, write.add))) {
      stagedCommands = [...stagedCommands, addedByHand(write.add)];
    }
  } else if ("edit" in write) {
    const edited = stagedCommands.find((each) => samePrefix(each.prefix, write.edit));
    const others = stagedCommands.filter((each) => each !== edited);
    const kept = others.some((each) => samePrefix(each.prefix, write.to));
    stagedCommands = kept ? others : [...others, addedByHand(write.to, edited?.id)];
  } else {
    stagedCommands = stagedCommands.filter((each) => !samePrefix(each.prefix, write.remove));
  }

  stagedAllowedCommands = heldCommands(stagedCommands);
  // Note that the document is laid at once, as the host lays a write's answer, since nothing else delivers it under a fixture run.
  fixtureClient()?.setQueryData(appStateQuery.queryKey, (doc) =>
    doc === undefined ? doc : { ...doc, [LIVE_READ.ALLOWED_COMMANDS]: stagedAllowedCommands },
  );

  return { commands: stagedCommands };
}

/** The account's staged GitHub token, as the host holds it: a made-up hint, never a token. */
const STAGED_GITHUB_TOKEN: AppGitHubTokens = {
  [ACCOUNT_ID]: {
    rows: {
      token: {
        login: "dastratakos",
        hint: "…7f2c",
        status: GITHUB_TOKEN_STATUS.VERIFIED,
        statusAt: NOW - 2 * DAY,
        addedAt: NOW - 30 * DAY,
        expiresAt: NOW + 60 * DAY,
      },
    },
  },
};

/** Each staged workspace's token repositories, as the host holds them: one a teammate added to Acme, and none in the personal workspace. */
const STAGED_TOKEN_REPOSITORIES: AppTokenRepositories = {
  [WORKSPACE.ACME]: {
    rows: [
      {
        fullName: "theo/acme-scripts",
        addedBy: "Theo Walsh",
        addedAt: NOW - 6 * DAY,
        removable: true,
      },
    ],
  },
  [WORKSPACE.PERSONAL]: { rows: [] },
};

/** The staged workspace's memories, as the host holds them for Settings › Memory, aged on the window's clock as staging begins; one object across deliveries. */
let stagedMemories: AppMemories | undefined;

function memoriesStaged(): AppMemories {
  if (stagedMemories !== undefined) return stagedMemories;
  // Note that New and Unused are read against the window's own clock, which no staged instant stands still for, so every instant moves by how far it stands past the fixture's, as the hosts' beats are aged.
  const shift = Date.now() - NOW;

  const rows = MEMORIES.map((each) => ({
    ...each,
    createdAt: each.createdAt + shift,
    updatedAt: each.updatedAt + shift,
    lastRecalledAt: each.lastRecalledAt === null ? null : each.lastRecalledAt + shift,
  }));

  stagedMemories = { [WORKSPACE.ACME]: { [WORKSPACE_OWN_MEMORIES]: { rows } } };

  return stagedMemories;
}

/** The staged workspace's skills and the account's own, as the host holds them for Settings › Skills; one object across deliveries. */
const STAGED_SKILLS: AppInstalledSkills = { [WORKSPACE.ACME]: { rows: skills(WORKSPACE.ACME) } };

/**
 * The staged workspaces' own integrations, as the host holds them for
 * Settings › Workspace and an automation's editor: Acme's Sentry installed
 * and its Slack bot connected as the staged page first draws it, and the
 * personal workspace's offered with neither; one object across deliveries.
 */
const STAGED_WORKSPACE_INTEGRATIONS: AppWorkspaceIntegrations = {
  [WORKSPACE.ACME]: {
    rows: {
      sentry: {
        configured: true,
        installations: [{ installationId: "sentry-acme", account: "acme" }],
      },
      slack: {
        configured: acmeSlackBot.configured,
        ...(acmeSlackBot.team === undefined ? undefined : { team: acmeSlackBot.team }),
        ...(acmeSlackBot.defaultRepository === undefined
          ? undefined
          : { defaultRepository: acmeSlackBot.defaultRepository }),
        channelRepositories: Object.fromEntries(
          (acmeSlackBot.channels ?? []).flatMap((channel) =>
            channel.repository === undefined ? [] : [[channel.id, channel.repository]],
          ),
        ),
      },
    },
  },
  [WORKSPACE.PERSONAL]: {
    rows: {
      sentry: { configured: true, installations: [] },
      slack: { configured: true, channelRepositories: {} },
    },
  },
};

/** Acme's Slack channels, as the host holds Slack's list of them for an owner's Settings › Workspace; one object across deliveries. */
const STAGED_SLACK_CHANNELS: AppSlackChannels = {
  [WORKSPACE.ACME]: {
    rows: (acmeSlackBot.channels ?? []).map(({ repository: _repository, ...channel }) => channel),
  },
};

/** The staged hosts' beats, every one but the one staged offline beating as the window first stages them, so they read online; one object across deliveries. */
let stagedBeats: AppDevicePresences | undefined;

function beatsStaged(): AppDevicePresences {
  if (stagedBeats !== undefined) return stagedBeats;
  // Note that the beats are aged on the window's own clock, which no staged instant stands still for, so they beat as staging begins.
  const at = Date.now();
  stagedBeats = {
    [ACCOUNT_ID]: {
      rows: { beats: BEATING_HOSTS.map((deviceId) => ({ deviceId, beatAt: at })), askedAt: at },
    },
  };

  return stagedBeats;
}

/** The staged integrations as the host holds them for the account signed in, one object across deliveries. */
const STAGED_INTEGRATIONS: AppIntegrations = {
  [ACCOUNT_ID]: {
    rows: {
      integrations: integrationStatuses(),
      accounts: INTEGRATION_ACCOUNTS,
      addable: [INTEGRATION_PROVIDER.NOTION, INTEGRATION_PROVIDER.SLACK],
    },
  },
};

/**
 * Main's document as these profiles draw it: the fixture workspaces'
 * members held read, the account signed in alone under the voice
 * profiles, and under the signed-in profiles the account signed in, an
 * admin of the service, with the staged pages' experiments on, the
 * staged hosts beating, and its integrations, credentials, GitHub token,
 * servers' tools, the staged workspaces' token repositories, invitations,
 * own integrations, and Acme's Slack channels, and the staged workspace's
 * memories and skills held. The members are held under every profile rather
 * than only the signed-in ones, because ⌘K's People, a task's assignee and
 * creator faces, and the person page read them wherever the window stands;
 * so are the staged experiments, because a task's agent draws its turns'
 * files and offers its files back on Rewind by the reader's own choice.
 * Each slice laid over is one object across deliveries, but the settings,
 * which carry main's own, so a delivery that moves nothing of them draws
 * nothing again.
 */
export function settingsAppState(profile: string, state: AppStateSnapshot): AppStateSnapshot {
  const held = {
    ...state,
    [LIVE_READ.WORKSPACE_MEMBERS]: HELD_MEMBERS,
    ...(state.settings === undefined ? undefined : { settings: stagedSettings(state.settings) }),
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
    [LIVE_READ.INSTALLED_SKILLS]: STAGED_SKILLS,
    [LIVE_READ.INTEGRATIONS]: STAGED_INTEGRATIONS,
    [LIVE_READ.WORKSPACE_INVITATIONS]: HELD_INVITATIONS,
    [LIVE_READ.INTEGRATION_TOOLS]: STAGED_TOOLS,
    [LIVE_READ.MEMORIES]: memoriesStaged(),
    [LIVE_READ.MODELS]: STAGED_MODELS,
    [LIVE_READ.WORKSPACE_INTEGRATIONS]: STAGED_WORKSPACE_INTEGRATIONS,
    [LIVE_READ.SLACK_CHANNELS]: STAGED_SLACK_CHANNELS,
    [LIVE_READ.PROVIDER_KEYS]: STAGED_KEYS,
    [LIVE_READ.GITHUB_TOKEN]: STAGED_GITHUB_TOKEN,
    [LIVE_READ.ALLOWED_COMMANDS]: stagedAllowedCommands,
    [LIVE_READ.TOKEN_REPOSITORIES]: STAGED_TOKEN_REPOSITORIES,
    [LIVE_READ.MCP_CLIENTS]: STAGED_MCP_CLIENTS,
    [LIVE_READ.REPOSITORY_LISTS]: STAGED_REPOSITORIES,
  };
}

/**
 * The desktop's own slices, laid over a run in a browser tab so This Mac's
 * page is drawn: its capabilities, the microphone allowed, and Computer use
 * on with the staged apps always allowed.
 */
function thisMacStaged(state: AppStateSnapshot): Partial<AppStateSnapshot> {
  const settings = state.settings;

  return {
    run: {
      ...state.run,
      capabilities: [...new Set([...state.run.capabilities, ...DESKTOP_CAPABILITIES])],
    },
    audio: { ...state.audio, microphoneStatus: MICROPHONE_STATUS.GRANTED },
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

/** Main's settings with the staged experiments on, one object for each of main's. */
const STAGED_SETTINGS = new WeakMap<
  NonNullable<AppStateSnapshot["settings"]>,
  NonNullable<AppStateSnapshot["settings"]>
>();

function stagedSettings(
  settings: NonNullable<AppStateSnapshot["settings"]>,
): NonNullable<AppStateSnapshot["settings"]> {
  const held = STAGED_SETTINGS.get(settings);

  if (held !== undefined) return held;
  const staged = { ...settings, experiments: { ...settings.experiments, ...STAGED_EXPERIMENTS } };
  STAGED_SETTINGS.set(settings, staged);

  return staged;
}

/**
 * What these profiles answer an act with, in place of main, held in a box so
 * an act that answers nothing is told from one left to main; none for a kind
 * their pages do not read, and under any other profile.
 */
export function settingsActAnswer(
  profile: string,
  kind: PortActKind,
  payload: PortActPayload<PortActKind>,
): { readonly answer: PortActResult<PortActKind> } | undefined {
  if (!SIGNED_IN_PROFILES.has(profile)) return undefined;
  // SAFETY: the table is keyed by kind, each answer taking that kind's payload and answering its result.
  const answer = ANSWERS[kind] as StagedAnswer<PortActKind> | undefined;

  return answer === undefined ? undefined : { answer: answer(payload) };
}
