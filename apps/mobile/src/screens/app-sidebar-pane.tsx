import { IOS_TAB, type IosTab, iosRouteOnTab, iosTabOfGroup } from "@repo/features/ios-app-links";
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
import { type Href, useRouter, useSegments } from "expo-router";
import { useEffect, useState } from "react";
import { useDms } from "../agents/use-dms.js";
import { AUTOMATIONS_ROUTE } from "../automations/automation-routes.js";
import { useInboxShown } from "../inbox/inbox-shown.js";
import { useInboxActs } from "../inbox/use-inbox.js";
import { useInboxTabBadge } from "../inbox/use-inbox-feed.js";
import { listStandsAside } from "../place-standing.js";
import { SETTINGS_ROUTE, useOpenSettings, useSettingsAccount } from "../settings-button.js";
import { SIDEBAR_STEP, type SidebarStep, stepSidebarAside } from "../split-columns.js";
import { SPLIT_TAB, usePickInPlace, useShownAgent } from "../split-route.js";
import { tabGroupOf } from "../tab-route.js";
import { useStandingCallCard } from "../voice-call.js";
import { useWorkspaceSwitcher } from "../workspace-switcher.js";
import { AgentListSections } from "./dms-screens.js";

const SIDEBAR_PLACE = {
  CALL: "place-call",
  SEARCH: "place-search",
  INBOX: "place-inbox",
  TASKS: "place-tasks",
  AUTOMATIONS: "place-automations",
  ACCOUNT: "place-account",
  SETTINGS: "place-settings",
} as const;

type SidebarPlace = (typeof SIDEBAR_PLACE)[keyof typeof SIDEBAR_PLACE];

const SETTINGS_WORDS = "Settings";

const PLACE_ROUTES: ReadonlyMap<string, { readonly tab: IosTab; readonly route: Href }> = new Map([
  [SIDEBAR_PLACE.SEARCH, { tab: IOS_TAB.SEARCH, route: "/search" }],
  [SIDEBAR_PLACE.INBOX, { tab: IOS_TAB.INBOX, route: SPLIT_TAB.INBOX }],
  [SIDEBAR_PLACE.TASKS, { tab: IOS_TAB.TASKS, route: SPLIT_TAB.TASKS }],
  [
    SIDEBAR_PLACE.AUTOMATIONS,
    { tab: IOS_TAB.AUTOMATIONS, route: iosRouteOnTab(AUTOMATIONS_ROUTE, undefined) },
  ],
]);

const TAB_PLACE = {
  [IOS_TAB.INBOX]: SIDEBAR_PLACE.INBOX,
  [IOS_TAB.TASKS]: SIDEBAR_PLACE.TASKS,
  [IOS_TAB.AUTOMATIONS]: SIDEBAR_PLACE.AUTOMATIONS,
  [IOS_TAB.SEARCH]: SIDEBAR_PLACE.SEARCH,
  [IOS_TAB.AGENTS]: undefined,
  [IOS_TAB.MORE]: undefined,
} as const satisfies Record<IosTab, SidebarPlace | undefined>;

function sidebarStep(opensIn: IosTab | undefined, ownRow: boolean): SidebarStep {
  if (listStandsAside(opensIn)) return SIDEBAR_STEP.LIST_ASIDE;

  return ownRow ? SIDEBAR_STEP.LIST : SIDEBAR_STEP.PAGE;
}

function useSidebarHere(): string | undefined {
  const segments: readonly string[] = useSegments();
  const tab = iosTabOfGroup(tabGroupOf(segments));
  const agent = useShownAgent();
  const here = tab === undefined ? undefined : (agent ?? TAB_PLACE[tab]);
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
  const inboxShown = useInboxShown();
  const waiting = useInboxTabBadge();
  const here = useSidebarHere();
  const call = useStandingCallCard();
  const openSettings = useOpenSettings();
  const pickAgent = usePickInPlace(SPLIT_TAB.AGENTS);
  const { drawn, read } = useDms();
  const { refreshTasks } = useInboxActs();
  const standing = iosTabOfGroup(tabGroupOf(useSegments()));
  const [opened, echoOpened] = useOpenedEcho();

  const go = (id: string) => {
    const place = PLACE_ROUTES.get(id);

    switch (id) {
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
          selected={opened ?? here}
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
            <PlaceRow
              id={SIDEBAR_PLACE.SEARCH}
              symbol={GLYPH.SEARCH}
              label={IOS_PLACE_WORDS.SEARCH}
            />
            {inboxShown ? (
              <PlaceRow
                id={SIDEBAR_PLACE.INBOX}
                symbol={GLYPH.ACTIVITY}
                label={IOS_PLACE_WORDS.ACTIVITY}
                count={waiting}
              />
            ) : null}
            <PlaceRow id={SIDEBAR_PLACE.TASKS} symbol={GLYPH.TASK} label={IOS_PLACE_WORDS.TASKS} />
            <PlaceRow
              id={SIDEBAR_PLACE.AUTOMATIONS}
              symbol={GLYPH.AUTOMATION}
              label={IOS_PLACE_WORDS.AUTOMATIONS}
            />
            <SidebarRule />
          </ListSection>
          {listShows(drawn.length > 0, read) === LIST_SHOWS.READING ? null : <AgentListSections />}
          <SidebarFoot />
        </RowList>
      }
    />
  );
}
