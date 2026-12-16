import type { SandboxSessionFigures } from "@repo/database/usage-vocabulary";
import { type SandboxSession, SESSION_END } from "@repo/sandbox/vercel-usage";
import { Duration } from "effect";

const RATES_BY_REGION: ReadonlyMap<
  string,
  { readonly cpuHour: number; readonly gbHour: number; readonly transferGb: number }
> = new Map([
  ["iad1", { cpuHour: 128_000, gbHour: 21_200, transferGb: 150_000 }],
  ["cle1", { cpuHour: 128_000, gbHour: 21_200, transferGb: 150_000 }],
  ["pdx1", { cpuHour: 128_000, gbHour: 21_200, transferGb: 150_000 }],
  ["bom1", { cpuHour: 140_000, gbHour: 23_200, transferGb: 200_000 }],
  ["yul1", { cpuHour: 147_000, gbHour: 24_300, transferGb: 150_000 }],
  ["arn1", { cpuHour: 160_000, gbHour: 26_600, transferGb: 150_000 }],
  ["sin1", { cpuHour: 160_000, gbHour: 26_600, transferGb: 160_000 }],
  ["dub1", { cpuHour: 168_000, gbHour: 27_800, transferGb: 150_000 }],
  ["icn1", { cpuHour: 169_000, gbHour: 28_000, transferGb: 350_000 }],
  ["hkg1", { cpuHour: 176_000, gbHour: 29_200, transferGb: 160_000 }],
  ["cdg1", { cpuHour: 177_000, gbHour: 29_200, transferGb: 150_000 }],
  ["lhr1", { cpuHour: 177_000, gbHour: 29_200, transferGb: 150_000 }],
  ["sfo1", { cpuHour: 177_000, gbHour: 29_400, transferGb: 150_000 }],
  ["syd1", { cpuHour: 180_000, gbHour: 29_800, transferGb: 160_000 }],
  ["fra1", { cpuHour: 184_000, gbHour: 30_400, transferGb: 150_000 }],
  ["cpt1", { cpuHour: 200_000, gbHour: 33_200, transferGb: 280_000 }],
  ["hnd1", { cpuHour: 202_000, gbHour: 33_400, transferGb: 160_000 }],
  ["kix1", { cpuHour: 202_000, gbHour: 33_400, transferGb: 160_000 }],
  ["gru1", { cpuHour: 221_000, gbHour: 36_600, transferGb: 220_000 }],
]);

const HOUR_MS = Duration.toMillis(Duration.hours(1));
const MINUTE_MS = Duration.toMillis(Duration.minutes(1));
const MINUTES_AN_HOUR = 60;
const MB_A_GB = 1024;

const BYTES_A_TRANSFER_GB = 1_000_000_000;

export interface PricedSession {
  readonly amountMicroUsd: number;
  readonly figures: Omit<SandboxSessionFigures, "sandboxName">;
}

function ranMs(session: SandboxSession): number {
  if (session.durationMs !== undefined) return session.durationMs;

  if (session.startedAt === undefined || session.stoppedAt === undefined) return 0;

  return Math.max(0, session.stoppedAt - session.startedAt);
}

export function pricedSession(session: SandboxSession): PricedSession | undefined {
  const rates = RATES_BY_REGION.get(session.region);

  if (session.ended === undefined || rates === undefined) return undefined;
  const durationMs = ranMs(session);
  const billedMinutes = Math.ceil(durationMs / MINUTE_MS);
  const activeCpuMs = session.ended === SESSION_END.STOPPED ? session.activeCpuMs : undefined;
  const cpu = ((activeCpuMs ?? 0) * rates.cpuHour) / HOUR_MS;
  const memory = (session.memoryMb * billedMinutes * rates.gbHour) / (MB_A_GB * MINUTES_AN_HOUR);

  const egressBytes =
    session.ended === SESSION_END.STOPPED ? session.networkTransfer?.egressBytes : undefined;

  const transfer = ((egressBytes ?? 0) * rates.transferGb) / BYTES_A_TRANSFER_GB;

  return {
    amountMicroUsd: Math.round(cpu + memory + transfer),
    figures: {
      status: session.status,
      region: session.region,
      vcpus: session.vcpus,
      memoryMb: session.memoryMb,
      startedAt: session.startedAt ?? null,
      stoppedAt: session.stoppedAt ?? null,
      durationMs,
      billedMinutes,
      activeCpuMs: activeCpuMs ?? null,
      ingressBytes: session.networkTransfer?.ingressBytes ?? null,
      egressBytes: session.networkTransfer?.egressBytes ?? null,
      cpuMicroUsdPerHour: rates.cpuHour,
      memoryMicroUsdPerGbHour: rates.gbHour,
      transferMicroUsdPerGb: rates.transferGb,
    },
  };
}
