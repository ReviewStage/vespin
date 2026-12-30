import { Effect, Layer } from "effect";
import {
  InstaboxUsage,
  type InstaboxUsageService,
  type InstaboxUsed,
} from "../instabox-usage/usage.js";

export interface MemoryInstaboxHour extends InstaboxUsed {
  readonly sandboxName: string;
  readonly from: Date;
}

export interface MemoryInstaboxUsage {
  readonly layer: Layer.Layer<InstaboxUsage>;
  readonly hours: MemoryInstaboxHour[];
  readonly reads: string[];
}

const NOTHING_USED: InstaboxUsed = {
  runningSeconds: 0,
  vcpuSeconds: 0,
  memGibSeconds: 0,
  diskGibSeconds: 0,
  egressBytes: 0,
};

export function memoryInstaboxUsage(): MemoryInstaboxUsage {
  const hours: MemoryInstaboxHour[] = [];
  const reads: string[] = [];

  const service: InstaboxUsageService = {
    usedIn: (sandboxName, { from, to }) =>
      Effect.sync(() => {
        reads.push(`${from.toISOString()}/${to.toISOString()}`);
        const known = hours.filter((hour) => hour.sandboxName === sandboxName);

        if (known.length === 0) return undefined;

        return known
          .filter((hour) => hour.from >= from && hour.from < to)
          .reduce<InstaboxUsed>(
            (sum, hour) => ({
              runningSeconds: sum.runningSeconds + hour.runningSeconds,
              vcpuSeconds: sum.vcpuSeconds + hour.vcpuSeconds,
              memGibSeconds: sum.memGibSeconds + hour.memGibSeconds,
              diskGibSeconds: sum.diskGibSeconds + hour.diskGibSeconds,
              egressBytes: (sum.egressBytes ?? 0) + (hour.egressBytes ?? 0),
            }),
            NOTHING_USED,
          );
      }),
  };

  return { layer: Layer.succeed(InstaboxUsage, service), hours, reads };
}
