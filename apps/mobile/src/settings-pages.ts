import { ACCOUNT_STATUS } from "@repo/credentials/snapshot";
import { FEEDBACK_WORDS } from "@repo/features/feedback";
import {
  PUSH_NOTIFICATIONS_STATE,
  PUSH_NOTIFICATIONS_TITLE,
  pushNotifyLabel,
} from "@repo/features/push-device-model";
import { selectAccount, selectWorkspaces } from "@repo/host/app-state-reads";
import {
  foundDeviceSettingsGroups,
  SETTINGS_PAGE_TITLE,
  SETTINGS_VIEW,
  type SettingsView,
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
    words: ["Members", "Invitations", "Workspace connections", "GitHub", "Slack", "Sentry"],
    testId: "settings-workspace",
  },
  [SETTINGS_VIEW.BILLING]: {
    route: SETTINGS_ROUTE.BILLING,
    symbol: GLYPH.BILLING,
    words: ["Usage", "Payment", "Card"],
    testId: "settings-billing",
  },
  [SETTINGS_VIEW.ENVIRONMENT]: {
    route: SETTINGS_ROUTE.CLOUD_ENVIRONMENT,
    symbol: GLYPH.ENVIRONMENT,
    words: ["Sandbox", "Variables", "Install software"],
    testId: "settings-cloud-environment",
  },
  [SETTINGS_VIEW.MEMORY]: { route: SETTINGS_ROUTE.MEMORY, symbol: GLYPH.MEMORY, words: [] },
  [SETTINGS_VIEW.ACCOUNT]: {
    route: SETTINGS_ROUTE.ACCOUNT,
    symbol: GLYPH.PERSON,
    words: ["Sign out", "Delete account", "Share usage data"],
  },
  [SETTINGS_VIEW.AGENTS]: {
    route: SETTINGS_ROUTE.AGENTS,
    symbol: GLYPH.AGENT,
    words: ["Keys", "Plans", "Default permissions", "Commit author"],
    testId: "settings-agents",
  },
  [SETTINGS_VIEW.HOSTS]: { route: SETTINGS_ROUTE.MACHINES, symbol: GLYPH.HOST, words: [] },
  [SETTINGS_VIEW.INTEGRATIONS]: {
    route: SETTINGS_ROUTE.INTEGRATIONS,
    symbol: GLYPH.PLUG,
    words: [],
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

export function phonePage(view: SettingsView): PhonePage | undefined {
  return PHONE_PAGE[view];
}

export function phonePageTitle(view: SettingsView, page: PhonePage): string {
  return page.title ?? SETTINGS_PAGE_TITLE[view];
}

function useNotificationsRow() {
  const notifications = useNotificationPermission();
  const device = usePushDeviceKey();
  const push = usePushDeviceStanding(device);
  const fixture = useFixtureRun();
  const allowed = notificationsAllowed(fixture, notifications.standing);

  const shown =
    allowed ||
    notifications.standing === NOTIFICATION_STANDING.REFUSED ||
    notifications.standing === NOTIFICATION_STANDING.UNASKED;

  const detail = !allowed
    ? PUSH_NOTIFICATIONS_STATE.OFF
    : push.standing === undefined
      ? PUSH_NOTIFICATIONS_STATE.ON
      : pushNotifyLabel(push.standing.notify);

  return { shown, detail };
}

export function useFoundSettingsPages(tokens: readonly string[]) {
  const { data: account } = useQuery({ ...appStateQuery, select: selectAccount });
  const { data: workspaces = [] } = useQuery({ ...appStateQuery, select: selectWorkspaces });
  const { chosen } = useChosenWorkspace(workspaces);
  const billing = billingShown(useHeldBilling(chosen));
  const notifications = useNotificationsRow();
  const signedIn = account?.status === ACCOUNT_STATUS.SIGNED_IN ? account : undefined;

  const stands = (view: SettingsView) =>
    PHONE_PAGE[view] !== undefined &&
    (chosen !== undefined || !NEEDS_WORKSPACE.has(view)) &&
    (view !== SETTINGS_VIEW.BILLING || billing) &&
    (view !== SETTINGS_VIEW.THIS_MAC || notifications.shown) &&
    (view !== SETTINGS_VIEW.ACCOUNT || signedIn !== undefined);

  const groups = foundDeviceSettingsGroups({
    stands,
    words: (view) => {
      const page = PHONE_PAGE[view];

      return page === undefined ? [] : [phonePageTitle(view, page), ...page.words];
    },
    tokens,
    workspaceName: chosen?.name,
  });

  return { groups, signedIn, notificationsDetail: notifications.detail };
}
