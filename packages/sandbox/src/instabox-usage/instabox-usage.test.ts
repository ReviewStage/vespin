import { it } from "@effect/vitest";
import { Effect } from "effect";
import { afterEach, expect, vi } from "vitest";
import { SandboxUnavailable } from "../vocabulary.js";
import { instaboxUsageLayer } from "./instabox-usage.js";
import { InstaboxUsage } from "./usage.js";

const MACHINE_ID = "m_usage_fixture";
const FROM = new Date("2026-12-15T22:00:00.000Z");
const TO = new Date("2026-12-15T23:00:00.000Z");

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

function jsonResponse(status: number, json: string): Response {
  return new Response(json, {
    status,
    headers: { "content-type": "application/json" },
  });
}

it.effect("reads per-sandbox usage windows and returns undefined for a missing machine", () =>
  Effect.gen(function* () {
    vi.stubEnv("INSTABOX_API_KEY", "fixture-key");
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = new URL(input instanceof Request ? input.url : String(input));

      if (url.pathname === `/v1/machines/${MACHINE_ID}/usage`) {
        expect(url.searchParams.get("from")).toBe(FROM.toISOString());
        expect(url.searchParams.get("to")).toBe(TO.toISOString());

        return jsonResponse(
          200,
          JSON.stringify({
            from: FROM.toISOString(),
            to: TO.toISOString(),
            runningSeconds: 1800,
            vcpuSeconds: 7200,
            memGiBSeconds: 14400,
            diskGiBSeconds: 129600,
            egressBytes: 536_870_912,
          }),
        );
      }

      return jsonResponse(
        404,
        JSON.stringify({ error: { code: "not_found", message: "missing" } }),
      );
    });

    const usage = yield* InstaboxUsage;
    const found = yield* usage.usageOf(MACHINE_ID, { from: FROM, to: TO });
    const missing = yield* usage.usageOf("m_missing", { from: FROM, to: TO });

    expect(found).toEqual({
      from: FROM,
      to: TO,
      runningSeconds: 1800,
      vcpuSeconds: 7200,
      memGiBSeconds: 14400,
      diskGiBSeconds: 129600,
      egressBytes: 536_870_912,
      gpuSeconds: undefined,
      gpuUsd: undefined,
    });
    expect(missing).toBeUndefined();
  }).pipe(Effect.provide(instaboxUsageLayer)),
);

it.effect(
  "checks machine activity without waking a paused sandbox and handles 404 as inactive",
  () =>
    Effect.gen(function* () {
      vi.stubEnv("INSTABOX_API_KEY", "fixture-key");
      const calls: string[] = [];

      vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
        const url = new URL(input instanceof Request ? input.url : String(input));
        calls.push(`${init?.method ?? "GET"} ${url.pathname}`);

        if (url.pathname === "/v1/machines/m_running") {
          return jsonResponse(
            200,
            JSON.stringify({
              id: "m_running",
              name: "running",
              metadata: {},
              createdAt: FROM.toISOString(),
              state: "running",
              template: { id: "agent-browser" },
              spec: { vcpus: 4, memMiB: 8192, persistentDiskGiB: 20 },
            }),
          );
        }

        if (url.pathname === "/v1/machines/m_paused") {
          return jsonResponse(
            200,
            JSON.stringify({
              id: "m_paused",
              name: "paused",
              metadata: {},
              createdAt: FROM.toISOString(),
              state: "suspended",
              template: { id: "agent-browser" },
              spec: { vcpus: 4, memMiB: 8192, persistentDiskGiB: 20 },
            }),
          );
        }

        return jsonResponse(
          404,
          JSON.stringify({ error: { code: "not_found", message: "missing" } }),
        );
      });

      const usage = yield* InstaboxUsage;

      expect(yield* usage.isActive("m_running")).toBe(true);
      expect(yield* usage.isActive("m_paused")).toBe(false);
      expect(yield* usage.isActive("m_deleted")).toBe(false);
      expect(calls.some((call) => call.startsWith("POST "))).toBe(false);
    }).pipe(Effect.provide(instaboxUsageLayer)),
);

it.effect("maps non-404 Instabox errors to SandboxUnavailable", () =>
  Effect.gen(function* () {
    vi.stubEnv("INSTABOX_API_KEY", "fixture-key");
    vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
      jsonResponse(401, JSON.stringify({ error: { code: "unauthorized", message: "bad key" } })),
    );

    const usage = yield* InstaboxUsage;
    const error = yield* Effect.flip(usage.usageOf(MACHINE_ID, { from: FROM, to: TO }));

    expect(error).toBeInstanceOf(SandboxUnavailable);
  }).pipe(Effect.provide(instaboxUsageLayer)),
);
