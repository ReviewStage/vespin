import { NodeFileSystem } from "@effect/platform-node";
import type { AccountSnapshot } from "@repo/credentials/snapshot";
import { GATEWAY_EVENT } from "@repo/gateway";
import { temporaryDirectoryScoped } from "@repo/runtime/testing";
import { type RecordedRequest, recordingHttpClient } from "@repo/wire/testing";
import { Context, Effect, Layer, type Scope } from "effect";
import { declaredActProcedures } from "../act-port/declared-acts.js";
import { liveFollowProcedures } from "../act-port/live-follows.js";
import { type TestActPort, testActPort } from "../act-port/testing.js";
import { hostAssemblyLayer } from "../compose-host.js";
import { HOST_ACTS } from "../contract/index.js";
import { HostAssemblyTag, hostStandingLayer } from "../effect/host.js";
import { createHostOperator, type LiveReadChanged } from "../host-operator.js";
import { fixedAccountSource } from "./fixed-account-source.js";
import { machineOver } from "./host-machine.js";

const UNAVAILABLE = 503;

export interface HostActPort {
  readonly port: TestActPort<unknown>;
  readonly requests: readonly RecordedRequest[];
  readonly told: readonly LiveReadChanged[];
}

export const hostActPort = /* @__PURE__ */ Effect.fn("testing/hostActPort")(function* (
  options: {
    readonly account?: AccountSnapshot;
    readonly respond?: (request: RecordedRequest) => Response | Promise<Response>;
  } = {},
): Effect.fn.Return<HostActPort, never, Scope.Scope> {
  const stateRoot = yield* Effect.orDie(
    Effect.provide(temporaryDirectoryScoped("host-act-port-"), NodeFileSystem.layer),
  );

  const service = recordingHttpClient(
    options.respond ?? (() => new Response(null, { status: UNAVAILABLE })),
  );

  const standing = hostStandingLayer.pipe(
    Layer.provideMerge(hostAssemblyLayer([])),
    Layer.provide(
      Layer.merge(
        machineOver(stateRoot, { service: service.layer }),
        fixedAccountSource(options.account === undefined ? {} : { account: options.account }),
      ),
    ),
  );

  const host = yield* Effect.orDie(Layer.build(standing));
  const assembly = Context.get(host, HostAssemblyTag);

  const port = testActPort({
    ...declaredActProcedures(HOST_ACTS, assembly.acts),
    ...liveFollowProcedures(HOST_ACTS, assembly.acts),
  });

  const told: LiveReadChanged[] = [];
  const operator = createHostOperator({ client: assembly.gateway, report: () => undefined });
  const unheard = operator.on(GATEWAY_EVENT.LIVE_READ_CHANGED, (changed) => told.push(changed));
  yield* Effect.addFinalizer(() =>
    Effect.sync(() => {
      unheard();
      port.close();
    }),
  );

  return { port, requests: service.requests, told };
});
