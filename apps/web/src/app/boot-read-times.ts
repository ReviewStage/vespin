import { HOSTED_SERVICE_PATH } from "@repo/features";
import { BOOT_MARK } from "./boot-marks";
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
  { mark: "connectEnd", name: "boot.document.connect_end_ms" },
  { mark: "requestStart", name: "boot.document.request_start_ms" },
  { mark: "responseStart", name: "boot.document.response_start_ms" },
  { mark: "responseEnd", name: "boot.document.response_end_ms" },
  { mark: "domInteractive", name: "boot.document.dom_interactive_ms" },
] as const;

interface BootAsset {
  readonly selector: string;
  readonly start: string;
  readonly end: string;
  readonly cached: string;
}

const BOOT_ASSETS: readonly BootAsset[] = [
  {
    selector: 'head > script[type="module"][src]',
    start: "boot.entry.start_ms",
    end: "boot.entry.end_ms",
    cached: "boot.entry.cached",
  },
  {
    selector: 'head > link[rel="stylesheet"][href]',
    start: "boot.style.start_ms",
    end: "boot.style.end_ms",
    cached: "boot.style.cached",
  },
];

const BOOT_MARKS = [{ mark: BOOT_MARK.PANEL_LOADED, name: "boot.panel.end_ms" }] as const;

const READ_INITIATORS: ReadonlySet<string> = new Set(["fetch", "xmlhttprequest"]);

function firstReadOf(
  reads: readonly PerformanceResourceTiming[],
  path: string,
): PerformanceResourceTiming | undefined {
  return reads.find((read) => new URL(read.name).pathname === path);
}

function pathOf(element: Element | null): string | undefined {
  if (element instanceof HTMLScriptElement) return new URL(element.src).pathname;

  if (element instanceof HTMLLinkElement) return new URL(element.href).pathname;

  return undefined;
}

function spanOf(
  entry: PerformanceResourceTiming | undefined,
  usableAt: number,
  start: string,
  end: string,
): readonly (readonly [string, number])[] {
  return entry === undefined || entry.responseEnd <= 0 || entry.responseEnd > usableAt
    ? []
    : [
        [start, Math.round(entry.startTime)],
        [end, Math.round(entry.responseEnd)],
      ];
}

function cachedOf(
  entry: PerformanceResourceTiming | undefined,
  cached: string,
): readonly (readonly [string, number])[] {
  return entry === undefined ? [] : [[cached, entry.transferSize === 0 ? 1 : 0]];
}

function assetTimes(
  entries: readonly PerformanceResourceTiming[],
  usableAt: number,
): readonly (readonly [string, number])[] {
  return BOOT_ASSETS.flatMap(({ selector, start, end, cached }) => {
    const path = pathOf(document.querySelector(selector));
    const entry = path === undefined ? undefined : firstReadOf(entries, path);
    const span = spanOf(entry, usableAt, start, end);

    return span.length === 0 ? [] : [...span, ...cachedOf(entry, cached)];
  });
}

function markTimes(usableAt: number): readonly (readonly [string, number])[] {
  return BOOT_MARKS.flatMap(({ mark, name }) => {
    const [first] = performance.getEntriesByName(mark, "mark");

    return first === undefined || first.startTime > usableAt
      ? []
      : [[name, Math.round(first.startTime)] as const];
  });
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
  const entries = performance
    .getEntriesByType("resource")
    .filter((entry): entry is PerformanceResourceTiming => "initiatorType" in entry);

  const reads = entries.filter((entry) => READ_INITIATORS.has(entry.initiatorType));

  return Object.fromEntries([
    ...documentTimes(usableAt),
    ...assetTimes(entries, usableAt),
    ...markTimes(usableAt),
    ...BOOT_READS.flatMap(({ path, start, end }) =>
      spanOf(firstReadOf(reads, path), usableAt, start, end),
    ),
  ]);
}
