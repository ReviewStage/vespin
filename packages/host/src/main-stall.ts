import { fileURLToPath } from "node:url";

export const MAIN_STALL = {
  STALL_MS: 150,
  POLL_MS: 25,
  STACK_GAP_MS: 60_000,
  PROMPT_PAUSE_MS: 20,
  NATIVE_SAMPLE_AFTER_MS: 500,
  NATIVE_SAMPLE_GAP_MS: 10 * 60_000,
  NATIVE_SAMPLE_SECONDS: 1,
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

const CALL_GRAPH_HEADER = "Call graph:";

const BINARY_IMAGES_HEADER = "Binary Images:";

const MAIN_THREAD_MARK = "com.apple.main-thread";

const THREAD_LINE = /^ {4}(\d+) Thread_/;

const NODE_LINE = /^( {4}[+!:| ]*)(\d+) (.+)$/;

const NODE_CALL = /^(.+?) {2}\(in (.+?)\)/;

const NODE_ADDRESS = /\[(0x[0-9a-f]+)\]\s*$/;

const IMAGE_LINE = /^\s*(0x[0-9a-f]+) -\s+(0x[0-9a-f]+)\s.*<([0-9A-Fa-f-]{36})>\s+(.+)$/;

const IDLE_WAITS: ReadonlySet<string> = new Set(["__CFRunLoopServiceMachPort"]);

const CALL_GRAPH_CHARACTERS_KEPT = 256 * 1024;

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
  readonly native: NativeStack | undefined;
}

interface NativeFrame {
  readonly function: string;
  readonly module: string;
  readonly instruction_addr: string;
  readonly platform: "native";
  readonly in_app: false;
}

interface NativeImage {
  readonly type: "macho";
  readonly debug_id: string;
  readonly image_addr: string;
  readonly image_size: number;
  readonly code_file: string;
}

export interface NativeStack {
  readonly frames: readonly NativeFrame[];
  readonly images: readonly NativeImage[];
  readonly samples: number;
  readonly busySamples: number;
  readonly callGraph: string;
}

export const STALL_WATCH_MESSAGE = {
  STALL: "stall",
  NATIVE: "native",
} as const;

export type StallWatchMessage =
  | {
      readonly kind: typeof STALL_WATCH_MESSAGE.STALL;
      readonly stall: MainStall;
      readonly sampling: boolean;
    }
  | {
      readonly kind: typeof STALL_WATCH_MESSAGE.NATIVE;
      readonly startedAt: number;
      readonly native: NativeStack | undefined;
    };

interface SampledCall {
  readonly depth: number;
  readonly count: number;
  readonly frame: NativeFrame;
  readonly calls: SampledCall[];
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

function sampledCallOf(line: string): SampledCall | undefined {
  const node = NODE_LINE.exec(line);

  if (node === null) return undefined;
  const [, prefix = "", count = "0", rest = ""] = node;
  const call = NODE_CALL.exec(rest);

  return {
    depth: prefix.length,
    count: Number(count),
    frame: {
      function: call?.[1] ?? rest,
      module: call?.[2] ?? "",
      instruction_addr: NODE_ADDRESS.exec(rest)?.[1] ?? "",
      platform: "native",
      in_app: false,
    },
    calls: [],
  };
}

function mainThreadLines(lines: readonly string[]): readonly string[] {
  const graphAt = lines.indexOf(CALL_GRAPH_HEADER);

  if (graphAt === -1) return [];

  const threadAt = lines.findIndex(
    (line, at) => at > graphAt && THREAD_LINE.test(line) && line.includes(MAIN_THREAD_MARK),
  );

  if (threadAt === -1) return [];

  const endAt = lines.findIndex(
    (line, at) => at > threadAt && (THREAD_LINE.test(line) || !NODE_LINE.test(line)),
  );

  return lines.slice(threadAt, endAt === -1 ? undefined : endAt);
}

function sampledTree(nodeLines: readonly string[], samples: number): SampledCall {
  const root: SampledCall = {
    depth: -1,
    count: samples,
    frame: { function: "", module: "", instruction_addr: "", platform: "native", in_app: false },
    calls: [],
  };

  const open: SampledCall[] = [root];

  for (const line of nodeLines) {
    const call = sampledCallOf(line);

    if (call === undefined) continue;

    while (open.length > 1 && (open.at(-1)?.depth ?? -1) >= call.depth) open.pop();
    open.at(-1)?.calls.push(call);
    open.push(call);
  }

  return root;
}

function isIdle(call: SampledCall): boolean {
  return IDLE_WAITS.has(call.frame.function);
}

function idleWithin(call: SampledCall): number {
  return call.calls.reduce(
    (idle, inner) => idle + (isIdle(inner) ? inner.count : idleWithin(inner)),
    0,
  );
}

function busyWithin(call: SampledCall): number {
  return isIdle(call) ? 0 : call.count - idleWithin(call);
}

function busiestPath(root: SampledCall): NativeFrame[] {
  const path: NativeFrame[] = [];
  let at = root;

  for (;;) {
    const busiest = at.calls.reduce<SampledCall | undefined>(
      (best, inner) =>
        busyWithin(inner) > (best === undefined ? 0 : busyWithin(best)) ? inner : best,
      undefined,
    );

    if (busiest === undefined) return path;
    path.push(busiest.frame);
    at = busiest;
  }
}

function sampledImages(lines: readonly string[], modules: ReadonlySet<string>): NativeImage[] {
  const imagesAt = lines.indexOf(BINARY_IMAGES_HEADER);

  if (imagesAt === -1) return [];

  return lines.slice(imagesAt + 1).flatMap((line) => {
    const image = IMAGE_LINE.exec(line);

    if (image === null) return [];
    const [, start = "0x0", end = "0x0", uuid = "", path = ""] = image;
    const codeFile = path.trim().split("/").at(-1) ?? "";

    if (!modules.has(codeFile)) return [];

    return [
      {
        type: "macho",
        debug_id: uuid.toLowerCase(),
        image_addr: start,
        image_size: Number.parseInt(end, 16) - Number.parseInt(start, 16) + 1,
        code_file: codeFile,
      },
    ];
  });
}

export function nativeMainStack(report: string): NativeStack | undefined {
  const lines = report.split("\n");
  const [threadLine, ...nodeLines] = mainThreadLines(lines);
  const samples = Number(THREAD_LINE.exec(threadLine ?? "")?.[1] ?? 0);
  const root = sampledTree(nodeLines, samples);
  const busySamples = busyWithin(root);

  if (busySamples <= 0) return undefined;
  const frames = busiestPath(root).slice(-FRAMES_KEPT);

  return {
    frames,
    images: sampledImages(lines, new Set(frames.map((frame) => frame.module))),
    samples,
    busySamples,
    callGraph: [threadLine, ...nodeLines].join("\n").slice(0, CALL_GRAPH_CHARACTERS_KEPT),
  };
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

export function stallSendsEvent(stall: Pick<MainStall, "native">, heldBy: StallHeldBy): boolean {
  return stall.native !== undefined || heldBy !== STALL_HELD_BY.NATIVE;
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
