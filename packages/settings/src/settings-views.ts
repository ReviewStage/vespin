import {
  INTEGRATION_NAME,
  INTEGRATION_PROVIDER,
  INTEGRATION_PROVIDER_LIST,
  type IntegrationProvider,
} from "@repo/features/integration-wire";
import { MODEL_PROVIDER, type ModelProvider } from "@repo/features/models-wire";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { matchesTokens } from "@repo/features/search-tokens";
import {
  APP_SETTING_SCHEMA,
  type AppSettingField,
  type Experiment,
  type ExperimentChoices,
  experimentOn,
  isWorkspaceExperiment,
  SETTING_SECTION,
  SETTINGS_PAGE as SETTINGS_VIEW,
  type SettingSection,
  type SettingsPage as SettingsView,
} from "@repo/settings";
import { SETTINGS_SEARCH_ROW } from "@repo/settings/settings-anchors";
import { isGithubRepositoryName } from "@repo/wire";

export type { SettingsView };

export { SETTINGS_VIEW };

export const SETTINGS_PAGE_LIST = [
  SETTINGS_VIEW.ACCOUNT,
  SETTINGS_VIEW.PREFERENCES,
  SETTINGS_VIEW.GIT,
  SETTINGS_VIEW.WORKSPACE,
  SETTINGS_VIEW.ENVIRONMENT,
  SETTINGS_VIEW.MEMORY,
  SETTINGS_VIEW.USAGE,
  SETTINGS_VIEW.BILLING,
  SETTINGS_VIEW.MACHINES,
  SETTINGS_VIEW.AGENTS,
  SETTINGS_VIEW.HOSTS,
  SETTINGS_VIEW.CONNECTED_ACCOUNTS,
  SETTINGS_VIEW.MCP,
  SETTINGS_VIEW.SKILLS,
  SETTINGS_VIEW.ABOUT,
  SETTINGS_VIEW.APPEARANCE,
  SETTINGS_VIEW.THIS_MAC,
  SETTINGS_VIEW.SHORTCUTS,
  SETTINGS_VIEW.EXPERIMENTAL,
] as const satisfies readonly SettingsView[];

export const SETTINGS_PAGE_TITLE = {
  [SETTINGS_VIEW.ACCOUNT]: "Account",
  [SETTINGS_VIEW.PREFERENCES]: "Preferences",
  [SETTINGS_VIEW.GIT]: "Git",
  [SETTINGS_VIEW.WORKSPACE]: "Workspace",
  [SETTINGS_VIEW.USAGE]: "Usage",
  [SETTINGS_VIEW.BILLING]: "Billing",
  [SETTINGS_VIEW.ENVIRONMENT]: "Cloud environment",
  [SETTINGS_VIEW.AGENTS]: "Agents",
  [SETTINGS_VIEW.HOSTS]: "Your machines",
  [SETTINGS_VIEW.MACHINES]: "Workspace machines",
  [SETTINGS_VIEW.CONNECTED_ACCOUNTS]: "Integrations",
  [SETTINGS_VIEW.MCP]: `${PRODUCT_NAME} MCP & CLI`,
  [SETTINGS_VIEW.SKILLS]: "Skills",
  [SETTINGS_VIEW.MEMORY]: "Memory",
  [SETTINGS_VIEW.APPEARANCE]: "Appearance",
  [SETTINGS_VIEW.THIS_MAC]: "This Mac",
  [SETTINGS_VIEW.EXPERIMENTAL]: "Experimental",
  [SETTINGS_VIEW.ABOUT]: "About",
  [SETTINGS_VIEW.SHORTCUTS]: "Keyboard shortcuts",
} as const satisfies Record<SettingsView, string>;

const FORMER_TITLE: Partial<Record<SettingsView, string>> = {
  [SETTINGS_VIEW.CONNECTED_ACCOUNTS]: "Connected accounts",
};

export function settingsPageFormerTitles(view: SettingsView): readonly string[] {
  const former = FORMER_TITLE[view];

  return former === undefined ? [] : [former];
}

export const PREFERENCES_SECTION_HEAD = {
  [SETTING_SECTION.GENERAL]: "General",
  [SETTING_SECTION.AGENTS]: "Agents",
} as const satisfies Partial<Record<SettingSection, string>>;

export const TOUCH_PREFERENCE_FIELDS = {
  [SETTING_SECTION.GENERAL]: [],
  [SETTING_SECTION.AGENTS]: [APP_SETTING_SCHEMA.agentEnter.field],
} as const satisfies Record<keyof typeof PREFERENCES_SECTION_HEAD, readonly AppSettingField[]>;

export const TOUCH_GIT_FIELDS = [
  APP_SETTING_SCHEMA.commitAuthor.field,
] as const satisfies readonly AppSettingField[];

const PAGE_EXPERIMENT: Partial<Record<SettingsView, Experiment>> = {};

export function settingsPageExperimentStands(
  view: SettingsView,
  experiments: ExperimentChoices,
): boolean {
  const experiment = PAGE_EXPERIMENT[view];

  return experiment === undefined || experimentOn(experiments, experiment);
}

export function settingsPageWaitsOnWorkspaces(view: SettingsView): boolean {
  const experiment = PAGE_EXPERIMENT[view];

  return experiment !== undefined && isWorkspaceExperiment(experiment);
}

export function experimentPages(experiment: Experiment): readonly SettingsView[] {
  return SETTINGS_PAGE_LIST.filter((view) => PAGE_EXPERIMENT[view] === experiment);
}

const FOLDED_PAGE = {
  CLI: "cli",
  CLOUD_SETUP: "cloud-setup",
  INTEGRATIONS: "integrations",
} as const;

const FOLDED_INTO: ReadonlyMap<string, SettingsView> = new Map([
  [FOLDED_PAGE.CLI, SETTINGS_VIEW.MCP],
  [FOLDED_PAGE.CLOUD_SETUP, SETTINGS_VIEW.ENVIRONMENT],
  [FOLDED_PAGE.INTEGRATIONS, SETTINGS_VIEW.CONNECTED_ACCOUNTS],
]);

export function settingsPageFoldedInto(page: string): SettingsView | undefined {
  return FOLDED_INTO.get(page);
}

export function settingsViewNamed(page: string | undefined): SettingsView | undefined {
  if (page === undefined) return undefined;

  return SETTINGS_PAGE_LIST.find((view) => view === page) ?? FOLDED_INTO.get(page);
}

declare const REPOSITORY_SUB_PAGE: unique symbol;

export type RepositorySubPage = string & { readonly [REPOSITORY_SUB_PAGE]: true };

export type SettingsSubPage = IntegrationProvider | RepositorySubPage;

export function isRepositorySubPage(sub: string): sub is RepositorySubPage {
  return isGithubRepositoryName(sub);
}

export function settingsSubTitle(sub: SettingsSubPage): string {
  return isRepositorySubPage(sub) ? sub : INTEGRATION_NAME[sub];
}

const SETTINGS_SUB_PAGES: Partial<Record<SettingsView, readonly SettingsSubPage[]>> = {
  [SETTINGS_VIEW.WORKSPACE]: [
    INTEGRATION_PROVIDER.GITHUB,
    INTEGRATION_PROVIDER.SLACK,
    INTEGRATION_PROVIDER.SENTRY,
    INTEGRATION_PROVIDER.LINEAR,
  ],
  [SETTINGS_VIEW.CONNECTED_ACCOUNTS]: INTEGRATION_PROVIDER_LIST,
};

export function settingsSubNamed(
  page: SettingsView,
  sub: string | undefined,
): SettingsSubPage | undefined {
  if (sub === undefined) return undefined;

  if (page === SETTINGS_VIEW.ENVIRONMENT) return isRepositorySubPage(sub) ? sub : undefined;

  return SETTINGS_SUB_PAGES[page]?.find((each) => each === sub);
}

export const SETTINGS_PAGE_GROUP = {
  WORKSPACE: "workspace",
  ACCOUNT: "account",
  THIS_MAC: "thisMac",
  UNHEADED: "unheaded",
} as const;

export type SettingsPageGroup = (typeof SETTINGS_PAGE_GROUP)[keyof typeof SETTINGS_PAGE_GROUP];

const GROUP_OF_PAGE = {
  [SETTINGS_VIEW.ACCOUNT]: SETTINGS_PAGE_GROUP.ACCOUNT,
  [SETTINGS_VIEW.PREFERENCES]: SETTINGS_PAGE_GROUP.ACCOUNT,
  [SETTINGS_VIEW.GIT]: SETTINGS_PAGE_GROUP.ACCOUNT,
  [SETTINGS_VIEW.WORKSPACE]: SETTINGS_PAGE_GROUP.WORKSPACE,
  [SETTINGS_VIEW.USAGE]: SETTINGS_PAGE_GROUP.WORKSPACE,
  [SETTINGS_VIEW.BILLING]: SETTINGS_PAGE_GROUP.WORKSPACE,
  [SETTINGS_VIEW.ENVIRONMENT]: SETTINGS_PAGE_GROUP.WORKSPACE,
  [SETTINGS_VIEW.AGENTS]: SETTINGS_PAGE_GROUP.ACCOUNT,
  [SETTINGS_VIEW.HOSTS]: SETTINGS_PAGE_GROUP.ACCOUNT,
  [SETTINGS_VIEW.MACHINES]: SETTINGS_PAGE_GROUP.WORKSPACE,
  [SETTINGS_VIEW.CONNECTED_ACCOUNTS]: SETTINGS_PAGE_GROUP.ACCOUNT,
  [SETTINGS_VIEW.MCP]: SETTINGS_PAGE_GROUP.ACCOUNT,
  [SETTINGS_VIEW.SKILLS]: SETTINGS_PAGE_GROUP.ACCOUNT,
  [SETTINGS_VIEW.MEMORY]: SETTINGS_PAGE_GROUP.WORKSPACE,
  [SETTINGS_VIEW.APPEARANCE]: SETTINGS_PAGE_GROUP.THIS_MAC,
  [SETTINGS_VIEW.THIS_MAC]: SETTINGS_PAGE_GROUP.THIS_MAC,
  [SETTINGS_VIEW.EXPERIMENTAL]: SETTINGS_PAGE_GROUP.UNHEADED,
  [SETTINGS_VIEW.ABOUT]: SETTINGS_PAGE_GROUP.THIS_MAC,
  [SETTINGS_VIEW.SHORTCUTS]: SETTINGS_PAGE_GROUP.THIS_MAC,
} as const satisfies Record<SettingsView, SettingsPageGroup>;

export function settingsPageInWorkspace(page: SettingsView): boolean {
  return GROUP_OF_PAGE[page] === SETTINGS_PAGE_GROUP.WORKSPACE;
}

export const SETTINGS_PAGE_GROUP_HEADING = {
  [SETTINGS_PAGE_GROUP.WORKSPACE]: "Workspace",
  [SETTINGS_PAGE_GROUP.ACCOUNT]: "Account",
  [SETTINGS_PAGE_GROUP.THIS_MAC]: "App",
  [SETTINGS_PAGE_GROUP.UNHEADED]: undefined,
} as const satisfies Record<SettingsPageGroup, string | undefined>;

export const WORKSPACE_CONNECTIONS_HEADING = "Connections";

export const SETTINGS_PAGE_GROUPS: readonly {
  readonly group: SettingsPageGroup;
  readonly pages: readonly SettingsView[];
}[] = Object.values(SETTINGS_PAGE_GROUP).map((group) => ({
  group,
  pages: SETTINGS_PAGE_LIST.filter((page) => GROUP_OF_PAGE[page] === group),
}));

export interface FoundSettingsGroup {
  readonly group: SettingsPageGroup;
  readonly heading: string | undefined;
  readonly pages: readonly SettingsView[];
}

function deviceGroupHeading(
  group: SettingsPageGroup,
  workspaceName: string | undefined,
): string | undefined {
  if (group === SETTINGS_PAGE_GROUP.WORKSPACE) return workspaceName;

  return SETTINGS_PAGE_GROUP_HEADING[group];
}

export function foundDeviceSettingsGroups({
  stands,
  words,
  tokens,
  workspaceName,
}: {
  readonly stands: (view: SettingsView) => boolean;
  readonly words: (view: SettingsView) => readonly string[];
  readonly tokens: readonly string[];
  readonly workspaceName: string | undefined;
}): readonly FoundSettingsGroup[] {
  return SETTINGS_PAGE_GROUPS.flatMap(({ group, pages }) => {
    const heading = deviceGroupHeading(group, workspaceName);

    const found = pages.filter(
      (view) =>
        stands(view) &&
        matchesTokens([...words(view), ...(heading === undefined ? [] : [heading])], tokens),
    );

    return found.length === 0 ? [] : [{ group, heading, pages: found }];
  });
}

export const SETTINGS_SECTION = {
  MEMBERS: "workspace-members",
  INVITATIONS: "workspace-invitations",
  LEAVE: "workspace-leave",
  GITHUB_REPOSITORIES: "workspace-github-repositories",
  CLAUDE: SETTINGS_SEARCH_ROW.API_KEY_ANTHROPIC,
  CODEX: SETTINGS_SEARCH_ROW.API_KEY_OPENAI,
  CURSOR: SETTINGS_SEARCH_ROW.API_KEY_CURSOR,
  GEMINI: SETTINGS_SEARCH_ROW.API_KEY_GOOGLE,
  GITHUB_TOKEN: SETTINGS_SEARCH_ROW.GITHUB_ACCESS,
  ENVIRONMENT_INSTALL: SETTINGS_SEARCH_ROW.ENVIRONMENT_INSTALL,
  ENVIRONMENT_REPOSITORIES: "environment-repositories",
} as const;

type SettingsSection = (typeof SETTINGS_SECTION)[keyof typeof SETTINGS_SECTION];

export interface SettingsLink {
  readonly page: SettingsView;
  readonly sub?: SettingsSubPage;
  readonly section?: SettingsSection;
  readonly workspaceId?: string;
  readonly machineId?: string;
  readonly listed?: true;
}

const HARNESS_SECTION = {
  [MODEL_PROVIDER.ANTHROPIC]: SETTINGS_SECTION.CLAUDE,
  [MODEL_PROVIDER.OPENAI]: SETTINGS_SECTION.CODEX,
  [MODEL_PROVIDER.CURSOR]: SETTINGS_SECTION.CURSOR,
  [MODEL_PROVIDER.GOOGLE]: SETTINGS_SECTION.GEMINI,
} as const satisfies Record<ModelProvider, SettingsSection>;

export function agentKeyLink(provider: ModelProvider | undefined): SettingsLink {
  if (provider === undefined) return { page: SETTINGS_VIEW.AGENTS };

  return { page: SETTINGS_VIEW.AGENTS, section: HARNESS_SECTION[provider] };
}
