import type {
  NativeStackNavigatorProps,
  NavigationAction,
  Router,
  RouterConfigOptions,
} from "expo-router";
import { StackRouter } from "expo-router/build/react-navigation/routers/StackRouter";
import { afterEach, describe, expect, it, vi } from "vitest";
import { countDroppedPushesWith } from "./dropped-pushes.js";
import { keepPick } from "./split-picks.js";
import { deduplicatePushRouter, isDuplicatePush } from "./stack-router.js";

type StackRouterOverride = NonNullable<NativeStackNavigatorProps["UNSTABLE_router"]>;

type StackState = Parameters<Parameters<StackRouterOverride>[0]["getStateForAction"]>[0];

type StackRoute = StackState["routes"][number];

type PushRoutePayload = {
  name: string;
  params?: Record<string, string | undefined>;
  state?: StackState;
};

type PushAction = {
  type: "PUSH";
  target?: string;
  payload: PushRoutePayload;
};

type MutableStackRoute = {
  key: string;
  name: string;
  params?: Record<string, string | undefined>;
  state?: StackState;
};

function stackState(
  routes: StackState["routes"],
  options?: {
    readonly key?: string;
    readonly index?: number;
    readonly routeNames?: string[];
  },
): StackState {
  return {
    key: options?.key ?? "stack-1",
    routeKeySeq: routes.length,
    index: options?.index ?? routes.length - 1,
    routeNames: options?.routeNames ?? [
      "tasks/index",
      "tasks/[id]",
      "agent/[id]",
      "settings",
      "task-comment",
    ],
    routes,
    type: "stack",
    stale: false,
  };
}

function pushAction(
  name: string,
  params?: Record<string, string | undefined>,
  extra?: { readonly target?: string; readonly state?: StackState },
): NavigationAction {
  const payload: PushRoutePayload = { name };

  if (params !== undefined) payload.params = params;

  if (extra?.state !== undefined) payload.state = extra.state;

  const action: PushAction = {
    type: "PUSH",
    payload,
  };

  if (extra?.target !== undefined) action.target = extra.target;

  return action;
}

function baseRouter(): Router<StackState, NavigationAction> {
  return {
    type: "stack",
    getStateForDeclaredRoutes: (state) => state,
    getStateForRouteFocus: (state) => state,
    shouldActionChangeFocus: () => false,
    getStateForAction(state, action) {
      if (action.type !== "PUSH" || action.payload === undefined || !("name" in action.payload)) {
        return { state, affectedRouteKey: state.routes[state.index]?.key };
      }

      // SAFETY: baseRouter in this test only receives payloads created by pushAction.
      const payload = action.payload as PushRoutePayload;

      const key = `${payload.name}-${state.routeKeySeq + 1}`;
      const active = state.routes.slice(0, state.index + 1);
      const preloaded = state.routes.slice(state.index + 1);

      const nextRoute: MutableStackRoute = {
        key,
        name: payload.name,
      };

      if (payload.params !== undefined) nextRoute.params = payload.params;

      if (payload.state !== undefined) nextRoute.state = payload.state;

      const added: StackRoute = nextRoute;

      return {
        state: {
          ...state,
          routeKeySeq: state.routeKeySeq + 1,
          index: active.length,
          routes: [...active, added, ...preloaded],
        },
        affectedRouteKey: key,
      };
    },
  };
}

const configOptions: RouterConfigOptions = {
  routeNames: ["tasks/index", "tasks/[id]", "agent/[id]", "settings", "task-comment"],
  routeGetIdList: {},
};

describe("deduplicatePushRouter", () => {
  it("drops an identical consecutive push", () => {
    const router = deduplicatePushRouter(baseRouter());

    const state = stackState([
      { key: "tasks-0", name: "tasks/index" },
      { key: "task-1", name: "tasks/[id]", params: { id: "task-a" } },
    ]);

    const result = router.getStateForAction?.(
      state,
      pushAction("tasks/[id]", { id: "task-a" }),
      configOptions,
    );

    expect(result).toEqual({ state, affectedRouteKey: "task-1" });
  });

  it("treats omitted params, undefined values, and internal expo-router params as equivalent", () => {
    const state = stackState([
      {
        key: "task-1",
        name: "tasks/[id]",
        params: {
          id: "task-a",
          __internal_expo_router_zoom_transition_screen_id: "task-1",
        },
      },
    ]);

    expect(
      isDuplicatePush(state, pushAction("tasks/[id]", { id: "task-a", message: undefined })),
    ).toBe(true);

    const noParamsState = stackState([{ key: "index-0", name: "tasks/index" }]);
    expect(isDuplicatePush(noParamsState, pushAction("tasks/index", {}))).toBe(true);
    expect(isDuplicatePush(noParamsState, pushAction("tasks/index"))).toBe(true);
  });

  it("allows pushing a different item on the same route", () => {
    const router = deduplicatePushRouter(baseRouter());

    const state = stackState([
      { key: "tasks-0", name: "tasks/index" },
      { key: "task-1", name: "tasks/[id]", params: { id: "task-a" } },
    ]);

    const result = router.getStateForAction?.(
      state,
      pushAction("tasks/[id]", { id: "task-b" }),
      configOptions,
    );

    expect(result).toMatchObject({
      state: {
        index: 2,
        routes: [
          { key: "tasks-0", name: "tasks/index" },
          { key: "task-1", name: "tasks/[id]", params: { id: "task-a" } },
          { name: "tasks/[id]", params: { id: "task-b" } },
        ],
      },
    });
  });

  it("allows pushing an earlier route again through an intermediate screen (A -> B -> A)", () => {
    const router = deduplicatePushRouter(baseRouter());

    const state = stackState([
      { key: "task-1", name: "tasks/[id]", params: { id: "task-a" } },
      { key: "agent-1", name: "agent/[id]", params: { id: "agent-1" } },
    ]);

    const result = router.getStateForAction?.(
      state,
      pushAction("tasks/[id]", { id: "task-a" }),
      configOptions,
    );

    expect(result).toMatchObject({
      state: {
        index: 2,
        routes: [
          { key: "task-1", name: "tasks/[id]", params: { id: "task-a" } },
          { key: "agent-1", name: "agent/[id]", params: { id: "agent-1" } },
          { name: "tasks/[id]", params: { id: "task-a" } },
        ],
      },
    });
  });

  it("drops a duplicate modal or sheet push with matching nested state", () => {
    const router = deduplicatePushRouter(baseRouter());

    const nested = stackState([{ key: "comment-index-0", name: "index", params: { task: "t1" } }], {
      key: "sheet-stack-1",
      routeNames: ["index"],
    });

    const state = stackState([
      { key: "tabs-0", name: "tasks/index" },
      { key: "comment-1", name: "task-comment", params: {}, state: nested },
    ]);

    const duplicate = router.getStateForAction?.(
      state,
      pushAction(
        "task-comment",
        {},
        {
          state: stackState([{ key: "comment-index-1", name: "index", params: { task: "t1" } }], {
            key: "sheet-stack-2",
            routeNames: ["index"],
          }),
        },
      ),
      configOptions,
    );

    expect(duplicate).toEqual({ state, affectedRouteKey: "comment-1" });

    const differentTarget = router.getStateForAction?.(
      state,
      pushAction(
        "task-comment",
        {},
        {
          state: stackState([{ key: "comment-index-2", name: "index", params: { task: "t2" } }], {
            key: "sheet-stack-3",
            routeNames: ["index"],
          }),
        },
      ),
      configOptions,
    );

    expect(differentTarget).toMatchObject({ state: { index: 2 } });
  });

  it("allows same-route link pushes with a new message param or different agent id", () => {
    const state = stackState([
      {
        key: "agent-1",
        name: "agent/[id]",
        params: { id: "70d19314-5c8e-4fa6-81ce-8d9eafb0c1d7" },
      },
    ]);

    expect(
      isDuplicatePush(
        state,
        pushAction("agent/[id]", {
          id: "70d19314-5c8e-4fa6-81ce-8d9eafb0c1d7",
          message: "fixture-rounding-ask-0",
        }),
      ),
    ).toBe(false);

    expect(
      isDuplicatePush(
        state,
        pushAction("agent/[id]", {
          id: "6fc08203-4b7d-4e95-90bd-7c8d9eafb0c6",
        }),
      ),
    ).toBe(false);
  });

  it("takes an open Manager thread to each message pushed on it, the same one again included, and pushes another thread", () => {
    const router = deduplicatePushRouter(baseRouter());
    const name = "agents/[id]/thread/[root]";

    const state = stackState([
      { key: "agents-0", name: "agents/index" },
      { key: "thread-1", name, params: { id: "manager", root: "root-a", message: "one" } },
    ]);

    const asked = { id: "manager", root: "root-a", message: "two", opened: "item" };

    const landed = (landing: string) =>
      stackState([
        { key: "agents-0", name: "agents/index" },
        { key: "thread-1", name, params: { ...asked, landing } },
      ]);

    expect(router.getStateForAction?.(state, pushAction(name, asked), configOptions)).toEqual({
      state: landed("1"),
      affectedRouteKey: "thread-1",
    });

    expect(router.getStateForAction?.(landed("1"), pushAction(name, asked), configOptions)).toEqual(
      { state: landed("2"), affectedRouteKey: "thread-1" },
    );

    expect(
      router.getStateForAction?.(
        state,
        pushAction(name, { ...asked, root: "root-b" }),
        configOptions,
      ),
    ).toMatchObject({ state: { index: 2 } });
  });

  it("takes an open agent page to each message pushed on it, the same one again included, and pushes any other", () => {
    const router = deduplicatePushRouter(baseRouter());
    const name = "agents/[id]/index";

    const state = stackState([
      { key: "agents-0", name: "agents/index" },
      { key: "agent-1", name, params: { id: "manager", brief: "blank" } },
    ]);

    const landed = (message: string, landing: string) =>
      stackState([
        { key: "agents-0", name: "agents/index" },
        { key: "agent-1", name, params: { id: "manager", brief: "blank", message, landing } },
      ]);

    const pushed = (from: StackState, params: Record<string, string>) =>
      router.getStateForAction?.(from, pushAction(name, params), configOptions);

    expect(pushed(state, { id: "manager", message: "one" })).toEqual({
      state: landed("one", "1"),
      affectedRouteKey: "agent-1",
    });
    expect(pushed(landed("one", "1"), { id: "manager", message: "one" })).toEqual({
      state: landed("one", "2"),
      affectedRouteKey: "agent-1",
    });
    expect(pushed(landed("one", "2"), { id: "manager", message: "two" })).toEqual({
      state: landed("two", "3"),
      affectedRouteKey: "agent-1",
    });
    expect(pushed(state, { id: "other", message: "one" })).toMatchObject({ state: { index: 2 } });
  });

  it("takes the agent picked beside the sidebar to a message pushed on it, and pushes another agent's or one with none picked", () => {
    const router = deduplicatePushRouter(baseRouter());
    const root = stackState([{ key: "agents-0", name: "agents/index", params: { selected: "a" } }]);

    const pushed = (id: string) =>
      router.getStateForAction?.(
        root,
        pushAction("agents/[id]/index", { id, message: "one" }),
        configOptions,
      );

    keepPick("/agents", "a");

    expect(pushed("a")).toEqual({
      state: stackState([
        {
          key: "agents-0",
          name: "agents/index",
          params: { selected: "a", id: "a", message: "one", landing: "1" },
        },
      ]),
      affectedRouteKey: "agents-0",
    });
    expect(pushed("b")).toMatchObject({ state: { index: 1 } });

    keepPick("/agents", undefined);
    expect(pushed("a")).toMatchObject({ state: { index: 1 } });
  });

  it("lets a push into a route that holds a navigator through before its nested state is resolved", () => {
    const tabs = stackState([{ key: "agents-index-0", name: "agents/index" }], {
      key: "tabs-stack-1",
      routeNames: ["agents/index", "inbox/catch-up"],
    });

    const state = stackState([{ key: "tabs-0", name: "(tabs)", params: {}, state: tabs }], {
      routeNames: ["(tabs)", "settings"],
    });

    expect(isDuplicatePush(state, pushAction("(tabs)", {}))).toBe(false);
  });

  it.each(["PUSH", "NAVIGATE", "REPLACE"])(
    "returns to the tabs under open sheets when %s names them or the index",
    (type) => {
      const routeNames = ["index", "(tabs)", "settings", "invite-people"];
      const options = { routeNames, routeGetIdList: {} };
      // SAFETY: the test sends the stack only the navigation actions it types.
      const stack = StackRouter({}) as Router<StackState, NavigationAction>;
      const router = deduplicatePushRouter(stack);

      const home = { key: "tabs-0", name: "(tabs)", params: { screen: "home" } };

      const state = stackState(
        [home, { key: "settings-1", name: "settings" }, { key: "invite-2", name: "invite-people" }],
        { routeNames },
      );

      const opened = (name: string, params?: Record<string, string>) =>
        router.getStateForAction?.(state, { type, payload: { name, params } }, options);

      const returned = (params: Record<string, string>) =>
        expect.objectContaining({
          state: { ...state, index: 0, routes: [{ ...home, params }] },
          affectedRouteKey: "tabs-0",
        });

      expect(opened("(tabs)", { screen: "chat" })).toEqual(returned({ screen: "chat" }));
      expect(opened("index")).toEqual(returned(home.params));
    },
  );

  it("ignores non-PUSH actions, preloaded routes past index, and actions for other stacks", () => {
    const state = stackState(
      [
        { key: "tasks-0", name: "tasks/index" },
        {
          key: "task-preloaded",
          name: "tasks/[id]",
          params: { id: "task-a" },
          isPreloaded: true,
        },
      ],
      { key: "stack-1", index: 0 },
    );

    expect(isDuplicatePush(state, pushAction("tasks/[id]", { id: "task-a" }))).toBe(false);
    expect(
      isDuplicatePush(state, {
        type: "NAVIGATE",
        payload: { name: "tasks/index" },
      }),
    ).toBe(false);
    expect(
      isDuplicatePush(state, pushAction("tasks/index", undefined, { target: "other-stack" })),
    ).toBe(false);
  });
});

describe("a dropped push", () => {
  const ID = "4b1c6f0e-2f0a-4c1e-9d1a-0c2b9e1f7a3d";

  afterEach(() => {
    vi.useRealTimers();
  });

  function telling() {
    vi.useFakeTimers({ toFake: ["performance"] });
    vi.advanceTimersByTime(60_000);
    const count = vi.fn();
    const keepCrumb = vi.fn();
    const stop = countDroppedPushesWith({ count, keepCrumb, build: { app_build: "80" } });
    const router = deduplicatePushRouter(baseRouter());

    const push = async (state: StackState, action: NavigationAction) => {
      const before = count.mock.calls.length;
      router.getStateForAction?.(state, action, configOptions);
      expect(count).toHaveBeenCalledTimes(before);
      await Promise.resolve();
    };

    return { count, keepCrumb, stop, push };
  }

  it("is counted and left as a breadcrumb by its surface alone, after the router returns", async () => {
    const { count, keepCrumb, stop, push } = telling();
    const params = { id: ID, title: "Secret plan", url: `https://vespin.dev/stage/task/${ID}` };
    const state = stackState([{ key: `task-${ID}`, name: "tasks/[id]", params }]);

    await push(state, pushAction("tasks/[id]", params));
    stop();

    expect(count.mock.calls).toEqual([
      ["navigation:push_dropped", { surface: "task", app_build: "80" }],
    ]);
    expect(keepCrumb.mock.calls).toEqual([
      [
        {
          category: "navigation",
          level: "info",
          message: "Dropped a duplicate push",
          data: { surface: "task" },
        },
      ],
    ]);
  });

  it.each([
    { name: "tasks/index", surface: "tasks" },
    { name: "agents/[id]/index", surface: "agent" },
    { name: "tasks/pull/[workspace]/[owner]/[name]/[number]/index", surface: "pull_request" },
    { name: "tasks/pull/[workspace]/[owner]/[name]/[number]/files", surface: "files" },
    { name: "task-comment", surface: "comments" },
  ])("on $name is counted as $surface", async ({ name, surface }) => {
    const { count, stop, push } = telling();

    await push(stackState([{ key: name, name }]), pushAction(name));
    stop();

    expect(count.mock.calls).toEqual([["navigation:push_dropped", { surface, app_build: "80" }]]);
  });

  it("names no surface for a route it does not know", async () => {
    const { count, stop, push } = telling();
    const state = stackState([{ key: "share-1", name: "share", params: { id: ID } }]);

    await push(state, pushAction("share", { id: ID }));
    stop();

    expect(count.mock.calls).toEqual([["navigation:push_dropped", { app_build: "80" }]]);
  });

  it("is told once however often React reduces it, and again for a later press", async () => {
    const { count, stop, push } = telling();
    const state = stackState([{ key: "task-1", name: "tasks/[id]", params: { id: ID } }]);

    await push(state, pushAction("tasks/[id]", { id: ID }));
    await push(state, pushAction("tasks/[id]", { id: ID }));
    expect(count).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(1000);
    await push(state, pushAction("tasks/[id]", { id: ID }));
    stop();
    expect(count).toHaveBeenCalledTimes(2);
  });

  it("is not told for a push that lands", async () => {
    const { count, keepCrumb, stop, push } = telling();
    const name = "agents/[id]/thread/[root]";
    const thread = { id: ID, root: "root-a" };

    await push(
      stackState([{ key: "task-1", name: "tasks/[id]", params: { id: ID } }]),
      pushAction("tasks/[id]", { id: "task-b" }),
    );
    await push(stackState([{ key: "thread-1", name, params: thread }]), pushAction(name, thread));
    stop();

    expect(count).not.toHaveBeenCalled();
    expect(keepCrumb).not.toHaveBeenCalled();
  });
});
