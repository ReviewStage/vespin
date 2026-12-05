import { type IosTab, iosRouteOnTab } from "@repo/features/ios-app-links";

const THREAD_ROUTE = "/tasks/agent/[id]/thread/[root]";

const THREAD_ADDRESS = ["tasks", "agent", undefined, "thread", undefined] as const;

export type PanelThread = {
  readonly agentId: string;
  readonly root: string;
  readonly tab: IosTab | undefined;
};

export type ThreadPageRoute = {
  readonly pathname: string;
  readonly params: { readonly id: string; readonly root: string };
};

export type ThreadPanelState = {
  readonly open: PanelThread | undefined;
  readonly collapsed: boolean;
};

export type ThreadPanelStep = {
  readonly state: ThreadPanelState;
  readonly push: ThreadPageRoute | undefined;
};

export type StandingPage = { readonly pathname: string; readonly tab: IosTab | undefined };

export type ThreadPanelExpand = { readonly state: ThreadPanelState; readonly pop: boolean };

function pageRouteOf(thread: PanelThread): ThreadPageRoute {
  return {
    pathname: iosRouteOnTab(THREAD_ROUTE, thread.tab),
    params: { id: thread.agentId, root: thread.root },
  };
}

function threadOfPage(page: StandingPage): PanelThread | undefined {
  const parts = page.pathname.split("/").filter((part) => part !== "");

  const isThread =
    parts.length === THREAD_ADDRESS.length &&
    THREAD_ADDRESS.every((part, at) => part === undefined || part === parts[at]);

  const [, , agentId, , root] = parts;

  if (!isThread || agentId === undefined || root === undefined) return undefined;

  return {
    agentId: decodeURIComponent(agentId),
    root: decodeURIComponent(root),
    tab: page.tab,
  };
}

export function threadPanelStart(collapsed: boolean): ThreadPanelState {
  return { open: undefined, collapsed };
}

export function openPanelThread(state: ThreadPanelState, thread: PanelThread): ThreadPanelStep {
  if (state.collapsed) return { state, push: pageRouteOf(thread) };

  return { state: { ...state, open: thread }, push: undefined };
}

export function closePanelThread(state: ThreadPanelState): ThreadPanelState {
  return { ...state, open: undefined };
}

export function collapseThreadPanel(state: ThreadPanelState): ThreadPanelStep {
  const push = state.open === undefined ? undefined : pageRouteOf(state.open);

  return { state: { open: undefined, collapsed: true }, push };
}

export function expandThreadPanel(
  state: ThreadPanelState,
  standing: StandingPage,
): ThreadPanelExpand {
  const thread = threadOfPage(standing);

  if (thread === undefined) return { state: { ...state, collapsed: false }, pop: false };

  return { state: { open: thread, collapsed: false }, pop: true };
}
