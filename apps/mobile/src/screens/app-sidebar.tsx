// app-sidebar.tsx -- a regular window's tab roots: an iPad's sidebar of places and tasks, headed by the workspace, the first column of the system's split view; each tab's list column beside its detail; and New task, the compose button leading the detail's bar, or the round floating over an iPhone's tab bar.

import { IOS_TAB, type IosTab, iosTabOfGroup } from "@repo/features/ios-app-links";
import {
  AccountBarItem,
  type BarAction,
  type ColumnBar,
  FloatingActionDock,
  GLYPH,
  LIST_LOOK,
  ListSection,
  MARK_SIZE,
  PlaceRow,
  RowList,
  SidebarColumn,
  SWITCHER_LOOK,
  WorkspaceSwitcherItem,
  WorkspaceSwitcherRow,
} from "@repo/ui-native";
import { type Href, useIsFocused, useRouter, useSegments } from "expo-router";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { useWindowDimensions } from "react-native";
import { useDmsBadge } from "../agents/use-dms.js";
import { useInboxShown } from "../inbox/inbox-shown.js";
import { useInboxFeedOn, useInboxTabBadge } from "../inbox/use-inbox-feed.js";
import { listStandsAside } from "../place-standing.js";
import { useSettingsAccount } from "../settings-button.js";
import { APP_SIDEBAR, useSidebarShown } from "../sidebar-shown.js";
import { useSidebarTasks } from "../sidebar-tasks.js";
import {
  LIST_PLACE,
  SIDEBAR_STEP,
  type SidebarStep,
  stepSidebarAside,
  useListPlace,
  useShowSidebarAct,
} from "../split-columns.js";
import { SPLIT_TAB, usePickInPlace, useSplitPicked } from "../split-route.js";
import { tabGroupOf } from "../tab-route.js";
import { useStandingCallCard } from "../voice-call.js";
import { useWorkspaceSwitcher } from "../workspace-switcher.js";

/** New task as a bar offers it, under the compose glyph. */
const NEW_TASK = { label: "New task", symbol: GLYPH.NEW_TASK } as const;

/** The places an iPad's own sidebar goes to, by the ids its list picks them by, as the panel's sidebar heads its tasks with them. */
const SIDEBAR_PLACE = {
  /** The call standing, while one does: the way back to its agent. */
  CALL: "place-call",
  SEARCH: "place-search",
  INBOX: "place-inbox",
  DMS: "place-dms",
  TASKS: "place-tasks",
  AUTOMATIONS: "place-automations",
} as const;

type SidebarPlace = (typeof SIDEBAR_PLACE)[keyof typeof SIDEBAR_PLACE];

/** The place each of the sidebar's place rows opens, its tab and its root route, by the row's id; the call, a task, and an agent open none. */
const PLACE_ROUTES: ReadonlyMap<string, { readonly tab: IosTab; readonly route: Href }> = new Map([
  [SIDEBAR_PLACE.SEARCH, { tab: IOS_TAB.SEARCH, route: "/search" }],
  [SIDEBAR_PLACE.INBOX, { tab: IOS_TAB.INBOX, route: "/inbox" }],
  [SIDEBAR_PLACE.DMS, { tab: IOS_TAB.DMS, route: "/dms" }],
  [SIDEBAR_PLACE.TASKS, { tab: IOS_TAB.TASKS, route: SPLIT_TAB.TASKS }],
  [SIDEBAR_PLACE.AUTOMATIONS, { tab: IOS_TAB.AUTOMATIONS, route: "/automations" }],
]);

/**
 * Where a pick in an iPad's sidebar steps it aside to, by where the row
 * picked opens: a place's own row, to its list over its page, as Mail's
 * mailboxes give way to a mailbox's messages; any other row, to the page,
 * a task opening on Tasks, and the call pushed over the place standing;
 * and either, where the place stands its list column
 * aside at no width (`listStandsAside`), Tasks, whose tree the sidebar
 * holds, and the Inbox while its feed stands alone in the page column, to
 * the page, beside the sidebar in a wide window, so a pick in Tasks' tree
 * keeps the tree beside the task.
 */
function sidebarStep(opensIn: IosTab | undefined, ownRow: boolean, feedOn: boolean): SidebarStep {
  if (listStandsAside(opensIn, feedOn)) return SIDEBAR_STEP.LIST_ASIDE;

  return ownRow ? SIDEBAR_STEP.LIST : SIDEBAR_STEP.PAGE;
}

/** Each place's name, as the panel's sidebar names it. */
const PLACE_WORDS = {
  [SIDEBAR_PLACE.CALL]: "Call",
  [SIDEBAR_PLACE.SEARCH]: "Search",
  [SIDEBAR_PLACE.INBOX]: "Activity",
  [SIDEBAR_PLACE.DMS]: "DMs",
  [SIDEBAR_PLACE.TASKS]: "Tasks",
  [SIDEBAR_PLACE.AUTOMATIONS]: "Automations",
} as const satisfies Record<SidebarPlace, string>;

/** The list a tab's split view stands beside its detail, and its bar: its title, its menu, and its search. */
type ListColumn = {
  readonly view: ReactNode;
  readonly bar: ColumnBar;
  /** Whether a row is picked, whose page stands in the detail; with none, the list always stands. */
  readonly chosen: boolean;
};

/** Whether the first column stands, and how a person shows or hides it, as every split view takes it. */
type SidebarVisibility = {
  readonly sidebarShown: boolean;
  readonly onSidebarShownChange: (shown: boolean) => void;
};

/** A split view's list column and its bar. */
type FirstColumn = SidebarVisibility & {
  readonly sidebar: ReactNode;
  readonly sidebarBar: ColumnBar;
};

/** The place a tab stands for in the sidebar, by the tab's group. */
const TAB_PLACE = {
  [IOS_TAB.INBOX]: SIDEBAR_PLACE.INBOX,
  [IOS_TAB.TASKS]: SIDEBAR_PLACE.TASKS,
  [IOS_TAB.AUTOMATIONS]: SIDEBAR_PLACE.AUTOMATIONS,
  [IOS_TAB.SEARCH]: SIDEBAR_PLACE.SEARCH,
  [IOS_TAB.DMS]: SIDEBAR_PLACE.DMS,
} as const satisfies Record<IosTab, SidebarPlace>;

/**
 * What the sidebar stands selected: the tab in front's place, or on Tasks
 * the task picked beside it, by its id. Note that while no tab stands, as
 * under a sheet over the tabs, it keeps what it last stood on.
 */
function useSidebarHere(): string | undefined {
  const segments: readonly string[] = useSegments();
  const tab = iosTabOfGroup(tabGroupOf(segments));
  const pickedTask = useSplitPicked(SPLIT_TAB.TASKS);

  const here =
    tab === undefined
      ? undefined
      : tab === IOS_TAB.TASKS
        ? (pickedTask ?? TAB_PLACE[tab])
        : TAB_PLACE[tab];

  const [kept, keep] = useState(here);

  useEffect(() => {
    if (here !== undefined) keep(here);
  }, [here]);

  return here ?? kept;
}

/**
 * The row a press opened a page from without picking it, such as the call
 * standing, or Tasks' row, which stands the task picked selected rather than
 * itself, handed to the sidebar's list for one render and then let go, so
 * the list stands what is picked again. Note that the system's list keeps
 * the row it was pressed on selected and lets it go only when the selection
 * it is handed changes, as `RowList`'s pick list echoes its picks, so a row
 * the sidebar never stood selected kept the system's selection and took no
 * second press once its page was gone back from (manager-chat-dock.yaml,
 * #11719's run 46764462093).
 */
function useOpenedEcho(): readonly [string | undefined, (id: string) => void] {
  const [opened, setOpened] = useState<string | undefined>(undefined);

  useEffect(() => {
    if (opened !== undefined) setOpened(undefined);
  }, [opened]);

  return [opened, setOpened];
}

/**
 * An iPad's sidebar, the first column of the system's split view at the
 * root, as the panel's sidebar stands beside its pages: the workspace
 * switcher heading it, its menu holding the workspaces, Manage, and the
 * account's Settings; then the call
 * standing, while one does; its places (Search, the Inbox with what waits
 * on the reader, DMs with its unread conversations, Tasks, and Automations); then the tasks, as the Tasks list draws them, read once above the
 * split view (`useSidebarTasks`); the place or task in front standing
 * selected (`useSidebarHere`). Its list is the system's sidebar list, so it
 * keeps the system's selection, keyboard focus, arrow keys and pointer
 * hover. A place opens its list beside it; a task opens beside the sidebar
 * on Tasks, as a link to it does.
 */
export function AppSidebarPane() {
  const router = useRouter();
  const switcher = useWorkspaceSwitcher();
  const inboxShown = useInboxShown();
  const waiting = useInboxTabBadge();
  const unreadDms = useDmsBadge();
  const tasks = useSidebarTasks();
  const here = useSidebarHere();
  const call = useStandingCallCard();
  const pickTask = usePickInPlace(SPLIT_TAB.TASKS);
  const feedOn = useInboxFeedOn();
  const standing = iosTabOfGroup(tabGroupOf(useSegments()));
  // The row a press opened a page from without picking it, the call's or Tasks', handed to the list for one render (`useOpenedEcho`).
  const [opened, echoOpened] = useOpenedEcho();

  const go = (id: string) => {
    const place = PLACE_ROUTES.get(id);

    // Note that a pick, a place's or a task's, steps the sidebar aside where it stands over the page or the list, as Mail's mailboxes do; Tasks and the Inbox feed stand no list (`useListStandsAside`), so a wide window keeps the sidebar beside them.
    const stepAside = (opensIn: IosTab | undefined) =>
      stepSidebarAside(sidebarStep(opensIn, place !== undefined, feedOn));

    if (id === SIDEBAR_PLACE.CALL) {
      stepAside(standing);
      echoOpened(id);

      return call?.open();
    }

    // Note that a press on the place standing takes it back to its root, the pages pushed over it gone, as a press on the tab in front does in iPadOS, since the sidebar is the app's tab bar; a press on another place opens it as it was left.
    if (place !== undefined) {
      stepAside(place.tab);

      // Note that Tasks' row stands its picked task selected rather than itself, so its press is handed back as an opened row's is, letting the list stand the task again and take the row's next press.
      if (id === SIDEBAR_PLACE.TASKS) echoOpened(id);

      return place.tab === standing ? router.dismissTo(place.route) : router.navigate(place.route);
    }

    // Note that a task opens beside the sidebar on Tasks, picked through Tasks' root as its list column picks it, or opening Tasks on it from another place.
    stepAside(IOS_TAB.TASKS);
    pickTask(id);
  };

  return (
    <SidebarColumn
      view={
        <RowList
          look={LIST_LOOK.SIDEBAR}
          selected={opened ?? here}
          onSelect={go}
          newAbove={tasks?.newAbove}
        >
          {/* Note that the workspace heads the sidebar, as the panel's does, its menu holding the workspaces, Manage, and the account's Settings; New task's compose leads the list's bar instead (`ListComposeContext`), so it stands in one place whether the sidebar stands or not. */}
          {switcher === undefined ? null : <WorkspaceSwitcherRow {...switcher} />}
          <ListSection>
            {/* Note that the call standing heads the places while it stands, the way back to its agent, whose page holds its mute and end, as the tab bar's accessory stands it on an iPhone. */}
            {call === undefined ? null : (
              <PlaceRow
                id={SIDEBAR_PLACE.CALL}
                symbol={GLYPH.MICROPHONE}
                label={`${PLACE_WORDS[SIDEBAR_PLACE.CALL]} · ${call.card.agentName}`}
              />
            )}
            <PlaceRow
              id={SIDEBAR_PLACE.SEARCH}
              symbol={GLYPH.SEARCH}
              label={PLACE_WORDS[SIDEBAR_PLACE.SEARCH]}
            />
            {inboxShown ? (
              <PlaceRow
                id={SIDEBAR_PLACE.INBOX}
                symbol={GLYPH.ACTIVITY}
                label={PLACE_WORDS[SIDEBAR_PLACE.INBOX]}
                count={waiting}
              />
            ) : null}
            {/* Note that DMs counts its conversations that read unread, as the iPhone's tab does. */}
            <PlaceRow
              id={SIDEBAR_PLACE.DMS}
              symbol={GLYPH.DMS}
              label={PLACE_WORDS[SIDEBAR_PLACE.DMS]}
              count={unreadDms}
            />
            <PlaceRow
              id={SIDEBAR_PLACE.TASKS}
              symbol={GLYPH.TASK}
              label={PLACE_WORDS[SIDEBAR_PLACE.TASKS]}
            />
            <PlaceRow
              id={SIDEBAR_PLACE.AUTOMATIONS}
              symbol={GLYPH.AUTOMATION}
              label={PLACE_WORDS[SIDEBAR_PLACE.AUTOMATIONS]}
            />
          </ListSection>
          {tasks?.sections}
        </RowList>
      }
    />
  );
}

/**
 * New task's compose: leading the detail's bar in a regular window, as
 * Mail's stands over its message, and ending each tab root's own bar in a
 * compact window, as Messages' stands; ⌘N opens it from the menu bar too.
 */
export function useComposeAction(): BarAction {
  const router = useRouter();

  return { ...NEW_TASK, onPress: () => router.push("/start-task") };
}

/**
 * Whether New task floats over the tab bar as a round (`NewTaskFloats`)
 * on a compact tab root's list, in place of the compose its bar ends with:
 * on an iPhone, whose tab bar it floats over, and never on an iPad, which
 * stands no tab bar and keeps New task's compose, as Mail stands it.
 */
export const COMPOSE_FLOATS = !APP_SIDEBAR;

/** What a flow taps New task's floating round by. */
const NEW_TASK_FLOATING_ID = "new-task-floating";

/**
 * Home's, DMs' and Activity's own lists in a compact window, with New task
 * floating over them as a round of the system's glass over an iPhone's tab
 * bar, as Slack stands its compose over its tabs (round 4, Nov 28, 2026), in
 * place of the compose those roots' bars ended with (Nov 23), the list
 * leaving the round's room at its foot; the list alone on an iPad, whose bar
 * keeps the compose (`COMPOSE_FLOATS`), and wherever `floats` is false, such
 * as in Select mode.
 */
export function NewTaskFloats({
  floats = true,
  children,
}: {
  readonly floats?: boolean | undefined;
  readonly children: ReactNode;
}) {
  const compose = useComposeAction();

  const act =
    COMPOSE_FLOATS && floats
      ? {
          label: compose.label,
          symbol: GLYPH.NEW_TASK,
          onPress: compose.onPress,
          testId: NEW_TASK_FLOATING_ID,
        }
      : undefined;

  return <FloatingActionDock act={act}>{children}</FloatingActionDock>;
}

/**
 * The detail's bar beside a regular window's list column, led by New task's
 * compose on the unfolded iPhone Duo, as Mail's stands over its message.
 * Note that an iPad's leads with nothing while its list stands beside it,
 * since New task's compose leads the list column's bar
 * (`ListComposeContext`), so it stands in one place whether the sidebar
 * stands or not, and only the sidebar button while the list stands over the
 * page, as an upright iPad stands it, so New task stands once; it leads the
 * page's bar where no list stands beside or over it, as an upright iPad
 * stands the page alone, or in Slide Over or a narrow Split View, where the
 * split view collapses to the page alone, after the system's sidebar button
 * where the page's bar would hold it (`useShowSidebarAct`), showing the list
 * over an upright page.
 */
export function useDetailColumnBar(bar: ColumnBar | undefined): ColumnBar {
  const compose = useComposeAction();
  const listPlace = useListPlace();
  const showSidebar = useShowSidebarAct();
  const lead = showSidebar === undefined ? [] : [showSidebar];

  if (APP_SIDEBAR && listPlace === LIST_PLACE.BESIDE) return { ...bar, lead: [] };

  // Note that while the list stands over the page its bar is the first content column's, which holds New task, so the page's leads with the sidebar button alone, never a second New task under the overlay.
  if (APP_SIDEBAR && listPlace === LIST_PLACE.OVER) return { ...bar, lead };

  return { ...bar, lead: [...lead, compose] };
}

/**
 * Which build of a tab's split view stands, as a key for the `Screen` that
 * hosts it: bumped once after an iPad turns, for a split view that stood
 * unselected since it was last built, and only once it is in front again.
 * Note that it rebuilds rather than lays out again, because SwiftUI's split
 * view, once its tab's view has left the window, keeps a bar's height above
 * its columns from before the turn, a band no inset of ours or re-layout
 * clears, while one built since and kept in front turns as it should. The
 * pick and the list's open groups are held above it, so they outlive the
 * rebuild; its list's scroll place does not.
 */
export function useSplitBuild(): number {
  const focused = useIsFocused();
  const { width, height } = useWindowDimensions();
  const landscape = width > height;
  const [build, setBuild] = useState(0);
  // Whether the split view has stood unselected since it was last built.
  const stale = useRef(!focused);
  // Which way the window stood when the split view was last built or last caught up in front.
  const builtLandscape = useRef(landscape);

  useEffect(() => {
    if (!focused) stale.current = true;
  }, [focused]);

  useEffect(() => {
    if (!focused || builtLandscape.current === landscape) return;

    builtLandscape.current = landscape;

    if (!stale.current) return;

    stale.current = false;
    setBuild((last) => last + 1);
  }, [focused, landscape]);

  return build;
}

/**
 * A regular window's list column, an iPad's beside its own sidebar
 * (`AppSidebarPane`) or the unfolded Duo's beside the system's tab sidebar:
 * the tab's list, under the switcher's tile at its bar's leading edge beside
 * the list's title, as the compact bar stands it, but on an iPad, whose
 * sidebar holds the switcher at its foot and whose list's bar leads with
 * Show Sidebar while the sidebar is folded. Note that the photo leads only
 * until the workspaces are read, as the compact bar's does, so Settings is
 * never out of reach. Note that an iPad's list always stands, as Mail's
 * message list does beside its mailboxes (`listFixed`).
 */
export function useListColumn(list: ListColumn): FirstColumn {
  const account = useSettingsAccount();
  const switcher = useWorkspaceSwitcher();
  const { shown, setShown } = useSidebarShown();
  const focused = useIsFocused();
  // Note that a tab behind another keeps the list as it last stood in front, because a split view handed a change off screen, such as the fold a portrait turn brings, never takes the change back once its tab returns.
  const [kept, keep] = useState(shown);

  useEffect(() => {
    if (focused) keep(shown);
  }, [focused, shown]);

  const leading =
    switcher !== undefined ? (
      <WorkspaceSwitcherItem
        {...switcher}
        look={SWITCHER_LOOK.TILE}
        tileSize={MARK_SIZE.COLUMN_BAR_FACE}
      />
    ) : account === undefined ? undefined : (
      <AccountBarItem {...account} />
    );

  return {
    sidebar: list.view,
    // Note that New task leads the detail's bar instead (`useDetailColumnBar`), as in Mail, so the narrow list's bar keeps only its own acts, such as Select mode's Done, and acts it leads with, such as Select all, stand in the switcher's place, as on the iPhone, since a second leading item folds into the bar's overflow; an iPad's sidebar holds the switcher, so its list's bar stands none.
    sidebarBar: {
      ...list.bar,
      leading: APP_SIDEBAR || (list.bar.lead ?? []).length > 0 ? undefined : leading,
    },
    // Note that the list always stands while no row is picked, as Mail opens a mailbox on its list, because the detail has no page to stand alone with; the split view folds its list on its own in a portrait window, which left a tab opening on "No item selected" alone.
    sidebarShown: !list.chosen || (focused ? shown : kept),
    // Note that only the split view in front with a row picked is heard, because a tab kept behind another lays its split view out off screen, which reports its list folded, and a fold with nothing picked is the split view's own, never the person's choice.
    onSidebarShownChange: (next) => {
      if (focused && list.chosen) setShown(next);
    },
  };
}
