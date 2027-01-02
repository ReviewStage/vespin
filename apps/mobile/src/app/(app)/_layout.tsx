import { ACCOUNT_STATUS } from "@repo/credentials/snapshot";
import { USAGE_WORDS } from "@repo/features/agent-usage-model";
import { GITHUB_TOKEN_WORDS } from "@repo/features/github-token-words";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { SETUP_GATE } from "@repo/settings";
import {
  BAR_TITLE,
  ElevatedGround,
  NO_GROUND,
  useBarScheme,
  useColors,
  useWindowSizeClass,
  WINDOW_SIZE_CLASS,
} from "@repo/ui-native";

import { Stack, useIsFocused } from "expo-router";
import { type ComponentProps, type ReactElement, useCallback, useState } from "react";
import { StyleSheet, View } from "react-native";
import { useChiefAsksSignOut } from "../../agents/chief-ask.js";
import { useHandedAgentSignOut } from "../../agents/handed-agent.js";
import { MachineAsks } from "../../agents/machine-asks.js";
import { useHeldSendsSignOut } from "../../agents/use-agent-composer.js";
import { useAppNotReadyCount } from "../../app-ready.js";
import { useCrashReportAccount, useCrashReports } from "../../crash-reports.js";
import { useKeptDrafts } from "../../device-draft-files.js";
import { useDroppedPushCount } from "../../dropped-push-count.js";
import {
  launchPillField,
  launchSharePage,
  launchStubsAuthServer,
  launchSwipeCard,
} from "../../host/launch-arguments.js";
import { useAppState } from "../../host/use-app-state.js";
import { useHostConnectLink } from "../../host-connect-link.js";
import {
  useInboxDraftsSignOut,
  useRefusedMessagesKept,
  useRefusedStartsKept,
} from "../../inbox/use-thread-answer.js";
import { InboxWidgetKeeper } from "../../inbox-widget/use-inbox-widget.js";
import { useInputLagCount } from "../../input-lag.js";
import { useKeptOpenCount } from "../../kept-open-count.js";
import { useLaunchLoadCount } from "../../launch-load.js";
import { useLiveActivity } from "../../live-activity/use-live-activity.js";
import { useFootprintCount } from "../../memory-footprint.js";
import { MenuCommands } from "../../menu-commands/menu-commands.js";
import { useNotificationPrompt } from "../../notification-permission.js";
import { useNotificationServiceCount } from "../../notification-service-count.js";
import { useInboxNotifications } from "../../notifications.js";
import { useOtaStepCount } from "../../ota-step-count.js";
import { useFixtureRun, useKeptStandingSignOut, usePushRegistration } from "../../push-device.js";
import { useResumeLoadCount, useResumeTrace } from "../../resume-load.js";
import { useCommentDraftsSignOut } from "../../screens/comment-screens.js";
import { useScrollHitchCount } from "../../scroll-hitch-count.js";
import { useRecentOpenedSignOut } from "../../search/recent-opened.js";
import { SessionReplayKeeper } from "../../session-replay.js";
import { useSetupGate } from "../../setup/use-setup-gate.js";
import { useShakeUndo } from "../../shake-undo/shake-undo.js";
import { ShareSheetSnapshot, useShareSheetSignOut } from "../../share-sheet.js";
import { SHORT_SHEET_DETENTS } from "../../sheet-stack.js";
import { ShownScreenKeeper } from "../../shown-screen-keeper.js";
import { useHoldPlacesStanding, useHoldSheetCovers } from "../../split-columns.js";
import { useSplitPicksSignOut } from "../../split-picks.js";
import { deduplicatePushRouter } from "../../stack-router.js";
import { useSteadyLoadCount } from "../../steady-load.js";
import { useSwitchCount } from "../../switch-count.js";
import { SpotlightIndex } from "../../system-activity/spotlight-index.js";
import { useSystemActivity } from "../../system-activity/use-system-activity.js";
import { useCommentRefusalsSignOut } from "../../tasks/comment-refusals.js";
import { useHandedTaskSignOut } from "../../tasks/handed-task.js";
import { usePageDraftsSignOut } from "../../tasks/use-page-comments.js";
import { useTransitionCount } from "../../transition-count.js";
import { useNoticeForAccount, useOfflineNotice } from "../../use-write.js";
import { useWorkspaceShownTold } from "../../workspace-shown.js";

const SHEET_ROUTE = {
  SETTINGS: "settings",
  SHARE: "share",
  AGENT_PORTS: "agent-ports",
  TASK_RELATION: "task-relation",
  MOVE_TASK: "move-task",
  EDIT_DESCRIPTION: "edit-description",
  TASK_FOLLOWING: "task-following",
  TASK_COMMENT: "task-comment",
  ADD_FOLLOWER: "add-follower",
  NEW_WORKSPACE: "new-workspace",
  NEW_MANAGER: "new-manager",
  MANAGER_SETTINGS: "manager-settings",
  MANAGER_USAGE: "manager-usage",
  AGENT_KEY: "agent-key",
  CHATGPT_SIGN_IN: "chatgpt-sign-in",
  GEMINI_SIGN_IN: "gemini-sign-in",
  USAGE_CAP: "usage-cap",
  GITHUB_TOKEN: "github-token",
  INVITE_PEOPLE: "invite-people",
  AUTOMATION_EDITOR: "automation-editor",
} as const;

const LIFTED_SHEETS: ReadonlySet<string> = new Set(Object.values(SHEET_ROUTE));

const TABS_ROUTE = "(tabs)";

const styles = StyleSheet.create({
  behindSheets: { flex: 1 },
});

function BehindSheets({
  asking,
  children,
}: {
  readonly asking: boolean;
  readonly children: ReactElement;
}): ReactElement {
  const inFront = useIsFocused();
  const covered = asking || !inFront;
  useHoldSheetCovers(covered);

  return (
    <View style={styles.behindSheets} collapsable={false} accessibilityElementsHidden={covered}>
      {children}
    </View>
  );
}

type ScreenLayoutProps = Parameters<NonNullable<ComponentProps<typeof Stack>["screenLayout"]>>[0];

function screenLayout(
  { route, options, children }: ScreenLayoutProps,
  asking: boolean,
): ReactElement {
  if (route.name === TABS_ROUTE) return <BehindSheets asking={asking}>{children}</BehindSheets>;

  const lifted = LIFTED_SHEETS.has(route.name) && options.sheetAllowedDetents === undefined;

  return lifted ? <ElevatedGround>{children}</ElevatedGround> : children;
}

function RootKept({
  signedIn,
  updateNeeded,
}: {
  readonly signedIn: boolean;
  readonly updateNeeded: boolean;
}) {
  useAppNotReadyCount(signedIn && !updateNeeded);
  useLaunchLoadCount();
  useResumeLoadCount();
  useResumeTrace();
  useSteadyLoadCount();
  useInputLagCount();
  useFootprintCount();
  useOtaStepCount();
  useKeptOpenCount();
  useDroppedPushCount();
  useScrollHitchCount();
  useNotificationServiceCount(signedIn);
  usePushRegistration(signedIn);
  useInboxNotifications(signedIn);
  useLiveActivity(signedIn);
  useSystemActivity(signedIn);
  useRecentOpenedSignOut(signedIn);
  useInboxDraftsSignOut(signedIn);
  useSplitPicksSignOut(signedIn);
  useChiefAsksSignOut(signedIn);
  usePageDraftsSignOut(signedIn);
  useKeptStandingSignOut(signedIn);
  useCommentDraftsSignOut(signedIn);
  useCommentRefusalsSignOut(signedIn);
  useHeldSendsSignOut(signedIn);
  useHandedAgentSignOut(signedIn);
  useHandedTaskSignOut(signedIn);
  useCrashReports();
  useCrashReportAccount();
  useNoticeForAccount();
  useOfflineNotice();
  useShakeUndo();
  useRefusedStartsKept();
  useRefusedMessagesKept();
  useShareSheetSignOut();
  useHostConnectLink(signedIn && !updateNeeded);
  useWorkspaceShownTold(signedIn);
  useSwitchCount();

  return null;
}

const selectSignedInNow = (state: AppStateSnapshot) =>
  state.account.status === ACCOUNT_STATUS.SIGNED_IN;

const selectUpdateNeeded = (state: AppStateSnapshot) => state.network.updateNeeded === true;

export default function GuardedScreens() {
  const signedIn = useAppState(selectSignedInNow) ?? false;

  useKeptDrafts(signedIn);

  const updateNeeded = useAppState(selectUpdateNeeded) ?? false;

  const app = signedIn && !updateNeeded;
  const [asking, setAsking] = useState(false);

  const layoutScreen = useCallback(
    (props: ScreenLayoutProps) => screenLayout(props, asking),
    [asking],
  );

  const { gate, mayCome: setupMayCome } = useSetupGate(app);
  const tabsStand = app && gate === SETUP_GATE.NONE;
  useHoldPlacesStanding(
    tabsStand && !launchSharePage() && !launchPillField() && !launchSwipeCard(),
  );

  const fixture = useFixtureRun();
  useNotificationPrompt(tabsStand && !setupMayCome && !fixture && !launchStubsAuthServer());

  const regular = useWindowSizeClass() === WINDOW_SIZE_CLASS.REGULAR;
  const colors = useColors();
  const statusBarStyle = useBarScheme() === "dark" ? "light" : "dark";
  const transitions = useTransitionCount(LIFTED_SHEETS);
  const sheetPresentation = regular ? "formSheet" : "modal";

  const shortSheet = regular
    ? { presentation: "formSheet" as const }
    : {
        presentation: "formSheet" as const,
        sheetAllowedDetents: SHORT_SHEET_DETENTS,
        sheetGrabberVisible: true,
        contentStyle: { backgroundColor: NO_GROUND },
      };

  return (
    <>
      <MenuCommands signedIn={signedIn && !updateNeeded} />
      <ShareSheetSnapshot />
      <SpotlightIndex signedIn={signedIn} />
      <MachineAsks signedIn={app} onShown={setAsking} />
      <Stack
        UNSTABLE_router={deduplicatePushRouter}
        screenOptions={{
          headerShown: false,
          statusBarStyle,
          headerTintColor: colors.TEXT,
          headerTitleStyle: { ...BAR_TITLE.SCREEN, color: colors.TEXT },
          headerShadowVisible: false,
        }}
        screenLayout={layoutScreen}
        {...transitions}
      >
        <Stack.Protected guard={tabsStand}>
          <Stack.Screen name="index" />
          <Stack.Screen name={TABS_ROUTE} options={{ animation: "none" }} />
          <Stack.Screen
            name={SHEET_ROUTE.SETTINGS}
            options={{ presentation: sheetPresentation, title: "Settings" }}
          />
          <Stack.Screen
            name={SHEET_ROUTE.SHARE}
            options={{ presentation: sheetPresentation, title: "Send to" }}
          />
          <Stack.Screen
            name={SHEET_ROUTE.AGENT_PORTS}
            options={{ ...shortSheet, title: "Ports" }}
          />
          <Stack.Screen
            name={SHEET_ROUTE.TASK_RELATION}
            options={{ presentation: sheetPresentation, title: "Task relation" }}
          />
          <Stack.Screen
            name={SHEET_ROUTE.MOVE_TASK}
            options={{ ...shortSheet, title: "Move to workspace" }}
          />
          <Stack.Screen
            name={SHEET_ROUTE.EDIT_DESCRIPTION}
            options={{ presentation: sheetPresentation, title: "Edit description" }}
          />
          <Stack.Screen
            name={SHEET_ROUTE.TASK_FOLLOWING}
            options={{ ...shortSheet, title: "Followers" }}
          />
          <Stack.Screen
            name={SHEET_ROUTE.TASK_COMMENT}
            options={{ ...shortSheet, title: "Comment" }}
          />
          <Stack.Screen
            name={SHEET_ROUTE.ADD_FOLLOWER}
            options={{ presentation: sheetPresentation, title: "Add a follower" }}
          />
          <Stack.Screen
            name={SHEET_ROUTE.NEW_WORKSPACE}
            options={{ presentation: sheetPresentation, title: "New workspace" }}
          />
          <Stack.Screen
            name={SHEET_ROUTE.NEW_MANAGER}
            options={{ presentation: "modal", title: "New manager" }}
          />
          <Stack.Screen
            name={SHEET_ROUTE.MANAGER_SETTINGS}
            options={{ presentation: "modal", title: "Manager settings" }}
          />
          <Stack.Screen
            name={SHEET_ROUTE.MANAGER_USAGE}
            options={{ ...shortSheet, title: USAGE_WORDS.USAGE }}
          />
          <Stack.Screen
            name={SHEET_ROUTE.AUTOMATION_EDITOR}
            options={{ presentation: sheetPresentation, title: "Automation" }}
          />
          <Stack.Screen
            name={SHEET_ROUTE.GITHUB_TOKEN}
            options={{ presentation: sheetPresentation, title: GITHUB_TOKEN_WORDS.TITLE }}
          />
          <Stack.Screen
            name={SHEET_ROUTE.INVITE_PEOPLE}
            options={{ presentation: sheetPresentation, title: "Invite people" }}
          />
          <Stack.Protected guard={launchPillField()}>
            <Stack.Screen name="pill-field" options={{ headerShown: true, title: "Pill field" }} />
          </Stack.Protected>
          <Stack.Protected guard={launchSwipeCard()}>
            <Stack.Screen name="swipe-card" options={{ headerShown: false }} />
          </Stack.Protected>
          <Stack.Protected guard={launchSharePage()}>
            <Stack.Screen name="share-page" options={{ presentation: sheetPresentation }} />
          </Stack.Protected>
        </Stack.Protected>
        <Stack.Protected guard={app && gate !== SETUP_GATE.NONE}>
          <Stack.Screen name="setup" options={{ animation: "none", gestureEnabled: false }} />
        </Stack.Protected>
        <Stack.Protected guard={app}>
          <Stack.Screen
            name={SHEET_ROUTE.AGENT_KEY}
            options={{ presentation: sheetPresentation, title: "Agent key" }}
          />
          <Stack.Screen
            name={SHEET_ROUTE.CHATGPT_SIGN_IN}
            options={{ presentation: sheetPresentation, title: "Codex plan" }}
          />
          <Stack.Screen
            name={SHEET_ROUTE.GEMINI_SIGN_IN}
            options={{ presentation: sheetPresentation, title: "Google AI plan" }}
          />
          <Stack.Screen
            name={SHEET_ROUTE.USAGE_CAP}
            options={{ presentation: sheetPresentation, title: "Usage cap" }}
          />
        </Stack.Protected>
        <Stack.Protected guard={!signedIn && !updateNeeded}>
          <Stack.Screen name="sign-in" />
        </Stack.Protected>
        <Stack.Protected guard={updateNeeded}>
          <Stack.Screen name="update-needed" options={{ gestureEnabled: false }} />
        </Stack.Protected>
      </Stack>
      <RootKept signedIn={signedIn} updateNeeded={updateNeeded} />
      <InboxWidgetKeeper signedIn={signedIn} />
      <ShownScreenKeeper />
      <SessionReplayKeeper />
    </>
  );
}
