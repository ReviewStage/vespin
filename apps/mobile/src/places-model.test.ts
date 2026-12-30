import { Predicate } from "effect";
import { TabRouter } from "expo-router/build/react-navigation/routers/TabRouter";
import { expect, it } from "vitest";
import { placesUnmounted, preloadPlace } from "./places-model.js";

const routeNames = ["(agents)", "(tasks)", "(search)"];

it("preloads each unvisited tab behind the front one, leaving Back as it was", () => {
  const router = TabRouter({ backBehavior: "history" });
  const options = { routeNames, routeGetIdList: {} };

  const visited = router.getStateForDeclaredRoutes(
    {
      stale: false,
      type: "tab",
      key: "tabs",
      routeKeySeq: 1,
      index: 0,
      routeNames,
      routes: [{ key: "agents-1", name: "(agents)" }],
    },
    routeNames,
  );

  let state = visited;

  expect(placesUnmounted(state)).toEqual(["(tasks)", "(search)"]);

  for (const name of placesUnmounted(state)) {
    const answer = router.getStateForAction(state, preloadPlace(name), options);

    if (!Predicate.isObject(answer)) throw new Error(`${name} was not preloaded.`);
    state = answer.state;
  }

  expect(placesUnmounted(state)).toEqual([]);
  expect(state.routes[state.index]?.key).toBe("agents-1");
  expect(state.history).toEqual(visited.history);
  expect(state.routes.map(({ isPreloaded }) => isPreloaded === true)).toEqual([false, true, true]);
});
