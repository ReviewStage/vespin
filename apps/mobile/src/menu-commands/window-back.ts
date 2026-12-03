// window-back.ts -- whether the window's Back has a page to pop, read from the router's root navigation state.

/** The slot expo-router stands its root navigator under, the one route of the state `useRootNavigationState` answers (expo-router's `INTERNAL_SLOT_NAME`). */
const ROOT_SLOT = "__root";

/** The app's own group under the root (`app/(app)`), whose stack the tabs and the sheets stand in, beside an iPad's split view. */
const APP_ROUTE = "(app)";

/** The app stack's route the tabs stand under (`app/(app)/_layout.tsx`); any other route in front is a sheet or a signed-out screen. */
const TABS_ROUTE = "(tabs)";

/**
 * The mark Search puts on a result it opens on its own stack, beside its
 * results on an iPad (`openBeside`) or pushed over them in a compact window,
 * whose stack's root an iPad's regular window draws as the empty detail
 * (`SearchPageScreen`): the result stands as the detail's root in its place,
 * as the window is or as it widens. Note that it rides on the result's own
 * route, rather than being read from where the route stands in its stack,
 * because a stack's `getState()` answers only after the render that pushed
 * or replaced it, so a new result's bar was first drawn with Back.
 */
export const DETAIL_ROOT = { PARAM: "detailRoot", ROOT: "root" } as const;

/** A navigator's state, as far as Back reads it: the route in front, and each route's own navigator. */
export type NavigatorState = {
  readonly index?: number;
  readonly routes: readonly NavigatorRoute[];
};

type NavigatorRoute = {
  readonly name: string;
  readonly params?: object | undefined;
  readonly state?: NavigatorState;
};

/** A route standing in a tab's stack, as far as its floor reads it. */
type StackRoute = { readonly params?: object | undefined };

/** The route a navigator stands in front, or none before it has one. */
function focusedRoute(state: NavigatorState | undefined): NavigatorRoute | undefined {
  return state?.routes[state.index ?? 0];
}

/**
 * The tabs' route, while the tabs stand in front of the app's root stack
 * rather than a sheet or a signed-out screen; none otherwise. Note that the
 * root state's one route is expo-router's own slot, with the app's own group
 * under it and the app's stack under that, so the stack is read two levels in.
 */
export function tabsInFront(root: NavigatorState | undefined): NavigatorRoute | undefined {
  const slot = focusedRoute(root);
  const top = slot?.name === ROOT_SLOT ? focusedRoute(slot.state) : slot;
  const front = top?.name === APP_ROUTE ? focusedRoute(top.state) : top;

  return front?.name === TABS_ROUTE ? front : undefined;
}

/**
 * Whether a route stands as its detail's root, where the detail stands
 * beside the list (`detailBeside`, an iPad's regular window): a result Search
 * opened in its empty detail's place (`DETAIL_ROOT`), as Mail's picked
 * message replaces its empty state, so no Back, swipe or ⌘[ lands on "No
 * result selected". A page pushed over the result still goes back to it.
 */
export function standsAsDetailRoot(route: StackRoute, detailBeside: boolean): boolean {
  const { params } = route;

  return (
    detailBeside &&
    params !== undefined &&
    DETAIL_ROOT.PARAM in params &&
    params[DETAIL_ROOT.PARAM] === DETAIL_ROOT.ROOT
  );
}

/** The lowest place in a tab's stack that Back may pop to: its root, or the result standing as its detail's root over it (`standsAsDetailRoot`). */
function tabStackFloor(routes: readonly StackRoute[], detailBeside: boolean): number {
  const first = routes[1];

  return first !== undefined && standsAsDetailRoot(first, detailBeside) ? 1 : 0;
}

/**
 * Whether the tab shown has pushed a page over its floor (`tabStackFloor`),
 * which the window's Back pops. Note that this reads the tab's own stack
 * rather than `router.canGoBack()`, because the tab bar answers Back too, by
 * going to the first tab (NativeTabs' `initialRoute` back behavior), so Back
 * from the Tasks or Search list would have jumped to the Inbox.
 */
export function tabStackBacks(tabs: NavigatorRoute, detailBeside: boolean): boolean {
  const stack = focusedRoute(tabs.state)?.state;

  return (stack?.index ?? 0) > tabStackFloor(stack?.routes ?? [], detailBeside);
}
