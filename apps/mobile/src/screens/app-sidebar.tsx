import type { ListedAgent } from "@repo/features/agent-wire";
import {
  IOS_TAB,
  type IosTab,
  iosAgentRoute,
  iosRouteOnTab,
  iosTabOfGroup,
} from "@repo/features/ios-app-links";
import { IOS_PLACE_WORDS } from "@repo/features/ios-place-words";
import { CHIEF_OF_STAFF_WORDS } from "@repo/features/words";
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
import { useChiefOfStaff } from "../agents/use-managers.js";
import { AUTOMATIONS_ROUTE } from "../automations/automation-routes.js";
import { useInboxShown } from "../inbox/inbox-shown.js";
import { useInboxTabBadge } from "../inbox/use-inbox-feed.js";
import { listStandsAside } from "../place-standing.js";
import { useSettingsAccount } from "../settings-button.js";
import { APP_SIDEBAR, useSidebarShown } from "../sidebar-shown.js";
import { useSidebarTasks } from "../sidebar-tasks.js";
import {
  SIDEBAR_STEP,
  type SidebarStep,
  stepSidebarAside,
  useListStands,
  useShowSidebarAct,
} from "../split-columns.js";
import { SPLIT_TAB, usePickInPlace, useSplitPicked } from "../split-route.js";
import { tabGroupOf, useOnTab } from "../tab-route.js";
import { useTasksWorkspace } from "../tasks/use-tasks.js";
import { useStandingCallCard } from "../voice-call.js";
import { useWorkspaceSwitcher } from "../workspace-switcher.js";

const NEW_TASK = { label: "New task", symbol: GLYPH.NEW_TASK } as const;

const MESSAGE_CHIEF = { label: CHIEF_OF_STAFF_WORDS.MESSAGE, symbol: GLYPH.NEW_TASK } as const;

const SIDEBAR_PLACE = {
  CALL: "place-call",
  SEARCH: "place-search",
  INBOX: "place-inbox",
  DMS: "place-dms",
  TASKS: "place-tasks",
  AUTOMATIONS: "place-automations",
} as const;

type SidebarPlace = (typeof SIDEBAR_PLACE)[keyof typeof SIDEBAR_PLACE];

const PLACE_ROUTES: ReadonlyMap<string, { readonly tab: IosTab; readonly route: Href }> = new Map([
  [SIDEBAR_PLACE.SEARCH, { tab: IOS_TAB.SEARCH, route: "/search" }],
  [SIDEBAR_PLACE.INBOX, { tab: IOS_TAB.INBOX, route: "/inbox" }],
  [SIDEBAR_PLACE.DMS, { tab: IOS_TAB.DMS, route: "/dms" }],
  [SIDEBAR_PLACE.TASKS, { tab: IOS_TAB.TASKS, route: SPLIT_TAB.TASKS }],
  [
    SIDEBAR_PLACE.AUTOMATIONS,
    { tab: IOS_TAB.AUTOMATIONS, route: iosRouteOnTab(AUTOMATIONS_ROUTE, undefined) },
  ],
]);

function sidebarStep(opensIn: IosTab | undefined, ownRow: boolean): SidebarStep {
  if (listStandsAside(opensIn)) return SIDEBAR_STEP.LIST_ASIDE;

  return ownRow ? SIDEBAR_STEP.LIST : SIDEBAR_STEP.PAGE;
}

const PLACE_WORDS = {
  [SIDEBAR_PLACE.CALL]: IOS_PLACE_WORDS.CALL,
  [SIDEBAR_PLACE.SEARCH]: IOS_PLACE_WORDS.SEARCH,
  [SIDEBAR_PLACE.INBOX]: IOS_PLACE_WORDS.INBOX,
  [SIDEBAR_PLACE.DMS]: IOS_PLACE_WORDS.DMS,
  [SIDEBAR_PLACE.TASKS]: IOS_PLACE_WORDS.TASKS,
  [SIDEBAR_PLACE.AUTOMATIONS]: IOS_PLACE_WORDS.AUTOMATIONS,
} as const satisfies Record<SidebarPlace, string>;

type ListColumn = {
  readonly view: ReactNode;
  readonly bar: ColumnBar;
  readonly chosen: boolean;
};

type SidebarVisibility = {
  readonly sidebarShown: boolean;
  readonly onSidebarShownChange: (shown: boolean) => void;
};

type FirstColumn = SidebarVisibility & {
  readonly sidebar: ReactNode;
  readonly sidebarBar: ColumnBar;
};

const TAB_PLACE = {
  [IOS_TAB.INBOX]: SIDEBAR_PLACE.INBOX,
  [IOS_TAB.TASKS]: SIDEBAR_PLACE.TASKS,
  [IOS_TAB.AUTOMATIONS]: SIDEBAR_PLACE.AUTOMATIONS,
  [IOS_TAB.SEARCH]: SIDEBAR_PLACE.SEARCH,
  [IOS_TAB.DMS]: SIDEBAR_PLACE.DMS,
} as const satisfies Record<IosTab, SidebarPlace>;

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

function useOpenedEcho(): readonly [string | undefined, (id: string) => void] {
  const [opened, setOpened] = useState<string | undefined>(undefined);

  useEffect(() => {
    if (opened !== undefined) setOpened(undefined);
  }, [opened]);

  return [opened, setOpened];
}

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
  const standing = iosTabOfGroup(tabGroupOf(useSegments()));
  const [opened, echoOpened] = useOpenedEcho();

  const go = (id: string) => {
    const place = PLACE_ROUTES.get(id);

    const stepAside = (opensIn: IosTab | undefined) =>
      stepSidebarAside(sidebarStep(opensIn, place !== undefined));

    if (id === SIDEBAR_PLACE.CALL) {
      stepAside(standing);
      echoOpened(id);

      return call?.open();
    }

    if (place !== undefined) {
      stepAside(place.tab);

      if (id === SIDEBAR_PLACE.TASKS) echoOpened(id);

      return place.tab === standing ? router.dismissTo(place.route) : router.navigate(place.route);
    }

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
          {switcher === undefined ? null : <WorkspaceSwitcherRow {...switcher} />}
          <ListSection>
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

export interface ChiefStartsWork {
  readonly on: boolean;
  readonly chief: ListedAgent | undefined;
}

export function useChiefStartsWork(): ChiefStartsWork {
  const workspaceId = useTasksWorkspace()?.id;
  const { agent, read } = useChiefOfStaff(workspaceId);

  return { on: workspaceId !== undefined && (agent !== undefined || !read), chief: agent };
}

export function useComposeAction(): BarAction {
  const router = useRouter();
  const onTab = useOnTab();
  const { on, chief } = useChiefStartsWork();

  if (on)
    return {
      ...MESSAGE_CHIEF,
      disabled: chief === undefined,
      onPress: () => {
        if (chief !== undefined) router.push(onTab(iosAgentRoute(chief.id)));
      },
    };

  return { ...NEW_TASK, onPress: () => router.push("/start-task") };
}

export const COMPOSE_FLOATS = !APP_SIDEBAR;

const NEW_TASK_FLOATING_ID = "new-task-floating";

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

export function useDetailColumnBar(bar: ColumnBar | undefined): ColumnBar {
  const compose = useComposeAction();
  const listStands = useListStands();
  const showSidebar = useShowSidebarAct();

  if (APP_SIDEBAR && listStands) return { ...bar, lead: [] };

  return { ...bar, lead: showSidebar === undefined ? [compose] : [showSidebar, compose] };
}

export function useSplitBuild(): number {
  const focused = useIsFocused();
  const { width, height } = useWindowDimensions();
  const landscape = width > height;
  const [build, setBuild] = useState(0);
  const stale = useRef(!focused);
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

export function useListColumn(list: ListColumn): FirstColumn {
  const account = useSettingsAccount();
  const switcher = useWorkspaceSwitcher();
  const { shown, setShown } = useSidebarShown();
  const focused = useIsFocused();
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
    sidebarBar: {
      ...list.bar,
      leading: APP_SIDEBAR || (list.bar.lead ?? []).length > 0 ? undefined : leading,
    },
    sidebarShown: !list.chosen || (focused ? shown : kept),
    onSidebarShownChange: (next) => {
      if (focused && list.chosen) setShown(next);
    },
  };
}
