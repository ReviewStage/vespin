import { loadMarkdown } from "@repo/ui/markdown-load";
import { type ComponentProps, type ComponentType, createElement, lazy, useState } from "react";
import type { PullRequestTab } from "../tasks/agent-pull-request-tab.js";
import type { AgentTab } from "../tasks/agent-tab.js";
import type { ManagerInboxFeed } from "../tasks/inbox-feed.js";
import type { ManagerChatTab, ManagerThreadTab } from "../tasks/manager-chat-tab.js";
import type { DesktopInboxProps } from "./desktop-inbox.js";
import type { ManagerSettingsBodyProps } from "./manager-settings-dialog.js";

export const PLACE_ON_DEMAND = {
  PAGE: "page",
  TAB: "tab",
  CHAT: "chat",
  INBOX: "inbox",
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

interface Gate {
  readonly opened: Promise<void>;
  readonly open: () => void;
}

function gate(): Gate {
  let open = (): void => undefined;

  const opened = new Promise<void>((resolve) => {
    open = resolve;
  });

  return { opened, open: () => open() };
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

const inboxFeed = onDemand(() => import("../tasks/inbox-feed.js"));

const inboxPage = onDemand(() =>
  Promise.all([import("./desktop-inbox.js"), inboxFeed.load()]).then(([page]) => page),
);

const managerSettings = onDemand(() =>
  Promise.all([import("./manager-settings-body.js"), loadMarkdown()]).then(([body]) => body),
);

const PLACES_ON_DEMAND: Readonly<Record<PlaceOnDemand, () => Promise<void>>> = {
  [PLACE_ON_DEMAND.PAGE]: agentPage.prefetch,
  [PLACE_ON_DEMAND.TAB]: agentTab.prefetch,
  [PLACE_ON_DEMAND.CHAT]: managerChat.prefetch,
  [PLACE_ON_DEMAND.INBOX]: inboxPage.prefetch,
};

const pullRequestTabGate = gate();

const PREFETCH_ORDER: readonly PlaceOnDemand[] = [
  PLACE_ON_DEMAND.TAB,
  PLACE_ON_DEMAND.CHAT,
  PLACE_ON_DEMAND.PAGE,
  PLACE_ON_DEMAND.INBOX,
];

export const PULL_REQUEST_TAB: ComponentType<ComponentProps<typeof PullRequestTab>> = drawnOnDemand(
  pullRequestTab,
  (loaded) => loaded.PullRequestTab,
);

export const TURN_CHANGES_TAB = drawnOnDemand(pullRequestTab, (loaded) => loaded.TurnChangesTab);

export const AGENT_ROUTE_PAGE = drawnOnDemand(agentPage, (loaded) => loaded.AgentRoutePage);

export const AGENT_TAB: ComponentType<ComponentProps<typeof AgentTab>> = drawnOnDemand(
  agentTab,
  (loaded) => loaded.AgentTab,
);

export const AGENT_SUBAGENT_TAB = drawnOnDemand(agentTab, (loaded) => loaded.AgentSubagentTab);

export const MANAGER_CHAT_TAB: ComponentType<ComponentProps<typeof ManagerChatTab>> = drawnOnDemand(
  managerChat,
  (loaded) => loaded.ManagerChatTab,
);

export const MANAGER_THREAD_TAB: ComponentType<ComponentProps<typeof ManagerThreadTab>> =
  drawnOnDemand(managerChat, (loaded) => loaded.ManagerThreadTab);

export const MANAGER_THREAD_BOX = drawnOnDemand(managerChat, (loaded) => loaded.ManagerThreadBox);

export const MANAGER_SETTINGS_BODY: ComponentType<ManagerSettingsBodyProps> = drawnOnDemand(
  managerSettings,
  (loaded) => loaded.ManagerSettingsBody,
);

export const DESKTOP_INBOX: ComponentType<DesktopInboxProps> = drawnOnDemand(
  inboxPage,
  (loaded) => loaded.DesktopInbox,
);

export const MANAGER_INBOX_FEED: ComponentType<ComponentProps<typeof ManagerInboxFeed>> =
  drawnOnDemand(inboxFeed, (loaded) => loaded.ManagerInboxFeed);

export const inboxPageLoaded = inboxPage.loaded;

export const inboxFeedLoaded = inboxFeed.loaded;

export const pullRequestTabLoaded = pullRequestTab.loaded;

export const agentPageLoaded = agentPage.loaded;

export const agentTabLoaded = agentTab.loaded;

export const managerChatLoaded = managerChat.loaded;

export const managerSettingsLoaded = managerSettings.loaded;

export const prefetchManagerSettings = managerSettings.prefetch;

export const releasePullRequestTabPrefetch = pullRequestTabGate.open;

export function prefetchPullRequestTab(): void {
  void pullRequestTabGate.opened.then(() => pullRequestTab.load()).catch(() => undefined);
}

export function landPlaces(places: readonly PlaceOnDemand[]): Promise<void> {
  return Promise.all(places.map((place) => PLACES_ON_DEMAND[place]())).then(
    () => undefined,
    () => undefined,
  );
}

export function prefetchAgentPlaces(landing: readonly PlaceOnDemand[] = []): Promise<void> {
  const first = landPlaces(landing);

  return PREFETCH_ORDER.reduce<Promise<void>>(
    (after, place) => after.then(() => landPlaces([place])),
    first,
  );
}
