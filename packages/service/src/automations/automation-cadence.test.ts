import { it } from "@effect/vitest";
import { getTestDB } from "@repo/database/testing";
import { AUTOMATION_FIRING } from "@repo/features/automation-wire";
import { memorySandbox } from "@repo/sandbox/testing";
import { Duration, Effect, Fiber, Layer } from "effect";
import { TestClock } from "effect/testing";
import { afterEach, expect, vi } from "vitest";
import { modelCatalogOf } from "../providers/model-catalog.js";
import { githubReaching } from "../testing/github-app-fake.js";
import { AutomationCadence, AutomationCadenceUnavailable } from "./automation-cadence.js";
import { automationCadenceFromEnvironment } from "./automation-run-consumer.js";

const UNEXPIRED_TOKEN = [
  "header",
  Buffer.from(JSON.stringify({ exp: Date.UTC(2100, 0) / 1000 })).toString("base64url"),
  "signature",
].join(".");

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const SUITE = Layer.mergeAll(
  getTestDB(),
  memorySandbox().layer,
  githubReaching([]).layer,
  modelCatalogOf([]),
);

it.layer(SUITE)("an automation's firing", (it) => {
  it.effect("is given up as unavailable when Vercel does not answer its publish in 5 seconds", () =>
    Effect.gen(function* () {
      vi.stubEnv("VERCEL_ENV", "production");
      vi.stubEnv("VERCEL_DEPLOYMENT_ID", "deployment");
      vi.stubEnv("VERCEL_REGION", "iad1");
      vi.stubEnv("VERCEL_OIDC_TOKEN", UNEXPIRED_TOKEN);
      vi.spyOn(globalThis, "fetch").mockReturnValue(new Promise(() => {}));

      const publishing = yield* Effect.flatMap(AutomationCadence, (cadence) =>
        cadence.publish({
          automationId: "automation",
          dedupeKey: "firing",
          firing: { kind: AUTOMATION_FIRING.MANUAL },
          firedAt: 0,
        }),
      ).pipe(Effect.provide(automationCadenceFromEnvironment), Effect.flip, Effect.forkChild);

      yield* TestClock.adjust(Duration.seconds(4));
      expect(publishing.pollUnsafe()).toBeUndefined();

      yield* TestClock.adjust(Duration.seconds(1));
      const failure = yield* Fiber.join(publishing);

      expect(failure).toBeInstanceOf(AutomationCadenceUnavailable);
      expect(failure).toMatchObject({ operation: "publish", code: "timed_out" });
    }),
  );
});
