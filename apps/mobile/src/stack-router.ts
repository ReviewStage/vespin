import { Array as Arr, Option, Predicate, Schema } from "effect";
import type { NativeStackNavigatorProps, NavigationAction, NavigationState } from "expo-router";

const PUSH_ACTION = "PUSH";
const INTERNAL_PARAM_PREFIX = "__internal_";
const THREAD_ROUTE = "agents/[id]/thread/[root]";
export const LANDING_PARAM = "landing";

type ParamMap = { readonly [key: string]: ParamValue };

type ParamValue = string | number | boolean | null | undefined | readonly ParamValue[] | ParamMap;

type ShallowState = {
  readonly index?: number | undefined;
  readonly routes: readonly unknown[];
};

type ShallowRoute = {
  readonly name: string;
  readonly params?: ParamMap | undefined;
  readonly state?: ShallowState | undefined;
};

type StackRouterOverride = NonNullable<NativeStackNavigatorProps["UNSTABLE_router"]>;

const paramValueSchema: Schema.Codec<ParamValue> = Schema.suspend(() =>
  Schema.Union([
    Schema.String,
    Schema.Number,
    Schema.Boolean,
    Schema.Null,
    Schema.Undefined,
    Schema.Array(paramValueSchema),
    Schema.Record(Schema.String, paramValueSchema),
  ]),
);

const paramMapSchema: Schema.Codec<ParamMap> = Schema.Record(Schema.String, paramValueSchema);

const shallowStateSchema: Schema.Codec<ShallowState> = Schema.Struct({
  index: Schema.optional(Schema.Number),
  routes: Schema.Array(Schema.Unknown),
});

const shallowRouteSchema: Schema.Codec<ShallowRoute> = Schema.Struct({
  name: Schema.String,
  params: Schema.optional(paramMapSchema),
  state: Schema.optional(shallowStateSchema),
});

const decodeShallowRoute = Schema.decodeUnknownOption(shallowRouteSchema);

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

  return Option.getOrUndefined(
    decodeShallowRoute(state.routes[state.index ?? state.routes.length - 1]),
  );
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

  const current = Option.getOrUndefined(decodeShallowRoute(top));
  const target = Option.getOrUndefined(decodeShallowRoute(action.payload));

  return current === undefined || target === undefined ? undefined : { current, target };
}

export function isDuplicatePush(state: NavigationState, action: NavigationAction): boolean {
  const push = standingPushOf(state, action);

  return push !== undefined && sameRouteTarget(push.current, push.target);
}

function openThreadParams(state: NavigationState, action: NavigationAction): ParamMap | undefined {
  const push = standingPushOf(state, action);

  if (push === undefined) return undefined;
  const { current, target } = push;

  return current.name === THREAD_ROUTE &&
    target.name === THREAD_ROUTE &&
    current.params?.["id"] === target.params?.["id"] &&
    current.params?.["root"] === target.params?.["root"]
    ? { ...target.params, [LANDING_PARAM]: `${Number(current.params?.[LANDING_PARAM] ?? 0) + 1}` }
    : undefined;
}

export const deduplicatePushRouter: StackRouterOverride = (original) => ({
  getStateForAction(state, action, options) {
    const top = state.routes[state.index];

    const params = openThreadParams(state, action);

    if (top !== undefined && params !== undefined) {
      const routes = state.routes.map((route) => (route === top ? { ...top, params } : route));

      return { state: { ...state, routes }, affectedRouteKey: top.key };
    }

    if (top !== undefined && isDuplicatePush(state, action)) {
      return { state, affectedRouteKey: top.key };
    }

    return original.getStateForAction(state, action, options);
  },
});
