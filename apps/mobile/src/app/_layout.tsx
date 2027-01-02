import "../host/polyfills.js";
import {
  AppIconAskProvider,
  type BrandColors,
  ChipMarkProvider,
  ChipNamesProvider,
  EmojiTonesProvider,
  FocusHeardContext,
  KeepingProvider,
  KeyHeardContext,
  LinkedMessagesProvider,
  LinkStandingsProvider,
  PlaybackToldContext,
  RowPickContext,
  useColors,
  WindowDimensionsProvider,
} from "@repo/ui-native";
import { DarkTheme, DefaultTheme, Slot, ThemeProvider } from "expo-router";
import { SplitView } from "expo-router/unstable-split-view";
import { type ReactNode, useEffect, useLayoutEffect, useMemo } from "react";
import { StyleSheet, useColorScheme, View } from "react-native";
import { useToneMemory } from "../agents/emoji-tones.js";
import { AppTheme } from "../app-theme.js";
import { withTapTraces } from "../crash-reports.js";
import { timeFirstFrame } from "../first-frame.js";
import { FocusRemoval } from "../focus-removal.js";
import { HostProvider } from "../host/host-provider.js";
import { InboxGroupsProvider } from "../inbox/inbox-groups.js";
import { InboxFeedProvider } from "../inbox/use-inbox-feed.js";
import { noteFieldFocus, noteKey } from "../input-lag.js";
import { useKeeping } from "../keeping.js";
import { LAUNCH_PHASE, noteLaunchPhase } from "../launch-phases.js";
import { MentionSourceProvider } from "../mention-source.js";
import { FacesLostCounted } from "../picture-lost.js";
import { ListAsideKeeper, useListStandsAside } from "../place-standing.js";
import { usePlaybackTold } from "../playback-told.js";
import { forgetRetiredSettings } from "../retired-settings.js";
import { notePick } from "../row-picks.js";
import { AppSidebarPane } from "../screens/app-sidebar-pane.js";
import { AgentListProvider } from "../screens/dms-screens.js";
import { MediaCommentSheet } from "../screens/media-comment-sheet.js";
import { PlaceListColumn } from "../screens/place-columns.js";
import { SearchWordsProvider } from "../screens/search-screens.js";
import { ServiceReachedByPhone } from "../service-reached.js";
import { useAppSidebar } from "../sidebar-shown.js";
import { holdSplash } from "../splash.js";
import {
  keepSplitHost,
  PushedPageKeeper,
  SplitSidebarProvider,
  showPickedPage,
  useColumnWidths,
  usePlacesStanding,
  useSheetCovers,
  useSplitSidebar,
} from "../split-columns.js";
import { useAskedAppIcon, useChipMarks } from "../tasks/chip-marks.js";
import { useChipNames } from "../tasks/chip-names.js";
import { useAppLinkStandings } from "../tasks/link-standings.js";
import { useLinkedMessage } from "../tasks/linked-messages.js";
import { SectionIconAsking } from "../tasks/section-icon-ask.js";
import { ThreadPanel, ThreadPanelProvider, useInspectorProps } from "../thread-panel.js";
import { UnderOfflineStrip } from "../under-offline-strip.js";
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

const styles = StyleSheet.create({
  column: { flex: 1 },
});

function CoveredBySheets({ children }: { readonly children: ReactNode }) {
  const covered = useSheetCovers();

  return (
    <View style={styles.column} collapsable={false} accessibilityElementsHidden={covered}>
      {children}
    </View>
  );
}

function AppFrame() {
  return (
    <ThreadPanelProvider>
      <AppLayout />
    </ThreadPanelProvider>
  );
}

function AppLayout() {
  const placesStand = usePlacesStanding();

  if (!useAppSidebar()) return <Slot />;

  return (
    <SectionIconAsking>
      <SearchWordsProvider>
        <AppSplitView placesStand={placesStand} />
      </SearchWordsProvider>
    </SectionIconAsking>
  );
}

function AppSplitView({ placesStand }: { readonly placesStand: boolean }) {
  const listAside = useListStandsAside();
  const sidebar = useSplitSidebar(listAside);
  const inspector = useInspectorProps();
  const widths = useColumnWidths(listAside);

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
      <PushedPageKeeper />
      <ListAsideKeeper />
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
            <CoveredBySheets>
              <AppSidebarPane />
            </CoveredBySheets>
          ) : null}
        </SplitView.Column>
        <SplitView.Column>
          {placesStand ? (
            <CoveredBySheets>
              <PlaceListColumn />
            </CoveredBySheets>
          ) : null}
        </SplitView.Column>
        <SplitView.Inspector>
          {placesStand ? (
            <CoveredBySheets>
              <ThreadPanel />
            </CoveredBySheets>
          ) : null}
        </SplitView.Inspector>
      </SplitView>
    </SplitSidebarProvider>
  );
}

function ChipMarks({ children }: { readonly children: ReactNode }) {
  return <ChipMarkProvider markOf={useChipMarks()}>{children}</ChipMarkProvider>;
}

function EmojiTones({ children }: { readonly children: ReactNode }) {
  return <EmojiTonesProvider memory={useToneMemory()}>{children}</EmojiTonesProvider>;
}

function KeptScreens() {
  useLayoutEffect(() => noteLaunchPhase(LAUNCH_PHASE.COMMITTED), []);
  useEffect(timeFirstFrame, []);

  return (
    <KeepingProvider keeping={useKeeping()}>
      <ChipMarks>
        <AppIconAskProvider useAsked={useAskedAppIcon}>
          <ChipNamesProvider useNames={useChipNames}>
            <LinkedMessagesProvider useLinked={useLinkedMessage}>
              <RowPickContext value={notePick}>
                <PlaybackToldContext value={usePlaybackTold()}>
                  <KeyHeardContext value={noteKey}>
                    <FocusHeardContext value={noteFieldFocus}>
                      <EmojiTones>
                        <MentionSourceProvider>
                          <AgentListProvider>
                            <InboxFeedProvider>
                              <AppFrame />
                              <MediaCommentSheet />
                            </InboxFeedProvider>
                          </AgentListProvider>
                        </MentionSourceProvider>
                      </EmojiTones>
                    </FocusHeardContext>
                  </KeyHeardContext>
                </PlaybackToldContext>
              </RowPickContext>
            </LinkedMessagesProvider>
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
      <FocusRemoval />
      <WindowDimensionsProvider>
        <HostProvider>
          <AppTheme />
          <FacesLostCounted>
            <LinkStandingsProvider useStandings={useAppLinkStandings}>
              <InboxGroupsProvider>
                <ServiceReachedByPhone>
                  <VoiceCallProvider>
                    <UnderOfflineStrip>
                      <KeptScreens />
                    </UnderOfflineStrip>
                  </VoiceCallProvider>
                </ServiceReachedByPhone>
              </InboxGroupsProvider>
            </LinkStandingsProvider>
          </FacesLostCounted>
        </HostProvider>
      </WindowDimensionsProvider>
    </ThemeProvider>
  );
}

export default withTapTraces(RootLayout);
