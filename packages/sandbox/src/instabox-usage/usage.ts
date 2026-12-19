import { Context, type Effect } from "effect";
import type { SandboxError } from "../vocabulary.js";

export interface InstaboxUsageWindow {
  readonly from: Date;
  readonly to: Date;
  readonly runningSeconds: number;
  readonly vcpuSeconds: number;
  readonly memGiBSeconds: number;
  readonly diskGiBSeconds: number;
  readonly egressBytes: number | undefined;
  readonly gpuSeconds: number | undefined;
  readonly gpuUsd: number | undefined;
}

export interface InstaboxUsageService {
  readonly usageOf: (
    sandboxId: string,
    window: { readonly from: Date; readonly to: Date },
  ) => Effect.Effect<InstaboxUsageWindow | undefined, SandboxError>;
  readonly isActive: (sandboxId: string) => Effect.Effect<boolean, SandboxError>;
}

export class InstaboxUsage extends Context.Service<InstaboxUsage, InstaboxUsageService>()(
  "@repo/sandbox/InstaboxUsage",
) {}
