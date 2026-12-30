import type { InstaboxHourFigures } from "@repo/database/usage-vocabulary";
import type { InstaboxUsed } from "@repo/sandbox/instabox-usage";
import { SANDBOX_PROVIDER } from "@repo/wire";
import { Duration } from "effect";

const RATES = {
  vcpuMicroUsdPerHour: 4_000,
  memoryMicroUsdPerGibHour: 2_250,
  egressMicroUsdPerGib: 20_000,
} as const;

const HOUR_SECONDS = Duration.toSeconds(Duration.hours(1));
const MINUTE_SECONDS = Duration.toSeconds(Duration.minutes(1));
const SECOND_MS = Duration.toMillis(Duration.seconds(1));

const BYTES_A_GIB = 1024 ** 3;

interface PricedHour {
  readonly amountMicroUsd: number;
  readonly billedMinutes: number;
  readonly figures: Omit<InstaboxHourFigures, "sandboxName" | "billedMinutes">;
}

export function pricedHour(used: InstaboxUsed): PricedHour {
  const vcpu = (used.vcpuSeconds * RATES.vcpuMicroUsdPerHour) / HOUR_SECONDS;
  const memory = (used.memGibSeconds * RATES.memoryMicroUsdPerGibHour) / HOUR_SECONDS;
  const egress = ((used.egressBytes ?? 0) * RATES.egressMicroUsdPerGib) / BYTES_A_GIB;

  return {
    amountMicroUsd: Math.round(vcpu + memory + egress),
    billedMinutes: Math.ceil(used.runningSeconds / MINUTE_SECONDS),
    figures: {
      provider: SANDBOX_PROVIDER.INSTABOX,
      durationMs: Math.round(used.runningSeconds * SECOND_MS),
      vcpuSeconds: used.vcpuSeconds,
      memGibSeconds: used.memGibSeconds,
      diskGibSeconds: used.diskGibSeconds,
      egressBytes: used.egressBytes ?? null,
      ...RATES,
    },
  };
}
