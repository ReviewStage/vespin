import { HOSTED_SERVICE_PATH } from "@repo/features";
import { EARLY_SESSION } from "./early-session";

interface BootRead {
  readonly path: string;
  readonly start: string;
  readonly end: string;
}

const BOOT_READS: readonly BootRead[] = [
  { path: EARLY_SESSION.PATH, start: "boot.session.start_ms", end: "boot.session.end_ms" },
  {
    path: HOSTED_SERVICE_PATH.ACCOUNT_ACCESS,
    start: "boot.access.start_ms",
    end: "boot.access.end_ms",
  },
  {
    path: HOSTED_SERVICE_PATH.ACCOUNT_PREFERENCES,
    start: "boot.preferences.start_ms",
    end: "boot.preferences.end_ms",
  },
  { path: HOSTED_SERVICE_PATH.LIVE_TASKS, start: "boot.tasks.start_ms", end: "boot.tasks.end_ms" },
  {
    path: HOSTED_SERVICE_PATH.LIVE_SIDEBAR,
    start: "boot.sidebar.start_ms",
    end: "boot.sidebar.end_ms",
  },
];

const DOCUMENT_TIMES = [
  { mark: "responseStart", name: "boot.document.response_start_ms" },
  { mark: "responseEnd", name: "boot.document.response_end_ms" },
  { mark: "domInteractive", name: "boot.document.dom_interactive_ms" },
] as const;

const READ_INITIATORS: ReadonlySet<string> = new Set(["fetch", "xmlhttprequest"]);

function firstReadOf(
  reads: readonly PerformanceResourceTiming[],
  path: string,
): PerformanceResourceTiming | undefined {
  return reads.find((read) => new URL(read.name).pathname === path);
}

function documentTimes(usableAt: number): readonly (readonly [string, number])[] {
  const [navigation] = performance
    .getEntriesByType("navigation")
    .filter((entry): entry is PerformanceNavigationTiming => "domInteractive" in entry);

  return navigation === undefined
    ? []
    : DOCUMENT_TIMES.flatMap(({ mark, name }) => {
        const at = navigation[mark];

        return at > 0 && at <= usableAt ? [[name, Math.round(at)] as const] : [];
      });
}

export function bootReadTimes(usableAt: number): Readonly<Record<string, number>> {
  const reads = performance
    .getEntriesByType("resource")
    .filter(
      (entry): entry is PerformanceResourceTiming =>
        "initiatorType" in entry && READ_INITIATORS.has(String(entry.initiatorType)),
    );

  return Object.fromEntries([
    ...documentTimes(usableAt),
    ...BOOT_READS.flatMap(({ path, start, end }) => {
      const read = firstReadOf(reads, path);

      return read === undefined || read.responseEnd > usableAt
        ? []
        : [
            [start, Math.round(read.startTime)],
            [end, Math.round(read.responseEnd)],
          ];
    }),
  ]);
}
