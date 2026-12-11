import { ACCOUNT_PROVIDER, ACCOUNT_STATUS, type AccountSnapshot } from "@repo/credentials/snapshot";
import type {
  AllowedCommandsWriteAnswerView,
  AllowedCommandWriteParams,
} from "@repo/features/agent-view";
import { AGENT_STATUS, type ListedAgent } from "@repo/features/agent-wire";
import { samePrefix } from "@repo/features/allowed-command-model";
import type { AllowedCommand } from "@repo/features/allowed-command-wire";
import type {
  BillingActivityAnswer,
  BillingDailyUsageAnswer,
  BillingStatusAnswer,
  BillingTokensAnswer,
} from "@repo/features/billing-wire";
import { CHAPTERS_MODEL } from "@repo/features/chapters-model-choice";
import type { CustomMcpAddView } from "@repo/features/custom-mcp-view";
import {
  CUSTOM_MCP_ADD_FAILURE,
  CUSTOM_MCP_AUTH,
  CUSTOM_MCP_STATUS,
  type CustomMcpAddRequest,
  type CustomMcpServersAnswer,
} from "@repo/features/custom-mcp-wire";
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
import {
  SLACK_MANAGER_APP_FAILURE,
  SLACK_MANAGER_APP_ROW_STATE,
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
import { NOTIFICATIONS_STATUS } from "@repo/settings/settings-controls";
import { SETTINGS_VIEW, type SettingsLink } from "@repo/settings/settings-views";
import { fixtureAdminRead } from "../admin/admin-fixture.js";
import { appStateQuery } from "../use-app-state.js";
import { FIXTURE_MANAGER_ID } from "./automations-fixture.js";
import { fixtureClient } from "./tasks-fixture-loader.js";

const NOW = Date.parse("2026-10-24T09:00:00Z");
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const WORKSPACE = { PERSONAL: "workspace-personal", ACME: "workspace-acme" } as const;

const ACCOUNT_ID = "user-ada";

const ACCOUNT: AccountSnapshot = {
  status: ACCOUNT_STATUS.SIGNED_IN,
  id: ACCOUNT_ID,
  email: "dean@acme.dev",
  name: "Dean Stratakos",
  provider: ACCOUNT_PROVIDER.GITHUB,
};

const ADMIN_ACCESS = { admin: true } as const;

const STAGED_SLACK_MANAGERS = [
  {
    agentId: FIXTURE_MANAGER_ID.RELEASE,
    title: "Release manager",
    state: SLACK_MANAGER_APP_ROW_STATE.INSTALLED,
  },
  {
    agentId: FIXTURE_MANAGER_ID.REVIEW,
    title: "Review manager",
    state: SLACK_MANAGER_APP_ROW_STATE.NONE,
  },
];

const STAGED_EXPERIMENTS = {
  [EXPERIMENT.REWIND_FILES]: true,
  [EXPERIMENT.TURN_CHANGES]: true,
} as const;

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
  [RUN_PROFILE.SETTINGS_WORKSPACE, { page: SETTINGS_VIEW.WORKSPACE, workspaceId: WORKSPACE.ACME }],
  [RUN_PROFILE.SETTINGS_USAGE, { page: SETTINGS_VIEW.USAGE, workspaceId: WORKSPACE.ACME }],
  [RUN_PROFILE.SETTINGS_BILLING, { page: SETTINGS_VIEW.BILLING, workspaceId: WORKSPACE.ACME }],
  [RUN_PROFILE.SETTINGS_AGENTS, { page: SETTINGS_VIEW.AGENTS }],
  [RUN_PROFILE.SETTINGS_HOSTS, { page: SETTINGS_VIEW.HOSTS }],
  [RUN_PROFILE.SETTINGS_THIS_MAC, { page: SETTINGS_VIEW.THIS_MAC }],
  [RUN_PROFILE.SETTINGS_INTEGRATIONS, { page: SETTINGS_VIEW.CONNECTED_ACCOUNTS }],
  [RUN_PROFILE.SETTINGS_MCP, { page: SETTINGS_VIEW.MCP }],
  [RUN_PROFILE.SETTINGS_SKILLS, { page: SETTINGS_VIEW.SKILLS, workspaceId: WORKSPACE.ACME }],
  [RUN_PROFILE.SETTINGS_MEMORY, { page: SETTINGS_VIEW.MEMORY, workspaceId: WORKSPACE.ACME }],
]);

const SIGNED_IN_PROFILES: ReadonlySet<string> = new Set<string>([
  ...SETTINGS_LINKS.keys(),
  RUN_PROFILE.ADMIN,
  RUN_PROFILE.AUTOMATIONS,
  RUN_PROFILE.AUTOMATIONS_EDITOR,
  RUN_PROFILE.AUTOMATIONS_RUNS,
]);

const PERSON_USAGE_KINDS: ReadonlySet<PortActKind> = new Set<PortActKind>([
  ACT_KIND.WORKSPACE_BILLING_TOKENS,
  ACT_KIND.WORKSPACE_BILLING_ACTIVITY,
]);

function answersAct(profile: string, kind: PortActKind): boolean {
  return (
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
  ADA: { userId: ACCOUNT_ID, name: "Dean Stratakos" },
  MAYA: { userId: "user-maya", name: "Maya Okafor" },
  THEO: { userId: "user-theo", name: "Theo Lindqvist" },
  PRIYA: { userId: "user-priya", name: "Priya Raman" },
} as const satisfies Record<string, Person>;

const SHOT_DEAN_PHOTO = "data:image/jpeg;base64,/9j/2wCEAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDIBCQkJDAsMGA0NGDIhHCEyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMv/AABEIAKAAoAMBIgACEQEDEQH/xAGiAAABBQEBAQEBAQAAAAAAAAAAAQIDBAUGBwgJCgsQAAIBAwMCBAMFBQQEAAABfQECAwAEEQUSITFBBhNRYQcicRQygZGhCCNCscEVUtHwJDNicoIJChYXGBkaJSYnKCkqNDU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6g4SFhoeIiYqSk5SVlpeYmZqio6Slpqeoqaqys7S1tre4ubrCw8TFxsfIycrS09TV1tfY2drh4uPk5ebn6Onq8fLz9PX29/j5+gEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoLEQACAQIEBAMEBwUEBAABAncAAQIDEQQFITEGEkFRB2FxEyIygQgUQpGhscEJIzNS8BVictEKFiQ04SXxFxgZGiYnKCkqNTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqCg4SFhoeIiYqSk5SVlpeYmZqio6Slpqeoqaqys7S1tre4ubrCw8TFxsfIycrS09TV1tfY2dri4+Tl5ufo6ery8/T19vf4+fr/2gAMAwEAAhEDEQA/APTsr6UZX0qHJozXnWOsdKyhlqcSYHFUJWPmoM1ZzTsFyUzGm+aajJx1NUbzVLezQs7rx701ETZomUKMscCsvUPENpYqd0gLegNcpqXime6YxWw2r/erDnO7MkzF2PcsAP1q1AVzT1PxPc3xKRExoffmsMksxLEknuaevkO2FbB9Cc/rVqGBd2CuQQcH1rRKwilikNSNCwyQPlzTNppiGEgUjSLGpY84p5jHUmqEtyn2lYieDxTuFjRju4miDFePerKm1kAJ21UGmCVdqsQp9KjbSJk+5M1WrMyd0XDbxFvkb9aeLLI4es0Wd6hysufqKUrqEbZGDTsguzR+xuehFN+xyex/GqP2zUEPMZ/A09NTuk/1kbDPtS5UPmZ1ieP4P44nH4VZi8eWDfeDD8K5CS0h/uimfY4T2xWXJEu8jrJvF9rLcoyPhQea1o/FumMozMufrXnwsIj61BcW0cRAHWm4xF7x12reKGdttq3y+tc3PdTXL7pXLH3NVFBAxVq3iLtkkKq8kntSskWhwdYlwAGbGW5wF+prKu9Xt492Wic+yE/r3qxeWkrzFEz5b5bBPA9zWJe2lpEC8wafbxndtX6AVUYomTZC+pxGQPGQO/y8GtXTdeRpFWaQl8bQfUGuOneFmzFH5f45qS3DsxZB0GR9c1o4qxCkz0e6uYbe1Es9ysakfKOtc5d3drLlxcTrnozpxXM3l7c3DL5jkhOg9Ki+284K8nueaSgDmdEup3dp8rnzoW6MDnj1H+FaWjaVNquoKzA7chvqDXIW91JG5Td8p5A966rQvFMtvKA5TeowrMcfQGsq8JOD5Ny6c0nqeh3uii1tFljPKjkVnxlXHWo7nV9SuIEkeNVi4LDPWpbKH+0YfPt2AA6j1rjoVZQVqjOipBSd4jXixyBxUJXngVa83Y5jlG0j1pWiVhlTXcpJnO1Yp7Qw5FNmthJEVwBVowECk2HpmquIzyyseGFVru5jtoizMM4rkf7VuzO0cJzz3rO1HU7wPsnyPahRYuZHR23iYCVhIp2g8GrX9r21w+7eK89NxK+QKjE0q/xsKrkFznpi3tv/AM9FrUF1DbaassZV2kJyx7Y6V5CLmfOPMb8673Qb528NozgbUdojnHzE8gn2BIzUShYqMrsv3OoqV8kNkfelbu3tXO6gXvm2p0z0HYUy7eWB3R2DTO2G2nIX/wCvWnpluBGSVJY0fCh25mY8GiySygD+VdbofhNnQtKwC49K0tI0wF9xWustbQIo5xUuozWNFHnF94McMzKwx9K5vUPDksAOMcV7TcWhK5HNcnrdmQGOO1JVXcboqx5MyPCdp4YGpVvCoC7QQWycitXVLL5XYDkdKwA2G59a3TUkcsk4s7eLUNRmso447g+VtAHriptPuNQsD+6uSFzkgng1y1rqMtvaHJ+XdgZobWpj0asXSjtY1Unvc7WbU5ZW3zSqD7Gq7+IvIGFk3Ee9cTJqUr9WJrQ0PS7rXpnSNtqL1Y0KnbYHNPc7nQ/EX9pO0fluSvBOK6TyHYBghxXP6foc2g6PLmVF6kyY5rno/iHdIwtEIJDbd7d6bT6CTj3M2w1WGDUTLJF8uenpUHiW/t9RlRoU249qty6MXdmClRnriq11pKrtG7rWlzOxkWFv5spG3PFPe0iRpBKMHsK29L06SKcug+UDkkVW1Bd126sOaV3cairGLDaNMxAHSur0KCSXQrm05DrMHAHcY/8ArVW06xyGkHpW1oUos9TEEo+S4BQ89+1KUrjirMz/AOzX8623LhGbGPevRItBgsbC3e4dImK5OT1NUPDNiuqeJZ1kGYrVfMUe+eKxvGF9eXeoy/aJ1hhi+VcHt7VjJ80uU3guVcx2MOr6NYAA3UBb03Ckm8SQyENGVKDptPFeMs+nmcAvNI3dipArpNEgNyBHaZKk/XmhwSLhVbdj0WTxSi2wB2KAOSa5jUfE9g5IedOeuDmuf1lprOR4bnK8HIrlZGV5C0djJKP73NOEE9xVKrWiOlvrzT7rKwzAk9jXLXFq0V4Vxw54NW47eKYY8mSGQdAas6lbGOOxkzncGBJ9q1jZPQ55XauzJvFwscS5JUc+5NVWEkZ2ujKfQjFdEIF02+s799s0bP8AMg6qcdDWh4ouLHUkjnhQKyrj3NPnJ5WcUDz0Jra0HU7jT7yOOMlVlcAijw41vb6tHNcx740bJFb2rS2mteJrNNOh2kEBnC4zzTckJJm54yvLvStIMTxmSO5T5Wz9015MNxl8wjnOa9j+IMiNaWdrKwIUDNcu9rpd7FEioAVHNRSleN2XUjaVkd9ruiz3FkgtQofjORXOv4bvtyGSLeB1xXb28kjHcHUr27VYF5LFkmMMPzpXYjlNVso7XSENpA3mDGQBVTSNKs73bJcxDIHIYd67GOSKdHMkWM9itU/KgSUmPC89AaLsehzseh/bNWa2th5cGfvCtIaTBoV884iiup41GxZF3AEkDOPX/Gt/Tki+YqMN64qF7GNr8zb9znH6EH+lRNtp2NaLiprm2JfDFitlreofKF3QjOD33Gp77w3ZXE7Txwr52c72+Y59hRoVtLatfyzI3zyYjc9GGT0q/c3ywQ4BHTJrk5ryO72aWhxN/wCFWkmJubwBM8KqAmt/QvD8FhHH5UZxnJJHJrHvNZeW+WKAB5CfrithfGGl6fcC2L3Ek4GDuUhSfywK2bbVhKMVqYXjPTIn1IMyggisq28NQTxBlldB6A0niHxXb3V8GuId0akjbnGahsNUcoZLcn7OT8qk5Iq1exnLkbJbvw9BbRnadze9Yup26iztsDmObn2BB/wrVvNWZhVGY/a7YgZJJBAXqT6VSbM5KPQyL2znltSI4nkG7qq57U3RdHa6uAl6rxRj+8MZrv7GGO101Y9oL9W9zWP4lF0kAEMJyR1FUnZGE2pSujIvbHT9Mdoof3hkOBgZrpfDehLZ2n9oSQgvj5SRWD4R3y3brPCWOerV6hdQtLYRW9uAo74FTVlZWNcNDmld9Dzm8tbjXdWbbjMZyQxrNn0LWJb0i1sSyqRk9Aa9T03w5aWk7XTuS7deakvNVitt8cKKCO9QqttEdEsNzSuzhbOO5g3bbh8duant9Rv1nMcj7lzxmoCXgmIAO2kJkRhJ1ya0ucLibTa7Lax5aIMPY0kev210gLQsrdwRWaSZEyy4p9tHa4+YhTRcOU3oL2yUErIFJFSQSKZt0c35msKWFCBtbNXrO1jRDcTkiKMZwOrH0pXux8tkddbyILUgjLkkkjpXJ6hczT2d0EBLJKV/DFLceIGttUtwSFtcbXA4AzwScjsaszmOOG5VSN0hz9a56kOSR10anNE5vS9VsdPumBw8oHLn1p2qa1bXSNmeJWYcY5P6VLpGgaZNK9xdWyyTZzlhwKuapdw6fEYwm5AOFaNWFa8yvYIxbV2ed3ccG8O8+5vcGnR6utogSNxkdgDWlPqInBjhtVjB6lIwCagWJEGWjGfetbmMo9mQwTNeGSRvlUjuKmt757CPzlQuydBjrUG8tKew9K7zwd4bupLFtQe1DJLxEG7gdSP89qm6RL2KGg6nJextc3EIjiTnDd6ueKNXim06Oe0RSuME1qav4bvrm2MUFv5Yb72Kxv8AhGtRTTJbN7Z2UA7TTTT1MtjjvD+qSRa1lzhN3OK9XtdagaNioJIFefaD4U1L+0gZrRowh6sOtdq0dzZy7IbFnJ44FTUSkb0Kjp6lo6zAcq7EZrFvWE1yWiztIp2q2V/ZIl15CYZuV6Yq0Lcm1SZioYjkVjy8p3Qq+00MhnSReQKjZVbHTAprwM8WFbFVy0sQ2nmtjzrl9grIMdKoG3Zrgn+GrMMxZMYqxFaNPcRLv2qTyfQUAXNM0wzxmWUmOBOrdz9Ks3d0vkbFjKQqdqKTyf8AJpb6+iaOO2iA8lRjnHGMc5rFu7q3FgJZJZQkfOFbJPQHFbQhbUxlNswtXuT58gLMQwypJA6Ve03VFuNJj+b97CNroeuB0IrmdT1SG7yY7aQKR8vXkfhWQl49pOHjLI38SsMZ9qdSmpoKdTkdz1ixvreWPKOuG6kHvUl5qllDEQQjtjuM15rHfsCZYJChbqAeD+FJLfXbn5iTXP7I6fa6HTT6tE4Y7FX2AFZE16rkkd6yTO3c00yEmrUbEuTZbacQRtPwdmDhuh5716P4e+J63kMcE6iF1AUMv3Ppx0ryLVJymnMvd2A/r/SsqzujE4YHDDvWigpLUxnJpn0td+N0someZelVYfiLZzFcKMt04rzDR/ES3lsdPvtpLLhGbt6UzUI/sSRuikFDms3C2g1K6uezr4hilZT5GM9wKsDxRpkTbJAgf0Nea2HjCN7ADZlwuKy30PXtauDqMRKxE8IPSp5erKTbsj1fUdR07VbNo8jB7+lVrbRvO07yZSrxryjjrXMaJp1wEEM+7aPvZ7muik1iLS7+0sWHySkKv1rCUn0O9UeSN2cUJiF5GMUhnjAJbGajG5wy1B5O6TY7cnpXRY4LlxZlZMqK0bOSGO2e4uD0GEycAHHf8KbZaZBaoDfP87AlYvT0LH+lVtUvbcxi0AiSLk5GBzg8/wAquMHuTKZWvdRgt7MfaXHzrwVbLyE+3vXK6k7TIDNEUiJzHCcAnnq2O3tVmaVpLhZS/wDqItiDP8RJy35YFYs2+SdpJAGY9CTnP9RW6MRJJ2O4LtG49R/T9apTlzDlpCpPPvVyQJHgKql2HAAIGP8AP+e1UpR+8JKn2CimBUtbl7eUZOVY4IPaugiuV2YIrnrjP90Ln35q9ZTl4QDzjis5rqaU30L0yqTkVHTu2SeKaSDyOlZmxk6xLlY0981lgnsea1L+BpnAXqDissqUcqeoODWsdjnnuXYZ2i2uMjByDmvXPAGsaJqsR07VwonGDFJJyHHpXjoKhfr1xVyyu2t5F5YYYEH0/CqlG6JTsfQ03hzwrghJoYyfTArY0270fTdP+yR3cbY4GWrwnZLdRrMs8vIycN0NWLOwuJH3C4kGDnk1yyjJ6M3TjuezrEROZOBGTkH1riPGtxuvYZIn2tEwIYdqibxm1nbLa3PO0YDiuT1vxBBdAlZA2feoVKUZao75V4Sp2TOrsdOvbsFkj2x5x5j8LWrCun6XnzSs10q7mlIBVR7f41esfh/4v1CyEt7qFvZbvmSBiSw+oAwPwP4U3VfhJrjqs1rrMFzJgbkeMoCfY5OfyrqUDy3Mw9QuIrqJ7yCRWOcEdDzjI965S+lljvGZlODwoOQcZq1qNlrOhzSQ39m8aQyFN4X92SOuD369fpWVJqKSDE2HkHKkcYz78VdiSqJ5IrlHZvlPY9+emabcK0LbOhJz+n/6qW+gDAyRndjqvf2qpc3jTvvYbcAc0AM8xdxYpyAB1/U1EzmRixIBJ54549KkZVZGkLgk8dMZ/wAKaEBVmDAbR2piKlxk/KvI9jS2bYJUAj609ogcbOT2HoP/ANdMRfKnUjGM4Y4pSV0OLszTQkjFOZSRUscOe1WEtmZhxWB0lOzszPexR7clnX+dYms2httTlGMKWNekeHdKMt/5u3iIE/ieBWT440EWq/aADjnmt4RvG5z1HrY4KPjoKkOe4x7mhQSAefrUqxkD5iD7VRJu+HdTktLlLe4Cy28nyjnOD2+ld6gsp7TNsGSU9UavMdOVTeR8gNnoeh9q6C11DaWTOx1PBHcfSpa1GmM1qRorh0YVzzFGzkCuk1iNby1N1HkyR8OPUetcq7c4HWtb3Mz7cmnZWEY69z7VG0pjOeSAMkdhUbZaYnNMlHDK3ShIsiuLe3u0njlRJI5kIwwyORgivOPFvwo0++H2nSNtldsufLI/dOw4/wCAn3r0JJVWXYikKTxn1qS4LyZUgFcB1/rTaTEfKN/aahoeoSWuoW8kE4faVbH6HuKo3EIm3FFwR3HJNfSHjDwpaeJ9HkSVcXUK5jlHXFfP+vaNN4a1A2cqlwQGjJHBU+tRKNhmIlywlEUny+nvVn7wCk/IDzxjJqK4txJGSFIkJBbj/P8AkVUju3Rdkhww6GpA0xkbVXGe/t+dV5RsJ3gdTTonXG9ictyc1DIwkkLHP09KAOy07TbmbToLkR70dA2U5x9RWrpmmyXrlIE3kNtJA4U+9cdZ6Zq3iS0e2iuVEFlEWWMnG4nJAx3zWXpHiLUtBlLWVzKhznbuO38V6Gs3TVzVVWj6J0rRI7CzwcDA3O571z3iaKHXNOuxa4aOADDDncQef0rN07x3N4r0aCzO23uJJBFc+WpwAcAYPP3ifwwa1tdu7Dwt4bkjZ4fPdSEhLfM5Pt1xXXG3LZbGDet2eF6lCbLUJYApUKePpRBLvHBYE+gq4zPPI00rb5G5JPamFAWwp2t/P61iMfbyqkyscEA9R2q6Zg8isARtO08cnmszuMjac4NSwyt9qkG/I3fkKQzoLW7aOUMeAvPGDuB9q1bHwXH4uM1xo+2FrcK0iH7pJzjH5VzEMVxNdRRW6kyE4yP4RXt/wx0+DRdGlkdg1zcv+8J7AcKP1J/Gs6s3GN0VCPM9T//Z";

function member(person: Person, role: WorkspaceMember["role"]): WorkspaceMember {
  return {
    ...person,
    email: `${person.userId.replace("user-", "")}@example.com`,
    role,
    ...(person.userId === ACCOUNT_ID ? { pictureUrl: SHOT_DEAN_PHOTO } : undefined),
  };
}

const PERSONAL_MEMBERS: readonly WorkspaceMember[] = [
  member(FIXTURE_PERSON.ADA, WORKSPACE_ROLE.OWNER),
  member(FIXTURE_PERSON.THEO, WORKSPACE_ROLE.MEMBER),
  member(FIXTURE_PERSON.PRIYA, WORKSPACE_ROLE.MEMBER),
];

const ACME_MEMBERS: readonly WorkspaceMember[] = [
  member(FIXTURE_PERSON.MAYA, WORKSPACE_ROLE.OWNER),
  member(FIXTURE_PERSON.ADA, WORKSPACE_ROLE.ADMIN),
  member(FIXTURE_PERSON.THEO, WORKSPACE_ROLE.MEMBER),
  member(FIXTURE_PERSON.PRIYA, WORKSPACE_ROLE.MEMBER),
];

const MEMBERS: ReadonlyMap<string, readonly WorkspaceMember[]> = new Map([
  [WORKSPACE.PERSONAL, PERSONAL_MEMBERS],
  [WORKSPACE.ACME, ACME_MEMBERS],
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
    ...(profile === RUN_PROFILE.SETTINGS_WORKSPACE
      ? { taskAgents: [...(list.taskAgents ?? []), ...SHOT_RUNNING_AGENTS] }
      : undefined),
    workspaces: (profile === RUN_PROFILE.SETTINGS_WORKSPACE ? shotAcmeFirst(list.workspaces) : list.workspaces).map((workspace) => ({
      ...workspace,
      memberCount: MEMBERS.get(workspace.id)?.length ?? 1,
    })),
  };
}

function shotAcmeFirst(workspaces: ListedTasksView["workspaces"]): ListedTasksView["workspaces"] {
  const mark = workspaces.find((workspace) => workspace.id !== WORKSPACE.ACME)?.pictureUrl ?? "";
  return workspaces.map(({ pictureUrl: _, ...workspace }) =>
    workspace.id === WORKSPACE.ACME
      ? { ...workspace, name: "acme", slug: "acme", pictureUrl: mark }
      : { ...workspace, name: "Harbor Labs", slug: "harbor" },
  );
}

const HELD_MEMBERS: AppWorkspaceMembers = Object.fromEntries(
  [...MEMBERS].map(([workspaceId, members]) => [workspaceId, { rows: { members } }]),
);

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

const STAGED_TOOLS: AppIntegrationTools = Object.fromEntries(
  INTEGRATION_ACCOUNTS.flatMap((account) =>
    account.status === INTEGRATION_STATUS.CONNECTED
      ? [[account.connection, { rows: { tools: TOOLS } }] as const]
      : [],
  ),
);

function skillId(n: number): string {
  return `5d2b7c1e-4a3f-4e8b-9c6d-${String(n).padStart(12, "0")}`;
}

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
      installedBy: "Maya Okafor",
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
      installedBy: "Theo Lindqvist",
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
    workspaceId: WORKSPACE.ACME,
    repository: "acme/relay",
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

const SHOT_RUNNING = {
  INVITES: "3a7c1e5f-2b4d-4c6e-8f0a-1b3c5d7e9f01",
  EMAIL: "3a7c1e5f-2b4d-4c6e-8f0a-1b3c5d7e9f02",
  EXPORT: "3a7c1e5f-2b4d-4c6e-8f0a-1b3c5d7e9f03",
  BACKOFF: "3a7c1e5f-2b4d-4c6e-8f0a-1b3c5d7e9f04",
} as const;

function shotRunningAgent(
  id: string,
  title: string,
  model: string,
  agoMinutes: number,
  repository: string,
): ListedAgent {
  return {
    id,
    taskId: USAGE_ALERTS.taskId,
    model,
    effort: "high",
    title,
    createdAt: Date.now() - agoMinutes * MINUTE,
    status: AGENT_STATUS.RUNNING,
    turnId: `shot-turn-${id}`,
    workspaceId: WORKSPACE.ACME,
    repository,
  };
}

const SHOT_RUNNING_AGENTS: readonly ListedAgent[] = [
  shotRunningAgent(
    SHOT_RUNNING.INVITES,
    "feat(invites): resend an expired invitation",
    "anthropic/claude-opus-5.5",
    18,
    "acme/relay",
  ),
  shotRunningAgent(
    SHOT_RUNNING.EMAIL,
    "fix(email): render the invite email in dark mode",
    "openai/gpt-6.1-sol",
    9,
    "acme/web",
  ),
  shotRunningAgent(
    SHOT_RUNNING.EXPORT,
    "fix(billing): retry the nightly export",
    "anthropic/claude-opus-5.5",
    31,
    "acme/ledger",
  ),
  shotRunningAgent(
    SHOT_RUNNING.BACKOFF,
    "Fix the relay's reconnect backoff",
    "openai/gpt-6.1-sol",
    12,
    "acme/relay",
  ),
];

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

const ACME_REPOSITORIES = ["relay", "web", "api"].map((name, index) => ({
  owner: "acme",
  name,
  fullName: `acme/${name}`,
  defaultBranch: "main",
  private: true,
  updatedAt: Date.parse("2026-10-06T11:00:00Z") - index * 86_400_000,
}));

let acmeSlackBot: WorkspaceSlackBot = {
  configured: true,
  team: { id: "T0ACME", name: "Acme" },
  notifications: true,
  defaultRepository: "acme/relay",
  channels: [
    { id: "C0ENG", name: "eng", private: false, member: true, repository: "acme/api" },
    { id: "C0BUGS", name: "bugs", private: false, member: true },
    { id: "G0INCIDENTS", name: "incidents", private: true, member: true },
    { id: "C0DESIGN", name: "design", private: false, member: false },
    { id: "C0GENERAL", name: "general", private: false, member: false },
  ],
};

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
  stagedTokens(FIXTURE_PERSON.ADA, "cursor/composer-2.5", 37, 3_100_000, 2_600_000, 110_000, null),
  stagedTokens(
    FIXTURE_PERSON.THEO,
    "anthropic/claude-opus-5.5",
    41,
    7_900_000,
    6_800_000,
    160_000,
    3_060_000,
  ),
];

const STAGED_TOKEN_REPOSITORY_SHARES = [
  { repository: "acme/relay", share: 0.53 },
  { repository: "acme/web", share: 0.3 },
  { repository: "acme/api", share: 0.16 },
  { repository: null, share: 0.01 },
] as const;

const STAGED_TOKEN_AGENTS = [
  {
    title: "Fix the relay's reconnect backoff",
    repository: "acme/relay",
    person: FIXTURE_PERSON.MAYA,
    share: 0.234,
  },
  { title: "Usage alerts", repository: "acme/relay", person: FIXTURE_PERSON.ADA, share: 0.14 },
  {
    title: "Move checkout to the new pricing table",
    repository: "acme/web",
    person: FIXTURE_PERSON.MAYA,
    share: 0.127,
  },
  { title: "Flaky export test", repository: "acme/api", person: FIXTURE_PERSON.THEO, share: 0.087 },
  {
    title: "Dark mode for the dashboard",
    repository: "acme/web",
    person: FIXTURE_PERSON.ADA,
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
  const range =
    asked.from !== undefined && asked.to !== undefined
      ? { from: asked.from, to: asked.to }
      : monthRange(asked.month ?? "2026-10");

  return rangeThrough(range, dayOf(new Date(NOW)));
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

function stagedTokensAnswer(range: DayRange): BillingTokensAnswer {
  const days = rangeDays(range);
  const scale = rangeScale(days);

  const rows = STAGED_TOKEN_ROWS.map((row) => ({
    ...row,
    ...scaledCounts(row, scale),
    turns: Math.round(row.turns * scale),
    listPriceMicroUsd:
      row.listPriceMicroUsd === null ? null : Math.round(row.listPriceMicroUsd * scale),
  }));

  const total = {
    inputTokens: rows.reduce((sum, row) => sum + row.inputTokens, 0),
    outputTokens: rows.reduce((sum, row) => sum + row.outputTokens, 0),
    cachedInputTokens: rows.reduce((sum, row) => sum + row.cachedInputTokens, 0),
  };

  return {
    month: range.to.slice(0, 7),
    from: range.from,
    to: range.to,
    months: STAGED_USAGE_MONTHS,
    generatedAt: NOW,
    days: stagedTokenDays(days, rows),
    repositories: STAGED_TOKEN_REPOSITORY_SHARES.map(({ repository, share }) => ({
      repository,
      ...scaledCounts(total, share),
    })),
    agents: STAGED_TOKEN_AGENTS.map(({ title, repository, person, share }, index) => ({
      agentId: `7a1c0e00-0000-4000-8000-00000000001${index}`,
      title,
      repository,
      userId: person.userId,
      ...scaledCounts(total, share),
    })),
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
    { userId: FIXTURE_PERSON.MAYA.userId, ...counts(17, 11) },
    { userId: FIXTURE_PERSON.ADA.userId, ...counts(14, 8) },
    { userId: FIXTURE_PERSON.THEO.userId, ...counts(7, 3) },
  ];

  const at = members.findIndex((each) => each.userId === member);
  const theirs = members[at];
  const shown = theirs ?? counts(38, 21);

  return {
    month: range.to.slice(0, 7),
    from: range.from,
    to: range.to,
    agentsStarted: shown.agentsStarted,
    pullRequestsMerged: shown.pullRequestsMerged,
    generatedAt: NOW,
    calendar: stagedCalendar(at + 1),
    members: theirs === undefined ? members : [theirs],
    repositories: [
      { repository: "acme/relay", ...counts(19, 12) },
      { repository: "acme/web", ...counts(11, 6) },
      { repository: "acme/api", ...counts(7, 3) },
      { repository: null, ...counts(1, 0) },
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
      createdBy: FIXTURE_PERSON.ADA,
      ...kept,
    };
  }

  const { value: _value, ...rest } = was;

  return { ...rest, secret: isSecret, updatedAt: NOW, updatedBy: FIXTURE_PERSON.ADA, ...kept };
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
      repository: "acme/api",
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

const STAGED_SERVER_ADDED = Date.parse("2026-12-03T17:00:00Z");

let customMcpServers: CustomMcpServersAnswer["servers"] = [
  {
    name: "docs-search",
    url: "https://mcp.example.com/mcp",
    auth: CUSTOM_MCP_AUTH.HEADER,
    status: CUSTOM_MCP_STATUS.CONNECTED,
    tools: 12,
    createdAt: STAGED_SERVER_ADDED,
  },
  {
    name: "release-notes",
    url: "https://notes.example.dev/mcp",
    auth: CUSTOM_MCP_AUTH.NONE,
    status: CUSTOM_MCP_STATUS.DRAFT,
    tools: 0,
    createdAt: STAGED_SERVER_ADDED,
  },
  {
    name: "staging-tools",
    url: "https://tools.example.net/mcp",
    auth: CUSTOM_MCP_AUTH.OAUTH,
    status: CUSTOM_MCP_STATUS.SIGN_IN,
    tools: 0,
    createdAt: STAGED_SERVER_ADDED,
  },
  {
    name: "team-wiki",
    url: "https://mcp.example.org/mcp",
    auth: CUSTOM_MCP_AUTH.OAUTH,
    status: CUSTOM_MCP_STATUS.CONNECTED,
    tools: 8,
    createdAt: STAGED_SERVER_ADDED,
  },
];

const STAGED_SERVER_TOOLS = 12;

function stagedCustomMcpAdd(request: CustomMcpAddRequest): CustomMcpAddView {
  const taken = (server: CustomMcpServersAnswer["servers"][number]) =>
    server.name === request.name && server.status !== CUSTOM_MCP_STATUS.DRAFT;

  if (customMcpServers.some(taken)) {
    return { added: false, reason: CUSTOM_MCP_ADD_FAILURE.NAME_TAKEN };
  }

  if (new URL(request.url).hostname.endsWith(".invalid")) {
    return { added: false, reason: CUSTOM_MCP_ADD_FAILURE.UNREACHABLE };
  }

  const oauth = request.auth === CUSTOM_MCP_AUTH.OAUTH;

  customMcpServers = [
    ...customMcpServers.filter((server) => server.name !== request.name),
    {
      name: request.name,
      url: request.url,
      auth: request.auth,
      status: oauth ? CUSTOM_MCP_STATUS.SIGN_IN : CUSTOM_MCP_STATUS.CONNECTED,
      tools: oauth ? 0 : STAGED_SERVER_TOOLS,
      createdAt: STAGED_SERVER_ADDED,
    },
  ].toSorted((one, other) => one.name.localeCompare(other.name, "en"));

  return { added: true, servers: customMcpServers };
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
  [ACT_KIND.HOSTS_PAIRING_READ]: () => ({
    name: "fra-02",
    platform: DEVICE_PLATFORM.LINUX,
    arch: DEVICE_ARCH.X64,
    ip: "203.0.113.24",
    expiresAt: NOW + 15 * MINUTE,
  }),
  [ACT_KIND.SLACK_CONFIG_TOKEN_READ]: () => ({ saved: true }),
  [ACT_KIND.SLACK_MANAGER_APP_LIST]: () => ({
    managers: STAGED_SLACK_MANAGERS,
    channelNames: ["general", "releases", "review-manager"],
  }),
  [ACT_KIND.SLACK_MANAGER_APP_CREATE]: () => ({
    app: null,
    failure: SLACK_MANAGER_APP_FAILURE.TOKEN_REFUSED,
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
      { userId: FIXTURE_PERSON.MAYA.userId, amountMicroUsd: 6_100_000 },
      { userId: FIXTURE_PERSON.ADA.userId, amountMicroUsd: 4_250_000 },
      { userId: FIXTURE_PERSON.THEO.userId, amountMicroUsd: 1_800_000 },
      { userId: null, amountMicroUsd: 250_000 },
    ],
  }),
  [ACT_KIND.WORKSPACE_BILLING_DAILY]: ({ month = "2026-10" }) => stagedBillingDaily(month),
  [ACT_KIND.WORKSPACE_BILLING_BREAKDOWN]: ({ month = "2026-10" }) => ({
    month,
    repositories: [
      { repository: "acme/relay", amountMicroUsd: 6_850_000, sessions: 41, billedMinutes: 1_212 },
      { repository: "acme/web", amountMicroUsd: 3_300_000, sessions: 23, billedMinutes: 604 },
      { repository: "acme/api", amountMicroUsd: 2_000_000, sessions: 12, billedMinutes: 361 },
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
      stagedAgent(3, "Flaky export test", "acme/api", FIXTURE_PERSON.THEO, 1_200_000),
      stagedAgent(4, "Dark mode for the dashboard", "acme/web", FIXTURE_PERSON.ADA, 980_000),
    ],
  }),
  [ACT_KIND.WORKSPACE_BILLING_TOKENS]: (asked) => stagedTokensAnswer(stagedRange(asked)),
  [ACT_KIND.WORKSPACE_BILLING_ACTIVITY]: (asked) =>
    stagedActivityAnswer(stagedRange(asked), asked.userId),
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

const CUSTOM_MCP_ANSWERS: StagedAnswers = {
  [ACT_KIND.CUSTOM_MCP_SERVERS_READ]: () => ({ servers: customMcpServers }),
  [ACT_KIND.CUSTOM_MCP_SERVERS_ADD]: stagedCustomMcpAdd,
  [ACT_KIND.CUSTOM_MCP_SERVERS_SIGN_IN]: ({ name }) => {
    customMcpServers = customMcpServers.map((server) =>
      server.name === name
        ? { ...server, status: CUSTOM_MCP_STATUS.CONNECTED, tools: STAGED_SERVER_TOOLS }
        : server,
    );

    return { started: true };
  },
  [ACT_KIND.CUSTOM_MCP_SERVERS_REMOVE]: ({ name }) => {
    customMcpServers = customMcpServers.filter((server) => server.name !== name);

    return { servers: customMcpServers };
  },
};

export function customMcpActAnswer(
  kind: PortActKind,
  payload: PortActPayload<PortActKind>,
): { readonly answer: PortActResult<PortActKind> } | undefined {
  // SAFETY: the table is keyed by kind, each answer taking that kind's payload and answering its result.
  const answer = CUSTOM_MCP_ANSWERS[kind] as StagedAnswer<PortActKind> | undefined;

  return answer === undefined ? undefined : { answer: answer(payload) };
}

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
          status: PROVIDER_KEY_STATUS.VERIFIED,
          statusAt: NOW - HOUR,
          forAgents: true,
          id: "subscription-chatgpt",
          position: 0,
          email: "dean@acme.dev",
        },
      ],
    },
  },
};

const STAGED_MODELS: AppModels = { [ACCOUNT_ID]: { rows: { models: MODELS } } };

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
    id: FIXTURE_HOST.MAC,
    name: "MacBook Pro",
    platform: DEVICE_PLATFORM.DARWIN,
    userId: ACCOUNT_ID,
    online: true,
    running: [
      { id: SHOT_RUNNING.INVITES, name: "feat(invites): resend an expired invitation", taskId: USAGE_ALERTS.taskId },
      { id: SHOT_RUNNING.EMAIL, name: "fix(email): render the invite email in dark mode", taskId: USAGE_ALERTS.taskId },
    ],
    usage: { cpu: 46, memory: 58 },
  },
  {
    id: FIXTURE_HOST.ONLINE,
    name: "fra-01",
    platform: DEVICE_PLATFORM.LINUX,
    userId: ACCOUNT_ID,
    online: true,
    running: [
      { id: SHOT_RUNNING.EXPORT, name: "fix(billing): retry the nightly export", taskId: USAGE_ALERTS.taskId },
    ],
    usage: { cpu: 23, memory: 34 },
  },
  {
    id: TEAMMATE_MAC,
    name: "Mac Studio",
    platform: DEVICE_PLATFORM.DARWIN,
    userId: FIXTURE_PERSON.THEO.userId,
    online: true,
    running: [
      { id: SHOT_RUNNING.BACKOFF, name: "Fix the relay's reconnect backoff", taskId: USAGE_ALERTS.taskId },
    ],
  },
];

const UNLISTED_AGENT = "7f1c5d9e-4a6b-4b8d-0e2f-5a7c9b1d3e4f";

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

function heldCommands(commands: readonly AllowedCommand[]): AppAllowedCommands {
  return { [ACCOUNT_ID]: { rows: { commands } } };
}

let stagedAllowedCommands = heldCommands(stagedCommands);

function addedByHand(prefix: readonly string[], id: string = crypto.randomUUID()): AllowedCommand {
  return { id, prefix, agentId: null, addedAt: Date.now() };
}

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
  fixtureClient()?.setQueryData(appStateQuery.queryKey, (doc) =>
    doc === undefined ? doc : { ...doc, [LIVE_READ.ALLOWED_COMMANDS]: stagedAllowedCommands },
  );

  return { commands: stagedCommands };
}

const STAGED_GITHUB_TOKEN: AppGitHubTokens = {
  [ACCOUNT_ID]: {
    rows: {
      token: {
        login: "ada",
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
  [WORKSPACE.ACME]: {
    rows: [
      {
        fullName: "theo/acme-scripts",
        addedBy: "Theo Lindqvist",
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

  stagedMemories = { [WORKSPACE.ACME]: { [WORKSPACE_OWN_MEMORIES]: { rows } } };

  return stagedMemories;
}

const STAGED_SKILLS: AppInstalledSkills = { [WORKSPACE.ACME]: { rows: skills(WORKSPACE.ACME) } };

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

const STAGED_SLACK_CHANNELS: AppSlackChannels = {
  [WORKSPACE.ACME]: {
    rows: (acmeSlackBot.channels ?? []).map(({ repository: _repository, ...channel }) => channel),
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

const STAGED_INTEGRATIONS: AppIntegrations = {
  [ACCOUNT_ID]: {
    rows: {
      integrations: integrationStatuses(),
      accounts: INTEGRATION_ACCOUNTS,
      addable: [INTEGRATION_PROVIDER.NOTION, INTEGRATION_PROVIDER.SLACK],
    },
  },
};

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
    [LIVE_READ.WORKSPACE_BILLING]: { [WORKSPACE.ACME]: { rows: STAGED_BILLING_STATUS } },
    [LIVE_READ.WORKSPACE_BILLING_USAGE]: {
      [WORKSPACE.ACME]: { rows: stagedBillingDaily("2026-10") },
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
