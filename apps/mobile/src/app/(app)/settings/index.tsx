import { ACCOUNT_STATUS } from "@repo/credentials/snapshot";
import { PRODUCT_SURFACE } from "@repo/features/analytics";
import { FEEDBACK_WORDS } from "@repo/features/feedback";
import {
  PUSH_NOTIFICATIONS_STATE,
  PUSH_NOTIFICATIONS_TITLE,
  pushNotifyLabel,
} from "@repo/features/push-device-model";
import { matchesTokens, searchTokens } from "@repo/features/search-tokens";
import { SOCIAL_PROVIDER_LABEL } from "@repo/features/sign-in-provider";
import { noResultsForWords } from "@repo/features/words";
import { selectAccount, selectWorkspaces } from "@repo/host/app-state-reads";
import {
  SETTINGS_DEVICE_GROUP_HEADING,
  SETTINGS_PAGE_GROUP,
  SETTINGS_PAGE_GROUP_HEADING,
  SETTINGS_PAGE_GROUPS,
  SETTINGS_PAGE_TITLE,
  SETTINGS_VIEW,
  type SettingsPageGroup,
  type SettingsView,
} from "@repo/settings/settings-views";
import {
  AccountRow,
  EmptyState,
  GLYPH,
  type Glyph,
  glyphSymbol,
  ListSection,
  PUSH_ROW_GOES,
  PushRow,
  SCREEN_GROUND,
  Screen,
  SettingsForm,
} from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { Stack, useRouter } from "expo-router";
import { useState } from "react";
import { useChosenWorkspace } from "../../../chosen-workspace.js";
import { appStateQuery } from "../../../host/app-state-query.js";
import {
  NOTIFICATION_STANDING,
  useNotificationPermission,
} from "../../../notification-permission.js";
import {
  notificationsAllowed,
  useFixtureRun,
  usePushDeviceKey,
  usePushDeviceStanding,
} from "../../../push-device.js";
import { billingShown, useHeldBilling } from "../../../settings-billing.js";
import { SETTINGS_ROUTE, type SettingsRoute } from "../../../settings-button.js";
import { useSurfaceOpen } from "../../../surface-open.js";

export { ScreenBoundary as ErrorBoundary } from "../../../screen-boundary.js";

const SEARCH_WORDS = { PLACEHOLDER: "Search settings" } as const;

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

function pageTitle(view: SettingsView, page: PhonePage): string {
  return page.title ?? SETTINGS_PAGE_TITLE[view];
}

function groupHeading(group: SettingsPageGroup, workspaceName: string | undefined) {
  if (group === SETTINGS_PAGE_GROUP.WORKSPACE) return workspaceName;

  if (group === SETTINGS_PAGE_GROUP.THIS_MAC) return SETTINGS_DEVICE_GROUP_HEADING;

  return SETTINGS_PAGE_GROUP_HEADING[group];
}

interface ShownPage {
  readonly view: SettingsView;
  readonly page: PhonePage;
}

function shownGroups(
  stands: (view: SettingsView) => boolean,
  tokens: readonly string[],
  workspaceName: string | undefined,
) {
  return SETTINGS_PAGE_GROUPS.map(({ group, pages }) => {
    const heading = groupHeading(group, workspaceName);

    const shown = pages.flatMap((view): readonly ShownPage[] => {
      const page = PHONE_PAGE[view];

      if (page === undefined || !stands(view)) return [];

      const lines = [pageTitle(view, page), ...page.words, ...(heading ? [heading] : [])];

      return matchesTokens(lines, tokens) ? [{ view, page }] : [];
    });

    return { group, heading, shown };
  }).filter(({ shown }) => shown.length > 0);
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

export default function SettingsScreen() {
  const router = useRouter();
  useSurfaceOpen(PRODUCT_SURFACE.SETTINGS);
  const { data: account } = useQuery({ ...appStateQuery, select: selectAccount });
  const { data: workspaces = [] } = useQuery({ ...appStateQuery, select: selectWorkspaces });
  const { chosen } = useChosenWorkspace(workspaces);
  const billing = billingShown(useHeldBilling(chosen));
  const notifications = useNotificationsRow();
  const [query, setQuery] = useState("");
  const tokens = searchTokens(query);
  const signedIn = account?.status === ACCOUNT_STATUS.SIGNED_IN ? account : undefined;

  const stands = (view: SettingsView) =>
    (chosen !== undefined || !NEEDS_WORKSPACE.has(view)) &&
    (view !== SETTINGS_VIEW.BILLING || billing) &&
    (view !== SETTINGS_VIEW.THIS_MAC || notifications.shown) &&
    (view !== SETTINGS_VIEW.ACCOUNT || signedIn !== undefined);

  const groups = shownGroups(stands, tokens, chosen?.name);

  const row = ({ view, page }: ShownPage) => {
    const open = () => router.push(page.route);

    if (view === SETTINGS_VIEW.ACCOUNT && signedIn !== undefined && tokens.length === 0) {
      return (
        <AccountRow
          key={view}
          name={signedIn.name ?? signedIn.email}
          email={signedIn.email}
          picture={signedIn.pictureUrl}
          detail={`Signed in with ${SOCIAL_PROVIDER_LABEL[signedIn.provider]}`}
          onPress={open}
        />
      );
    }

    return (
      <PushRow
        key={view}
        symbol={page.symbol}
        label={pageTitle(view, page)}
        detail={view === SETTINGS_VIEW.THIS_MAC ? notifications.detail : undefined}
        goes={PUSH_ROW_GOES.PAGE}
        onPress={open}
        testId={page.testId}
      />
    );
  };

  return (
    <>
      <Stack.Screen>
        <Stack.SearchBar
          placeholder={SEARCH_WORDS.PLACEHOLDER}
          onChangeText={(event) => setQuery(event.nativeEvent.text)}
          onCancelButtonPress={() => setQuery("")}
        />
      </Stack.Screen>
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Button
          icon={glyphSymbol(GLYPH.CLOSE)}
          accessibilityLabel={"Done"}
          onPress={() => router.back()}
        >
          {"Done"}
        </Stack.Toolbar.Button>
      </Stack.Toolbar>
      <Screen ground={SCREEN_GROUND.GROUPED}>
        {groups.length === 0 ? (
          <EmptyState title={noResultsForWords(query)} symbol={GLYPH.SEARCH} />
        ) : (
          <SettingsForm>
            {groups.map(({ group, heading, shown }) => (
              <ListSection key={group} title={heading}>
                {shown.map(row)}
              </ListSection>
            ))}
          </SettingsForm>
        )}
      </Screen>
    </>
  );
}
