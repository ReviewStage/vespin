import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import type { HeapProfiler } from "node:inspector";
import { Session } from "node:inspector/promises";
import { findSourceMap } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { constants, createHistogram, PerformanceObserver } from "node:perf_hooks";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import v8 from "node:v8";
import { Worker } from "node:worker_threads";
import { Context, Effect, Layer, Option, Schema, type Scope } from "effect";
import {
  ACCOUNT_PROVIDER,
  ACCOUNT_STATUS,
} from "../../packages/credentials/src/account/snapshot.js";
import { TRANSCRIPT_KIND } from "../../packages/features/src/agent-view.js";
import { WindowPushes } from "../../packages/host/src/act-port/push-procedures.js";
import {
  type AppStateDelivery,
  type AppStateRead,
  type AppStateSnapshot,
  appStateDelivery,
  RUN_PROFILE,
  type TaskListPartMoved,
  taskListDelivery,
} from "../../packages/host/src/app-state.js";
import {
  AppStateStore,
  initialAppState,
  publishAppStateChanges,
} from "../../packages/host/src/client/app-state-store.js";
import { createOperatorClient } from "../../packages/host/src/client/operator-client.js";
import { hostAssemblyLayer } from "../../packages/host/src/compose-host.js";
import { PUSH } from "../../packages/host/src/contract/pushes.js";
import { DrawsGaps, ReadsThreadsApart } from "../../packages/host/src/draws-gaps.js";
import { HostAssemblyTag, hostStandingLayer } from "../../packages/host/src/effect/host.js";
import {
  ALL_CLIENT_CAPABILITIES,
  hostCapabilities,
} from "../../packages/host/src/host-concerns.js";
import { nodeSqliteDriverLayer } from "../../packages/host/src/node/node-sqlite-driver.js";
import { fixedAccountSource } from "../../packages/host/src/testing/fixed-account-source.js";
import { machineOver } from "../../packages/host/src/testing/host-machine.js";
import { fakeHttpClientLayer } from "../../packages/wire/src/testing/http-client-fake.js";
import {
  SERVICE_HEARS,
  SERVICE_SAYS,
  type ServiceAsk,
  type ServiceMessage,
  type ServiceOptions,
} from "./host-load-wire.js";

const SECOND = 1_000;

const MB = 1024 * 1024;

const SAMPLE_EVERY_MS = 10 * SECOND;

const LOOP_RESOLUTION_MS = 10;

const TOP = 15;

const FRAMES_DEEP = 4;

const BIG_DELIVERY_BYTES = 1024 * 1024;

const REPOSITORY = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

const PHASE = { SETTLE: "settle", LOAD: "load", TAIL: "tail" } as const;

type Phase = (typeof PHASE)[keyof typeof PHASE];

const GC_KIND = {
  MAJOR: "major",
  MINOR: "minor",
  INCREMENTAL: "incremental",
  WEAK: "weak",
} as const;

type GcKind = (typeof GC_KIND)[keyof typeof GC_KIND];

const SIGNED_IN = {
  status: ACCOUNT_STATUS.SIGNED_IN,
  id: "user-dana",
  email: "dana@example.com",
  provider: ACCOUNT_PROVIDER.GITHUB,
} as const;

const { values: flags } = parseArgs({
  options: {
    settle: { type: "string", default: "45" },
    load: { type: "string", default: "480" },
    tail: { type: "string", default: "20" },
    streaming: { type: "string", default: "5" },
    transcripts: { type: "string", default: "10" },
    "min-messages": { type: "string", default: "500" },
    "max-messages": { type: "string", default: "3000" },
    "inbox-items": { type: "string", default: "150" },
    "manager-threads": { type: "string", default: "50" },
    windows: { type: "string", default: "2" },
    "windows-at": { type: "string", default: "0" },
    "sample-at": { type: "string", default: "45" },
    "sample-for": { type: "string", default: "60" },
    "sample-interval": { type: "string", default: "32768" },
    snapshots: { type: "boolean", default: false },
    state: { type: "string" },
    out: { type: "string", default: path.join(tmpdir(), "host-load.json") },
  },
});

type NumberFlag = Exclude<keyof typeof flags, "snapshots" | "state" | "out">;

function refused(name: string, wants: string): never {
  throw new Error(`host-load: --${name} must be ${wants}`);
}

function seconds(name: NumberFlag): number {
  const text = flags[name];
  const value = Number(text);

  if (text.trim() === "" || !Number.isFinite(value) || value < 0) {
    refused(name, `a number of seconds of at least 0, not "${text}"`);
  }

  return value * SECOND;
}

function counted(name: NumberFlag, least = 0): number {
  const text = flags[name];

  if (!/^\d+$/u.test(text) || Number(text) < least) {
    refused(name, `a whole number of at least ${least}, not "${text}"`);
  }

  return Number(text);
}

const PLAN = {
  settleMs: seconds("settle"),
  loadMs: seconds("load"),
  tailMs: seconds("tail"),
  windowsAtMs: seconds("windows-at"),
  sampleAtMs: seconds("settle") + seconds("sample-at"),
  sampleForMs: seconds("sample-for"),
  windows: counted("windows", 1),
  samplingInterval: counted("sample-interval", 1),
} as const;

if (seconds("sample-at") + PLAN.sampleForMs > PLAN.loadMs) {
  refused("sample-at", "a time that, with --sample-for, ends within --load");
}

if (PLAN.windowsAtMs >= PLAN.settleMs + PLAN.loadMs + PLAN.tailMs) {
  refused("windows-at", "a time before the run ends at --settle + --load + --tail");
}

const SERVICE: ServiceOptions = {
  transcripts: counted("transcripts"),
  streaming: counted("streaming"),
  minMessages: counted("min-messages"),
  maxMessages: counted("max-messages"),
  inboxItems: counted("inbox-items"),
  managerThreads: counted("manager-threads"),
};

const round = (value: number, places = 1) => Math.round(value * 10 ** places) / 10 ** places;

const megabytes = (bytes: number) => round(bytes / MB);

type Stringified = Parameters<typeof JSON.stringify>[0];

const bytesOf = (value: Stringified) => Buffer.byteLength(JSON.stringify(value) ?? "");

const startedAt = performance.now();

const elapsed = () => performance.now() - startedAt;

function phaseAt(at: number): Phase {
  if (at < PLAN.settleMs) return PHASE.SETTLE;

  return at < PLAN.settleMs + PLAN.loadMs ? PHASE.LOAD : PHASE.TAIL;
}

interface GcSeen {
  readonly at: number;
  readonly kind: GcKind;
  readonly ms: number;
}

const gcSeen: GcSeen[] = [];

function gcKindOf(flags: number): GcKind {
  if (flags === constants.NODE_PERFORMANCE_GC_MAJOR) return GC_KIND.MAJOR;

  if (flags === constants.NODE_PERFORMANCE_GC_MINOR) return GC_KIND.MINOR;

  return flags === constants.NODE_PERFORMANCE_GC_INCREMENTAL ? GC_KIND.INCREMENTAL : GC_KIND.WEAK;
}

const readGcEntry = Schema.decodeUnknownOption(
  Schema.Struct({ detail: Schema.Struct({ kind: Schema.Number }) }),
);

const gcObserver = new PerformanceObserver((list) => {
  for (const entry of list.getEntries()) {
    const detail = readGcEntry(entry.toJSON());

    if (Option.isNone(detail)) continue;
    gcSeen.push({
      at: entry.startTime - startedAt,
      kind: gcKindOf(detail.value.detail.kind),
      ms: entry.duration,
    });
  }
});

gcObserver.observe({ entryTypes: ["gc"] });

const loopByPhase = new Map(Object.values(PHASE).map((phase) => [phase, createHistogram()]));

let loopNow = createHistogram();

let loopTickAt = performance.now();

let harnessDepth = 0;

function loopDelayRecorded(now: number): void {
  const delay = Math.round((now - loopTickAt - LOOP_RESOLUTION_MS) * 1e6);
  loopTickAt = now;

  if (harnessDepth > 0) return;
  loopByPhase.get(phaseAt(now - startedAt))?.record(Math.max(1, delay));
  loopNow.record(Math.max(1, delay));
}

const loopTicks = setInterval(
  () => loopDelayRecorded(performance.now()),
  LOOP_RESOLUTION_MS,
).unref();

interface Span {
  readonly from: number;
  readonly to: number;
}

const harnessSpans: Span[] = [];

function aside<A>(work: () => A): A {
  const now = performance.now();

  if (harnessDepth === 0 && now - loopTickAt > LOOP_RESOLUTION_MS) loopDelayRecorded(now);
  harnessDepth += 1;

  try {
    return work();
  } finally {
    harnessDepth -= 1;
    harnessSpans.push({ from: now - startedAt, to: elapsed() });

    if (harnessDepth === 0) loopTickAt = performance.now();
  }
}

const inHarnessSpan = (at: number) => harnessSpans.some(({ from, to }) => at >= from && at <= to);

interface Delivered {
  count: number;
  bytes: number;
  stringifyMs: number;
  largest: number;
}

const delivered: Delivered = { count: 0, bytes: 0, stringifyMs: 0, largest: 0 };

interface Sample {
  readonly t: number;
  readonly phase: Phase;
  readonly heapUsedMB: number;
  readonly heapTotalMB: number;
  readonly rssMB: number;
  readonly oldSpaceMB: number;
  readonly largeObjectMB: number;
  readonly newSpaceMB: number;
  readonly loopMaxMs: number;
  readonly deliveries: number;
  readonly deliveredKB: number;
}

const samples: Sample[] = [];

function spaceUsed(name: string): number {
  return (
    v8.getHeapSpaceStatistics().find((space) => space.space_name === name)?.space_used_size ?? 0
  );
}

let deliveredBefore = { count: 0, bytes: 0 };

function sample(): void {
  const memory = process.memoryUsage();
  const t = elapsed();
  samples.push({
    t: round(t / SECOND, 0),
    phase: phaseAt(t),
    heapUsedMB: megabytes(memory.heapUsed),
    heapTotalMB: megabytes(memory.heapTotal),
    rssMB: megabytes(memory.rss),
    oldSpaceMB: megabytes(spaceUsed("old_space")),
    largeObjectMB: megabytes(spaceUsed("large_object_space")),
    newSpaceMB: megabytes(spaceUsed("new_space")),
    loopMaxMs: round(loopNow.max / 1e6),
    deliveries: delivered.count - deliveredBefore.count,
    deliveredKB: round((delivered.bytes - deliveredBefore.bytes) / 1024, 0),
  });
  deliveredBefore = { count: delivered.count, bytes: delivered.bytes };
  loopNow = createHistogram();
}

interface Breakdown {
  readonly totalBytes: number;
  readonly entries: Readonly<Record<string, number>>;
  readonly moved: Readonly<Record<string, number>>;
  readonly taskList: Readonly<Record<string, number>>;
  readonly transcripts: Readonly<Record<string, number>>;
}

function ranked(pairs: Iterable<readonly [string, number]>): Record<string, number> {
  return Object.fromEntries([...pairs].toSorted((one, other) => other[1] - one[1]));
}

function byKey(record: Readonly<Record<string, Stringified>> | undefined): Record<string, number> {
  return ranked(Object.entries(record ?? {}).map(([key, held]) => [key, bytesOf(held)] as const));
}

function byFirstKey(moves: readonly TaskListPartMoved[] | undefined): Record<string, number> {
  const bytes = new Map<string, number>();

  for (const move of moves ?? []) {
    const first = move.key[0] ?? "?";
    bytes.set(first, (bytes.get(first) ?? 0) + bytesOf(move));
  }

  return ranked(bytes);
}

function deliveryBreakdown(delivery: AppStateDelivery, totalBytes: number): Breakdown {
  const { entries, moved = {}, taskList } = delivery;

  return {
    totalBytes,
    entries: byKey(entries),
    moved: byKey(moved),
    taskList: taskList?.whole === undefined ? byFirstKey(taskList?.moved) : byKey(taskList.whole),
    transcripts:
      entries.transcripts === undefined
        ? byFirstKey(moved.transcripts)
        : byKey(entries.transcripts),
  };
}

function snapshotBreakdown(snapshot: AppStateRead, totalBytes: number): Breakdown {
  const { taskList, ...entries } = snapshot;

  return {
    totalBytes,
    entries: byKey(entries),
    moved: {},
    taskList: byKey(taskList),
    transcripts: byKey(entries.transcripts),
  };
}

interface FirstDraw {
  readonly window: string;
  readonly openedAtS: number;
  readonly bootstrapMs: number;
  readonly requestAppState: { readonly stringifyMs: number; readonly breakdown: Breakdown };
  firstPush?: {
    readonly atS: number;
    readonly deliveryMs: number;
    readonly stringifyMs: number;
    readonly breakdown: Breakdown;
  };
}

const firstDraws: FirstDraw[] = [];

const bigDeliveries: {
  readonly window: string;
  readonly atS: number;
  readonly stringifyMs: number;
  readonly breakdown: Breakdown;
}[] = [];

type ProfileNode = HeapProfiler.SamplingHeapProfileNode;

interface SiteRate {
  readonly site: string;
  readonly mbPerSecond: number;
  readonly share: number;
}

interface AllocationReport {
  readonly seconds: number;
  readonly totalMbPerSecond: number;
  readonly byRepoFrame: readonly SiteRate[];
  readonly byRepoPath: readonly SiteRate[];
  readonly bySelfFrame: readonly SiteRate[];
}

function originalLine(url: string, line: number, column: number): number | undefined {
  try {
    const entry = findSourceMap(url)?.findEntry(line, column);

    return entry !== undefined && "originalLine" in entry ? entry.originalLine + 1 : undefined;
  } catch {
    return undefined;
  }
}

function frameName(node: ProfileNode): string {
  const { url, functionName, lineNumber, columnNumber } = node.callFrame;
  const file = url.replace("file://", "").replace(`${REPOSITORY}/`, "");
  const short = file.replace(/^node_modules\/\.pnpm\/[^/]+\/node_modules\//u, "");
  const line = originalLine(url, lineNumber, columnNumber) ?? lineNumber + 1;

  const named = `${functionName || "(anonymous)"} ${short}:${line}`;

  return file.startsWith("tools/bench/") ? `[harness] ${named}` : named;
}

function isRepoFrame(node: ProfileNode): boolean {
  const { url } = node.callFrame;

  return (
    url.includes(REPOSITORY) &&
    !url.includes("node_modules") &&
    /\/(packages|apps|tools)\//u.test(url)
  );
}

function allocationReport(head: ProfileNode, ms: number): AllocationReport {
  const parents = new Map<ProfileNode, ProfileNode | undefined>();
  const names = new Map<ProfileNode, string>();

  const nameOf = (node: ProfileNode) => {
    const known = names.get(node);

    if (known !== undefined) return known;
    const name = frameName(node);
    names.set(node, name);

    return name;
  };

  const all: ProfileNode[] = [];
  const stack: [ProfileNode, ProfileNode | undefined][] = [[head, undefined]];

  while (stack.length > 0) {
    const [node, parent] = stack.pop() ?? [head, undefined];
    parents.set(node, parent);
    all.push(node);

    for (const child of node.children) stack.push([child, node]);
  }

  const bySelf = new Map<string, number>();
  const byFrame = new Map<string, number>();
  const byPath = new Map<string, number>();
  let total = 0;

  const add = (map: Map<string, number>, key: string, bytes: number) =>
    map.set(key, (map.get(key) ?? 0) + bytes);

  for (const node of all) {
    if (node.selfSize === 0) continue;
    total += node.selfSize;
    add(bySelf, nameOf(node), node.selfSize);
    const repo: string[] = [];

    for (
      let at: ProfileNode | undefined = node;
      at !== undefined && repo.length < FRAMES_DEEP;
      at = parents.get(at)
    ) {
      if (isRepoFrame(at)) repo.push(nameOf(at));
    }

    add(byFrame, repo[0] ?? "(no repository frame)", node.selfSize);
    add(byPath, repo.join("  <  ") || "(no repository frame)", node.selfSize);
  }

  const secondsTaken = ms / SECOND;

  const ranked = (map: Map<string, number>): readonly SiteRate[] =>
    [...map]
      .toSorted((one, other) => other[1] - one[1])
      .slice(0, TOP)
      .map(([site, bytes]) => ({
        site,
        mbPerSecond: round(bytes / 1e6 / secondsTaken, 2),
        share: round((100 * bytes) / total),
      }));

  return {
    seconds: secondsTaken,
    totalMbPerSecond: round(total / 1e6 / secondsTaken, 2),
    byRepoFrame: ranked(byFrame),
    byRepoPath: ranked(byPath),
    bySelfFrame: ranked(bySelf),
  };
}

function gcPerMinute() {
  const minutes = new Map<number, Record<GcKind, { count: number; ms: number; maxMs: number }>>();

  for (const seen of gcSeen) {
    if (inHarnessSpan(seen.at)) continue;
    const minute = Math.floor(seen.at / 60_000);
    const empty = () => ({ count: 0, ms: 0, maxMs: 0 });

    const bucket = minutes.get(minute) ?? {
      [GC_KIND.MAJOR]: empty(),
      [GC_KIND.MINOR]: empty(),
      [GC_KIND.INCREMENTAL]: empty(),
      [GC_KIND.WEAK]: empty(),
    };

    const kind = bucket[seen.kind];
    kind.count += 1;
    kind.ms += seen.ms;
    kind.maxMs = Math.max(kind.maxMs, seen.ms);
    minutes.set(minute, bucket);
  }

  return [...minutes]
    .toSorted((one, other) => one[0] - other[0])
    .map(([minute, kinds]) => ({
      minute,
      phase: phaseAt(minute * 60_000),
      kinds: Object.fromEntries(
        Object.values(GC_KIND).map((kind) => [
          kind,
          { count: kinds[kind].count, ms: round(kinds[kind].ms), maxMs: round(kinds[kind].maxMs) },
        ]),
      ),
    }));
}

function startService() {
  const worker = new Worker(new URL("./host-load-service.ts", import.meta.url), {
    workerData: SERVICE,
  });

  const waiting = new Map<number, (message: ServiceMessage) => void>();
  let asks = 0;
  let readyFollowed: readonly string[] | undefined;
  let readyHeard: ((followed: readonly string[]) => void) | undefined;
  let countsHeard: ((message: ServiceMessage) => void) | undefined;

  let stopping = false;
  const failing = new Set<(cause: unknown) => void>();

  const stranded = (cause: unknown) => {
    if (stopping) return;
    const waiters = [...failing];

    failing.clear();
    waiting.clear();

    for (const fail of waiters) fail(cause);
  };

  worker.on("error", stranded);
  worker.on("exit", (code) => stranded(new Error(`the service worker exited with ${code}`)));

  worker.on("message", (message: ServiceMessage) => {
    switch (message.kind) {
      case SERVICE_SAYS.READY:
        readyFollowed = message.followed;
        readyHeard?.(message.followed);
        break;
      case SERVICE_SAYS.ANSWER:
        waiting.get(message.id)?.(message);
        waiting.delete(message.id);
        break;
      case SERVICE_SAYS.LOADED:
        countsHeard?.(message);
        break;
    }
  });

  const tell = (ask: ServiceAsk) => worker.postMessage(ask);

  const respond = (url: string, init: RequestInit): Promise<Response> =>
    new Promise((resolve, reject) => {
      failing.add(reject);
      asks += 1;
      const id = asks;
      const { signal } = init;

      signal?.addEventListener(
        "abort",
        () => {
          waiting.delete(id);
          failing.delete(reject);
          tell({ kind: SERVICE_HEARS.CANCEL, id });
          reject(signal.reason);
        },
        { once: true },
      );
      waiting.set(id, (message) => {
        if (message.kind !== SERVICE_SAYS.ANSWER) return;
        failing.delete(reject);
        resolve(
          new Response(message.body === "" ? null : message.body, {
            status: message.status,
            headers: { "content-type": "application/json" },
          }),
        );
      });
      tell({ kind: SERVICE_HEARS.ASK, id, url });
    });

  return {
    worker,
    layer: fakeHttpClientLayer(respond),
    ready: new Promise<readonly string[]>((resolve, reject) => {
      failing.add(reject);

      if (readyFollowed !== undefined) resolve(readyFollowed);
      readyHeard = resolve;
    }),
    stop: () => {
      stopping = true;

      return worker.terminate();
    },
    load: (on: boolean) => tell({ kind: SERVICE_HEARS.LOAD, on }),
    counts: () =>
      new Promise<ServiceMessage>((resolve, reject) => {
        failing.add(reject);
        countsHeard = resolve;
        tell({ kind: SERVICE_HEARS.COUNTS });
      }),
  };
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, Math.max(0, ms)));

const untilElapsed = (ms: number) => sleep(ms - elapsed());

function collected(): void {
  const gc = globalThis.gc;

  if (gc === undefined) return;
  gc();
  gc();
}

function snapshotAt(name: string): string | undefined {
  if (!flags.snapshots) return undefined;

  return aside(() => {
    collected();

    return v8.writeHeapSnapshot(`${flags.out.replace(/\.json$/u, "")}-${name}.heapsnapshot`);
  });
}

const WINDOW_FACTS = { fullScreen: false } as const;

const program = Effect.gen(function* () {
  const service = startService();
  yield* Effect.addFinalizer(() => Effect.promise(() => service.stop()));
  const followed = yield* Effect.promise(() => service.ready);
  const stateRoot = flags.state ?? mkdtempSync(path.join(tmpdir(), "host-load-"));

  if (flags.state === undefined) {
    yield* Effect.addFinalizer(() =>
      Effect.sync(() => rmSync(stateRoot, { recursive: true, force: true })),
    );
  } else {
    mkdirSync(stateRoot, { recursive: true });
  }

  const assemblyContext = yield* Layer.build(
    hostAssemblyLayer([]).pipe(
      Layer.provide(
        Layer.mergeAll(
          machineOver(stateRoot, { service: service.layer }),
          fixedAccountSource({ account: SIGNED_IN }),
          nodeSqliteDriverLayer,
          Layer.succeed(DrawsGaps, true),
          Layer.succeed(ReadsThreadsApart, true),
        ),
      ),
    ),
  );

  const assembly = Context.get(assemblyContext, HostAssemblyTag);
  const services: Context.Context<never> = yield* Effect.context();
  const run = <A>(effect: Effect.Effect<A>) => Effect.runPromiseWith(services)(effect);

  const state = new AppStateStore(
    initialAppState(
      {
        launch: { profile: RUN_PROFILE.IDLE, captureMode: false, fixtureMode: false },
        runMode: { requiresAccount: true, sendsNetwork: true },
        appVersion: "0.0.0-host-load",
        packaged: true,
        platform: "darwin",
      },
      false,
      hostCapabilities(assembly.concerns, ALL_CLIENT_CAPABILITIES),
    ),
    services,
  );

  const operator = yield* createOperatorClient({
    report: () => undefined,
    gateway: assembly.gateway,
    acts: assembly.acts,
    nodes: assembly.nodes,
    node: { openExternal: async () => undefined },
    state,
  });

  yield* Layer.build(hostStandingLayer.pipe(Layer.provide(Layer.succeedContext(assemblyContext))));
  yield* operator.start();

  const pushes = new WindowPushes<string>();
  const open = new Set<string>();

  const awaitingFirst = new Map<
    string,
    Map<number, { document: AppStateSnapshot; taskList: ReturnType<AppStateStore["taskList"]> }>
  >();

  const publish = () =>
    Effect.sync(() => {
      const taskList = state.taskList();

      for (const window of open) {
        const document = { ...state.snapshot(), window: WINDOW_FACTS };
        awaitingFirst.get(window)?.set(document.version, { document, taskList });
        pushes.pushState(window, document, taskList);
      }
    });

  yield* publishAppStateChanges(state, publish, () => undefined);

  const hold = <Key>(
    follow: { readonly hold: (key: Key) => Effect.Effect<void, never, Scope.Scope> },
    key: Key,
  ) => Effect.forkScoped(Effect.scoped(Effect.andThen(follow.hold(key), Effect.never)));

  for (const agentId of followed) {
    yield* hold(assembly.acts.AGENTS_TRANSCRIPT, { kind: TRANSCRIPT_KIND.AGENT, agentId });
  }

  yield* hold(assembly.acts.AGENTS_MANAGER_THREADS_FOLLOW, undefined);
  yield* hold(assembly.acts.VIEW_CHOICES_FOLLOW, undefined);

  const aborts = new AbortController();

  const openWindow = async (window: string) => {
    const openedAt = elapsed();
    const bootstrapStarted = performance.now();
    await run(operator.readBootstrap());
    const bootstrapMs = performance.now() - bootstrapStarted;
    const snapshot = { ...state.snapshot(), window: WINDOW_FACTS, taskList: state.taskList() };
    const stringifyStarted = performance.now();
    const asked = JSON.stringify(snapshot);
    const stringifyMs = performance.now() - stringifyStarted;

    const draw: FirstDraw = {
      window,
      openedAtS: round(openedAt / SECOND),
      bootstrapMs: round(bootstrapMs),
      requestAppState: {
        stringifyMs: round(stringifyMs),
        breakdown: aside(() => snapshotBreakdown(snapshot, Buffer.byteLength(asked))),
      },
    };

    firstDraws.push(draw);
    awaitingFirst.set(window, new Map());
    open.add(window);

    for await (const event of pushes.stream(window, aborts.signal)) {
      const started = performance.now();
      const text = JSON.stringify(event);
      const ms = performance.now() - started;
      const bytes = Buffer.byteLength(text);
      delivered.count += 1;
      delivered.bytes += bytes;
      delivered.stringifyMs += ms;
      delivered.largest = Math.max(delivered.largest, bytes);

      if (event.push !== PUSH.APP_STATE) continue;

      if (draw.firstPush === undefined) {
        const pushed = awaitingFirst.get(window)?.get(event.payload.version);
        awaitingFirst.delete(window);
        draw.firstPush = aside(() => {
          const replayStarted = performance.now();

          if (pushed !== undefined) {
            appStateDelivery(
              undefined,
              pushed.document,
              taskListDelivery(undefined, pushed.taskList, pushed.document.version),
            );
          }

          return {
            atS: round(elapsed() / SECOND),
            deliveryMs: round(performance.now() - replayStarted),
            stringifyMs: round(ms),
            breakdown: deliveryBreakdown(event.payload, bytes),
          };
        });
      } else if (bytes >= BIG_DELIVERY_BYTES) {
        bigDeliveries.push({
          window,
          atS: round(elapsed() / SECOND),
          stringifyMs: round(ms),
          breakdown: aside(() => deliveryBreakdown(event.payload, bytes)),
        });
      }
    }
  };

  const windowNames = Array.from({ length: PLAN.windows }, (_, index) => `window-${index + 1}`);

  const windowsOpen = (async () => {
    await untilElapsed(PLAN.windowsAtMs);
    await Promise.all(
      windowNames.map((window) =>
        openWindow(window).catch((cause: unknown) => {
          if (!aborts.signal.aborted) throw cause;
        }),
      ),
    );
  })();

  const sampling = setInterval(() => aside(sample), SAMPLE_EVERY_MS);
  const snapshots: Record<string, string | undefined> = {};
  let allocation: AllocationReport | undefined;

  const profiled = (async () => {
    await untilElapsed(PLAN.sampleAtMs);
    const session = new Session();
    session.connect();
    await session.post("HeapProfiler.enable");
    await session.post("HeapProfiler.startSampling", {
      samplingInterval: PLAN.samplingInterval,
      includeObjectsCollectedByMajorGC: true,
      includeObjectsCollectedByMinorGC: true,
    });
    const profileStarted = performance.now();
    await sleep(PLAN.sampleForMs);
    const stopped = aside(() => session.post("HeapProfiler.stopSampling"));
    const ms = performance.now() - profileStarted;
    const { profile } = await stopped;
    session.disconnect();
    allocation = aside(() => allocationReport(profile.head, ms));
  })();

  yield* Effect.promise(async () => {
    await untilElapsed(PLAN.settleMs);
    snapshots.start = snapshotAt("start");
    service.load(true);
    await untilElapsed(PLAN.settleMs + PLAN.loadMs / 2);
    snapshots.mid = snapshotAt("mid");
    await untilElapsed(PLAN.settleMs + PLAN.loadMs);
    service.load(false);
    snapshots.end = snapshotAt("end");
    await untilElapsed(PLAN.settleMs + PLAN.loadMs + PLAN.tailMs);
    aside(sample);
    clearInterval(sampling);
    clearInterval(loopTicks);
    await profiled;
  });

  const counts = yield* Effect.promise(() => service.counts());
  aborts.abort();
  yield* Effect.promise(() => windowsOpen);
  const held = state.snapshot();

  return {
    plan: { ...PLAN, service: SERVICE, followed },
    drawn: {
      tasks: held.tasks.listStatus,
      taskList: byKey(state.taskList()),
    },
    service: counts,
    samples,
    gcPerMinute: gcPerMinute(),
    loopMaxMs: Object.fromEntries(
      [...loopByPhase].map(([phase, histogram]) => [
        phase,
        { max: round(histogram.max / 1e6), p99: round(histogram.percentile(99) / 1e6) },
      ]),
    ),
    deliveries: {
      count: delivered.count,
      megabytes: megabytes(delivered.bytes),
      stringifyMs: round(delivered.stringifyMs),
      largestMB: megabytes(delivered.largest),
    },
    firstDraws,
    bigDeliveries,
    allocation,
    snapshots,
  };
});

type Report = Effect.Success<typeof program>;

function table(rows: readonly (readonly (string | number)[])[]): string {
  const widths =
    rows[0]?.map((_, column) => Math.max(...rows.map((row) => String(row[column]).length))) ?? [];

  return rows
    .map((row) => row.map((cell, column) => String(cell).padStart(widths[column] ?? 0)).join("  "))
    .join("\n");
}

function topBytes(record: Readonly<Record<string, number>>, count = 8): string {
  const entries = Object.entries(record);

  if (entries.length === 0) return "-";

  return entries
    .slice(0, count)
    .map(([key, bytes]) => `${key} ${round(bytes / 1024, 0)} kB`)
    .join(", ");
}

function printed(report: Report): string {
  const lines: string[] = [];
  lines.push("== heap timeline (MB) ==");
  lines.push(
    table([
      ["t(s)", "phase", "used", "total", "rss", "old", "large", "new", "loopMax", "pushes", "kB"],
      ...report.samples.map((one) => [
        one.t,
        one.phase,
        one.heapUsedMB,
        one.heapTotalMB,
        one.rssMB,
        one.oldSpaceMB,
        one.largeObjectMB,
        one.newSpaceMB,
        one.loopMaxMs,
        one.deliveries,
        one.deliveredKB,
      ]),
    ]),
  );
  lines.push("", "== GC per minute (count / ms / max ms) ==");
  lines.push(
    table([
      ["min", "phase", "major", "incremental", "minor"],
      ...report.gcPerMinute.map((minute) => {
        const cell = (kind: GcKind) => {
          const seen = minute.kinds[kind];

          return seen === undefined ? "-" : `${seen.count} / ${seen.ms} / ${seen.maxMs}`;
        };

        return [
          minute.minute,
          minute.phase,
          cell(GC_KIND.MAJOR),
          cell(GC_KIND.INCREMENTAL),
          cell(GC_KIND.MINOR),
        ];
      }),
    ]),
  );
  lines.push("", "== event loop delay by phase (ms) ==");

  for (const [phase, loop] of Object.entries(report.loopMaxMs)) {
    lines.push(`${phase}: max ${loop.max}, p99 ${loop.p99}`);
  }

  lines.push("", "== first draw per window ==");

  const described = (indent: string, breakdown: Breakdown) => [
    `${indent}entries: ${topBytes(breakdown.entries)}`,
    `${indent}moved: ${topBytes(breakdown.moved)}`,
    `${indent}taskList: ${topBytes(breakdown.taskList)}`,
    `${indent}transcripts by holder: ${topBytes(breakdown.transcripts, 12)}`,
  ];

  for (const draw of report.firstDraws) {
    const asked = draw.requestAppState;
    lines.push(
      `${draw.window} opened at ${draw.openedAtS}s, readBootstrap ${draw.bootstrapMs} ms`,
      `  requestAppState: ${megabytes(asked.breakdown.totalBytes)} MB, JSON.stringify ${asked.stringifyMs} ms`,
      ...described("    ", asked.breakdown),
    );

    if (draw.firstPush !== undefined) {
      const push = draw.firstPush;
      lines.push(
        `  first push at ${push.atS}s: ${megabytes(push.breakdown.totalBytes)} MB, appStateDelivery+taskListDelivery replayed ${push.deliveryMs} ms, JSON.stringify ${push.stringifyMs} ms`,
        ...described("    ", push.breakdown),
      );
    }
  }

  lines.push(
    "",
    `deliveries: ${report.deliveries.count}, ${report.deliveries.megabytes} MB, stringify ${report.deliveries.stringifyMs} ms, largest ${report.deliveries.largestMB} MB`,
  );

  for (const big of report.bigDeliveries.slice(0, 6)) {
    lines.push(
      `  ${big.window} at ${big.atS}s: ${megabytes(big.breakdown.totalBytes)} MB, JSON.stringify ${big.stringifyMs} ms`,
      ...described("    ", big.breakdown),
    );
  }

  if (report.allocation !== undefined) {
    const { allocation } = report;
    lines.push(
      "",
      `== allocation: ${allocation.totalMbPerSecond} MB/s over ${round(allocation.seconds)} s ==`,
    );

    for (const [title, rows] of [
      ["by nearest repository frame", allocation.byRepoFrame],
      ["by repository frame path", allocation.byRepoPath],
      ["by allocating frame", allocation.bySelfFrame],
    ] as const) {
      lines.push(`-- ${title} --`);

      for (const row of rows) {
        lines.push(
          `${String(row.mbPerSecond).padStart(6)} MB/s ${String(row.share).padStart(5)}%  ${row.site}`,
        );
      }
    }
  }

  return lines.join("\n");
}

const report = await Effect.runPromise(Effect.scoped(program));

writeFileSync(flags.out, JSON.stringify(report, null, 1));

process.stdout.write(`${printed(report)}\n\nwritten to ${flags.out}\n`);

process.exit(0);
