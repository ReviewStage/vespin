import { it } from "@effect/vitest";
import { Effect, Layer } from "effect";
import { expect } from "vitest";
import { launchSteps } from "./launch-steps";

it.effect("telemetry and native start after the windows, and telemetry stops last", () =>
  Effect.gen(function* () {
    const steps: string[] = [];

    const step = (name: string) => () => {
      steps.push(name);
    };

    const service = (name: string) => ({
      name,
      start: async () => step(`${name} start`)(),
      stop: async () => step(`${name} stop`)(),
    });

    const launch = launchSteps({
      registerIpc: step("ipc"),
      telemetry: {
        name: "telemetry",
        start: () => Effect.sync(step("telemetry start")),
        stop: () => Effect.sync(step("telemetry stop")),
      },
      native: service("native"),
      windows: { ...service("windows"), openPanel: step("panel open") },
      host: { stood: Effect.sync(step("host stood")), stop: Effect.sync(step("host stop")) },
      postHog: Layer.empty,
      updates: { start: step("updates start") },
      appearance: Effect.void,
      report: step("report"),
    });

    yield* Effect.scoped(Layer.build(launch));

    expect(steps).toEqual([
      "ipc",
      "panel open",
      "host stood",
      "updates start",
      "windows start",
      "native start",
      "telemetry start",
      "native stop",
      "windows stop",
      "host stop",
      "telemetry stop",
    ]);
  }),
);
