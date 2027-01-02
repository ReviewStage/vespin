import { Array as Arr, Predicate } from "effect";
import type { NativeStackNavigatorProps, NavigationAction, NavigationState } from "expo-router";
import { noteDroppedPush } from "./dropped-pushes.js";
import { pickOf } from "./split-picks.js";

const PUSH_ACTION = "PUSH";
const POP_TO_ACTION = "POP_TO";
const TABS_ROUTE = "(tabs)";
const INDEX_ROUTE = "index";

const OPENING_ACTIONS: ReadonlySet<string> = new Set([PUSH_ACTION, "NAVIGATE", "REPLACE"]);

const INTERNAL_PARAM_PREFIX = "__internal_";
const AGENTS_ROOT = "agents/index";
const AGENT_ROUTE = "agents/[id]/index";
const THREAD_ROUTE = "agents/[id]/thread/[root]";
export const LANDING_PARAM = "landing";

type ParamMap = { readonly [key: string]: ParamValue };

type ParamValue = string | number | boolean | null | undefined | readonly ParamValue[] | ParamMap;

type ShallowState = {
  readonly index?: number | undefined;
  readonly routes: readonly ShallowRoute[];
};

type ShallowRoute = {
  readonly name: string;
  readonly params?: ParamMap | undefined;
  readonly state?: ShallowState | undefined;
};

type StackRouterOverride = NonNullable<NativeStackNavigatorProps["UNSTABLE_router"]>;

function shallowRouteOf(
  route: NavigationState["routes"][number] | NavigationAction["payload"],
): ShallowRoute | undefined {
  // SAFETY: a named route is the router's own, in its state or its PUSH payload, whose params come from a URL or `router.push`.
  return route !== undefined && "name" in route ? (route as ShallowRoute) : undefined;
}

function isParamList(value: ParamValue): value is readonly ParamValue[] {
  return Arr.isArray(value);
}

function isParamMap(value: ParamValue): value is ParamMap {
  return Predicate.isObject(value) && !Arr.isArray(value);
}

function visibleEntries(params: ParamMap | undefined): readonly (readonly [string, ParamValue])[] {
  if (params === undefined) return [];

  return Object.entries(params).filter(
    ([key, value]) => !key.startsWith(INTERNAL_PARAM_PREFIX) && value !== undefined,
  );
}

function paramValuesEqual(left: ParamValue, right: ParamValue): boolean {
  if (Object.is(left, right)) return true;

  if (isParamList(left) && isParamList(right)) {
    return (
      left.length === right.length && left.every((item, at) => paramValuesEqual(item, right[at]))
    );
  }

  if (isParamMap(left) && isParamMap(right)) return paramMapsEqual(left, right);

  return false;
}

function paramMapsEqual(left: ParamMap | undefined, right: ParamMap | undefined): boolean {
  const leftEntries = visibleEntries(left);
  const rightMap = new Map(visibleEntries(right));

  if (leftEntries.length !== rightMap.size) return false;

  return leftEntries.every(
    ([key, value]) => rightMap.has(key) && paramValuesEqual(value, rightMap.get(key)),
  );
}

function focusedChild(state: ShallowState | undefined): ShallowRoute | undefined {
  if (state === undefined || state.routes.length === 0) return undefined;

  return state.routes[state.index ?? state.routes.length - 1];
}

function routeNamesOf(route: ShallowRoute | undefined): readonly string[] {
  return route === undefined ? [] : [route.name, ...routeNamesOf(focusedChild(route.state))];
}

function sameRouteTarget(current: ShallowRoute, target: ShallowRoute): boolean {
  if (current.name !== target.name) return false;

  if (!paramMapsEqual(current.params, target.params)) return false;

  if (target.state === undefined) return current.state === undefined;

  const currentChild = focusedChild(current.state);
  const targetChild = focusedChild(target.state);

  if (currentChild === undefined || targetChild === undefined) {
    return currentChild === targetChild;
  }

  return sameRouteTarget(currentChild, targetChild);
}

type StandingPush = { readonly current: ShallowRoute; readonly target: ShallowRoute };

function standingPushOf(
  state: NavigationState,
  action: NavigationAction,
): StandingPush | undefined {
  if (action.type !== PUSH_ACTION) return undefined;

  if (action.target !== undefined && action.target !== state.key) return undefined;

  const top = state.routes[state.index];

  if (top === undefined) return undefined;

  const current = shallowRouteOf(top);
  const target = shallowRouteOf(action.payload);

  return current === undefined || target === undefined ? undefined : { current, target };
}

export function isDuplicatePush(state: NavigationState, action: NavigationAction): boolean {
  const push = standingPushOf(state, action);

  return push !== undefined && sameRouteTarget(push.current, push.target);
}

function nextLanding(current: ShallowRoute): string {
  return `${Number(current.params?.[LANDING_PARAM] ?? 0) + 1}`;
}

function openThreadParams(state: NavigationState, action: NavigationAction): ParamMap | undefined {
  const push = standingPushOf(state, action);

  if (push === undefined) return undefined;
  const { current, target } = push;

  return current.name === THREAD_ROUTE &&
    target.name === THREAD_ROUTE &&
    current.params?.["id"] === target.params?.["id"] &&
    current.params?.["root"] === target.params?.["root"]
    ? { ...target.params, [LANDING_PARAM]: nextLanding(current) }
    : undefined;
}

function shownAgentOf(route: ShallowRoute): ParamValue {
  if (route.name === AGENTS_ROOT) return pickOf("/agents");

  return route.name === AGENT_ROUTE ? route.params?.["id"] : undefined;
}

function openAgentParams(state: NavigationState, action: NavigationAction): ParamMap | undefined {
  const push = standingPushOf(state, action);

  if (push === undefined) return undefined;
  const { current, target } = push;

  return target.name === AGENT_ROUTE &&
    shownAgentOf(current) === target.params?.["id"] &&
    target.params?.["message"] !== undefined
    ? { ...current.params, ...target.params, [LANDING_PARAM]: nextLanding(current) }
    : undefined;
}

function returnToTabs<Action extends NavigationAction>(
  state: NavigationState,
  action: Action,
): Action {
  if (!OPENING_ACTIONS.has(action.type)) return action;

  const name = shallowRouteOf(action.payload)?.name;

  if (name !== TABS_ROUTE && name !== INDEX_ROUTE) return action;

  const tabs = state.routes.slice(0, state.index + 1).find((route) => route.name === TABS_ROUTE);

  if (tabs === undefined) return action;

  const payload = name === TABS_ROUTE ? action.payload : { name: TABS_ROUTE, params: tabs.params };

  return { ...action, type: POP_TO_ACTION, payload };
}

export const deduplicatePushRouter: StackRouterOverride = (original) => ({
  getStateForAction(state, action, options) {
    const top = state.routes[state.index];

    const params = openThreadParams(state, action) ?? openAgentParams(state, action);

    if (top !== undefined && params !== undefined) {
      const routes = state.routes.map((route) => (route === top ? { ...top, params } : route));

      return { state: { ...state, routes }, affectedRouteKey: top.key };
    }

    if (top !== undefined && isDuplicatePush(state, action)) {
      noteDroppedPush(top.key, routeNamesOf(shallowRouteOf(top)));

      return { state, affectedRouteKey: top.key };
    }

    return original.getStateForAction(state, returnToTabs(state, action), options);
  },
});
