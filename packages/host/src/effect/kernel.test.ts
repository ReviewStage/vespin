import assert from "node:assert/strict";
import { describe, it } from "@effect/vitest";
import { ServiceReach } from "@repo/features";
import { PRODUCT_PLATFORM } from "@repo/features/analytics";
import { ConfigProvider, Effect, Layer, SubscriptionRef } from "effect";
import { serviceReachLayer } from "../client/network-watch.js";
import { ACCOUNT_BASE_URL_VARIABLE } from "../host-kernel.js";
import { runModeFor } from "../run-mode.js";
import { HostKernelTag, hostKernelLayer } from "./kernel.js";
import {
  AppIdentity,
  Environment,
  IdSource,
  type ReportAttributes,
  Reporter,
  RunMode,
  reporterLayer,
  ServiceOrigin,
  ShutdownSignal,
  StateRoot,
} from "./seams.js";

interface TestSeams {
  readonly stateRoot: string;
  readonly runMode: ReturnType<typeof runModeFor>;
  readonly appVersion: string;
  readonly packaged: boolean;
  readonly environment: Record<string, string>;
  readonly createId: () => string;
  readonly report: (message: string) => void;
}

const seams = (overrides: Partial<TestSeams> = {}): TestSeams => ({
  stateRoot: "/nowhere",
  runMode: runModeFor({ capture: false, fixture: true }),
  appVersion: "0.0.0-test",
  packaged: false,
  environment: {},
  createId: () => "id",
  report: () => undefined,
  ...overrides,
});

/** The kernel layer over one test's own seam values, built the way a real composition builds it. */
const kernelLayerOver = (input: TestSeams) =>
  Layer.provideMerge(
    hostKernelLayer,
    Layer.mergeAll(
      Layer.succeed(StateRoot, input.stateRoot),
      Layer.succeed(RunMode, input.runMode),
      Layer.succeed(AppIdentity, {
        appVersion: input.appVersion,
        packaged: input.packaged,
        platform: PRODUCT_PLATFORM.DESKTOP,
      }),
      Layer.succeed(Environment, ConfigProvider.fromEnvRecord(input.environment)),
      Layer.succeed(IdSource, { create: input.createId }),
      reporterLayer(input.report),
      Layer.succeed(ShutdownSignal, { notify: undefined }),
    ),
  );

describe("the seam tags", () => {
  it.effect("read the account override out of that provider, and never in a packaged build", () =>
    Effect.gen(function* () {
      const override = "http://127.0.0.1:3000/api/auth";

      const development = yield* Effect.provide(
        HostKernelTag,
        kernelLayerOver(seams({ environment: { [ACCOUNT_BASE_URL_VARIABLE]: override } })),
      );

      const packaged = yield* Effect.provide(
        HostKernelTag,
        kernelLayerOver(
          seams({ packaged: true, environment: { [ACCOUNT_BASE_URL_VARIABLE]: override } }),
        ),
      );

      const none = yield* Effect.provide(HostKernelTag, kernelLayerOver(seams()));

      assert.equal(development.accountBaseUrl, override);
      assert.equal(development.hostedServiceBaseUrl, "http://127.0.0.1:3000");
      assert.equal(packaged.accountBaseUrl, none.accountBaseUrl);
      assert.equal(packaged.hostedServiceBaseUrl, none.hostedServiceBaseUrl);
    }),
  );

  it.effect(
    "build every hosted address on the service origin a shell names, over any override",
    () =>
      Effect.gen(function* () {
        const origin = "https://preview.example.test";
        const override = "http://127.0.0.1:3000/api/auth";

        const kernelOn = (packaged: boolean) =>
          Effect.provide(
            HostKernelTag,
            Layer.provideMerge(
              kernelLayerOver(
                seams({ packaged, environment: { [ACCOUNT_BASE_URL_VARIABLE]: override } }),
              ),
              Layer.succeed(ServiceOrigin, origin),
            ),
          );

        for (const kernel of [yield* kernelOn(true), yield* kernelOn(false)]) {
          assert.equal(kernel.accountBaseUrl, `${origin}/api/auth`);
          assert.equal(kernel.hostedServiceBaseUrl, origin);
        }
      }),
  );

  it.effect(
    "mark each line reported while the service refuses this build, as its reach stands when the line is reported",
    () =>
      Effect.gen(function* () {
        const line = "this Mac's host: could not read the account's hosts, so it is tried again";
        const heard: { message: string; attributes: ReportAttributes | undefined }[] = [];

        const reporting = Layer.provideMerge(
          reporterLayer((message, attributes) => heard.push({ message, attributes })),
          serviceReachLayer,
        );

        yield* Effect.provide(
          Effect.gen(function* () {
            const { report } = yield* Reporter;
            report(line, { attempt: 4 });
            yield* SubscriptionRef.update(yield* ServiceReach, (state) => ({
              ...state,
              updateNeeded: true as const,
            }));
            report(line, { attempt: 5 });
          }),
          reporting,
        );

        assert.deepEqual(heard, [
          { message: line, attributes: { attempt: 4 } },
          { message: line, attributes: { attempt: 5, updateNeeded: true } },
        ]);
      }),
  );
});
