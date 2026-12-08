import { type ComponentType, createElement, lazy, useState } from "react";

interface OnDemand<Loaded> {
  readonly load: () => Promise<Loaded>;
  readonly landed: () => Loaded | undefined;
  readonly loaded: () => boolean;
}

function onDemand<Loaded>(load: () => Promise<Loaded>): OnDemand<Loaded> {
  let landed: Loaded | undefined;

  return {
    load: () =>
      load().then((loaded) => {
        landed = loaded;

        return loaded;
      }),
    landed: () => landed,
    loaded: () => landed !== undefined,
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

export function prefetchAgentPlaces(): Promise<void> {
  return agentTab
    .load()
    .then(() => managerChat.load())
    .then(() => agentPage.load())
    .then(
      () => undefined,
      () => undefined,
    );
}
