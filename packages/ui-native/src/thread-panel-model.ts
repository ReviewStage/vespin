import { type IosTab, iosRouteOnTab } from "@repo/features/ios-app-links";

const THREAD_ROUTE = "/agents/[id]/thread/[root]";

const THREAD_ADDRESS = ["agents", undefined, "thread", undefined] as const;

export type PanelThread = {
  readonly agentId: string;
  readonly root: string;
  readonly tab: IosTab | undefined;
};

export type ThreadPageRoute = {
  readonly pathname: string;
  readonly params: { readonly id: string; readonly root: string };
};

export type ThreadPanelRoom = {
  readonly collapsed: boolean;
  readonly upright: boolean;
};

export type ThreadPanelState = ThreadPanelRoom & {
  readonly open: PanelThread | undefined;
};

export type ThreadPanelStep = {
  readonly state: ThreadPanelState;
  readonly push: ThreadPageRoute | undefined;
};

export type StandingPage = { readonly pathname: string; readonly tab: IosTab | undefined };

export type ThreadPanelMove = ThreadPanelStep & { readonly pop: boolean };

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

  const [, agentId, , root] = parts;

  if (!isThread || agentId === undefined || root === undefined) return undefined;

  return {
    agentId: decodeURIComponent(agentId),
    root: decodeURIComponent(root),
    tab: page.tab,
  };
}

function asPage(room: ThreadPanelRoom): boolean {
  return room.collapsed || room.upright;
}

export function threadPanelStart(room: ThreadPanelRoom): ThreadPanelState {
  return { ...room, open: undefined };
}

export function openPanelThread(state: ThreadPanelState, thread: PanelThread): ThreadPanelStep {
  if (asPage(state)) return { state, push: pageRouteOf(thread) };

  return { state: { ...state, open: thread }, push: undefined };
}

export function closePanelThread(state: ThreadPanelState): ThreadPanelState {
  return { ...state, open: undefined };
}

export function moveThreadPanel(
  state: ThreadPanelState,
  room: ThreadPanelRoom,
  standing: StandingPage,
): ThreadPanelMove {
  const wasPage = asPage(state);
  const nowPage = asPage(room);

  if (!wasPage && nowPage) {
    const push = state.open === undefined ? undefined : pageRouteOf(state.open);

    return { state: { ...room, open: undefined }, push, pop: false };
  }

  if (wasPage && !nowPage) {
    const thread = threadOfPage(standing);

    return { state: { ...room, open: thread }, push: undefined, pop: thread !== undefined };
  }

  return { state: { ...state, ...room }, push: undefined, pop: false };
}
