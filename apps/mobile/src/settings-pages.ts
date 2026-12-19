import { ACCOUNT_STATUS } from "@repo/credentials/snapshot";
import { FEEDBACK_WORDS } from "@repo/features/feedback";
import {
  PUSH_NOTIFICATIONS_STATE,
  PUSH_NOTIFICATIONS_TITLE,
  pushNotifyLabel,
} from "@repo/features/push-device-model";
import { managesWorkspace } from "@repo/features/workspace-role";
import type { Workspace } from "@repo/features/workspace-wire";
import { selectAccount, selectWorkspaces } from "@repo/host/app-state-reads";
import { HELD_STANDING } from "@repo/host/held-read";
import { settingLabel } from "@repo/settings";
import {
  foundDeviceSettingsGroups,
  SETTINGS_PAGE_TITLE,
  SETTINGS_VIEW,
  type SettingsView,
  settingsPageFormerTitles,
  TOUCH_GIT_FIELDS,
  TOUCH_PREFERENCE_FIELDS,
} from "@repo/settings/settings-views";
import { GLYPH, type Glyph } from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { useChosenWorkspace } from "./chosen-workspace.js";
import { appStateQuery } from "./host/app-state-query.js";
import { NOTIFICATION_STANDING, useNotificationPermission } from "./notification-permission.js";
import {
  notificationsAllowed,
  useFixtureRun,
  usePushDeviceKey,
  usePushDeviceStanding,
} from "./push-device.js";
import { billingShown, useHeldBilling } from "./settings-billing.js";
import { SETTINGS_ROUTE, type SettingsRoute } from "./settings-button.js";

const PREFERENCES_WORDS = Object.values(TOUCH_PREFERENCE_FIELDS).flatMap((fields) =>
  fields.flatMap((field) => settingLabel(field) ?? []),
);

const GIT_WORDS = TOUCH_GIT_FIELDS.flatMap((field) => settingLabel(field) ?? []);

const ABOUT_WORDS = ["Version", "What's new", "Help", FEEDBACK_WORDS.TITLE, "Email us"];

interface PhonePage {
  readonly route: SettingsRoute;
  readonly symbol: Glyph;
  readonly words: readonly string[];
  readonly title?: string;
  readonly testId?: string;
}

const PHONE_PAGE: Partial<Record<SettingsView, PhonePage>> = {
  [SETTINGS_VIEW.WORKSPACE]: {
    route: SETTINGS_ROUTE.WORKSPACE,
    symbol: GLYPH.PEOPLE,
    words: ["Members", "Invitations", "Connections", "GitHub", "Slack", "Sentry"],
    testId: "settings-workspace",
  },
  [SETTINGS_VIEW.BILLING]: {
    route: SETTINGS_ROUTE.BILLING,
    symbol: GLYPH.BILLING,
    words: ["Spend this month", "Usage", "Payment", "Card"],
    testId: "settings-billing",
  },
  [SETTINGS_VIEW.ENVIRONMENT]: {
    route: SETTINGS_ROUTE.CLOUD_ENVIRONMENT,
    symbol: GLYPH.ENVIRONMENT,
    words: ["Sandbox", "Environment variables", "Install script"],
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
    words: PREFERENCES_WORDS,
    testId: "settings-preferences",
  },
  [SETTINGS_VIEW.GIT]: {
    route: SETTINGS_ROUTE.GIT,
    symbol: GLYPH.BRANCH,
    words: GIT_WORDS,
    testId: "settings-git",
  },
  [SETTINGS_VIEW.AGENTS]: {
    route: SETTINGS_ROUTE.AGENTS,
    symbol: GLYPH.AGENT,
    words: ["Keys", "Plans", "Default permissions"],
    testId: "settings-agents",
  },
  [SETTINGS_VIEW.HOSTS]: { route: SETTINGS_ROUTE.MACHINES, symbol: GLYPH.HOST, words: [] },
  [SETTINGS_VIEW.CONNECTED_ACCOUNTS]: {
    route: SETTINGS_ROUTE.CONNECTED_ACCOUNTS,
    symbol: GLYPH.PLUG,
    words: settingsPageFormerTitles(SETTINGS_VIEW.CONNECTED_ACCOUNTS),
  },
  [SETTINGS_VIEW.MCP]: { route: SETTINGS_ROUTE.MCP, symbol: GLYPH.PRODUCT, words: ["CLI"] },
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
};

const NEEDS_WORKSPACE: ReadonlySet<SettingsView> = new Set([
  SETTINGS_VIEW.WORKSPACE,
  SETTINGS_VIEW.BILLING,
  SETTINGS_VIEW.ENVIRONMENT,
  SETTINGS_VIEW.MEMORY,
  SETTINGS_VIEW.SKILLS,
]);

const SIGNED_IN_PAGES: ReadonlySet<SettingsView> = new Set([
  SETTINGS_VIEW.ACCOUNT,
  SETTINGS_VIEW.PREFERENCES,
  SETTINGS_VIEW.GIT,
]);

export function phonePage(view: SettingsView): PhonePage | undefined {
  return PHONE_PAGE[view];
}

export function phonePageTitle(view: SettingsView, page: PhonePage): string {
  return page.title ?? SETTINGS_PAGE_TITLE[view];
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
  const { data: account } = useQuery({ ...appStateQuery, select: selectAccount });
  const { data: listed } = useQuery({ ...appStateQuery, select: selectWorkspaces });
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

  const stands = (view: SettingsView) =>
    PHONE_PAGE[view] !== undefined &&
    (chosen !== undefined || !NEEDS_WORKSPACE.has(view)) &&
    (view !== SETTINGS_VIEW.BILLING || billing) &&
    (view !== SETTINGS_VIEW.THIS_MAC || notificationsShown) &&
    (!SIGNED_IN_PAGES.has(view) || signedIn !== undefined);

  const groups = foundDeviceSettingsGroups({
    stands,
    words: (view) => {
      const page = PHONE_PAGE[view];

      return page === undefined ? [] : [phonePageTitle(view, page), ...page.words];
    },
    tokens,
    workspaceName: chosen?.name,
  });

  return { groups, signedIn, reading };
}
