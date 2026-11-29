import {
  INTEGRATION_PROVIDER,
  INTEGRATION_PROVIDER_LIST,
  type IntegrationProvider,
} from "@repo/features/integration-wire";
import { MODEL_PROVIDER, type ModelProvider } from "@repo/features/models-wire";
import { PRODUCT_NAME } from "@repo/features/product-name";
import {
  EXPERIMENT,
  type Experiment,
  type ExperimentChoices,
  experimentOn,
  isWorkspaceExperiment,
  SETTINGS_PAGE as SETTINGS_VIEW,
  type SettingsPage as SettingsView,
} from "@repo/settings";
import { SETTINGS_SEARCH_ROW } from "@repo/settings/settings-anchors";

export type { SettingsView };

/**
 * Which page of the Settings tab is showing. App state rather than panel state
 * for the same reason the tab is — a shortcut or a button elsewhere in the
 * window turns it from outside the panel.
 */
export { SETTINGS_VIEW };

/**
 * The pages in the order the command palette and the settings search list
 * them, and the Settings sidebar within each of its groups, Account first
 * since Settings opens on it, and Preferences under it. Every option has one
 * home among them; Experimental is last, as it stands alone at the
 * sidebar's foot.
 */
export const SETTINGS_PAGE_LIST = [
  SETTINGS_VIEW.ACCOUNT,
  SETTINGS_VIEW.PREFERENCES,
  SETTINGS_VIEW.WORKSPACE,
  SETTINGS_VIEW.BILLING,
  SETTINGS_VIEW.ENVIRONMENT,
  SETTINGS_VIEW.MEMORY,
  SETTINGS_VIEW.AGENTS,
  SETTINGS_VIEW.HOSTS,
  SETTINGS_VIEW.INTEGRATIONS,
  SETTINGS_VIEW.MCP,
  SETTINGS_VIEW.SKILLS,
  SETTINGS_VIEW.APPEARANCE,
  SETTINGS_VIEW.THIS_MAC,
  SETTINGS_VIEW.ABOUT,
  SETTINGS_VIEW.SHORTCUTS,
  SETTINGS_VIEW.EXPERIMENTAL,
] as const satisfies readonly SettingsView[];

/**
 * What each page is called, wherever it is named: the Settings sidebar, its
 * own head, the command palette, and the iOS app's Settings and its links to
 * the web's pages. One table, because a row that opens a page and the title
 * over it must never disagree about its name. Note that the outside agents'
 * and the command's page is named for the product, never the protocol alone,
 * because "MCP servers" is what the window calls the servers its own agents
 * use; and that the cloud agents' variables and scripts stand on one page,
 * since both exist only for those agents.
 */
export const SETTINGS_PAGE_TITLE = {
  [SETTINGS_VIEW.ACCOUNT]: "Account",
  [SETTINGS_VIEW.PREFERENCES]: "Preferences",
  [SETTINGS_VIEW.WORKSPACE]: "Workspace",
  [SETTINGS_VIEW.BILLING]: "Billing",
  [SETTINGS_VIEW.ENVIRONMENT]: "Cloud environment",
  [SETTINGS_VIEW.AGENTS]: "Agents",
  [SETTINGS_VIEW.HOSTS]: "Machines",
  [SETTINGS_VIEW.INTEGRATIONS]: "Integrations",
  [SETTINGS_VIEW.MCP]: `${PRODUCT_NAME} MCP & CLI`,
  [SETTINGS_VIEW.SKILLS]: "Skills",
  [SETTINGS_VIEW.MEMORY]: "Memory",
  [SETTINGS_VIEW.APPEARANCE]: "Appearance",
  [SETTINGS_VIEW.THIS_MAC]: "This Mac",
  [SETTINGS_VIEW.EXPERIMENTAL]: "Experimental",
  [SETTINGS_VIEW.ABOUT]: "About",
  [SETTINGS_VIEW.SHORTCUTS]: "Keyboard shortcuts",
} as const satisfies Record<SettingsView, string>;

/**
 * The experiment a page stands on, for each page that is one experiment's:
 * while it is off, the account's own or, for Memory, the workspace's
 * Settings shows, the page is not listed, found, or drawn, on the desktop,
 * the web, and the iOS app alike.
 */
const PAGE_EXPERIMENT: Partial<Record<SettingsView, Experiment>> = {
  [SETTINGS_VIEW.SKILLS]: EXPERIMENT.SKILLS,
  [SETTINGS_VIEW.MEMORY]: EXPERIMENT.MEMORY,
};

/** Whether a page stands for the experiments on where Settings shows: every page but one an experiment that is off holds. */
export function settingsPageExperimentStands(
  view: SettingsView,
  experiments: ExperimentChoices,
): boolean {
  const experiment = PAGE_EXPERIMENT[view];

  return experiment === undefined || experimentOn(experiments, experiment);
}

/** Whether a page is held by a workspace's experiment, which stands only once the reader's workspaces are read. */
export function settingsPageWaitsOnWorkspaces(view: SettingsView): boolean {
  const experiment = PAGE_EXPERIMENT[view];

  return experiment !== undefined && isWorkspaceExperiment(experiment);
}

/** The pages an experiment holds, whose names find its row in the search while those pages stand nowhere. */
export function experimentPages(experiment: Experiment): readonly SettingsView[] {
  return SETTINGS_PAGE_LIST.filter((view) => PAGE_EXPERIMENT[view] === experiment);
}

/**
 * The pages folded into another, by the value an address or a link written
 * before may still name: the CLI's into the MCP page, Cloud setup's into
 * Environment's.
 */
const FOLDED_PAGE = {
  CLI: "cli",
  CLOUD_SETUP: "cloud-setup",
} as const;

/** The page each folded page's value lands on, the one that holds what it held. */
const FOLDED_INTO: ReadonlyMap<string, SettingsView> = new Map([
  [FOLDED_PAGE.CLI, SETTINGS_VIEW.MCP],
  [FOLDED_PAGE.CLOUD_SETUP, SETTINGS_VIEW.ENVIRONMENT],
]);

/**
 * The page a page value names: a page that stands, or the page a folded one
 * was folded into, so a link or an address written before lands where its
 * page went rather than on the page list; none for a value naming no page.
 */
export function settingsViewNamed(page: string | undefined): SettingsView | undefined {
  if (page === undefined) return undefined;

  return SETTINGS_PAGE_LIST.find((view) => view === page) ?? FOLDED_INTO.get(page);
}

/**
 * A page of a Settings page's own, which a row on it opens, as Workspace's
 * GitHub, Slack, and Sentry rows open theirs, and each of Integrations'
 * providers its accounts': an integration, named in an address after its
 * page (`/settings/workspace/github`, `/settings/integrations/notion`).
 */
export type SettingsSubPage = IntegrationProvider;

/** The pages that hold pages of their own, each with the ones it holds, in the order its rows list them. */
const SETTINGS_SUB_PAGES: Partial<Record<SettingsView, readonly SettingsSubPage[]>> = {
  [SETTINGS_VIEW.WORKSPACE]: [
    INTEGRATION_PROVIDER.GITHUB,
    INTEGRATION_PROVIDER.SLACK,
    INTEGRATION_PROVIDER.SENTRY,
  ],
  [SETTINGS_VIEW.INTEGRATIONS]: INTEGRATION_PROVIDER_LIST,
};

/** The page of `page`'s own a value names, or none where `page` holds no page by that name. */
export function settingsSubNamed(
  page: SettingsView,
  sub: string | undefined,
): SettingsSubPage | undefined {
  if (sub === undefined) return undefined;

  return SETTINGS_SUB_PAGES[page]?.find((each) => each === sub);
}

/**
 * The groups the Settings sidebar draws its pages in, in the order it draws
 * them, as Linear and Notion group theirs: the workspace the sidebar lists,
 * what is the account's whichever workspace is listed, what is this Mac's
 * alone, and last, under no heading, what is none of theirs alone.
 */
export const SETTINGS_PAGE_GROUP = {
  WORKSPACE: "workspace",
  ACCOUNT: "account",
  THIS_MAC: "thisMac",
  UNHEADED: "unheaded",
} as const;

export type SettingsPageGroup = (typeof SETTINGS_PAGE_GROUP)[keyof typeof SETTINGS_PAGE_GROUP];

/**
 * The group each page stands in. Experimental stands in the unheaded group,
 * because it holds both the experiments a workspace's admins choose for
 * everyone in it and the account's own, so neither Workspace nor Account
 * heads the whole of it; its own groups say whom each switch reaches.
 */
const GROUP_OF_PAGE = {
  [SETTINGS_VIEW.ACCOUNT]: SETTINGS_PAGE_GROUP.ACCOUNT,
  [SETTINGS_VIEW.PREFERENCES]: SETTINGS_PAGE_GROUP.ACCOUNT,
  [SETTINGS_VIEW.WORKSPACE]: SETTINGS_PAGE_GROUP.WORKSPACE,
  [SETTINGS_VIEW.BILLING]: SETTINGS_PAGE_GROUP.WORKSPACE,
  [SETTINGS_VIEW.ENVIRONMENT]: SETTINGS_PAGE_GROUP.WORKSPACE,
  [SETTINGS_VIEW.AGENTS]: SETTINGS_PAGE_GROUP.ACCOUNT,
  [SETTINGS_VIEW.HOSTS]: SETTINGS_PAGE_GROUP.ACCOUNT,
  [SETTINGS_VIEW.INTEGRATIONS]: SETTINGS_PAGE_GROUP.ACCOUNT,
  [SETTINGS_VIEW.MCP]: SETTINGS_PAGE_GROUP.ACCOUNT,
  [SETTINGS_VIEW.SKILLS]: SETTINGS_PAGE_GROUP.ACCOUNT,
  [SETTINGS_VIEW.MEMORY]: SETTINGS_PAGE_GROUP.WORKSPACE,
  [SETTINGS_VIEW.APPEARANCE]: SETTINGS_PAGE_GROUP.THIS_MAC,
  [SETTINGS_VIEW.THIS_MAC]: SETTINGS_PAGE_GROUP.THIS_MAC,
  [SETTINGS_VIEW.EXPERIMENTAL]: SETTINGS_PAGE_GROUP.UNHEADED,
  [SETTINGS_VIEW.ABOUT]: SETTINGS_PAGE_GROUP.THIS_MAC,
  [SETTINGS_VIEW.SHORTCUTS]: SETTINGS_PAGE_GROUP.THIS_MAC,
} as const satisfies Record<SettingsView, SettingsPageGroup>;

/** What each of the Settings groups is headed by where no workspace is listed to name the first, on the panel's sidebar and the iOS app's Settings alike; the unheaded group by nothing. */
export const SETTINGS_PAGE_GROUP_HEADING = {
  [SETTINGS_PAGE_GROUP.WORKSPACE]: "Workspace",
  [SETTINGS_PAGE_GROUP.ACCOUNT]: "Account",
  [SETTINGS_PAGE_GROUP.THIS_MAC]: "This Mac",
  [SETTINGS_PAGE_GROUP.UNHEADED]: undefined,
} as const satisfies Record<SettingsPageGroup, string | undefined>;

/** The Settings sidebar's groups in the order it draws them, each with its pages in the list's own order. */
export const SETTINGS_PAGE_GROUPS: readonly {
  readonly group: SettingsPageGroup;
  readonly pages: readonly SettingsView[];
}[] = Object.values(SETTINGS_PAGE_GROUP).map((group) => ({
  group,
  pages: SETTINGS_PAGE_LIST.filter((page) => GROUP_OF_PAGE[page] === group),
}));

/**
 * A section of a Settings page a link lands on. Each is the anchor its group
 * wears, the same anchor a search result lands on, so a link and a result
 * reach a section the one way, and a section keeps its name whatever page it
 * stands on.
 */
export const SETTINGS_SECTION = {
  /** A workspace's members. */
  MEMBERS: "workspace-members",
  /** A workspace's invite and the invitations still pending, an owner's or an admin's. */
  INVITATIONS: "workspace-invitations",
  /** The way out of a workspace, for anyone but its owner. */
  LEAVE: "workspace-leave",
  /** A workspace's GitHub, the group once called GitHub repositories and still anchored by its name: the GitHub accounts connected, and Connect or Manage on GitHub, where accounts are added and repositories chosen. */
  GITHUB_REPOSITORIES: "workspace-github-repositories",
  /** Claude's row on Agents: the account's Claude plan and Anthropic key, anchored as its search result is. */
  CLAUDE: SETTINGS_SEARCH_ROW.API_KEY_ANTHROPIC,
  /** Codex's row on Agents: the account's ChatGPT plan and OpenAI key, which dictation and voice run on too. */
  CODEX: SETTINGS_SEARCH_ROW.API_KEY_OPENAI,
  /** Cursor's row on Agents: the account's Cursor API key. */
  CURSOR: SETTINGS_SEARCH_ROW.API_KEY_CURSOR,
  /** The account's GitHub personal access token row, where a member saves the token that adds repositories to a workspace. */
  GITHUB_TOKEN: SETTINGS_SEARCH_ROW.GITHUB_ACCESS,
} as const;

type SettingsSection = (typeof SETTINGS_SECTION)[keyof typeof SETTINGS_SECTION];

/**
 * Where an Open Settings press lands: a page, a section on it, and a
 * workspace, which the sidebar lists before the page is drawn, so the
 * Workspace page, which shows the listed one, shows it; the sidebar's
 * stays listed where none is named. Every way into Settings at a place
 * takes one of these.
 */
export interface SettingsLink {
  readonly page: SettingsView;
  /** A page of the page's own it lands on, as Workspace's GitHub. */
  readonly sub?: SettingsSubPage;
  readonly section?: SettingsSection;
  readonly workspaceId?: string;
  /** The machine Machines lands on, by its device id: its row unfolded, scrolled to, and lit. */
  readonly machineId?: string;
  /** Lands on the page list rather than the page, as a link naming no page this window knows does; a narrow room draws the two apart. */
  readonly listed?: true;
}

/** Each provider's harness row on Agents, where its plan and key are kept. */
const HARNESS_SECTION = {
  [MODEL_PROVIDER.ANTHROPIC]: SETTINGS_SECTION.CLAUDE,
  [MODEL_PROVIDER.OPENAI]: SETTINGS_SECTION.CODEX,
  [MODEL_PROVIDER.CURSOR]: SETTINGS_SECTION.CURSOR,
} as const satisfies Record<ModelProvider, SettingsSection>;

/**
 * Where a press that connects an agent's credential lands: the provider's
 * harness row on Agents, or the top of Agents where no provider is known.
 */
export function agentKeyLink(provider: ModelProvider | undefined): SettingsLink {
  if (provider === undefined) return { page: SETTINGS_VIEW.AGENTS };

  return { page: SETTINGS_VIEW.AGENTS, section: HARNESS_SECTION[provider] };
}
