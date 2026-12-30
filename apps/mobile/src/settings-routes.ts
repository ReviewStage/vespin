import { FEEDBACK_WORDS } from "@repo/features/feedback";
import { HOST_CONNECT_WORDS } from "@repo/features/host-connect-words";
import { ADD_MACHINE_WORDS, MACHINE_SETTINGS_WORDS } from "@repo/features/machines-settings-words";
import { PUSH_NOTIFICATIONS_TITLE } from "@repo/features/push-device-model";
import { WORKSPACE_URL_WORDS } from "@repo/features/workspace-settings-words";
import { SECTION, SETTINGS_SECTIONS } from "@repo/settings/settings-sections";
import {
  PLANS_AND_KEYS_TITLE,
  SETTINGS_PAGE_TITLE,
  SETTINGS_VIEW,
} from "@repo/settings/settings-views";
import { Record as EffectRecord } from "effect";
import { GITHUB_WORDS } from "./github/github-words.js";

interface SettingsScreen<Name extends string> {
  readonly name: Name;
  readonly title?: string;
}

function screen<const Name extends string>(name: Name, title?: string): SettingsScreen<Name> {
  return title === undefined ? { name } : { name, title };
}

export const SETTINGS_SCREEN = {
  MAIN: screen("index", "Settings"),
  ACCOUNT: screen("account", SETTINGS_PAGE_TITLE[SETTINGS_VIEW.ACCOUNT]),
  PREFERENCES: screen("preferences", SETTINGS_PAGE_TITLE[SETTINGS_VIEW.PREFERENCES]),
  GIT: screen("git", SETTINGS_PAGE_TITLE[SETTINGS_VIEW.GIT]),
  WORKSPACE: screen("workspace", SETTINGS_PAGE_TITLE[SETTINGS_VIEW.WORKSPACE]),
  WORKSPACE_URL: screen("workspace-url", WORKSPACE_URL_WORDS.LABEL),
  BILLING: screen("billing", SETTINGS_PAGE_TITLE[SETTINGS_VIEW.BILLING]),
  MEMBER: screen("member"),
  INVITATION: screen("invitation"),
  GITHUB_ACCOUNT: screen("github-account"),
  GITHUB_REPOSITORIES: screen("github-repositories", GITHUB_WORDS.REPOSITORIES),
  NOTIFICATIONS: screen("notifications", PUSH_NOTIFICATIONS_TITLE),
  AGENTS: screen("agents", SETTINGS_PAGE_TITLE[SETTINGS_VIEW.AGENTS]),
  PLANS_AND_KEYS: screen("plans-and-keys", PLANS_AND_KEYS_TITLE),
  WORKSPACE_API_KEYS: screen(
    "workspace-api-keys",
    SETTINGS_SECTIONS[SECTION.WORKSPACE_API_KEYS].label,
  ),
  VOICE: screen("voice"),
  CONNECTED_ACCOUNTS: screen(
    "connected-accounts",
    SETTINGS_PAGE_TITLE[SETTINGS_VIEW.CONNECTED_ACCOUNTS],
  ),
  INTEGRATION: screen("integration"),
  CUSTOM_MCP_SERVER: screen("custom-mcp-server"),
  MACHINES: screen("machines", SETTINGS_PAGE_TITLE[SETTINGS_VIEW.HOSTS]),
  MACHINE: screen("machine"),
  MACHINE_APPS: screen("machine-apps", MACHINE_SETTINGS_WORDS.ALLOWED_APPS),
  MACHINE_ADD: screen("machine-add", ADD_MACHINE_WORDS.TITLE),
  MACHINE_CONNECT: screen("machine-connect", HOST_CONNECT_WORDS.TITLE),
  SKILLS: screen("skills", SETTINGS_PAGE_TITLE[SETTINGS_VIEW.SKILLS]),
  SKILL: screen("skill"),
  SKILL_EDIT: screen("skill-edit"),
  MCP: screen("mcp", SETTINGS_PAGE_TITLE[SETTINGS_VIEW.MCP]),
  MCP_APP: screen("mcp-app"),
  MCP_CONNECT: screen("mcp-connect"),
  CLOUD_ENVIRONMENT: screen("cloud-environment", SETTINGS_PAGE_TITLE[SETTINGS_VIEW.ENVIRONMENT]),
  SCRIPT: screen("script"),
  VARIABLE: screen("variable"),
  MEMORY: screen("memory", SETTINGS_PAGE_TITLE[SETTINGS_VIEW.MEMORY]),
  MEMORY_EDIT: screen("memory-edit"),
  EXPERIMENTAL: screen("experimental", SETTINGS_PAGE_TITLE[SETTINGS_VIEW.EXPERIMENTAL]),
  ABOUT: screen("about", SETTINGS_PAGE_TITLE[SETTINGS_VIEW.ABOUT]),
  FEEDBACK: screen("feedback", FEEDBACK_WORDS.TITLE),
} as const;

export const SETTINGS_ROUTE = {
  ...EffectRecord.map(SETTINGS_SCREEN, ({ name }) => `/settings/${name}` as const),
  MAIN: "/settings",
  GITHUB_TOKEN: "/github-token",
  INVITE_PEOPLE: "/invite-people",
} as const;

export type SettingsRoute = (typeof SETTINGS_ROUTE)[keyof typeof SETTINGS_ROUTE];
