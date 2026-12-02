// _layout.tsx -- the app's root: the host started over every screen, the one notice of a write that did not go, the voice call, and the app's screens, on an iPad in the detail of the system's split view beside the app's sidebar.

// What Hermes lacks is filled in before anything of the host loads.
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
import { useEffect, useMemo } from "react";
import { useColorScheme } from "react-native";
import { FaceAsking } from "../agents/face-ask.js";
import { withTapTraces } from "../crash-reports.js";
import { HostProvider } from "../host/host-provider.js";
import { launchHoldsNotices } from "../host/launch-arguments.js";
import { InboxAttentionProvider } from "../inbox/inbox-groups.js";
import { noteKey } from "../input-lag.js";
import { useKeeping } from "../keeping.js";
import { LAUNCH_PHASE, noteLaunchPhase } from "../launch-phases.js";
import { MentionSourceProvider } from "../mention-source.js";
import { useFeedStandsAlone } from "../place-standing.js";
import { notePick } from "../row-picks.js";
import { AppSidebarPane, useComposeAction } from "../screens/app-sidebar.js";
import { PlaceListColumn, PlacesHeldProvider } from "../screens/place-columns.js";
import { SidebarTasksProvider } from "../screens/task-screens.js";
import { ServiceReachedByPhone } from "../service-reached.js";
import { APP_SIDEBAR } from "../sidebar-shown.js";
import { holdSplash } from "../splash.js";
import {
  keepSplitHost,
  SplitSidebarProvider,
  showPickedPage,
  useColumnWidths,
  usePlacesStanding,
  useSplitSidebar,
} from "../split-columns.js";
import { useAskedAppIcon, useChipMarks } from "../tasks/chip-marks.js";
import { useChipNames } from "../tasks/chip-names.js";
import { ThreadPanel, ThreadPanelProvider, useInspectorProps } from "../thread-panel.js";
import { VoiceCallProvider } from "../voice-call.js";

export { RootBoundary as ErrorBoundary } from "../screen-boundary.js";

// The splash stands until the host's first screen has drawn (`HostProvider`), rather than going with expo-router's own hide over a blank screen.
holdSplash();

// Note that the root layout evaluates after every module it imports, so this is when the bundle's eager modules have run.
noteLaunchPhase(LAUNCH_PHASE.EVALUATED);

/**
 * The navigators' theme: react-navigation's own for the color scheme, its
 * `dark` flag following the system's and its colors the brand's, so a screen
 * or a bar that sets no ground, title or tint of its own stands on the
 * brand's ground in its ink, never a white body or the system's blue.
 */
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

/**
 * The app's screens (`(app)/_layout.tsx`): on an iPad, the last column of
 * the system's own three-column split view (UISplitViewController,
 * expo-router's `SplitView`), as Mail stands its mailboxes, a mailbox's
 * messages and the message: the app's sidebar first, read once for every
 * place with the Tasks tab's list (`SidebarTasksProvider`); then the list of
 * the place standing (`PlaceListColumn`), reading what each place holds
 * above the split view (`PlacesHeldProvider`), as its page does; then the
 * picked row's page, every page pushed over it included. The system draws
 * the glass, the selection, the sidebar's toggle, its swipe, its menu
 * command and the columns' edges, which a person drags; the sidebar stands
 * only while the app's places do (`usePlacesStanding`), so the sign-in,
 * setup, the update screen and a scratch page stand across the whole window
 * with no toggle, as Mail's account setup stands. Elsewhere, the screens
 * alone. Note that
 * the split view stands at the root, as UIKit has a split view stand, since
 * it may stand inside no other native navigator; and beside the page, the
 * thread of a Manager's chat opened there, in the split view's inspector.
 */
function AppFrame() {
  const placesStand = usePlacesStanding();

  if (!APP_SIDEBAR) return <Slot />;

  return (
    <SidebarTasksProvider>
      <PlacesHeldProvider>
        <ThreadPanelProvider>
          <AppSplitView placesStand={placesStand} />
        </ThreadPanelProvider>
      </PlacesHeldProvider>
    </SidebarTasksProvider>
  );
}

/**
 * The system's split view itself, telling its columns whether its sidebar
 * stands and what the list's bar leads with, Show Sidebar while the sidebar
 * is folded and New task's compose (`SplitSidebarProvider`),
 * its inspector at the trailing edge holding the thread of a Manager's
 * chat opened beside the chat (`ThreadPanel`), as Slack stands a thread on
 * an iPad. Note that the inspector stands mounted always and only shows or
 * hides, because the split view is built again whenever its count of
 * columns changes.
 */
function AppSplitView({ placesStand }: { readonly placesStand: boolean }) {
  const feedAlone = useFeedStandsAlone();
  const sidebar = useSplitSidebar(feedAlone);
  const compose = useComposeAction();
  const inspector = useInspectorProps();
  const widths = useColumnWidths(feedAlone);

  // Note that the places going, as on a sign-out, put away the list or the sidebar an upright window stood over the page, since the page alone is asked for before it and after it alike, so the split view applies nothing new and an empty overlay stood over sign-in.
  useEffect(() => {
    if (!placesStand) showPickedPage();
  }, [placesStand]);

  // Note that the split view's collapse and expand are heard by both the sidebar's standing and the inspector's thread, so each event calls both.
  const onCollapse = () => {
    sidebar.props.onCollapse();
    inspector?.onCollapse();
  };

  const onExpand = () => {
    sidebar.props.onExpand();
    inspector?.onExpand();
  };

  return (
    <SplitSidebarProvider sidebar={sidebar} compose={compose}>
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
        {/* Note that each column is the failure notice's place for a press inside it (`FailureNoticeColumn`), the page's included (`PlacesSlot`), so a refusal stands within the column it was pressed in rather than across a column's edge. */}
        <SplitView.Column>
          {/* Note that the sidebar stands the face picker its Managers' rows open (`FaceAsking`), as the place list column beside it stands its own. */}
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

/** The screens, under what their pictures', recordings', files', and messages' menus do, which says its failures in the notice above them, each row pick kept for the open it leads to (`row-picks.ts`) and each key a composer heard for its lag (`input-lag.ts`), an iPad's sidebar and list columns' rows as much as its pages', and the one source every composer's `@` offers from (`MentionSourceProvider`). */
function KeptScreens() {
  return (
    <KeepingProvider keeping={useKeeping()}>
      <ChipMarkProvider markOf={useChipMarks()}>
        <AppIconAskProvider useAsked={useAskedAppIcon}>
          <ChipNamesProvider useNames={useChipNames}>
            <RowPickContext value={notePick}>
              <KeyHeardContext value={noteKey}>
                <MentionSourceProvider>
                  <AppFrame />
                </MentionSourceProvider>
              </KeyHeardContext>
            </RowPickContext>
          </ChipNamesProvider>
        </AppIconAskProvider>
      </ChipMarkProvider>
    </KeepingProvider>
  );
}

/**
 * The root: the host, the one notice of a write that did not go, whether
 * the phone reaches the service, which every read that failed asks before it
 * says so, the voice call, which outlives every screen, and the screens
 * under them, in the
 * navigators' theme. Note that the theme's `dark` flag follows the system's
 * color scheme, because expo-router's stack sets every navigation bar's
 * style from it, and with no theme given it read the light default, so in
 * dark every bar's buttons, its search field and the keyboard it raised
 * drew light beside the dark tab bar. Every tap on it is traced
 * (`withTapTraces`).
 */
function RootLayout() {
  const dark = useColorScheme() === "dark";
  const colors = useColors();
  const theme = useMemo(() => navigationTheme(colors, dark), [colors, dark]);

  return (
    <ThemeProvider value={theme}>
      <HostProvider>
        <InboxAttentionProvider>
          <FailureNoticeProvider held={launchHoldsNotices()}>
            <ServiceReachedByPhone>
              <VoiceCallProvider>
                <KeptScreens />
              </VoiceCallProvider>
            </ServiceReachedByPhone>
          </FailureNoticeProvider>
        </InboxAttentionProvider>
      </HostProvider>
    </ThemeProvider>
  );
}

export default withTapTraces(RootLayout);
