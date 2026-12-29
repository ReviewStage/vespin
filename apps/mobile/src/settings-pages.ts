import { ACCOUNT_STATUS } from "@repo/credentials/snapshot";
import { CLI_WORDS } from "@repo/features/cli-words";
import { FEEDBACK_WORDS } from "@repo/features/feedback";
import { GITHUB_TOKEN_WORDS } from "@repo/features/github-token-words";
import { MCP_CLIENTS_WORDS } from "@repo/features/mcp-clients-words";
import {
  PUSH_NOTIFICATIONS_STATE,
  PUSH_NOTIFICATIONS_TITLE,
  pushNotifyLabel,
} from "@repo/features/push-device-model";
import { managesWorkspace } from "@repo/features/workspace-role";
import {
  LEAVE_WORDS,
  TRANSFER_WORDS,
  WORKSPACE_DELETE_WORDS,
  WORKSPACE_URL_WORDS,
} from "@repo/features/workspace-settings-words";
import { WORKSPACE_ROLE, type Workspace } from "@repo/features/workspace-wire";
import { selectAccount, selectWorkspaces } from "@repo/host/app-state-reads";
import { byDesign, type ClientGapCell, notYet } from "@repo/host/contract";
import { HELD_STANDING } from "@repo/host/held-read";
import {
  APP_SETTING_SCHEMA,
  GITHUB_WAKES_LABEL,
  GITHUB_WAKES_SEARCH_WORDS,
  settingLabel,
} from "@repo/settings";
import {
  type FoundSectionKey,
  SECTION,
  SETTINGS_SECTIONS,
  settingsSectionEntries,
} from "@repo/settings/settings-sections";
import {
  type DeviceSettingsRow,
  FEEDBACK_ROW,
  foundDeviceSettingsGroups,
  PLANS_AND_KEYS_ROW,
  PLANS_AND_KEYS_TITLE,
  SETTINGS_PAGE_TITLE,
  SETTINGS_SECTION,
  SETTINGS_VIEW,
  type SettingsView,
  settingsPageFormerTitles,
  TOUCH_ABOUT_FIELDS,
  TOUCH_GIT_FIELDS,
  TOUCH_PREFERENCE_FIELDS,
  WORKSPACE_CONNECTIONS_HEADING,
  WORKSPACE_KEYS_ROW,
} from "@repo/settings/settings-views";
import { GLYPH, type Glyph } from "@repo/ui-native";

import { useChosenWorkspace } from "./chosen-workspace.js";
import { useAppState } from "./host/use-app-state.js";
import { NOTIFICATION_STANDING, useNotificationPermission } from "./notification-permission.js";
import {
  notificationsAllowed,
  useFixtureRun,
  usePushDeviceKey,
  usePushDeviceStanding,
} from "./push-device.js";
import { billingShown, useHeldBilling } from "./settings-billing.js";
import { SETTINGS_ROUTE, type SettingsRoute } from "./settings-button.js";

const GIT_WORDS = [
  ...TOUCH_GIT_FIELDS.flatMap((field) => settingLabel(field) ?? []),
  GITHUB_WAKES_LABEL,
  GITHUB_WAKES_SEARCH_WORDS,
];

const PREFERENCE_WORDS = TOUCH_PREFERENCE_FIELDS.flatMap((field) => settingLabel(field) ?? []);

const VOICE_WORDS = [APP_SETTING_SCHEMA.voice.field].flatMap((field) => settingLabel(field) ?? []);

const ABOUT_WORDS = [
  "Version",
  "What's new",
  "Help",
  "Email us",
  ...TOUCH_ABOUT_FIELDS.flatMap((field) => settingLabel(field) ?? []),
];

function ownedWords(workspace: Workspace | undefined): readonly string[] {
  if (workspace === undefined) return [];

  if (workspace.role !== WORKSPACE_ROLE.OWNER) return [LEAVE_WORDS.LABEL];

  return workspace.personal === true
    ? [WORKSPACE_URL_WORDS.LABEL]
    : [WORKSPACE_URL_WORDS.LABEL, TRANSFER_WORDS.VERB, WORKSPACE_DELETE_WORDS.VERB];
}

interface PhonePage {
  readonly route: SettingsRoute;
  readonly symbol: Glyph;
  readonly words: readonly string[];
  readonly title?: string;
  readonly testId?: string;
}

export interface TitledPhonePage extends PhonePage {
  readonly title: string;
}

const PHONE_PAGE = {
  [SETTINGS_VIEW.WORKSPACE]: {
    route: SETTINGS_ROUTE.WORKSPACE,
    symbol: GLYPH.PEOPLE,
    words: [
      "Invitations",
      "Slack",
      "Sentry",
      "Linear",
      WORKSPACE_CONNECTIONS_HEADING,
      "integrations GitHub repositories connect choose manage disconnect organization",
    ],
    testId: "settings-workspace",
  },
  [SETTINGS_VIEW.BILLING]: {
    route: SETTINGS_ROUTE.BILLING,
    symbol: GLYPH.BILLING,
    words: [],
    testId: "settings-billing",
  },
  [SETTINGS_VIEW.ENVIRONMENT]: {
    route: SETTINGS_ROUTE.CLOUD_ENVIRONMENT,
    symbol: GLYPH.ENVIRONMENT,
    words: [],
    testId: "settings-cloud-environment",
  },
  [SETTINGS_VIEW.MEMORY]: { route: SETTINGS_ROUTE.MEMORY, symbol: GLYPH.MEMORY, words: [] },
  [SETTINGS_VIEW.ACCOUNT]: {
    route: SETTINGS_ROUTE.ACCOUNT,
    symbol: GLYPH.PERSON,
    words: ["Sign out", "Delete account", "Share usage data"],
  },
  [SETTINGS_VIEW.PREFERENCES]: {
    route: SETTINGS_ROUTE.PREFERENCES,
    symbol: GLYPH.OPTIONS,
    words: PREFERENCE_WORDS,
    testId: "settings-preferences",
  },
  [SETTINGS_VIEW.GIT]: {
    route: SETTINGS_ROUTE.GIT,
    symbol: GLYPH.BRANCH,
    words: [...GIT_WORDS, GITHUB_TOKEN_WORDS.LABEL, GITHUB_TOKEN_WORDS.SEARCH],
    testId: "settings-git",
  },
  [SETTINGS_VIEW.AGENTS]: {
    route: SETTINGS_ROUTE.AGENTS,
    symbol: GLYPH.AGENT,
    words: ["Default permissions", "Follow-up behavior", ...VOICE_WORDS],
    testId: "settings-agents",
  },
  [SETTINGS_VIEW.HOSTS]: { route: SETTINGS_ROUTE.MACHINES, symbol: GLYPH.HOST, words: [] },
  [SETTINGS_VIEW.CONNECTED_ACCOUNTS]: {
    route: SETTINGS_ROUTE.CONNECTED_ACCOUNTS,
    symbol: GLYPH.PLUG,
    words: [],
  },
  [SETTINGS_VIEW.MCP]: {
    route: SETTINGS_ROUTE.MCP,
    symbol: GLYPH.PRODUCT,
    words: [MCP_CLIENTS_WORDS.CONNECT_APP, CLI_WORDS.INSTALL_LABEL],
  },
  [SETTINGS_VIEW.SKILLS]: { route: SETTINGS_ROUTE.SKILLS, symbol: GLYPH.SKILL, words: [] },
  [SETTINGS_VIEW.THIS_MAC]: {
    route: SETTINGS_ROUTE.NOTIFICATIONS,
    symbol: GLYPH.NOTIFICATIONS,
    words: [],
    title: PUSH_NOTIFICATIONS_TITLE,
    testId: "settings-notifications",
  },
  [SETTINGS_VIEW.ABOUT]: {
    route: SETTINGS_ROUTE.ABOUT,
    symbol: GLYPH.ABOUT,
    words: ABOUT_WORDS,
    testId: "settings-about",
  },
  [SETTINGS_VIEW.EXPERIMENTAL]: {
    route: SETTINGS_ROUTE.EXPERIMENTAL,
    symbol: GLYPH.EXPERIMENTAL,
    words: [],
    testId: "settings-experimental",
  },
  [SETTINGS_VIEW.USAGE]: notYet(
    "Usage's charts are read on the desktop and the web first; iOS follows as its own task",
  ),
  [SETTINGS_VIEW.SHORTCUTS]: byDesign(
    "iPadOS lists the app's keyboard shortcuts itself while ⌘ is held",
  ),
} as const satisfies Record<SettingsView, PhonePage | ClientGapCell>;

const FEEDBACK_PAGE: TitledPhonePage = {
  route: SETTINGS_ROUTE.FEEDBACK,
  symbol: GLYPH.FEEDBACK,
  words: [],
  title: FEEDBACK_WORDS.TITLE,
  testId: "settings-feedback",
};

const PLANS_AND_KEYS_PAGE: TitledPhonePage = {
  route: SETTINGS_ROUTE.PLANS_AND_KEYS,
  symbol: GLYPH.KEY,
  words: ["Plan usage", "Usage cap"],
  title: PLANS_AND_KEYS_TITLE,
  testId: "settings-plans-and-keys",
};

const WORKSPACE_KEYS_PAGE: TitledPhonePage = {
  route: SETTINGS_ROUTE.WORKSPACE_API_KEYS,
  symbol: GLYPH.KEY,
  words: [],
  title: SETTINGS_SECTIONS[SECTION.WORKSPACE_API_KEYS].label,
  testId: "settings-workspace-api-keys",
};

const PLANS_AND_KEYS_ANCHORS: ReadonlySet<string> = new Set([
  SECTION.PROVIDERS,
  SETTINGS_SECTION.CLAUDE,
  SETTINGS_SECTION.CODEX,
  SETTINGS_SECTION.CURSOR,
  SETTINGS_SECTION.GEMINI,
]);

export function phoneRowOf(page: SettingsView, anchor: string | undefined): DeviceSettingsRow {
  if (anchor === SECTION.WORKSPACE_API_KEYS) return WORKSPACE_KEYS_ROW;

  return anchor !== undefined && PLANS_AND_KEYS_ANCHORS.has(anchor) ? PLANS_AND_KEYS_ROW : page;
}

const SECTION_ON_PHONE = {
  [SECTION.MEMBERS]: true,
  [SECTION.USAGE_OVERVIEW]: false,
  [SECTION.USAGE_BREAKDOWN]: false,
  [SECTION.USAGE_ACTIVITY]: false,
  [SECTION.BILLING_USAGE]: true,
  [SECTION.BILLING_DAILY]: false,
  [SECTION.BILLING_REPOSITORIES]: false,
  [SECTION.BILLING_AGENTS]: false,
  [SECTION.BILLING_MEMBERS]: false,
  [SECTION.BILLING_OWN]: false,
  [SECTION.BILLING_STATUS]: true,
  [SECTION.ENVIRONMENT_SANDBOX]: true,
  [SECTION.ENVIRONMENT_VARIABLES]: true,
  [SECTION.ENVIRONMENT_INSTALL]: true,
  [SECTION.ENVIRONMENT_REPOSITORIES]: true,
  [SECTION.PROVIDERS]: true,
  [SECTION.WORKSPACE_API_KEYS]: true,
  [SECTION.ADD_HOSTS]: true,
  [SECTION.HOSTS]: true,
  [SECTION.CUSTOM_MCP_SERVERS]: true,
  [SECTION.MCP_CLIENTS]: true,
  [SECTION.CLI_SIGN_IN]: true,
  [SECTION.SKILLS_FIRST]: true,
  [SECTION.SKILLS_WORKSPACE]: true,
  [SECTION.EXPERIMENTS_ACCOUNT]: true,
} as const satisfies Record<FoundSectionKey, boolean>;

const PHONE_SECTIONS: ReadonlySet<string> = new Set(
  Object.entries(SECTION_ON_PHONE).flatMap(([key, drawn]) => (drawn ? [key] : [])),
);

const NEEDS_WORKSPACE: ReadonlySet<DeviceSettingsRow> = new Set([
  SETTINGS_VIEW.WORKSPACE,
  SETTINGS_VIEW.AGENTS,
  PLANS_AND_KEYS_ROW,
  WORKSPACE_KEYS_ROW,
  SETTINGS_VIEW.CONNECTED_ACCOUNTS,
  SETTINGS_VIEW.BILLING,
  SETTINGS_VIEW.ENVIRONMENT,
  SETTINGS_VIEW.MEMORY,
  SETTINGS_VIEW.SKILLS,
]);

const SIGNED_IN_PAGES: ReadonlySet<DeviceSettingsRow> = new Set([
  SETTINGS_VIEW.ACCOUNT,
  SETTINGS_VIEW.GIT,
]);

export function phonePage(row: DeviceSettingsRow): TitledPhonePage | undefined {
  if (row === FEEDBACK_ROW) return FEEDBACK_PAGE;

  if (row === PLANS_AND_KEYS_ROW) return PLANS_AND_KEYS_PAGE;

  if (row === WORKSPACE_KEYS_ROW) return WORKSPACE_KEYS_PAGE;
  const page: PhonePage | ClientGapCell = PHONE_PAGE[row];

  return "route" in page ? { ...page, title: page.title ?? SETTINGS_PAGE_TITLE[row] } : undefined;
}

const NO_WORKSPACES: readonly Workspace[] = [];

export function useNotificationsDetail(): string {
  const { standing } = useNotificationPermission();
  const device = usePushDeviceKey();
  const push = usePushDeviceStanding(device);
  const allowed = notificationsAllowed(useFixtureRun(), standing);

  if (!allowed) return PUSH_NOTIFICATIONS_STATE.OFF;

  return push.standing === undefined
    ? PUSH_NOTIFICATIONS_STATE.ON
    : pushNotifyLabel(push.standing.notify);
}

export function useFoundSettingsPages(tokens: readonly string[], active: boolean) {
  const account = useAppState(selectAccount);
  const listed = useAppState(selectWorkspaces);
  const { chosen } = useChosenWorkspace(listed ?? NO_WORKSPACES);
  const billingRead = useHeldBilling(active ? chosen : undefined);
  const billing = billingShown(billingRead);
  const { standing } = useNotificationPermission();
  const fixture = useFixtureRun();
  const signedIn = account?.status === ACCOUNT_STATUS.SIGNED_IN ? account : undefined;

  const notificationsShown =
    notificationsAllowed(fixture, standing) ||
    standing === NOTIFICATION_STANDING.REFUSED ||
    standing === NOTIFICATION_STANDING.UNASKED;

  const billingReading =
    active &&
    chosen !== undefined &&
    managesWorkspace(chosen) &&
    billingRead.standing === HELD_STANDING.NEVER;

  const reading =
    account === undefined ||
    listed === undefined ||
    (!fixture && standing === undefined) ||
    billingReading;

  const stands = (row: DeviceSettingsRow) =>
    phonePage(row) !== undefined &&
    (row !== PLANS_AND_KEYS_ROW || tokens.length > 0) &&
    (row !== WORKSPACE_KEYS_ROW ||
      (tokens.length > 0 && sections.some(({ id }) => id === SECTION.WORKSPACE_API_KEYS))) &&
    (chosen !== undefined || !NEEDS_WORKSPACE.has(row)) &&
    (row !== SETTINGS_VIEW.BILLING || billing) &&
    (row !== SETTINGS_VIEW.THIS_MAC || notificationsShown) &&
    (!SIGNED_IN_PAGES.has(row) || signedIn !== undefined);

  const sections = settingsSectionEntries({
    accountDrawn: signedIn !== undefined,
    workspace: chosen,
    billing,
  }).filter((entry) => PHONE_SECTIONS.has(entry.id));

  const groups = foundDeviceSettingsGroups({
    stands,
    words: (row) => {
      const page = phonePage(row);

      if (page === undefined) return [];

      if (row === FEEDBACK_ROW) return [page.title];

      return [
        page.title,
        ...(row === PLANS_AND_KEYS_ROW || row === WORKSPACE_KEYS_ROW
          ? []
          : settingsPageFormerTitles(row)),
        ...page.words,
        ...(row === SETTINGS_VIEW.WORKSPACE ? ownedWords(chosen) : []),
        ...sections.flatMap((entry) =>
          phoneRowOf(entry.page, entry.id) === row ? [entry.label, ...entry.haystack] : [],
        ),
      ];
    },
    tokens,
    workspaceName: chosen?.name,
  });

  return { groups, signedIn, reading };
}
