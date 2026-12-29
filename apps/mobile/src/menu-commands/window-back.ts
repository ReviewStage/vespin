const ROOT_SLOT = "__root";

const APP_ROUTE = "(app)";

const TABS_ROUTE = "(tabs)";

export const DETAIL_ROOT = { PARAM: "detailRoot", ROOT: "root" } as const;

export type NavigatorState = {
  readonly index?: number;
  readonly routes: readonly NavigatorRoute[];
};

type NavigatorRoute = {
  readonly name: string;
  readonly params?: object | undefined;
  readonly state?: NavigatorState;
};

type StackRoute = { readonly params?: object | undefined };

function focusedRoute(state: NavigatorState | undefined): NavigatorRoute | undefined {
  return state?.routes[state.index ?? 0];
}

const GROUP_NAME = /^(?:__root|\([^()]+\))$/u;

export function standsOnRoute(root: NavigatorState | undefined, route: string): boolean {
  const names: string[] = [];

  for (let front = focusedRoute(root); front !== undefined; front = focusedRoute(front.state))
    names.push(...front.name.split("/").filter((name) => !GROUP_NAME.test(name)));

  const path = `/${names.join("/")}`;

  return path === route || path.startsWith(`${route}/`);
}

export function tabsInFront(root: NavigatorState | undefined): NavigatorRoute | undefined {
  const slot = focusedRoute(root);
  const top = slot?.name === ROOT_SLOT ? focusedRoute(slot.state) : slot;
  const front = top?.name === APP_ROUTE ? focusedRoute(top.state) : top;

  return front?.name === TABS_ROUTE ? front : undefined;
}

export function standsAsDetailRoot(route: StackRoute, detailBeside: boolean): boolean {
  const { params } = route;

  return (
    detailBeside &&
    params !== undefined &&
    DETAIL_ROOT.PARAM in params &&
    params[DETAIL_ROOT.PARAM] === DETAIL_ROOT.ROOT
  );
}

function tabStackFloor(routes: readonly StackRoute[], detailBeside: boolean): number {
  const first = routes[1];

  return first !== undefined && standsAsDetailRoot(first, detailBeside) ? 1 : 0;
}

export function tabStackBacks(tabs: NavigatorRoute, detailBeside: boolean): boolean {
  const stack = focusedRoute(tabs.state)?.state;

  return (stack?.index ?? 0) > tabStackFloor(stack?.routes ?? [], detailBeside);
}
