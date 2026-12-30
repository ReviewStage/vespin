import { Context, type Effect } from "effect";
import type { SandboxUnavailable } from "../vocabulary.js";

export interface UsageWindow {
  readonly from: Date;
  readonly to: Date;
}

export interface InstaboxUsed {
  readonly runningSeconds: number;
  readonly vcpuSeconds: number;
  readonly memGibSeconds: number;
  readonly diskGibSeconds: number;
  readonly egressBytes: number | undefined;
}

export interface InstaboxUsageService {
  readonly usedIn: (
    sandboxName: string,
    window: UsageWindow,
  ) => Effect.Effect<InstaboxUsed | undefined, SandboxUnavailable>;
}

export class InstaboxUsage extends Context.Service<InstaboxUsage, InstaboxUsageService>()(
  "@repo/sandbox/InstaboxUsage",
) {}
