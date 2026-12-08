import { existsSync, readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const DATABASE_OPENED = "<database opened>";

const TOP = 25;

interface CallFrame {
  readonly functionName: string;
  readonly url: string;
  readonly lineNumber: number;
  readonly columnNumber: number;
}

interface ProfileNode {
  readonly id: number;
  readonly callFrame: CallFrame;
  readonly children?: readonly number[];
}

interface CpuProfile {
  readonly nodes: readonly ProfileNode[];
  readonly startTime: number;
  readonly samples: readonly number[];
  readonly timeDeltas: readonly number[];
}

interface LaunchFile {
  readonly startedAt: number;
  readonly marks: Record<string, number>;
  readonly sql: readonly { sql: string; end: number }[];
}

interface SourceMap {
  originalPositionFor(at: { line: number; column: number }): {
    source: string | null;
    line: number | null;
  };
}

interface Frame {
  readonly name: string;
  readonly source: string;
  readonly line: number;
}

interface Tally {
  readonly categories: Map<string, number>;
  readonly self: Map<string, number>;
  readonly inclusive: Map<string, number>;
  readonly owned: Map<string, number>;
  busy: number;
  idle: number;
  window: number;
  profiles: number;
}

const OWN_SOURCE = /^(packages\/(host|sync|features|wire)\/|apps\/web\/src\/)/;

const HARNESS_SOURCE = /testing\/|tools\/bench\//;

function sourceMapsOf(root: string) {
  const fromWeb = createRequire(path.join(root, "apps/web/package.json"));
  const fromVite = createRequire(fromWeb.resolve("vite"));
  const fromPostcss = createRequire(fromVite.resolve("postcss"));
  const { SourceMapConsumer } = fromPostcss("source-map-js");

  return (json: string): SourceMap => new SourceMapConsumer(JSON.parse(json));
}

function shortSource(source: string): string {
  return source
    .replace(/^.*node_modules\/\.pnpm\/[^/]+\/node_modules\//, "")
    .replace(/^(\.\.\/)+/, "")
    .replace(/^.*?\/(packages|apps|tools)\//, "$1/")
    .replace(/\?.*$/, "");
}

function categoryOf(frame: Frame, url: string): string {
  if (frame.name === "(garbage collector)") return "GC";

  if (frame.name === "(program)") return "(program)";

  if (url === "") return `native ${frame.name}`;

  if (url.endsWith(".wasm")) return "wa-sqlite (wasm)";

  const { source } = frame;

  if (/opfs-worker/.test(source)) return "OPFS worker (JS)";

  if (/browser-db-sqlite-persistence/.test(source)) return "OPFS client (postMessage, replies)";

  if (/db-sqlite-persistence-core/.test(source)) return "TanStack sqlite persistence core";

  if (source.startsWith("@tanstack/db-ivm")) return "TanStack DB IVM (live queries)";

  if (source.startsWith("@tanstack/db")) return "TanStack DB";

  if (/^effect\/.*(Schema|schema)/.test(source)) return "Effect Schema";

  if (source.startsWith("effect/")) return "Effect runtime";

  if (source.startsWith("packages/sync/")) return "@repo/sync";

  if (/^packages\/host\/src\/(kept-sqlite|local-database|local-copy)/.test(source))
    return "@repo/host kept store";

  if (HARNESS_SOURCE.test(source)) return "harness";

  if (source.startsWith("packages/host/")) return "@repo/host";

  if (/^packages\/(features|wire)\//.test(source)) return "@repo/features + wire";

  if (source.startsWith("apps/web/")) return "apps/web";

  return `other ${source.split("/")[0]}`;
}

function added(into: Map<string, number>, key: string, amount: number): void {
  into.set(key, (into.get(key) ?? 0) + amount);
}

function emptyTally(): Tally {
  return {
    categories: new Map(),
    self: new Map(),
    inclusive: new Map(),
    owned: new Map(),
    busy: 0,
    idle: 0,
    window: 0,
    profiles: 0,
  };
}

function framesOf(dist: string, root: string) {
  const parse = sourceMapsOf(root);
  const maps = new Map<string, SourceMap | undefined>();
  const frames = new Map<string, Frame>();

  const mapOf = (url: string) => {
    const file = /\/assets\/([^/?]+\.js)/.exec(url)?.[1];

    if (file === undefined) return undefined;

    if (!maps.has(file)) {
      const at = path.join(dist, "assets", `${file}.map`);
      maps.set(file, existsSync(at) ? parse(readFileSync(at, "utf8")) : undefined);
    }

    return maps.get(file);
  };

  return (callFrame: CallFrame): Frame => {
    const key = `${callFrame.url}:${callFrame.lineNumber}:${callFrame.columnNumber}:${callFrame.functionName}`;
    const known = frames.get(key);

    if (known !== undefined) return known;
    let source = callFrame.url;
    let line = callFrame.lineNumber + 1;
    const map = mapOf(callFrame.url);

    if (map !== undefined && callFrame.lineNumber >= 0) {
      const at = map.originalPositionFor({
        line: callFrame.lineNumber + 1,
        column: Math.max(0, callFrame.columnNumber),
      });

      if (at.source !== null) {
        source = at.source;
        line = at.line ?? line;
      }
    }

    const frame = {
      name: callFrame.functionName || "(anonymous)",
      source: shortSource(source),
      line,
    };

    frames.set(key, frame);

    return frame;
  };
}

function tallied(
  tally: Tally,
  profile: CpuProfile,
  base: number,
  launch: LaunchFile,
  frameOf: (callFrame: CallFrame) => Frame,
): void {
  const from = launch.sql.find((call) => call.sql === DATABASE_OPENED)?.end ?? 0;
  const to = launch.marks["launch.list.drawn"] ?? 0;
  const nodes = new Map(profile.nodes.map((node) => [node.id, node]));
  const parents = new Map<number, number>();

  for (const node of profile.nodes)
    for (const child of node.children ?? []) parents.set(child, node.id);

  const label = (node: ProfileNode) => {
    const frame = frameOf(node.callFrame);

    return `${frame.name} ${frame.source}:${frame.line}`;
  };

  let at = profile.startTime;
  tally.window += to - from;
  tally.profiles += 1;

  for (const [index, sample] of profile.samples.entries()) {
    at += profile.timeDeltas[index] ?? 0;
    const ms = (at - base) / 1000 + launch.startedAt;

    if (ms < from || ms > to) continue;
    const spent = (profile.timeDeltas[index + 1] ?? 0) / 1000;
    const node = nodes.get(sample);

    if (node === undefined) continue;

    if (node.callFrame.functionName === "(idle)") {
      tally.idle += spent;
      continue;
    }

    tally.busy += spent;
    const category = categoryOf(frameOf(node.callFrame), node.callFrame.url);
    added(tally.categories, category, spent);
    added(tally.self, label(node), spent);
    let own: number | undefined = node.id;

    while (own !== undefined) {
      const source = frameOf(nodes.get(own)?.callFrame ?? node.callFrame).source;

      if (OWN_SOURCE.test(source) && !HARNESS_SOURCE.test(source)) break;
      own = parents.get(own);
    }

    const owner = own === undefined ? "(no own frame)" : label(nodes.get(own) ?? node);
    added(tally.owned, `${owner}  ←  ${category}`, spent);
    const seen = new Set<string>();

    for (let up: number | undefined = node.id; up !== undefined; up = parents.get(up)) {
      const key = label(nodes.get(up) ?? node);

      if (seen.has(key)) continue;
      seen.add(key);
      added(tally.inclusive, key, spent);
    }
  }
}

function tableOf(
  title: string,
  values: Map<string, number>,
  profiles: number,
  rows = TOP,
): string[] {
  return [
    "",
    `## ${title} (ms per launch)`,
    ...[...values]
      .sort((left, right) => right[1] - left[1])
      .slice(0, rows)
      .map(([key, value]) => `${(value / profiles).toFixed(2).padStart(8)}  ${key}`),
  ];
}

function reportOf(title: string, tally: Tally, inclusive: boolean): string[] {
  const per = Math.max(1, tally.profiles);

  return [
    "",
    `# ${title}: ${tally.profiles} launches, window ${(tally.window / per).toFixed(1)} ms, busy ${(tally.busy / per).toFixed(1)} ms, idle ${(tally.idle / per).toFixed(1)} ms`,
    ...tableOf("by kind of code (self)", tally.categories, per),
    ...tableOf("self", tally.self, per),
    ...(inclusive ? tableOf("inclusive", tally.inclusive, per, TOP * 2) : []),
    ...(inclusive ? tableOf("self, by the nearest frame of our own", tally.owned, per) : []),
  ];
}

export function profileReport(dir: string, label: string, dist: string, root: string): string {
  const frameOf = framesOf(dist, root);
  const page = emptyTally();
  const workers = emptyTally();
  const prefix = new RegExp(`^${label}-(\\d+)\\.launch\\.json$`);

  for (const file of readdirSync(dir)) {
    const run = prefix.exec(file)?.[1];

    if (run === undefined) continue;
    const stem = path.join(dir, `${label}-${run}`);
    const launch: LaunchFile = JSON.parse(readFileSync(`${stem}.launch.json`, "utf8"));
    const pageProfile: CpuProfile = JSON.parse(readFileSync(`${stem}.page.cpuprofile`, "utf8"));
    tallied(page, pageProfile, pageProfile.startTime, launch, frameOf);

    for (let worker = 0; existsSync(`${stem}.worker${worker}.cpuprofile`); worker += 1) {
      const workerProfile: CpuProfile = JSON.parse(
        readFileSync(`${stem}.worker${worker}.cpuprofile`, "utf8"),
      );

      const before = workers.profiles;
      tallied(workers, workerProfile, pageProfile.startTime, launch, frameOf);
      workers.profiles = before === 0 ? 1 : before + (worker === 0 ? 1 : 0);
      workers.window = page.window;
    }
  }

  workers.profiles = page.profiles;

  return [
    ...reportOf("the page's main thread", page, true),
    ...reportOf("the OPFS workers, together", workers, true),
  ].join("\n");
}
