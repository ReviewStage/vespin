import type { UsageFigures } from "@repo/database/usage-vocabulary";
import type { SandboxUnavailable } from "@repo/sandbox";
import { Context, type Duration, type Effect } from "effect";

type BeyondCore<Figures> = Figures extends UsageFigures
  ? Omit<Figures, "sandboxName" | "billedMinutes">
  : never;

export interface SandboxUsageRecord {
  readonly sourceId: string;
  readonly sandboxName: string;
  readonly occurredAt: Date;
  readonly billedMinutes: number;
  readonly amountMicroUsd: number;
  readonly figures: BeyondCore<UsageFigures>;
}

interface SandboxUsageCheck {
  readonly records: readonly SandboxUsageRecord[];
  readonly nextCheckIn?: Duration.Duration;
}

export interface SandboxUsageMeter {
  readonly firstCheckDelay: Effect.Effect<Duration.Duration>;
  readonly sourcePrefix?: (sandboxName: string) => string;
  readonly check: (
    sandboxName: string,
    lastOccurredAt?: Date,
  ) => Effect.Effect<SandboxUsageCheck, SandboxUnavailable>;
  readonly beforeDelete: (
    sandboxName: string,
  ) => Effect.Effect<readonly SandboxUsageRecord[], SandboxUnavailable>;
}

export class SandboxUsageMeters extends Context.Service<
  SandboxUsageMeters,
  ReadonlyMap<string, SandboxUsageMeter>
>()("@repo/service/SandboxUsageMeters") {}
