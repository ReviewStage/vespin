import { fileURLToPath } from "node:url";

export const MAIN_STALL = {
  STALL_MS: 150,
  POLL_MS: 25,
  STACK_GAP_MS: 60_000,
} as const;

const FRAMES_KEPT = 100;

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
  readonly durationMs: number;
  readonly frames: readonly StallFrame[] | undefined;
}

function filenameOf(url: string): string {
  return url.startsWith(FILE_URL) ? fileURLToPath(url) : url;
}

// A Mac asleep stops main's ticks, and both its clocks run on through the sleep: Date.now(),
// and Node's monotonic clock, which libuv reads from mach_continuous_time. So a stall the Mac
// slept within is measured as the sleep, and is never main's own work. powerMonitor tells main
// it is going to sleep before it does and that it woke after, but main may hear the stall's end
// before it hears the wake, so a stall slept within is one that began while main still held the
// Mac asleep, or before the wake main last heard.
export class MainSleeps {
  #asleep = false;
  #wokeAt = Number.NEGATIVE_INFINITY;

  suspended(): void {
    this.#asleep = true;
  }

  resumed(at: number): void {
    this.#asleep = false;
    this.#wokeAt = at;
  }

  sleptSince(startedAt: number): boolean {
    return this.#asleep || this.#wokeAt >= startedAt;
  }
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
