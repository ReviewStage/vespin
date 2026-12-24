import { listedApart } from "@repo/features/tasks-view";
import { GATEWAY_EVENT, type GatewayHost } from "@repo/gateway";
import { Effect, type Scope } from "effect";
import { createHostOperator, type HostOperator } from "../host-operator.js";
import type { AppStateStore } from "./app-state-store.js";

export interface GatewayWiringDependencies {
  gateway: GatewayHost;
  report: (message: string) => void;
  state: AppStateStore;
}

export interface GatewayWiring {
  readonly host: HostOperator;
}

export const wireGateway = /* @__PURE__ */ Effect.fn("client/wireGateway")(function* (
  dependencies: GatewayWiringDependencies,
): Effect.fn.Return<GatewayWiring, never, Scope.Scope> {
  const { gateway, state, report } = dependencies;

  const host = createHostOperator({
    client: gateway,
    report,
  });

  const stopTasks = host.on(GATEWAY_EVENT.TASKS_CHANGED, (listed) => {
    const { tasks, lists } = listedApart(listed);
    state.update({ tasks }, lists);
  });

  yield* Effect.addFinalizer(() => Effect.sync(stopTasks));

  return { host };
});
