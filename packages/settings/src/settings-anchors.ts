import { bySyncSwitch } from "@repo/features/sync-families";
import { EXPERIMENT, type Experiment } from "./experiments.js";

export const SETTINGS_SEARCH_ANCHOR_ATTRIBUTE = "data-search-anchor";

export function searchAnchorProps(id: string) {
  return { [SETTINGS_SEARCH_ANCHOR_ATTRIBUTE]: id } satisfies Record<string, string>;
}

export const SETTINGS_SEARCH_ROW = {
  UPDATES: "updates",
  CHANGELOG: "changelog",
  SIGN_OUT: "sign-out",
  GITHUB_ACCESS: "github-access",
  DELETE_ACCOUNT: "delete-account",
  MICROPHONE: "microphone",
  MEMORY: "memory",
  AGENT_MODEL: "agent-model",
  AGENT_EFFORT: "agent-effort",
  AGENT_FAST: "agent-fast",
  ALWAYS_ALLOWED: "always-allowed",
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
  WORKSPACE_PULL_REQUESTS: "workspace-pull-requests",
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
} as const;

export const EXPERIMENT_ANCHOR = {
  [EXPERIMENT.REWIND_FILES]: "experiment-rewind-files",
  [EXPERIMENT.TURN_CHANGES]: "experiment-turn-changes",
  [EXPERIMENT.REPLY_BUTTONS]: "experiment-reply-buttons",
  [EXPERIMENT.QUIET_TASK_NUDGES]: "experiment-quiet-task-nudges",
  [EXPERIMENT.HOST_VMS]: "experiment-host-vms",
  ...bySyncSwitch((family) => family.anchor),
} as const satisfies Record<Experiment, string>;
