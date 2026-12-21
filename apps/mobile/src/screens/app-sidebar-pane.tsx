import { CATCH_UP_WORDS } from "@repo/features/catch-up-model";
import { DRAFTS_AND_SENT_WORDS } from "@repo/features/drafts-sent-model";
import { HOME_TILE } from "@repo/features/home-groups-model";
import {
  IOS_CATCH_UP_ROUTE,
  IOS_DRAFTS_ROUTE,
  IOS_INBOX_ROUTE,
  IOS_TAB,
  type IosTab,
  iosRouteOnTab,
  iosTabOfGroup,
} from "@repo/features/ios-app-links";
import { IOS_PLACE_WORDS } from "@repo/features/ios-place-words";
import { LIST_SHOWS, listShows } from "@repo/features/list-read-model";
import { isPendingManager } from "@repo/features/pending-managers-model";
import {
  GLYPH,
  LIST_LOOK,
  ListSection,
  PlaceRow,
  RowList,
  SidebarColumn,
  SidebarRule,
  WorkspaceSwitcherRow,
} from "@repo/ui-native";
import { type Href, usePathname, useRouter, useSegments } from "expo-router";
import { useEffect, useState } from "react";
import { useDms } from "../agents/use-dms.js";
import { AUTOMATIONS_ROUTE } from "../automations/automation-routes.js";
import { useInboxActs } from "../inbox/use-inbox.js";
import { listStandsAside } from "../place-standing.js";
import { SETTINGS_ROUTE, useOpenSettings, useSettingsAccount } from "../settings-button.js";
import { SIDEBAR_STEP, type SidebarStep, stepSidebarAside } from "../split-columns.js";
import { SPLIT_TAB, usePickInPlace, useShownAgent } from "../split-route.js";
import { tabGroupOf } from "../tab-route.js";
import { useHomeTiles } from "../tasks/use-home-tiles.js";
import { useTasksWorkspace } from "../tasks/use-tasks.js";
import { useStandingCallCard } from "../voice-call.js";
import { useWorkspaceSwitcher } from "../workspace-switcher.js";
import { AgentListSections } from "./dms-screens.js";

const SIDEBAR_PLACE = {
  CALL: "place-call",
  INBOX: "place-inbox",
  MORE: "place-more",
  CATCH_UP: "place-catch-up",
  DRAFTS: "place-drafts",
  SEARCH: "place-search",
  TASKS: "place-tasks",
  AUTOMATIONS: "place-automations",
  ACCOUNT: "place-account",
  SETTINGS: "place-settings",
} as const;

type SidebarPlace = (typeof SIDEBAR_PLACE)[keyof typeof SIDEBAR_PLACE];

const SETTINGS_WORDS = "Settings";

const PLACE_ROUTES: ReadonlyMap<string, { readonly tab: IosTab; readonly route: Href }> = new Map([
  [SIDEBAR_PLACE.SEARCH, { tab: IOS_TAB.SEARCH, route: iosRouteOnTab("/search", IOS_TAB.SEARCH) }],
  [
    SIDEBAR_PLACE.TASKS,
    { tab: IOS_TAB.TASKS, route: iosRouteOnTab(SPLIT_TAB.TASKS, IOS_TAB.TASKS) },
  ],
  [
    SIDEBAR_PLACE.AUTOMATIONS,
    { tab: IOS_TAB.AUTOMATIONS, route: iosRouteOnTab(AUTOMATIONS_ROUTE, undefined) },
  ],
]);

const HOME_PLACE_ROUTES: ReadonlyMap<string, string> = new Map([
  [SIDEBAR_PLACE.INBOX, IOS_INBOX_ROUTE],
  [SIDEBAR_PLACE.CATCH_UP, IOS_CATCH_UP_ROUTE],
  [SIDEBAR_PLACE.DRAFTS, IOS_DRAFTS_ROUTE],
]);

const ROUTE_HOME_PLACE: ReadonlyMap<string, string> = new Map(
  [...HOME_PLACE_ROUTES].map(([place, route]) => [route, place]),
);

function homePlaceOf(pathname: string): string | undefined {
  return (
    ROUTE_HOME_PLACE.get(pathname) ??
    (pathname.startsWith(`${IOS_INBOX_ROUTE}/`) ? SIDEBAR_PLACE.INBOX : undefined)
  );
}

const MORE_PLACES: ReadonlySet<string> = new Set([
  SIDEBAR_PLACE.CATCH_UP,
  SIDEBAR_PLACE.DRAFTS,
  SIDEBAR_PLACE.TASKS,
  SIDEBAR_PLACE.AUTOMATIONS,
]);

const TAB_PLACE = {
  [IOS_TAB.TASKS]: SIDEBAR_PLACE.TASKS,
  [IOS_TAB.AUTOMATIONS]: SIDEBAR_PLACE.AUTOMATIONS,
  [IOS_TAB.SEARCH]: SIDEBAR_PLACE.SEARCH,
  [IOS_TAB.AGENTS]: undefined,
} as const satisfies Record<IosTab, SidebarPlace | undefined>;

function sidebarStep(opensIn: IosTab | undefined, ownRow: boolean): SidebarStep {
  if (listStandsAside(opensIn)) return SIDEBAR_STEP.LIST_ASIDE;

  return ownRow ? SIDEBAR_STEP.LIST : SIDEBAR_STEP.PAGE;
}

function useSidebarHere(): string | undefined {
  const segments: readonly string[] = useSegments();
  const tab = iosTabOfGroup(tabGroupOf(segments));
  const agent = useShownAgent();
  const pathname = usePathname();
  const home = tab === IOS_TAB.AGENTS ? homePlaceOf(pathname) : undefined;
  const here = tab === undefined ? undefined : (home ?? agent ?? TAB_PLACE[tab]);
  const [kept, keep] = useState(here);

  useEffect(() => {
    if (tab !== undefined) keep(here);
  }, [tab, here]);

  return tab === undefined ? kept : here;
}

function useOpenedEcho(): readonly [string | undefined, (id: string) => void] {
  const [opened, setOpened] = useState<string | undefined>(undefined);

  useEffect(() => {
    if (opened !== undefined) setOpened(undefined);
  }, [opened]);

  return [opened, setOpened];
}

function SidebarFoot() {
  const account = useSettingsAccount();

  return (
    <ListSection>
      {account === undefined ? null : (
        <PlaceRow
          id={SIDEBAR_PLACE.ACCOUNT}
          symbol={GLYPH.PERSON}
          label={account.name}
          face={{ name: account.name, picture: account.picture }}
        />
      )}
      <PlaceRow id={SIDEBAR_PLACE.SETTINGS} symbol={GLYPH.SETTINGS} label={SETTINGS_WORDS} />
    </ListSection>
  );
}

export function AppSidebarPane() {
  const router = useRouter();
  const switcher = useWorkspaceSwitcher();
  const here = useSidebarHere();
  const call = useStandingCallCard();
  const openSettings = useOpenSettings();
  const pickAgent = usePickInPlace(SPLIT_TAB.AGENTS);
  const { drawn, read } = useDms();
  const { refreshTasks } = useInboxActs();
  const standing = iosTabOfGroup(tabGroupOf(useSegments()));
  const [opened, echoOpened] = useOpenedEcho();
  const [moreOpen, setMoreOpen] = useState(false);
  const tiles = useHomeTiles(useTasksWorkspace()?.id);
  const catchUp = tiles.find((tile) => tile.key === HOME_TILE.CATCH_UP)?.count;
  const drafts = tiles.find((tile) => tile.key === HOME_TILE.DRAFTS)?.count;
  const onHomePlace = homePlaceOf(usePathname()) !== undefined;

  const go = (id: string) => {
    const place = PLACE_ROUTES.get(id);
    const home = HOME_PLACE_ROUTES.get(id);

    switch (id) {
      case SIDEBAR_PLACE.MORE:
        return setMoreOpen((open) => !open);
      case SIDEBAR_PLACE.CALL:
        stepSidebarAside(sidebarStep(standing, false));
        echoOpened(id);

        return call?.open();
      case SIDEBAR_PLACE.ACCOUNT:
        echoOpened(id);

        return openSettings(SETTINGS_ROUTE.ACCOUNT);
      case SIDEBAR_PLACE.SETTINGS:
        echoOpened(id);

        return openSettings();
    }

    if (home !== undefined) {
      const route = `/(${IOS_TAB.AGENTS})${home}`;
      stepSidebarAside(SIDEBAR_STEP.PAGE);

      return standing === IOS_TAB.AGENTS && onHomePlace
        ? router.dismissTo(route)
        : router.navigate(route);
    }

    if (place !== undefined) {
      stepSidebarAside(sidebarStep(place.tab, true));

      return place.tab === standing ? router.dismissTo(place.route) : router.navigate(place.route);
    }

    if (drawn.some((agent) => agent.id === id && isPendingManager(agent))) return echoOpened(id);

    stepSidebarAside(sidebarStep(IOS_TAB.AGENTS, false));
    pickAgent(id);
  };

  return (
    <SidebarColumn
      view={
        <RowList
          look={LIST_LOOK.SIDEBAR}
          selected={
            opened ??
            (!moreOpen && here !== undefined && MORE_PLACES.has(here) ? SIDEBAR_PLACE.MORE : here)
          }
          onSelect={go}
          onRefresh={refreshTasks}
        >
          {switcher === undefined ? null : <WorkspaceSwitcherRow {...switcher} />}
          <ListSection>
            {call === undefined ? null : (
              <PlaceRow
                id={SIDEBAR_PLACE.CALL}
                symbol={GLYPH.MICROPHONE}
                label={`${IOS_PLACE_WORDS.CALL} · ${call.card.agentName}`}
              />
            )}
            <PlaceRow id={SIDEBAR_PLACE.INBOX} symbol={GLYPH.INBOX} label={IOS_PLACE_WORDS.INBOX} />
            <PlaceRow
              id={SIDEBAR_PLACE.SEARCH}
              symbol={GLYPH.SEARCH}
              label={IOS_PLACE_WORDS.SEARCH}
            />
            <PlaceRow
              id={SIDEBAR_PLACE.MORE}
              symbol={GLYPH.MORE}
              label={IOS_PLACE_WORDS.MORE}
              count={moreOpen ? undefined : drafts}
            />
            {moreOpen ? (
              <>
                <PlaceRow
                  id={SIDEBAR_PLACE.CATCH_UP}
                  symbol={GLYPH.CATCH_UP}
                  label={CATCH_UP_WORDS.TITLE}
                  count={catchUp}
                />
                <PlaceRow
                  id={SIDEBAR_PLACE.DRAFTS}
                  symbol={GLYPH.DRAFTS_AND_SENT}
                  label={DRAFTS_AND_SENT_WORDS}
                  count={drafts}
                />
                <PlaceRow
                  id={SIDEBAR_PLACE.TASKS}
                  symbol={GLYPH.TASK}
                  label={IOS_PLACE_WORDS.TASKS}
                />
                <PlaceRow
                  id={SIDEBAR_PLACE.AUTOMATIONS}
                  symbol={GLYPH.AUTOMATION}
                  label={IOS_PLACE_WORDS.AUTOMATIONS}
                />
              </>
            ) : null}
            <SidebarRule />
          </ListSection>
          {listShows(drawn.length > 0, read) === LIST_SHOWS.READING ? null : <AgentListSections />}
          <SidebarFoot />
        </RowList>
      }
    />
  );
}
