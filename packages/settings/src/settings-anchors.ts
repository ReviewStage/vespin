import { CLOUD_ENVIRONMENT_HEAD } from "@repo/features/cloud-environment-words";
import { MACHINE_SETTINGS_WORDS } from "@repo/features/machines-settings-words";
import { bySyncSwitch } from "@repo/features/sync-families";
import { NEW_WORKSPACE_WORDS, WORKSPACE_URL_WORDS } from "@repo/features/workspace-settings-words";
import { WORKSPACE_ROLE } from "@repo/features/workspace-wire";
import { EXPERIMENT, type Experiment } from "./experiments.js";
import { MACHINE_COMMAND_MODE_OPTIONS } from "./machine-commands.js";
import {
  SETTING_TIER,
  SETTINGS_PAGE,
  type SettingOption,
  type SettingsPage,
  type SettingTier,
} from "./schema-types.js";

export const SETTINGS_SEARCH_ANCHOR_ATTRIBUTE = "data-search-anchor";

export function searchAnchorProps(id: string) {
  return { [SETTINGS_SEARCH_ANCHOR_ATTRIBUTE]: id } satisfies Record<string, string>;
}

export const SETTINGS_SEARCH_ROW = {
  UPDATES: "updates",
  CHANGELOG: "changelog",
  IOS_APP: "ios-app",
  SIGN_OUT: "sign-out",
  GITHUB_ACCESS: "github-access",
  GITHUB_WAKES: "github-wakes",
  DELETE_ACCOUNT: "delete-account",
  MICROPHONE: "microphone",
  MEMORY: "memory",
  AGENT_MODEL: "agent-model",
  AGENT_EFFORT: "agent-effort",
  AGENT_FAST: "agent-fast",
  PLAN_USAGE: "plan-usage",
  API_KEY_ANTHROPIC: "api-key-anthropic",
  API_KEY_OPENAI: "api-key-openai",
  API_KEY_CURSOR: "api-key-cursor",
  API_KEY_GOOGLE: "api-key-google",
  ADD_SKILL: "add-skill",
  MCP_CLIENTS: "mcp-clients",
  CUSTOM_MCP_SERVERS: "custom-mcp-servers",
  MCP_CONNECT: "mcp-connect",
  CLI_INSTALL: "cli-install",
  CLI_SIGN_IN: "cli-sign-in",
  ADD_HOSTS: "add-hosts",
  HOSTS: "hosts-list",
  SKILLS_PERSONAL: "skills-personal",
  WORKSPACE_RENAME: "workspace-rename",
  WORKSPACE_SLUG: "workspace-slug",
  EXPERIMENTS_WORKSPACE: "experiments-workspace",
  EXPERIMENTS_ACCOUNT: "experiments-account",
  BILLING_USAGE: "billing-usage",
  BILLING_MEMBERS: "billing-members",
  BILLING_DAILY: "billing-daily",
  BILLING_REPOSITORIES: "billing-repositories",
  BILLING_AGENTS: "billing-agents",
  USAGE_OVERVIEW: "usage-overview",
  USAGE_BREAKDOWN: "usage-breakdown",
  USAGE_ACTIVITY: "usage-activity",
  BILLING_OWN: "billing-own",
  BILLING_STATUS: "billing-status",
  ENVIRONMENT_SANDBOX: "environment-sandbox",
  ENVIRONMENT_VARIABLES: "environment-variables",
  ENVIRONMENT_INSTALL: "environment-install",
  ENVIRONMENT_SETUP: "environment-setup",
  ENVIRONMENT_RUN_ACTIONS: "environment-run-actions",
  MACHINE_DEFAULT: "machine-default",
  MACHINE_COMMANDS: "machine-commands",
  MACHINE_APPS: "machine-apps",
} as const;

export const EXPERIMENT_ANCHOR = {
  [EXPERIMENT.QUIET_TASK_NUDGES]: "experiment-quiet-task-nudges",
  [EXPERIMENT.INBOX_VIEWS]: "experiment-inbox-views",
  [EXPERIMENT.SANDBOX_INSTABOX]: "experiment-sandbox-instabox",
  [EXPERIMENT.CHIEF_OF_STAFF_ROUNDS]: "experiment-chief-of-staff-rounds",
  [EXPERIMENT.SUGGESTED_REPLIES]: "experiment-suggested-replies",
  ...bySyncSwitch((family) => family.anchor),
} as const satisfies Record<Experiment, string>;

type SettingsSearchRow = (typeof SETTINGS_SEARCH_ROW)[keyof typeof SETTINGS_SEARCH_ROW];

export type ManagingRole = typeof WORKSPACE_ROLE.OWNER | typeof WORKSPACE_ROLE.ADMIN;

export interface AnchoredSetting {
  readonly label: string;
  readonly page: SettingsPage;
  readonly tier: SettingTier;
  readonly role?: ManagingRole;
  readonly anchor?: SettingsSearchRow;
  readonly handOff?: string;
  readonly options?: readonly SettingOption[];
}

export const ANCHORED_SETTING = {
  [SETTINGS_SEARCH_ROW.WORKSPACE_RENAME]: {
    label: NEW_WORKSPACE_WORDS.NAME,
    page: SETTINGS_PAGE.WORKSPACE,
    tier: SETTING_TIER.ASK,
    role: WORKSPACE_ROLE.ADMIN,
  },
  [SETTINGS_SEARCH_ROW.WORKSPACE_SLUG]: {
    label: WORKSPACE_URL_WORDS.LABEL,
    page: SETTINGS_PAGE.WORKSPACE,
    tier: SETTING_TIER.ASK,
    role: WORKSPACE_ROLE.OWNER,
  },
  [SETTINGS_SEARCH_ROW.ENVIRONMENT_SANDBOX]: {
    label: `${CLOUD_ENVIRONMENT_HEAD.SANDBOX} size`,
    page: SETTINGS_PAGE.ENVIRONMENT,
    tier: SETTING_TIER.ASK,
    role: WORKSPACE_ROLE.ADMIN,
  },
  [SETTINGS_SEARCH_ROW.AGENT_MODEL]: {
    label: "Default model",
    page: SETTINGS_PAGE.AGENTS,
    tier: SETTING_TIER.ASK,
  },
  [SETTINGS_SEARCH_ROW.AGENT_EFFORT]: {
    label: "Default effort",
    page: SETTINGS_PAGE.AGENTS,
    tier: SETTING_TIER.ASK,
  },
  [SETTINGS_SEARCH_ROW.AGENT_FAST]: {
    label: "Fast mode",
    page: SETTINGS_PAGE.AGENTS,
    tier: SETTING_TIER.ASK,
  },
  [SETTINGS_SEARCH_ROW.PLAN_USAGE]: {
    label: "Plan usage",
    page: SETTINGS_PAGE.AGENTS,
    tier: SETTING_TIER.NEVER,
    anchor: SETTINGS_SEARCH_ROW.API_KEY_ANTHROPIC,
  },
  [SETTINGS_SEARCH_ROW.ENVIRONMENT_VARIABLES]: {
    label: "Cloud environment variables",
    page: SETTINGS_PAGE.ENVIRONMENT,
    tier: SETTING_TIER.CLICK_ELSEWHERE,
    role: WORKSPACE_ROLE.ADMIN,
    handOff: "Add cloud environment variables",
  },
  [SETTINGS_SEARCH_ROW.MACHINE_DEFAULT]: {
    label: "Default machine",
    page: SETTINGS_PAGE.HOSTS,
    tier: SETTING_TIER.CLICK_ELSEWHERE,
    handOff: "Choose where commands run",
  },
  [SETTINGS_SEARCH_ROW.MACHINE_COMMANDS]: {
    label: MACHINE_SETTINGS_WORDS.COMMANDS,
    page: SETTINGS_PAGE.HOSTS,
    tier: SETTING_TIER.ASK,
    anchor: SETTINGS_SEARCH_ROW.HOSTS,
    options: MACHINE_COMMAND_MODE_OPTIONS,
  },
  [SETTINGS_SEARCH_ROW.MACHINE_APPS]: {
    label: "Computer use apps",
    page: SETTINGS_PAGE.HOSTS,
    tier: SETTING_TIER.CLICK_ELSEWHERE,
    anchor: SETTINGS_SEARCH_ROW.HOSTS,
    handOff: "Choose the apps agents may use",
  },
  [SETTINGS_SEARCH_ROW.API_KEY_ANTHROPIC]: {
    label: "Claude key or plan",
    page: SETTINGS_PAGE.AGENTS,
    tier: SETTING_TIER.CLICK_ELSEWHERE,
  },
  [SETTINGS_SEARCH_ROW.API_KEY_OPENAI]: {
    label: "Codex key or plan",
    page: SETTINGS_PAGE.AGENTS,
    tier: SETTING_TIER.CLICK_ELSEWHERE,
  },
  [SETTINGS_SEARCH_ROW.API_KEY_CURSOR]: {
    label: "Grok Build key",
    page: SETTINGS_PAGE.AGENTS,
    tier: SETTING_TIER.CLICK_ELSEWHERE,
  },
  [SETTINGS_SEARCH_ROW.API_KEY_GOOGLE]: {
    label: "Gemini key or plan",
    page: SETTINGS_PAGE.AGENTS,
    tier: SETTING_TIER.CLICK_ELSEWHERE,
  },
  [SETTINGS_SEARCH_ROW.DELETE_ACCOUNT]: {
    label: "Delete account",
    page: SETTINGS_PAGE.ACCOUNT,
    tier: SETTING_TIER.NEVER,
  },
  [SETTINGS_SEARCH_ROW.SIGN_OUT]: {
    label: "Sign out",
    page: SETTINGS_PAGE.ACCOUNT,
    tier: SETTING_TIER.NEVER,
  },
  [SETTINGS_SEARCH_ROW.BILLING_STATUS]: {
    label: "Billing",
    page: SETTINGS_PAGE.BILLING,
    tier: SETTING_TIER.NEVER,
  },
} as const satisfies Partial<Record<SettingsSearchRow, AnchoredSetting>>;
