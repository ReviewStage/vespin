import { Effect, Layer } from "effect";
import {
  InstaboxUsage,
  type InstaboxUsageService,
  type InstaboxUsageWindow,
} from "../instabox-usage/usage.js";

export interface MemoryInstaboxHour {
  readonly sandboxId: string;
  readonly hourStart: Date;
  readonly runningSeconds: number;
  readonly vcpuSeconds: number;
  readonly memGiBSeconds: number;
  readonly diskGiBSeconds: number;
  readonly egressBytes?: number | undefined;
  readonly gpuSeconds?: number | undefined;
  readonly gpuUsd?: number | undefined;
}

export interface MemoryInstaboxUsage {
  readonly layer: Layer.Layer<InstaboxUsage>;
  readonly hours: MemoryInstaboxHour[];
  readonly active: Set<string>;
  readonly gone: Set<string>;
  readonly calls: { readonly sandboxId: string; readonly from: Date; readonly to: Date }[];
  readonly service: InstaboxUsageService;
}

const HOUR_MS = 3_600_000;

export function memoryInstaboxUsage(): MemoryInstaboxUsage {
  const hours: MemoryInstaboxHour[] = [];
  const active = new Set<string>();
  const gone = new Set<string>();
  const calls: { readonly sandboxId: string; readonly from: Date; readonly to: Date }[] = [];

  const service: InstaboxUsageService = {
    usageOf: (sandboxId, window) =>
      Effect.sync((): InstaboxUsageWindow | undefined => {
        calls.push({ sandboxId, from: window.from, to: window.to });

        if (gone.has(sandboxId)) return undefined;

        const fromMs = window.from.getTime();
        const toMs = window.to.getTime();
        let runningSeconds = 0;
        let vcpuSeconds = 0;
        let memGiBSeconds = 0;
        let diskGiBSeconds = 0;
        let egressBytes: number | undefined;
        let gpuSeconds: number | undefined;
        let gpuUsd: number | undefined;

        for (const hour of hours) {
          if (hour.sandboxId !== sandboxId) continue;
          const startMs = hour.hourStart.getTime();
          const endMs = startMs + HOUR_MS;

          if (endMs <= fromMs || startMs >= toMs) continue;

          runningSeconds += hour.runningSeconds;
          vcpuSeconds += hour.vcpuSeconds;
          memGiBSeconds += hour.memGiBSeconds;
          diskGiBSeconds += hour.diskGiBSeconds;

          if (hour.egressBytes !== undefined) {
            egressBytes = (egressBytes ?? 0) + hour.egressBytes;
          }

          if (hour.gpuSeconds !== undefined) {
            gpuSeconds = (gpuSeconds ?? 0) + hour.gpuSeconds;
          }

          if (hour.gpuUsd !== undefined) {
            gpuUsd = (gpuUsd ?? 0) + hour.gpuUsd;
          }
        }

        return {
          from: window.from,
          to: window.to,
          runningSeconds,
          vcpuSeconds,
          memGiBSeconds,
          diskGiBSeconds,
          egressBytes,
          gpuSeconds,
          gpuUsd,
        };
      }),
    isActive: (sandboxId) => Effect.sync(() => !gone.has(sandboxId) && active.has(sandboxId)),
  };

  return {
    layer: Layer.succeed(InstaboxUsage, service),
    hours,
    active,
    gone,
    calls,
    service,
  };
}
