import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { FEATURE_FLAG } from "@repo/features/feature-flags";
import { Effect, Redacted } from "effect";
import { afterEach, vi } from "vitest";
import { HostedEnvironment } from "../environment.js";
import { noHostedEnvironment } from "../testing/hosted-environment.js";
import { featureEnabled } from "./feature-flags.js";

const FLAG = FEATURE_FLAG.DESKTOP_RENDERER_CLIENT;

const CONFIGURED = { ...noHostedEnvironment, posthogProjectApiKey: Redacted.make("phc_project") };

afterEach(() => vi.unstubAllGlobals());

function posthogAnswering(answer: () => Response) {
  const asked: string[] = [];
  const bodies: string[] = [];

  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    const { pathname } = new URL(url);
    asked.push(pathname);

    if (pathname.startsWith("/flags")) bodies.push(String(init?.body));

    return pathname.startsWith("/flags") ? answer() : Response.json({});
  });

  return { asked, bodies };
}

const evaluated = (enabled: boolean) =>
  Response.json({
    flags: { [FLAG]: { key: FLAG, enabled, reason: {}, metadata: { id: 1, version: 1 } } },
    errorsWhileComputingFlags: false,
  });

it.live("a flag is read through PostHog, and its exposure is sent after it", () =>
  Effect.gen(function* () {
    for (const enabled of [true, false]) {
      const { asked } = posthogAnswering(() => evaluated(enabled));

      const read = yield* featureEnabled(FLAG, "user-1").pipe(
        Effect.provideService(HostedEnvironment, CONFIGURED),
      );

      assert.equal(read, enabled);
      yield* Effect.promise(() => vi.waitFor(() => assert.equal(asked.length, 2)));
      assert.ok(asked[0]?.startsWith("/flags"));
    }
  }),
);

it.live("a flag is off where PostHog fails, and unasked where it is not configured", () =>
  Effect.gen(function* () {
    const { asked } = posthogAnswering(() => new Response("", { status: 400 }));

    const read = (environment: typeof CONFIGURED | typeof noHostedEnvironment) =>
      featureEnabled(FLAG, "user-1").pipe(Effect.provideService(HostedEnvironment, environment));

    assert.equal(yield* read(noHostedEnvironment), false);
    assert.deepEqual(asked, []);
    assert.equal(yield* read(CONFIGURED), false);
  }),
);

it.live("a flag asked for a workspace is evaluated for that workspace's group", () =>
  Effect.gen(function* () {
    const { bodies } = posthogAnswering(() => evaluated(true));

    yield* featureEnabled(FLAG, "user-1", "workspace-1").pipe(
      Effect.provideService(HostedEnvironment, CONFIGURED),
    );

    assert.equal(bodies.length, 1);
    assert.deepEqual(JSON.parse(bodies[0] ?? "").groups, { workspace: "workspace-1" });
  }),
);
