import { assert, it } from "@effect/vitest";
import { Effect, type Schema } from "effect";
import { afterEach, vi } from "vitest";
import { instaboxUsageLayer } from "./instabox-usage.js";
import { InstaboxUsage } from "./usage.js";

const HOUR = {
  from: new Date("2026-12-15T22:00:00.000Z"),
  to: new Date("2026-12-15T23:00:00.000Z"),
};

const USED = { runningSeconds: 1800, vcpuSeconds: 7200, egressBytes: 536_870_912 };

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

function answered(status: number, body: Schema.Json): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

it.effect(
  "reads a sandbox's hour, nothing of one Instabox does not know, and fails otherwise",
  () =>
    Effect.gen(function* () {
      vi.stubEnv("INSTABOX_API_KEY", "fixture-key");
      vi.stubGlobal("fetch", async (input: string | URL | Request) => {
        const url = new URL(input instanceof Request ? input.url : input);

        if (url.pathname === "/v1/machines/m_refused/usage") {
          return answered(401, { error: { code: "unauthorized", message: "bad key" } });
        }

        if (url.pathname !== "/v1/machines/m_known/usage") {
          return answered(404, { error: { code: "not_found", message: "missing" } });
        }

        return answered(200, {
          from: url.searchParams.get("from"),
          to: url.searchParams.get("to"),
          ...USED,
          memGiBSeconds: url.searchParams.get("from") === HOUR.from.toISOString() ? 14_400 : 0,
          diskGiBSeconds: url.searchParams.get("to") === HOUR.to.toISOString() ? 129_600 : 0,
        });
      });

      const usage = yield* InstaboxUsage;

      assert.deepEqual(yield* usage.usedIn("m_known", HOUR), {
        ...USED,
        memGibSeconds: 14_400,
        diskGibSeconds: 129_600,
      });
      assert.isUndefined(yield* usage.usedIn("m_missing", HOUR));
      assert.equal(
        (yield* Effect.flip(usage.usedIn("m_refused", HOUR)))._tag,
        "SandboxUnavailable",
      );
    }).pipe(Effect.provide(instaboxUsageLayer)),
);
