import "../host/polyfills.js";
import {
  AppIconAskProvider,
  type BrandColors,
  ChipMarkProvider,
  ChipNamesProvider,
  FailureNoticeColumn,
  FailureNoticeProvider,
  KeepingProvider,
  KeyHeardContext,
  RowPickContext,
  useColors,
} from "@repo/ui-native";
import { DarkTheme, DefaultTheme, Slot, ThemeProvider } from "expo-router";
import { SplitView } from "expo-router/unstable-split-view";
import { type ReactNode, useEffect, useLayoutEffect, useMemo } from "react";
import { useColorScheme } from "react-native";
import { FaceAsking } from "../agents/face-ask.js";
import { withTapTraces } from "../crash-reports.js";
import { timeFirstFrame } from "../first-frame.js";
import { HostProvider } from "../host/host-provider.js";
import { launchHoldsNotices } from "../host/launch-arguments.js";
import { InboxGroupsProvider } from "../inbox/inbox-groups.js";
import { noteKey } from "../input-lag.js";
import { useKeeping } from "../keeping.js";
import { LAUNCH_PHASE, noteLaunchPhase } from "../launch-phases.js";
import { MentionSourceProvider } from "../mention-source.js";
import { useListStandsAside } from "../place-standing.js";
import { forgetRetiredSettings } from "../retired-settings.js";
import { notePick } from "../row-picks.js";
import { AppSidebarPane } from "../screens/app-sidebar-pane.js";
import { AgentListProvider } from "../screens/dms-screens.js";
import { PlaceListColumn, PlacesHeldProvider } from "../screens/place-columns.js";
import { ServiceReachedByPhone } from "../service-reached.js";
import { APP_SIDEBAR } from "../sidebar-shown.js";
import { holdSplash } from "../splash.js";
import {
  keepSplitHost,
  SplitSidebarProvider,
  showPickedPage,
  useColumnWidths,
  usePlacesStanding,
  useShowPushedPage,
  useSplitSidebar,
} from "../split-columns.js";
import { useAskedAppIcon, useChipMarks } from "../tasks/chip-marks.js";
import { useChipNames } from "../tasks/chip-names.js";
import { SectionIconAsking } from "../tasks/section-icon-ask.js";
import { ThreadPanel, ThreadPanelProvider, useInspectorProps } from "../thread-panel.js";
import { VoiceCallProvider } from "../voice-call.js";

export { RootBoundary as ErrorBoundary } from "../screen-boundary.js";

holdSplash();

noteLaunchPhase(LAUNCH_PHASE.EVALUATED);

function navigationTheme(colors: BrandColors, dark: boolean) {
  const base = dark ? DarkTheme : DefaultTheme;

  return {
    ...base,
    dark,
    colors: {
      primary: colors.TEXT,
      background: colors.GROUND,
      card: colors.GROUND,
      text: colors.TEXT,
      border: colors.CHIP_EDGE,
      notification: colors.ACCENT,
    },
  };
}

function AppFrame() {
  const placesStand = usePlacesStanding();

  if (!APP_SIDEBAR) return <Slot />;

  return (
    <SectionIconAsking>
      <PlacesHeldProvider>
        <ThreadPanelProvider>
          <AppSplitView placesStand={placesStand} />
        </ThreadPanelProvider>
      </PlacesHeldProvider>
    </SectionIconAsking>
  );
}

function AppSplitView({ placesStand }: { readonly placesStand: boolean }) {
  const listAside = useListStandsAside();
  const sidebar = useSplitSidebar(listAside);
  const inspector = useInspectorProps();
  const widths = useColumnWidths(listAside);
  useShowPushedPage();

  useEffect(() => {
    if (!placesStand) showPickedPage();
  }, [placesStand]);

  const onCollapse = () => {
    sidebar.props.onCollapse();
    inspector?.onCollapse();
  };

  const onExpand = () => {
    sidebar.props.onExpand();
    inspector?.onExpand();
  };

  return (
    <SplitSidebarProvider sidebar={sidebar}>
      <SplitView
        ref={keepSplitHost}
        onDisplayModeWillChange={sidebar.props.onDisplayModeWillChange}
        showInspector={inspector?.showInspector ?? false}
        onInspectorHide={inspector?.onInspectorHide}
        onCollapse={onCollapse}
        onExpand={onExpand}
        primaryBackgroundStyle="sidebar"
        displayModeButtonVisibility={placesStand ? "automatic" : "never"}
        presentsWithGesture={placesStand && sidebar.presentsWithGesture}
        topColumnForCollapsing="secondary"
        columnMetrics={widths}
        preferredSplitBehavior={sidebar.behavior}
        preferredDisplayMode={placesStand ? sidebar.preferred : "secondaryOnly"}
      >
        <SplitView.Column>
          {placesStand ? (
            <FailureNoticeColumn>
              <FaceAsking>
                <AppSidebarPane />
              </FaceAsking>
            </FailureNoticeColumn>
          ) : null}
        </SplitView.Column>
        <SplitView.Column>
          {placesStand ? (
            <FailureNoticeColumn>
              <PlaceListColumn />
            </FailureNoticeColumn>
          ) : null}
        </SplitView.Column>
        <SplitView.Inspector>
          {placesStand ? (
            <FailureNoticeColumn>
              <ThreadPanel />
            </FailureNoticeColumn>
          ) : null}
        </SplitView.Inspector>
      </SplitView>
    </SplitSidebarProvider>
  );
}

function ChipMarks({ children }: { readonly children: ReactNode }) {
  return <ChipMarkProvider markOf={useChipMarks()}>{children}</ChipMarkProvider>;
}

function KeptScreens() {
  useLayoutEffect(() => noteLaunchPhase(LAUNCH_PHASE.COMMITTED), []);
  useEffect(timeFirstFrame, []);

  return (
    <KeepingProvider keeping={useKeeping()}>
      <ChipMarks>
        <AppIconAskProvider useAsked={useAskedAppIcon}>
          <ChipNamesProvider useNames={useChipNames}>
            <RowPickContext value={notePick}>
              <KeyHeardContext value={noteKey}>
                <MentionSourceProvider>
                  <AgentListProvider>
                    <AppFrame />
                  </AgentListProvider>
                </MentionSourceProvider>
              </KeyHeardContext>
            </RowPickContext>
          </ChipNamesProvider>
        </AppIconAskProvider>
      </ChipMarks>
    </KeepingProvider>
  );
}

function RootLayout() {
  const dark = useColorScheme() === "dark";
  const colors = useColors();
  const theme = useMemo(() => navigationTheme(colors, dark), [colors, dark]);
  useEffect(forgetRetiredSettings, []);

  return (
    <ThemeProvider value={theme}>
      <HostProvider>
        <InboxGroupsProvider>
          <FailureNoticeProvider held={launchHoldsNotices()}>
            <ServiceReachedByPhone>
              <VoiceCallProvider>
                <KeptScreens />
              </VoiceCallProvider>
            </ServiceReachedByPhone>
          </FailureNoticeProvider>
        </InboxGroupsProvider>
      </HostProvider>
    </ThemeProvider>
  );
}

export default withTapTraces(RootLayout);
