import { CLOUD_ENVIRONMENT_HEAD } from "@repo/features/cloud-environment-words";
import { MACHINES_WORDS } from "@repo/features/machines-settings-words";
import { SKILLS_LINE, workspaceGroupTitle } from "@repo/features/skills-settings-words";
import { managesWorkspace } from "@repo/features/workspace-role";
import type { Workspace } from "@repo/features/workspace-wire";
import { EXPERIMENTAL_WORDS } from "@repo/settings/experimental-page";
import { SETTINGS_SEARCH_ROW } from "@repo/settings/settings-anchors";
import { SETTINGS_SECTION, SETTINGS_VIEW, type SettingsView } from "@repo/settings/settings-views";
import {
  CHAPTERS_GROUP_TITLE,
  FILES_CHANGED_GROUP_TITLE,
  WRITING_GROUP_TITLE,
} from "@repo/settings/shortcuts";
import { ReplayMask } from "@repo/ui/session-replay-marks";
import type { ReactNode } from "react";
import type { SettingsSearchEntry, SettingsSearchInput } from "../settings-search.js";
import { CUSTOM_MCP_WORDS } from "./custom-mcp-form.js";
import { WORKSPACE_CONNECTIONS } from "./pages.js";

const SECTION_FOUND = {
  HEAD: "head",
  ROWS: "rows",
  PAGE: "page",
} as const;

const SECTION_ROWS = {
  SCHEMA: "schema",
  SHORTCUTS: "shortcuts",
  INTEGRATIONS: "integrations",
} as const;

type SectionRows = (typeof SECTION_ROWS)[keyof typeof SECTION_ROWS];

interface SectionWords {
  readonly text: string;
  readonly maskedFrom?: number;
}

interface HeadSectionBase {
  readonly found: typeof SECTION_FOUND.HEAD;
  readonly page: SettingsView;
  readonly label?: string;
  readonly words: string;
  readonly drawn: (input: SettingsSearchInput) => boolean;
}

interface FixedHeadSection extends HeadSectionBase {
  readonly head: string;
  readonly headFor?: undefined;
}

interface WorkspaceHeadSection extends HeadSectionBase {
  readonly head?: undefined;
  readonly headFor: (workspace: Workspace) => SectionWords;
}

type HeadSection = FixedHeadSection | WorkspaceHeadSection;

interface RowsSection {
  readonly found: typeof SECTION_FOUND.ROWS;
  readonly rows: SectionRows;
  readonly head?: string;
}

interface PageSection {
  readonly found: typeof SECTION_FOUND.PAGE;
  readonly head: string;
}

type SectionDeclaration = HeadSection | RowsSection | PageSection;

const CLOUD_WORDS = "cloud sandbox";

const EXPERIMENTS_WORKSPACE_LABEL = EXPERIMENTAL_WORDS.WORKSPACE_TITLE;

function workspaceShown(input: SettingsSearchInput): boolean {
  return input.workspace !== undefined;
}

function workspaceManaged(input: SettingsSearchInput): boolean {
  return input.workspace !== undefined && managesWorkspace(input.workspace);
}

function billingShown(input: SettingsSearchInput): boolean {
  return billingOn(input) && workspaceManaged(input);
}

function ownBillingShown(input: SettingsSearchInput): boolean {
  return billingOn(input) && input.workspace !== undefined && !managesWorkspace(input.workspace);
}

function billingOn(input: SettingsSearchInput): boolean {
  return workspaceShown(input) && input.billing === true;
}

function accountDrawn(input: SettingsSearchInput): boolean {
  return input.accountDrawn;
}

export const SECTION = {
  MEMBERS: SETTINGS_SECTION.MEMBERS,
  WORKSPACE_CONNECTIONS: SETTINGS_SECTION.GITHUB_REPOSITORIES,
  GITHUB_ACCOUNTS: "workspace-github-accounts",
  SLACK_CHANNELS: "workspace-slack-channels",
  USAGE_OVERVIEW: SETTINGS_SEARCH_ROW.USAGE_OVERVIEW,
  USAGE_TOKENS_BY_DAY: SETTINGS_SEARCH_ROW.USAGE_TOKENS_BY_DAY,
  USAGE_TOKENS: SETTINGS_SEARCH_ROW.USAGE_TOKENS,
  USAGE_TOKEN_MEMBERS: SETTINGS_SEARCH_ROW.USAGE_TOKEN_MEMBERS,
  USAGE_TOKEN_REPOSITORIES: SETTINGS_SEARCH_ROW.USAGE_TOKEN_REPOSITORIES,
  USAGE_TOKEN_AGENTS: SETTINGS_SEARCH_ROW.USAGE_TOKEN_AGENTS,
  USAGE_ACTIVITY: SETTINGS_SEARCH_ROW.USAGE_ACTIVITY,
  USAGE_ACTIVITY_MEMBERS: SETTINGS_SEARCH_ROW.USAGE_ACTIVITY_MEMBERS,
  USAGE_ACTIVITY_REPOSITORIES: SETTINGS_SEARCH_ROW.USAGE_ACTIVITY_REPOSITORIES,
  BILLING_USAGE: SETTINGS_SEARCH_ROW.BILLING_USAGE,
  BILLING_MEMBERS: SETTINGS_SEARCH_ROW.BILLING_MEMBERS,
  BILLING_DAILY: SETTINGS_SEARCH_ROW.BILLING_DAILY,
  BILLING_REPOSITORIES: SETTINGS_SEARCH_ROW.BILLING_REPOSITORIES,
  BILLING_AGENTS: SETTINGS_SEARCH_ROW.BILLING_AGENTS,
  BILLING_OWN: SETTINGS_SEARCH_ROW.BILLING_OWN,
  BILLING_STATUS: SETTINGS_SEARCH_ROW.BILLING_STATUS,
  ENVIRONMENT_SANDBOX: SETTINGS_SEARCH_ROW.ENVIRONMENT_SANDBOX,
  ENVIRONMENT_VARIABLES: SETTINGS_SEARCH_ROW.ENVIRONMENT_VARIABLES,
  ENVIRONMENT_INSTALL: SETTINGS_SEARCH_ROW.ENVIRONMENT_INSTALL,
  ENVIRONMENT_SETUP: SETTINGS_SEARCH_ROW.ENVIRONMENT_SETUP,
  ENVIRONMENT_RUN_ACTIONS: SETTINGS_SEARCH_ROW.ENVIRONMENT_RUN_ACTIONS,
  ADD_HOSTS: SETTINGS_SEARCH_ROW.ADD_HOSTS,
  HOSTS: SETTINGS_SEARCH_ROW.HOSTS,
  MCP_CLIENTS: SETTINGS_SEARCH_ROW.MCP_CLIENTS,
  CLI_SIGN_IN: SETTINGS_SEARCH_ROW.CLI_SIGN_IN,
  SKILLS_FIRST: SETTINGS_SEARCH_ROW.ADD_SKILL,
  SKILLS_PERSONAL: SETTINGS_SEARCH_ROW.SKILLS_PERSONAL,
  EXPERIMENTS_WORKSPACE: SETTINGS_SEARCH_ROW.EXPERIMENTS_WORKSPACE,
  EXPERIMENTS_ACCOUNT: SETTINGS_SEARCH_ROW.EXPERIMENTS_ACCOUNT,
  PREFERENCES_GENERAL: "preferences-general",
  PREFERENCES_AGENTS: "preferences-agents",
  PRIVACY: "privacy",
  NEW_AGENTS: "new-agents",
  ALWAYS_ALLOWED: SETTINGS_SEARCH_ROW.ALWAYS_ALLOWED,
  PERMISSIONS: "permissions",
  NOTIFICATIONS: "notifications",
  YOUR_SOUNDS: "your-sounds",
  APPEARANCE_GROUP: "appearance-group",
  INTEGRATIONS_GROUP: "integrations-group",
  CUSTOM_MCP_SERVERS: SETTINGS_SEARCH_ROW.CUSTOM_MCP_SERVERS,
  INTEGRATION_ACCOUNTS: "integration-accounts",
  ABOUT_UPDATES: "about-updates",
  SHORTCUTS_GROUP: "shortcuts-group",
  SHORTCUTS_WRITING: "shortcuts-writing",
  SHORTCUTS_FILES_CHANGED: "shortcuts-files-changed",
  SHORTCUTS_CHAPTERS: "shortcuts-chapters",
} as const;

type SettingsSectionKey = (typeof SECTION)[keyof typeof SECTION];

const SETTINGS_SECTIONS = {
  [SECTION.PREFERENCES_GENERAL]: {
    found: SECTION_FOUND.ROWS,
    rows: SECTION_ROWS.SCHEMA,
    head: "General",
  },
  [SECTION.PREFERENCES_AGENTS]: {
    found: SECTION_FOUND.ROWS,
    rows: SECTION_ROWS.SCHEMA,
    head: "Agents",
  },
  [SECTION.PRIVACY]: {
    found: SECTION_FOUND.ROWS,
    rows: SECTION_ROWS.SCHEMA,
    head: "Privacy",
  },
  [SECTION.NOTIFICATIONS]: {
    found: SECTION_FOUND.ROWS,
    rows: SECTION_ROWS.SCHEMA,
    head: "Notifications",
  },
  [SECTION.YOUR_SOUNDS]: {
    found: SECTION_FOUND.PAGE,
    head: "Your sounds",
  },
  [SECTION.MEMBERS]: {
    found: SECTION_FOUND.HEAD,
    page: SETTINGS_VIEW.WORKSPACE,
    head: "Members",
    words: "people team remove role",
    drawn: workspaceShown,
  },
  [SECTION.WORKSPACE_CONNECTIONS]: {
    found: SECTION_FOUND.HEAD,
    page: SETTINGS_VIEW.WORKSPACE,
    head: WORKSPACE_CONNECTIONS,
    words: "integrations GitHub repositories connect choose manage disconnect organization",
    drawn: workspaceShown,
  },
  [SECTION.GITHUB_ACCOUNTS]: {
    found: SECTION_FOUND.PAGE,
    head: "Accounts and repositories",
  },
  [SECTION.SLACK_CHANNELS]: {
    found: SECTION_FOUND.PAGE,
    head: "Channels",
  },
  [SECTION.USAGE_OVERVIEW]: {
    found: SECTION_FOUND.HEAD,
    page: SETTINGS_VIEW.USAGE,
    head: "Overview",
    words:
      "usage overview month picker past months history tokens agents started pull requests merged prs cache hit rate change",
    drawn: workspaceShown,
  },
  [SECTION.USAGE_TOKENS_BY_DAY]: {
    found: SECTION_FOUND.HEAD,
    page: SETTINGS_VIEW.USAGE,
    head: "Tokens by day",
    words: "usage tokens by day daily chart graph models trend",
    drawn: workspaceShown,
  },
  [SECTION.USAGE_TOKENS]: {
    found: SECTION_FOUND.HEAD,
    page: SETTINGS_VIEW.USAGE,
    head: "Tokens by model",
    words: "usage tokens by model models input output cached turns llm ai this month",
    drawn: workspaceShown,
  },
  [SECTION.USAGE_TOKEN_MEMBERS]: {
    found: SECTION_FOUND.HEAD,
    page: SETTINGS_VIEW.USAGE,
    head: "Tokens by member",
    words: "usage tokens by member members people team who input output turns",
    drawn: workspaceManaged,
  },
  [SECTION.USAGE_TOKEN_REPOSITORIES]: {
    found: SECTION_FOUND.HEAD,
    page: SETTINGS_VIEW.USAGE,
    head: "Tokens by repository",
    words: "usage tokens by repository repositories repo projects input output cached",
    drawn: workspaceShown,
  },
  [SECTION.USAGE_TOKEN_AGENTS]: {
    found: SECTION_FOUND.HEAD,
    page: SETTINGS_VIEW.USAGE,
    head: "Top agents",
    words: "usage top agents most tokens heaviest agent tasks input output",
    drawn: workspaceShown,
  },
  [SECTION.USAGE_ACTIVITY]: {
    found: SECTION_FOUND.HEAD,
    page: SETTINGS_VIEW.USAGE,
    head: "Activity",
    words:
      "usage activity calendar heatmap contributions year agents started per day streak week by week",
    drawn: workspaceShown,
  },
  [SECTION.USAGE_ACTIVITY_MEMBERS]: {
    found: SECTION_FOUND.HEAD,
    page: SETTINGS_VIEW.USAGE,
    head: "Activity by member",
    words: "usage activity by member members people agents started pull requests merged prs",
    drawn: workspaceManaged,
  },
  [SECTION.USAGE_ACTIVITY_REPOSITORIES]: {
    found: SECTION_FOUND.HEAD,
    page: SETTINGS_VIEW.USAGE,
    head: "Activity by repository",
    words: "usage activity by repository repositories repo agents started pull requests merged prs",
    drawn: workspaceShown,
  },
  [SECTION.BILLING_USAGE]: {
    found: SECTION_FOUND.HEAD,
    page: SETTINGS_VIEW.BILLING,
    head: "Usage",
    words: "billing usage this month sandbox included free allowance owed cost spend",
    drawn: billingShown,
  },
  [SECTION.BILLING_DAILY]: {
    found: SECTION_FOUND.HEAD,
    page: SETTINGS_VIEW.BILLING,
    head: "Usage by day",
    words: "billing usage by day daily chart month history past months spend cost graph",
    drawn: billingOn,
  },
  [SECTION.BILLING_REPOSITORIES]: {
    found: SECTION_FOUND.HEAD,
    page: SETTINGS_VIEW.BILLING,
    head: "Usage by repository",
    words: "billing usage by repository repositories repo project cost spend sessions minutes",
    drawn: billingOn,
  },
  [SECTION.BILLING_AGENTS]: {
    found: SECTION_FOUND.HEAD,
    page: SETTINGS_VIEW.BILLING,
    head: "Top agents",
    words: "billing usage top agents most costly expensive agent cost spend sessions minutes",
    drawn: billingOn,
  },
  [SECTION.BILLING_MEMBERS]: {
    found: SECTION_FOUND.HEAD,
    page: SETTINGS_VIEW.BILLING,
    head: "Usage by member",
    words: "billing usage by member members people team who spend cost this month breakdown",
    drawn: billingShown,
  },
  [SECTION.BILLING_OWN]: {
    found: SECTION_FOUND.HEAD,
    page: SETTINGS_VIEW.BILLING,
    head: "Your usage",
    words: "billing usage my own this month cost spend cloud agents",
    drawn: ownBillingShown,
  },
  [SECTION.BILLING_STATUS]: {
    found: SECTION_FOUND.HEAD,
    page: SETTINGS_VIEW.BILLING,
    head: "Payment",
    words: "billing set up manage card payment invoices stripe portal failed blocked",
    drawn: billingShown,
  },
  [SECTION.ENVIRONMENT_SANDBOX]: {
    found: SECTION_FOUND.HEAD,
    page: SETTINGS_VIEW.ENVIRONMENT,
    head: CLOUD_ENVIRONMENT_HEAD.SANDBOX,
    words: `sandbox size vcpus cpu cores memory ram gb machine larger bigger faster ${CLOUD_WORDS}`,
    drawn: workspaceShown,
  },
  [SECTION.ENVIRONMENT_VARIABLES]: {
    found: SECTION_FOUND.HEAD,
    page: SETTINGS_VIEW.ENVIRONMENT,
    head: CLOUD_ENVIRONMENT_HEAD.VARIABLES,
    words: `environment variables env vars secrets ${CLOUD_WORDS}`,
    drawn: workspaceShown,
  },
  [SECTION.ENVIRONMENT_INSTALL]: {
    found: SECTION_FOUND.HEAD,
    page: SETTINGS_VIEW.ENVIRONMENT,
    head: CLOUD_ENVIRONMENT_HEAD.INSTALL,
    words: `install script sudo apt packages tools ${CLOUD_WORDS}`,
    drawn: workspaceShown,
  },
  [SECTION.ENVIRONMENT_SETUP]: {
    found: SECTION_FOUND.HEAD,
    page: SETTINGS_VIEW.ENVIRONMENT,
    head: CLOUD_ENVIRONMENT_HEAD.SETUP,
    words: `setup script repository checkout ${CLOUD_WORDS}`,
    drawn: workspaceShown,
  },
  [SECTION.ENVIRONMENT_RUN_ACTIONS]: {
    found: SECTION_FOUND.HEAD,
    page: SETTINGS_VIEW.ENVIRONMENT,
    head: "Run actions",
    words: `run action command run menu run button terminal ${CLOUD_WORDS}`,
    drawn: workspaceShown,
  },
  [SECTION.NEW_AGENTS]: {
    found: SECTION_FOUND.ROWS,
    rows: SECTION_ROWS.SCHEMA,
    head: "New agents",
  },
  [SECTION.ALWAYS_ALLOWED]: {
    found: SECTION_FOUND.HEAD,
    page: SETTINGS_VIEW.AGENTS,
    head: "Always allowed",
    words:
      "always allow allowlist allowed commands permissions approval ask run without asking shell bash claude code",
    drawn: accountDrawn,
  },
  [SECTION.PERMISSIONS]: {
    found: SECTION_FOUND.PAGE,
    head: "Permissions",
  },
  [SECTION.ADD_HOSTS]: {
    found: SECTION_FOUND.HEAD,
    page: SETTINGS_VIEW.HOSTS,
    head: "Add a machine",
    words: "machines machine hosts host server linux mac install vespin-host",
    drawn: accountDrawn,
  },
  [SECTION.HOSTS]: {
    found: SECTION_FOUND.HEAD,
    page: SETTINGS_VIEW.HOSTS,
    head: MACHINES_WORDS.TITLE,
    words:
      "machines machine hosts host connected list agents terminal commands run computer use apps always allow allowed never ask every time remove",
    drawn: accountDrawn,
  },
  [SECTION.INTEGRATIONS_GROUP]: {
    found: SECTION_FOUND.ROWS,
    rows: SECTION_ROWS.INTEGRATIONS,
  },
  [SECTION.CUSTOM_MCP_SERVERS]: {
    found: SECTION_FOUND.HEAD,
    page: SETTINGS_VIEW.INTEGRATIONS,
    head: CUSTOM_MCP_WORDS.SECTION,
    words: "custom mcp server servers remote url add header api key authorization tools own",
    drawn: (input) => input.accountDrawn,
  },
  [SECTION.INTEGRATION_ACCOUNTS]: {
    found: SECTION_FOUND.ROWS,
    rows: SECTION_ROWS.INTEGRATIONS,
  },
  [SECTION.MCP_CLIENTS]: {
    found: SECTION_FOUND.HEAD,
    page: SETTINGS_VIEW.MCP,
    head: "MCP",
    label: "Connected apps",
    words: "mcp server clients oauth allowed agents with access revoke disconnect external outside",
    drawn: accountDrawn,
  },
  [SECTION.CLI_SIGN_IN]: {
    found: SECTION_FOUND.HEAD,
    page: SETTINGS_VIEW.MCP,
    head: "CLI",
    label: "CLI sign-in",
    words:
      "sign in from your terminal signed in command-line tool vespin login sign out everywhere logout",
    drawn: accountDrawn,
  },
  [SECTION.SKILLS_FIRST]: {
    found: SECTION_FOUND.HEAD,
    page: SETTINGS_VIEW.SKILLS,
    headFor: (workspace) =>
      workspace.personal === true
        ? { text: SKILLS_LINE.PERSONAL }
        : { text: workspaceGroupTitle(workspace), maskedFrom: 0 },
    label: SKILLS_LINE.NEW_SKILL,
    words: "skills skill new create edit paste github SKILL.md instructions agents",
    drawn: workspaceShown,
  },
  [SECTION.SKILLS_PERSONAL]: {
    found: SECTION_FOUND.HEAD,
    page: SETTINGS_VIEW.SKILLS,
    head: SKILLS_LINE.PERSONAL,
    words: "skills skill personal mine just me",
    drawn: (input) => input.workspace !== undefined && input.workspace.personal !== true,
  },
  [SECTION.APPEARANCE_GROUP]: {
    found: SECTION_FOUND.ROWS,
    rows: SECTION_ROWS.SCHEMA,
  },
  [SECTION.EXPERIMENTS_WORKSPACE]: {
    found: SECTION_FOUND.HEAD,
    page: SETTINGS_VIEW.EXPERIMENTAL,
    headFor: (workspace) => ({
      text: `${EXPERIMENTS_WORKSPACE_LABEL}${workspace.name}`,
      maskedFrom: EXPERIMENTS_WORKSPACE_LABEL.length,
    }),
    words: "workspace team everyone members admins experiments",
    drawn: (input) => input.accountDrawn && workspaceShown(input),
  },
  [SECTION.EXPERIMENTS_ACCOUNT]: {
    found: SECTION_FOUND.HEAD,
    page: SETTINGS_VIEW.EXPERIMENTAL,
    head: EXPERIMENTAL_WORDS.ACCOUNT_TITLE,
    words: "personal only me mine account experiments",
    drawn: accountDrawn,
  },
  [SECTION.ABOUT_UPDATES]: {
    found: SECTION_FOUND.PAGE,
    head: "Updates",
  },
  [SECTION.SHORTCUTS_GROUP]: {
    found: SECTION_FOUND.ROWS,
    rows: SECTION_ROWS.SHORTCUTS,
  },
  [SECTION.SHORTCUTS_WRITING]: {
    found: SECTION_FOUND.ROWS,
    rows: SECTION_ROWS.SHORTCUTS,
    head: WRITING_GROUP_TITLE,
  },
  [SECTION.SHORTCUTS_FILES_CHANGED]: {
    found: SECTION_FOUND.ROWS,
    rows: SECTION_ROWS.SHORTCUTS,
    head: FILES_CHANGED_GROUP_TITLE,
  },
  [SECTION.SHORTCUTS_CHAPTERS]: {
    found: SECTION_FOUND.ROWS,
    rows: SECTION_ROWS.SHORTCUTS,
    head: CHAPTERS_GROUP_TITLE,
  },
} as const satisfies Record<SettingsSectionKey, SectionDeclaration>;

type Sections = typeof SETTINGS_SECTIONS;

interface SectionNaming {
  readonly workspace?: Workspace;
  readonly group?: string | undefined;
}

type HeadArguments<Key extends SettingsSectionKey> = Sections[Key] extends {
  readonly headFor: (workspace: Workspace) => SectionWords;
}
  ? [naming: { readonly workspace: Workspace }]
  : Sections[Key] extends { readonly head: string }
    ? []
    : [naming: { readonly group: string | undefined }];

export interface SettingsSectionHeadProps {
  readonly title: ReactNode;
  readonly anchor?: string;
}

const NO_NAMING: SectionNaming = {};

function drawnWords(words: SectionWords): ReactNode {
  if (words.maskedFrom === undefined) return words.text;

  return (
    <>
      {words.text.slice(0, words.maskedFrom)}
      <ReplayMask>{words.text.slice(words.maskedFrom)}</ReplayMask>
    </>
  );
}

function headWords(section: HeadSection, workspace: Workspace | undefined): SectionWords {
  if (section.headFor === undefined) return { text: section.head };

  if (workspace === undefined) throw new Error("A workspace's section is named without one");

  return section.headFor(workspace);
}

export function settingsSectionHead<Key extends SettingsSectionKey>(
  key: Key,
  ...given: HeadArguments<Key>
): SettingsSectionHeadProps;
export function settingsSectionHead(
  key: SettingsSectionKey,
  naming: SectionNaming = NO_NAMING,
): SettingsSectionHeadProps {
  const section: SectionDeclaration = SETTINGS_SECTIONS[key];

  if (section.found !== SECTION_FOUND.HEAD) return { title: section.head ?? naming.group };

  return { title: drawnWords(headWords(section, naming.workspace)), anchor: key };
}

export function settingsSectionDrawn(key: SettingsSectionKey, input: SettingsSearchInput): boolean {
  const section: SectionDeclaration = SETTINGS_SECTIONS[key];

  return section.found !== SECTION_FOUND.HEAD || section.drawn(input);
}

export function settingsSectionEntries(input: SettingsSearchInput): readonly SettingsSearchEntry[] {
  return Object.entries(SETTINGS_SECTIONS).flatMap(([key, each]): SettingsSearchEntry[] => {
    const section: SectionDeclaration = each;

    if (section.found !== SECTION_FOUND.HEAD || !section.drawn(input)) return [];

    const head = headWords(section, input.workspace);
    const label = section.label === undefined ? head : { text: section.label };

    const entry: SettingsSearchEntry = {
      id: key,
      label: label.text,
      page: section.page,
      haystack: [label.text, ...(head.text === label.text ? [] : [head.text]), section.words],
    };

    if (label.maskedFrom !== undefined) entry.replayMaskedFrom = label.maskedFrom;

    return [entry];
  });
}
