import { fileURLToPath } from "node:url";

export const MAIN_STALL = {
  STALL_MS: 150,
  POLL_MS: 25,
  STACK_GAP_MS: 60_000,
  PROMPT_PAUSE_MS: 20,
} as const;

export const STALL_HELD_BY = {
  GC: "gc",
  SCRIPT: "script",
  NATIVE: "native",
  UNKNOWN: "unknown",
} as const;

export type StallHeldBy = (typeof STALL_HELD_BY)[keyof typeof STALL_HELD_BY];

const FRAMES_KEPT = 100;

const COLLECTIONS_KEPT = 1_024;

const FILE_URL = "file://";

export interface PausedFrame {
  readonly functionName: string;
  readonly location: {
    readonly scriptId: string;
    readonly lineNumber: number;
    readonly columnNumber?: number | undefined;
  };
}

export interface StallFrame {
  readonly filename: string;
  readonly function: string;
  readonly lineno: number;
  readonly colno: number;
  readonly in_app: boolean;
}

export interface MainStall {
  readonly startedAt: number;
  readonly endedAt: number;
  readonly durationMs: number;
  readonly frames: readonly StallFrame[] | undefined;
  readonly pauseWaitMs: number | undefined;
}

export interface Collection {
  readonly startedAt: number;
  readonly durationMs: number;
  readonly major: boolean;
}

export interface CollectedWithin {
  readonly gcMs: number;
  readonly majorGcMs: number;
}

function filenameOf(url: string): string {
  return url.startsWith(FILE_URL) ? fileURLToPath(url) : url;
}

export function stallClockMs(): number {
  return Number(process.hrtime.bigint() / 1_000_000n);
}

export class MainSleeps {
  #asleep = false;
  #suspendedAt = Number.POSITIVE_INFINITY;
  #wokeAt = Number.NEGATIVE_INFINITY;

  suspended(at: number): void {
    this.#asleep = true;
    this.#suspendedAt = at;
  }

  resumed(at: number): void {
    this.#asleep = false;
    this.#wokeAt = at;
  }

  sleptWithin(stall: Pick<MainStall, "startedAt" | "endedAt">): boolean {
    if (this.#suspendedAt > stall.endedAt) return false;

    return this.#asleep || this.#wokeAt >= stall.startedAt;
  }
}

export class MainCollections {
  readonly #kept: Collection[] = [];

  collected(collection: Collection): void {
    this.#kept.push(collection);

    if (this.#kept.length > COLLECTIONS_KEPT) this.#kept.shift();
  }

  within(stall: Pick<MainStall, "endedAt" | "durationMs">): CollectedWithin {
    const stalledFrom = stall.endedAt - stall.durationMs;
    let gcMs = 0;
    let majorGcMs = 0;

    for (const { startedAt, durationMs, major } of this.#kept) {
      const overlap =
        Math.min(startedAt + durationMs, stall.endedAt) - Math.max(startedAt, stalledFrom);

      if (overlap <= 0) continue;
      gcMs += overlap;

      if (major) majorGcMs += overlap;
    }

    return { gcMs, majorGcMs };
  }
}

export function stallHeldBy(
  stall: Pick<MainStall, "durationMs" | "pauseWaitMs">,
  collected: CollectedWithin,
): StallHeldBy {
  if (collected.gcMs * 2 >= stall.durationMs) return STALL_HELD_BY.GC;

  if (stall.pauseWaitMs === undefined) return STALL_HELD_BY.UNKNOWN;

  return stall.pauseWaitMs <= MAIN_STALL.PROMPT_PAUSE_MS
    ? STALL_HELD_BY.SCRIPT
    : STALL_HELD_BY.NATIVE;
}

export function stallFrames(
  paused: readonly PausedFrame[],
  scripts: ReadonlyMap<string, string>,
): StallFrame[] {
  return paused
    .slice(0, FRAMES_KEPT)
    .map((frame) => {
      const url = scripts.get(frame.location.scriptId) ?? "";

      return {
        filename: url === "" ? "<anonymous>" : filenameOf(url),
        function: frame.functionName === "" ? "<anonymous>" : frame.functionName,
        lineno: frame.location.lineNumber + 1,
        colno: (frame.location.columnNumber ?? 0) + 1,
        in_app: url.startsWith(FILE_URL) && !url.includes("/node_modules/"),
      };
    })
    .reverse();
}
