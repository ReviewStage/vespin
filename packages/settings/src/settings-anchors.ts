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
  BILLING_TOKENS: "billing-tokens",
  BILLING_TOKEN_MEMBERS: "billing-token-members",
  BILLING_ACTIVITY: "billing-activity",
  BILLING_ACTIVITY_MEMBERS: "billing-activity-members",
  BILLING_ACTIVITY_REPOSITORIES: "billing-activity-repositories",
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
  [EXPERIMENT.COMPUTER_USE]: "experiment-computer-use",
  [EXPERIMENT.CURSOR]: "experiment-cursor",
  [EXPERIMENT.INBOX_FEED]: "experiment-inbox-feed",
  [EXPERIMENT.HARNESS_SWITCH]: "experiment-harness-switch",
  [EXPERIMENT.GEMINI]: "experiment-gemini",
  [EXPERIMENT.INSTANT_SURFACES]: "experiment-instant-surfaces",
  [EXPERIMENT.UNIFIED_SURFACES]: "experiment-unified-surfaces",
} as const satisfies Record<Experiment, string>;
