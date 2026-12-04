import { ACCOUNT_STATUS } from "@repo/credentials/snapshot";
import { SETUP_GATE } from "@repo/settings";
import {
  BAR_TITLE,
  ElevatedGround,
  FailureNoticeLayer,
  NO_GROUND,
  useColors,
  useWindowSizeClass,
  WINDOW_SIZE_CLASS,
} from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { Stack, useIsFocused } from "expo-router";
import { type ReactElement, type ReactNode, useEffect } from "react";
import { useComposerDraftsSignOut } from "../../agents/composer-drafts.js";
import { useHandedAgentSignOut } from "../../agents/handed-agent.js";
import { MachineAsks } from "../../agents/machine-asks.js";
import { useHeldSendsSignOut } from "../../agents/use-agent-composer.js";
import { useAppNotReadyCount } from "../../app-ready.js";
import { useCrashReportAccount, useCrashReports } from "../../crash-reports.js";
import { appStateQuery } from "../../host/app-state-query.js";
import { launchPillField, launchSharePage } from "../../host/launch-arguments.js";
import { useHostConnectLink } from "../../host-connect-link.js";
import { useRefusedStartsKept } from "../../inbox/use-thread-answer.js";
import { useInboxWidget } from "../../inbox-widget/use-inbox-widget.js";
import { useInputLagCount } from "../../input-lag.js";
import { useLaunchLoadCount } from "../../launch-load.js";
import { useLiveActivity } from "../../live-activity/use-live-activity.js";
import { MenuCommands } from "../../menu-commands/menu-commands.js";
import { useNewTaskDraftsSignOut } from "../../new-task-draft.js";
import { useInboxNotifications } from "../../notifications.js";
import { useKeptStandingSignOut, usePushRegistration } from "../../push-device.js";
import { useResumeLoadCount } from "../../resume-load.js";
import { useCommentDraftsSignOut } from "../../screens/comment-screens.js";
import { useRecentOpenedSignOut } from "../../search/recent-opened.js";
import { useSetupGate } from "../../setup/use-setup-gate.js";
import { ShareSheetSnapshot, useShareSheet } from "../../share-sheet.js";
import { SHORT_SHEET_DETENTS } from "../../sheet-stack.js";
import { releaseSplashForLanding } from "../../splash.js";
import { useHoldPlacesStanding } from "../../split-columns.js";
import { SpotlightIndex } from "../../system-activity/spotlight-index.js";
import { useSystemActivity } from "../../system-activity/use-system-activity.js";
import { useHandedTaskSignOut } from "../../tasks/handed-task.js";
import { usePageDraftsSignOut } from "../../tasks/use-page-comments.js";
import { useNoticeForAccount, useOfflineNotice } from "../../use-write.js";

const SHEET_ROUTE = {
  SETTINGS: "settings",
  START_TASK: "start-task",
  SHARE: "share",
  START_AGENT: "start-agent",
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
  AGENT_KEY: "agent-key",
  CHATGPT_SIGN_IN: "chatgpt-sign-in",
  VARIABLE_VALUE: "variable-value",
  AUTOMATION_EDITOR: "automation-editor",
} as const;

const LIFTED_SHEETS: ReadonlySet<string> = new Set(Object.values(SHEET_ROUTE));

const SHEET_PRESENTATIONS: ReadonlySet<string | undefined> = new Set([
  "modal",
  "formSheet",
  "fullScreenModal",
]);

const START_PAGE: ReadonlySet<string> = new Set([SHEET_ROUTE.START_AGENT]);

function SheetNoticeLayer({ children }: { readonly children: ReactNode }) {
  return <FailureNoticeLayer inFront={useIsFocused()}>{children}</FailureNoticeLayer>;
}

function screenLayout({
  route,
  options,
  children,
}: {
  readonly route: { readonly name: string };
  readonly options: {
    readonly presentation?: string | undefined;
    readonly sheetAllowedDetents?: unknown;
  };
  readonly children: ReactElement;
}): ReactElement {
  const placed = SHEET_PRESENTATIONS.has(options.presentation) ? (
    <SheetNoticeLayer>{children}</SheetNoticeLayer>
  ) : (
    children
  );

  const lifted =
    LIFTED_SHEETS.has(route.name) &&
    !START_PAGE.has(route.name) &&
    options.sheetAllowedDetents === undefined;

  return lifted ? <ElevatedGround>{placed}</ElevatedGround> : placed;
}

export default function GuardedScreens() {
  const { data: signedIn = false } = useQuery({
    ...appStateQuery,
    select: (state) => state.account.status === ACCOUNT_STATUS.SIGNED_IN,
  });

  const { data: updateNeeded = false } = useQuery({
    ...appStateQuery,
    select: (state) => state.network.updateNeeded === true,
  });

  useAppNotReadyCount(signedIn && !updateNeeded);
  useLaunchLoadCount();
  useResumeLoadCount();
  useInputLagCount();
  usePushRegistration(signedIn);
  useInboxNotifications(signedIn);
  useLiveActivity(signedIn);
  useInboxWidget(signedIn);
  useSystemActivity(signedIn);
  useRecentOpenedSignOut(signedIn);
  useComposerDraftsSignOut(signedIn);
  usePageDraftsSignOut(signedIn);
  useNewTaskDraftsSignOut(signedIn);
  useKeptStandingSignOut(signedIn);
  useCommentDraftsSignOut(signedIn);
  useHeldSendsSignOut(signedIn);
  useHandedAgentSignOut(signedIn);
  useHandedTaskSignOut(signedIn);
  useCrashReports();
  useCrashReportAccount();
  useNoticeForAccount();
  useOfflineNotice();
  useRefusedStartsKept();
  useShareSheet(updateNeeded);
  useHostConnectLink(signedIn && !updateNeeded);
  const app = signedIn && !updateNeeded;
  const gate = useSetupGate(app);
  const tabsStand = app && gate === SETUP_GATE.NONE;
  useHoldPlacesStanding(tabsStand && !launchSharePage() && !launchPillField());

  useEffect(() => {
    if (!tabsStand) releaseSplashForLanding();
  }, [tabsStand]);

  const regular = useWindowSizeClass() === WINDOW_SIZE_CLASS.REGULAR;
  const colors = useColors();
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
      <MachineAsks signedIn={signedIn && !updateNeeded} />
      <Stack
        screenOptions={{
          headerShown: false,
          headerTintColor: colors.TEXT,
          headerTitleStyle: { ...BAR_TITLE.SCREEN, color: colors.TEXT },
          headerShadowVisible: false,
        }}
        screenLayout={screenLayout}
      >
        <Stack.Protected guard={tabsStand}>
          <Stack.Screen name="index" />
          <Stack.Screen name="(tabs)" options={{ animation: "none" }} />
          <Stack.Screen
            name={SHEET_ROUTE.SETTINGS}
            options={{ presentation: sheetPresentation, title: "Settings" }}
          />
          <Stack.Screen
            name={SHEET_ROUTE.START_TASK}
            options={{ presentation: sheetPresentation, title: "New task" }}
          />
          <Stack.Screen
            name={SHEET_ROUTE.SHARE}
            options={{ presentation: sheetPresentation, title: "Send to" }}
          />
          <Stack.Screen
            name={SHEET_ROUTE.START_AGENT}
            options={{ presentation: "fullScreenModal", title: "New agent" }}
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
            options={{ presentation: sheetPresentation, title: "New Manager" }}
          />
          <Stack.Screen
            name={SHEET_ROUTE.MANAGER_SETTINGS}
            options={{ presentation: sheetPresentation, title: "Manager settings" }}
          />
          <Stack.Screen
            name={SHEET_ROUTE.AUTOMATION_EDITOR}
            options={{ presentation: sheetPresentation, title: "Automation" }}
          />
          <Stack.Screen
            name={SHEET_ROUTE.VARIABLE_VALUE}
            options={{ ...shortSheet, title: "Add variable" }}
          />
          <Stack.Protected guard={launchPillField()}>
            <Stack.Screen name="pill-field" options={{ headerShown: true, title: "Pill field" }} />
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
        </Stack.Protected>
        <Stack.Protected guard={!signedIn && !updateNeeded}>
          <Stack.Screen name="sign-in" />
        </Stack.Protected>
        <Stack.Protected guard={updateNeeded}>
          <Stack.Screen name="update-needed" options={{ gestureEnabled: false }} />
        </Stack.Protected>
      </Stack>
    </>
  );
}
