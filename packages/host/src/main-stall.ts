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
  readonly endedAt: number;
  readonly durationMs: number;
  readonly frames: readonly StallFrame[] | undefined;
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
