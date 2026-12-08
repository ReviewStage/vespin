import { type ComponentType, createElement, lazy, useState } from "react";

export const PLACE_ON_DEMAND = {
  PAGE: "page",
  TAB: "tab",
  CHAT: "chat",
} as const;

export type PlaceOnDemand = (typeof PLACE_ON_DEMAND)[keyof typeof PLACE_ON_DEMAND];

interface OnDemand<Loaded> {
  readonly load: () => Promise<Loaded>;
  readonly landed: () => Loaded | undefined;
  readonly loaded: () => boolean;
  readonly prefetch: () => Promise<void>;
}

function onDemand<Loaded>(load: () => Promise<Loaded>): OnDemand<Loaded> {
  let landed: Loaded | undefined;

  const landing = (): Promise<Loaded> =>
    load().then((loaded) => {
      landed = loaded;

      return loaded;
    });

  return {
    load: landing,
    landed: () => landed,
    loaded: () => landed !== undefined,
    prefetch: () => landing().then(() => undefined),
  };
}

function drawnOnDemand<Loaded, Props extends object>(
  place: OnDemand<Loaded>,
  pick: (loaded: Loaded) => ComponentType<Props>,
): ComponentType<Props> {
  const Lazy = lazy(() => place.load().then((loaded) => ({ default: pick(loaded) })));

  return function DrawnOnDemand(props: Props) {
    const [landed] = useState(place.landed);

    return createElement(landed === undefined ? Lazy : pick(landed), props);
  };
}

const pullRequestTab = onDemand(() => import("../tasks/agent-pull-request-tab.js"));

const agentPage = onDemand(() => import("./desktop-agent-page.js"));

const agentTab = onDemand(() => import("../tasks/agent-tab.js"));

const managerChat = onDemand(() => import("../tasks/manager-chat-tab.js"));

const PLACES_ON_DEMAND: Readonly<Record<PlaceOnDemand, () => Promise<void>>> = {
  [PLACE_ON_DEMAND.PAGE]: agentPage.prefetch,
  [PLACE_ON_DEMAND.TAB]: agentTab.prefetch,
  [PLACE_ON_DEMAND.CHAT]: managerChat.prefetch,
};

const PREFETCH_ORDER: readonly PlaceOnDemand[] = [
  PLACE_ON_DEMAND.TAB,
  PLACE_ON_DEMAND.CHAT,
  PLACE_ON_DEMAND.PAGE,
];

export const PULL_REQUEST_TAB = drawnOnDemand(pullRequestTab, (loaded) => loaded.PullRequestTab);

export const TURN_CHANGES_TAB = drawnOnDemand(pullRequestTab, (loaded) => loaded.TurnChangesTab);

export const AGENT_ROUTE_PAGE = drawnOnDemand(agentPage, (loaded) => loaded.AgentRoutePage);

export const AGENT_TAB = drawnOnDemand(agentTab, (loaded) => loaded.AgentTab);

export const AGENT_SUBAGENT_TAB = drawnOnDemand(agentTab, (loaded) => loaded.AgentSubagentTab);

export const MANAGER_CHAT_TAB = drawnOnDemand(managerChat, (loaded) => loaded.ManagerChatTab);

export const MANAGER_THREAD_TAB = drawnOnDemand(managerChat, (loaded) => loaded.ManagerThreadTab);

export const MANAGER_THREAD_BOX = drawnOnDemand(managerChat, (loaded) => loaded.ManagerThreadBox);

export const pullRequestTabLoaded = pullRequestTab.loaded;

export const agentPageLoaded = agentPage.loaded;

export const agentTabLoaded = agentTab.loaded;

export const managerChatLoaded = managerChat.loaded;

export function prefetchPullRequestTab(): void {
  pullRequestTab.load().catch(() => undefined);
}

export function prefetchAgentPlaces(landing?: PlaceOnDemand): Promise<void> {
  const first = landing === undefined ? Promise.resolve() : PLACES_ON_DEMAND[landing]();

  return PREFETCH_ORDER.reduce<Promise<void>>(
    (after, place) => after.then(() => PLACES_ON_DEMAND[place]()),
    first,
  ).then(
    () => undefined,
    () => undefined,
  );
}
