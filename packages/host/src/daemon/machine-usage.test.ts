import { describe, expect, it } from "@effect/vitest";
import { Effect, Option } from "effect";
import { type CpuSample, machineUsageSampler } from "./machine-usage.js";

const GIB = 1024 ** 3;

const VM_STAT = `Mach Virtual Memory Statistics: (page size of 16384 bytes)
Pages free:                               20000.
Pages active:                            400000.
Pages wired down:                        150000.
Pages purgeable:                         100000.
Anonymous pages:                         600000.
Pages occupied by compressor:             50000.
`;

const core = (busy: { user: number; sys: number }, idle: number): CpuSample => ({
  times: { user: busy.user, nice: 0, sys: busy.sys, idle, irq: 0 },
});

describe("machineUsageSampler", () => {
  it.effect(
    "reads CPU as the busy share since its last sample and memory as Activity Monitor's used",
    () =>
      Effect.gen(function* () {
        const samples = [
          [core({ user: 60, sys: 40 }, 300)],
          [core({ user: 160, sys: 90 }, 450)],
          [core({ user: 200, sys: 100 }, 500)],
        ];

        let next = 0;
        let vmStat = Option.some(VM_STAT);

        const sample = machineUsageSampler({
          cpus: () => samples[next++] ?? [],
          totalBytes: () => 16 * GIB,
          vmStat: Effect.sync(() => vmStat),
        });

        expect(yield* sample).toEqual({ cpu: 50, memory: 67 });

        vmStat = Option.none();

        expect(yield* sample, "vm_stat did not answer").toBeUndefined();
      }),
  );
});
