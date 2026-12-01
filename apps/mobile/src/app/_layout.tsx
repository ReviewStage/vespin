// _layout.tsx -- the app's root: the host started over every screen, the one notice of a write that did not go, the voice call, and the app's screens, on an iPad in the detail of the system's split view beside the app's sidebar.

// What Hermes lacks is filled in before anything of the host loads.
import "../host/polyfills.js";
import { ACCOUNT_STATUS } from "@repo/credentials/snapshot";
import {
  AppIconAskProvider,
  type BrandColors,
  ChipMarkProvider,
  ChipNamesProvider,
  FailureNoticeProvider,
  KeepingProvider,
  KeyHeardContext,
  RowPickContext,
  useColors,
} from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { DarkTheme, DefaultTheme, Slot, ThemeProvider } from "expo-router";
import { SplitView } from "expo-router/unstable-split-view";
import { useEffect, useMemo } from "react";
import { useColorScheme } from "react-native";
import { FaceAsking } from "../agents/face-ask.js";
import { withTapTraces } from "../crash-reports.js";
import { appStateQuery } from "../host/app-state-query.js";
import { HostProvider } from "../host/host-provider.js";
import { launchHoldsNotices } from "../host/launch-arguments.js";
import { InboxAttentionProvider } from "../inbox/inbox-groups.js";
import { noteKey } from "../input-lag.js";
import { useKeeping } from "../keeping.js";
import { LAUNCH_PHASE, noteLaunchPhase } from "../launch-phases.js";
import { MentionSourceProvider } from "../mention-source.js";
import { notePick } from "../row-picks.js";
import { AppSidebarPane, useComposeAction } from "../screens/app-sidebar.js";
import {
  PlaceListColumn,
  PlacesHeldProvider,
  useListStandsAside,
} from "../screens/place-columns.js";
import { SidebarTasksProvider } from "../screens/task-screens.js";
import { ServiceReachedByPhone } from "../service-reached.js";
import { APP_SIDEBAR } from "../sidebar-shown.js";
import { holdSplash } from "../splash.js";
import {
  keepSplitHost,
  SplitSidebarProvider,
  showPickedPage,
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
 * only once an account is signed in. Elsewhere, the screens alone. Note that
 * the split view stands at the root, as UIKit has a split view stand, since
 * it may stand inside no other native navigator; and beside the page, the
 * thread of a Manager's chat opened there, in the split view's inspector.
 */
function AppFrame() {
  const { data: signedIn = false } = useQuery({
    ...appStateQuery,
    select: (state) => state.account.status === ACCOUNT_STATUS.SIGNED_IN,
  });

  if (!APP_SIDEBAR) return <Slot />;

  return (
    <SidebarTasksProvider>
      <PlacesHeldProvider>
        <ThreadPanelProvider>
          <AppSplitView signedIn={signedIn} />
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
function AppSplitView({ signedIn }: { readonly signedIn: boolean }) {
  const listAside = useListStandsAside();
  const sidebar = useSplitSidebar(listAside);
  const compose = useComposeAction();
  const inspector = useInspectorProps();

  // Note that a sign-out puts away the list or the sidebar an upright window stood over the page, since the page alone is asked for before it and after it alike, so the split view applies nothing new and an empty overlay stood over sign-in.
  useEffect(() => {
    if (!signedIn) showPickedPage();
  }, [signedIn]);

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
        displayModeButtonVisibility="automatic"
        presentsWithGesture
        topColumnForCollapsing="secondary"
        columnMetrics={listAside ? LIST_ASIDE_WIDTHS : COLUMN_WIDTHS}
        preferredSplitBehavior={sidebar.behavior}
        preferredDisplayMode={signedIn ? sidebar.preferred : "secondaryOnly"}
      >
        <SplitView.Column>
          {/* Note that the sidebar stands the face picker its Managers' rows open (`FaceAsking`), as the place list column beside it stands its own. */}
          {signedIn ? (
            <FaceAsking>
              <AppSidebarPane />
            </FaceAsking>
          ) : null}
        </SplitView.Column>
        <SplitView.Column>{signedIn ? <PlaceListColumn /> : null}</SplitView.Column>
        <SplitView.Inspector>{signedIn ? <ThreadPanel /> : null}</SplitView.Inspector>
      </SplitView>
    </SplitSidebarProvider>
  );
}

/**
 * How wide the sidebar and the list stand, and how far a person drags each,
 * as Mail's mailboxes and messages do: the list can't be folded away, but
 * its edge moves.
 */
const COLUMN_WIDTHS = {
  minimumPrimaryColumnWidth: 260,
  preferredPrimaryColumnWidthOrFraction: 320,
  maximumPrimaryColumnWidth: 380,
  minimumSupplementaryColumnWidth: 280,
  preferredSupplementaryColumnWidthOrFraction: 340,
  maximumSupplementaryColumnWidth: 480,
} as const;

/**
 * The widths while a place's page stands alone in the page column beside
 * the sidebar (`useListStandsAside`), Tasks' as the desktop stands a task
 * beside its sidebar's tree and the Inbox feed's as Reminders stands a list
 * beside its lists: the sidebar's as ever, and the list column at no width,
 * which a person cannot drag open. Note that the split view stays three columns and
 * its list column only stands aside, because UIKit's three-column split view
 * has no display mode that stands the sidebar beside the page without the
 * list, and a split view of two columns is another split view, built anew
 * with the whole window whenever the root's count of columns changes; and
 * that the list's preferred width is left as it stood, so its maximum alone
 * holds it at none and it comes back at its own width.
 */
const LIST_ASIDE_WIDTHS = {
  minimumPrimaryColumnWidth: COLUMN_WIDTHS.minimumPrimaryColumnWidth,
  preferredPrimaryColumnWidthOrFraction: COLUMN_WIDTHS.preferredPrimaryColumnWidthOrFraction,
  maximumPrimaryColumnWidth: COLUMN_WIDTHS.maximumPrimaryColumnWidth,
  minimumSupplementaryColumnWidth: 0,
  maximumSupplementaryColumnWidth: 0,
} as const;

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
