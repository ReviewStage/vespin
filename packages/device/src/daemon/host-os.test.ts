import { it } from "@effect/vitest";
import { Duration, Effect, Fiber } from "effect";
import { TestClock } from "effect/testing";
import { expect } from "vitest";
import { scriptedSpawner } from "../testing/scripted-spawner.js";
import { DARWIN_HOST } from "./host-os.js";

const IOREG = `"IOPlatformUUID" = "01234567-89AB-CDEF-0123-456789ABCDEF"
"product-name" = <"Mac16,1">
`;

it.effect("reads the Mac's name and hardware from processes it waits on", () => {
  const { layer, spawned } = scriptedSpawner((program) => ({
    stdout: program.endsWith("/scutil") ? "Studio\n" : IOREG,
    exitCode: 0,
  }));

  return Effect.gen(function* () {
    expect(yield* DARWIN_HOST.deviceName).toBe("Studio");
    expect(yield* DARWIN_HOST.machine).toEqual({
      machineId: expect.stringMatching(/^[0-9a-f]{64}$/u),
      model: "Mac16,1",
    });
    expect(spawned.map(({ program }) => program)).toEqual(["/usr/sbin/scutil", "/usr/sbin/ioreg"]);
  }).pipe(Effect.provide(layer));
});

it.effect("goes on without the Mac's hardware where nothing answers in time", () => {
  const { layer } = scriptedSpawner(() => ({ stdout: IOREG }));

  return Effect.gen(function* () {
    const reading = yield* Effect.forkChild(DARWIN_HOST.machine);
    yield* TestClock.adjust(Duration.seconds(2));
    yield* TestClock.adjust(Duration.seconds(2));

    expect(yield* Fiber.join(reading)).toEqual({});
  }).pipe(Effect.provide(layer));
});
