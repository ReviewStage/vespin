import { MACHINE_USAGE_BOUNDS, type MachineUsage } from "@repo/features/machine-command-wire";
import { Effect, Option } from "effect";

const PAGE_SIZE = /page size of (\d+) bytes/;

const VM_STAT_PAGES = {
  ANONYMOUS: "Anonymous pages",
  PURGEABLE: "Pages purgeable",
  WIRED: "Pages wired down",
  COMPRESSED: "Pages occupied by compressor",
} as const;

const FULL = 100;

export interface CpuSample {
  readonly times: {
    readonly user: number;
    readonly nice: number;
    readonly sys: number;
    readonly idle: number;
    readonly irq: number;
  };
}

export interface MachineUsageReads<R> {
  readonly cpus: () => readonly CpuSample[];
  readonly totalBytes: () => number;
  readonly vmStat: Effect.Effect<Option.Option<string>, never, R>;
}

interface CpuTimes {
  readonly busy: number;
  readonly total: number;
}

function cpuTimesOf(cpus: readonly CpuSample[]): CpuTimes {
  return cpus.reduce<CpuTimes>(
    (sum, { times }) => {
      const busy = times.user + times.nice + times.sys + times.irq;

      return { busy: sum.busy + busy, total: sum.total + busy + times.idle };
    },
    { busy: 0, total: 0 },
  );
}

function percentOf(part: number, whole: number): number | undefined {
  if (!(whole > 0) || !(part >= 0)) return undefined;

  return Math.min(
    MACHINE_USAGE_BOUNDS.MAX_PERCENT,
    Math.max(MACHINE_USAGE_BOUNDS.MIN_PERCENT, Math.round((part / whole) * FULL)),
  );
}

function vmStatCounts(text: string): ReadonlyMap<string, number> {
  const counts = new Map<string, number>();

  for (const line of text.split("\n")) {
    const [label, value] = line.split(":");
    const count = Number.parseInt(value ?? "", 10);

    if (label !== undefined && Number.isFinite(count)) counts.set(label.trim(), count);
  }

  return counts;
}

function memoryPercentOf(vmStat: string, totalBytes: number): number | undefined {
  const pageSize = Number(PAGE_SIZE.exec(vmStat)?.[1]);
  const counts = vmStatCounts(vmStat);
  const pages = (label: string) => counts.get(label) ?? Number.NaN;

  const used =
    pages(VM_STAT_PAGES.ANONYMOUS) -
    pages(VM_STAT_PAGES.PURGEABLE) +
    pages(VM_STAT_PAGES.WIRED) +
    pages(VM_STAT_PAGES.COMPRESSED);

  return percentOf(used * pageSize, totalBytes);
}

export function machineUsageSampler<R>(
  reads: MachineUsageReads<R>,
): Effect.Effect<MachineUsage | undefined, never, R> {
  let before = cpuTimesOf(reads.cpus());

  return Effect.gen(function* () {
    const after = cpuTimesOf(reads.cpus());
    const cpu = percentOf(after.busy - before.busy, after.total - before.total);
    before = after;
    const vmStat = yield* reads.vmStat;

    const memory = Option.match(vmStat, {
      onNone: () => undefined,
      onSome: (text) => memoryPercentOf(text, reads.totalBytes()),
    });

    return cpu === undefined || memory === undefined ? undefined : { cpu, memory };
  });
}
