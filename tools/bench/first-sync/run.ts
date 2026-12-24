import { fork } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { cpus, tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { Worker } from "node:worker_threads";
import { loadPlaywright } from "../../polish/playwright.ts";
import { builtPage } from "../web-launch/build-page.ts";
import {
  accountAt,
  type FirstSync,
  type MainProcessAsk,
  REPLICA,
  type Replica,
} from "./account.ts";
import type { ServiceOptions, ServiceReady } from "./service.ts";

const AGREES_WITHIN = 0.1;

const LONG_MS = 100;

const RUN_TIMEOUT_MS = 360_000;

const PLACEMENT = { WINDOW: "window", MAIN: "main process" } as const;

type PlacementName = (typeof PLACEMENT)[keyof typeof PLACEMENT];

interface Page {
  goto(url: string): Promise<void>;
  evaluate<Result>(script: string): Promise<Result>;
  waitForFunction(script: string): Promise<void>;
}

interface Playwright {
  chromium: {
    launchPersistentContext(
      dir: string,
      options: { headless: boolean },
    ): Promise<{ newPage(): Promise<Page>; close(): Promise<void> }>;
  };
}

interface Esbuild {
  build(options: {
    readonly entryPoints: readonly string[];
    readonly entryNames: string;
    readonly outdir: string;
    readonly outExtension: Readonly<Record<string, string>>;
    readonly bundle: boolean;
    readonly format: "esm";
    readonly platform: "node";
    readonly logLevel: "error";
    readonly banner: { readonly js: string };
  }): Promise<void>;
}

const METRICS = [
  ["firstListMs", "time to first task list"],
  ["firstSyncMs", "first sync"],
  ["longestBlockMs", "longest block"],
  ["longestBlockBeforeListMs", "longest block before the list"],
  ["blockedOver100Ms", "time in blocks over 100 ms"],
  ["blocksOver100", "blocks over 100 ms (count)"],
] as const satisfies readonly (readonly [keyof FirstSync, string])[];

const HELD_TO = ["firstListMs", "firstSyncMs", "longestBlockMs"] as const;

const here = path.dirname(fileURLToPath(import.meta.url));
const repositoryRoot = path.resolve(here, "../../..");

const { values } = parseArgs({
  args: process.argv.slice(2).filter((each) => each !== "--"),
  options: {
    runs: { type: "string", default: "3" },
    launches: { type: "string", default: "7" },
    scale: { type: "string", default: "1" },
    latency: { type: "string", default: "0" },
    out: { type: "string", default: path.join(repositoryRoot, "artifacts/first-sync") },
  },
});

function positive(name: "runs" | "launches" | "scale"): number {
  const value = Number(values[name]);

  if (!Number.isFinite(value) || value <= 0) throw new Error(`--${name} must be above 0`);

  return value;
}

const RUNS = positive("runs");
const LAUNCHES = positive("launches");
const size = accountAt(positive("scale"));
const latencyMs = Number(values.latency);

function say(line: string): void {
  process.stdout.write(`${line}\n`);
}

function median(numbers: readonly number[]): number {
  const sorted = numbers.toSorted((left, right) => left - right);
  const middle = sorted.length / 2;

  return ((sorted[Math.ceil(middle) - 1] ?? 0) + (sorted[Math.floor(middle)] ?? 0)) / 2;
}

async function builtMainProcess(outDir: string): Promise<string> {
  const fromWeb = createRequire(path.join(repositoryRoot, "apps/web/package.json"));

  // SAFETY: the web app's esbuild package's main export is the module `Esbuild` names.
  const esbuild = fromWeb("esbuild") as Esbuild;

  await esbuild.build({
    entryPoints: [
      path.join(here, "main-process.ts"),
      path.join(repositoryRoot, "tools/busy-account/kept-sqlite-thread.ts"),
    ],
    entryNames: "[name]",
    outdir: outDir,
    outExtension: { ".js": ".mjs" },
    bundle: true,
    format: "esm",
    platform: "node",
    logLevel: "error",
    banner: {
      js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);',
    },
  });

  return path.join(outDir, "main-process.mjs");
}

function serviceStarted(dist: string): Promise<ServiceReady & { stop: () => Promise<number> }> {
  const worker = new Worker(new URL("./service.ts", import.meta.url), {
    workerData: { size, dist, latencyMs } satisfies ServiceOptions,
    execArgv: ["--import", "tsx"],
  });

  return new Promise((resolve, reject) => {
    worker.once("error", reject);
    worker.once("message", (ready: ServiceReady) =>
      resolve({ ...ready, stop: () => worker.terminate() }),
    );
  });
}

async function inWindow(
  playwright: Playwright,
  origin: string,
  replica: Replica,
): Promise<FirstSync> {
  const profile = mkdtempSync(path.join(tmpdir(), "first-sync-window-"));
  const context = await playwright.chromium.launchPersistentContext(profile, { headless: true });

  try {
    const page = await context.newPage();
    await page.goto(origin);
    await page.waitForFunction('"firstSync" in window');

    return await page.evaluate<FirstSync>(
      `window.firstSync(${JSON.stringify(size)}, ${JSON.stringify(replica)})`,
    );
  } finally {
    await context.close();
    rmSync(profile, { recursive: true, force: true });
  }
}

function inMainProcess(entry: string, origin: string, replica: Replica): Promise<FirstSync> {
  return new Promise((resolve, reject) => {
    const child = fork(
      entry,
      [JSON.stringify({ origin, replica, size } satisfies MainProcessAsk)],
      {
        timeout: RUN_TIMEOUT_MS,
      },
    );

    let synced: FirstSync | undefined;

    child.once("message", (said) => {
      // SAFETY: `main-process.ts` sends the `FirstSync` it measured and nothing else.
      synced = said as FirstSync;
    });
    child.once("error", reject);
    child.once("close", (code) => {
      if (code === 0 && synced !== undefined) resolve(synced);
      else reject(new Error(`the main process ended (${code}) unmeasured`));
    });
  });
}

interface Cell {
  readonly placement: PlacementName;
  readonly replica: Replica;
  readonly runs: FirstSync[][];
}

function mediansOf(launches: readonly FirstSync[]) {
  // SAFETY: one entry is made for each metric, and `METRICS` names every key of the record.
  return Object.fromEntries(
    METRICS.map(([metric]) => [metric, median(launches.map((launch) => launch[metric]))]),
  ) as Record<(typeof METRICS)[number][0], number>;
}

function summaryOf({ placement, replica, runs }: Cell) {
  const eachRun = runs.map(mediansOf);

  const spread = Object.fromEntries(
    HELD_TO.map((metric) => {
      const held = eachRun.map((run) => run[metric]);

      return [metric, (Math.max(...held) - Math.min(...held)) / median(held)];
    }),
  );

  return {
    placement,
    replica,
    overall: mediansOf(runs.flat()),
    eachRun,
    spread,
    agrees: Object.values(spread).every((share) => share <= AGREES_WITHIN),
    stalls: runs.flat().some((launch) => launch.longestBlockMs > LONG_MS),
  };
}

const playwright = loadPlaywright<Playwright>();
const built = mkdtempSync(path.join(tmpdir(), "first-sync-built-"));

try {
  const dist = path.join(built, "page");

  const [mainProcess] = await Promise.all([
    builtMainProcess(path.join(built, "main")),
    builtPage(repositoryRoot, dist, "first-sync"),
  ]);

  const service = await serviceStarted(dist);

  say(
    `${size.tasks} tasks, ${size.agents} agents, ${size.inboxOpen + size.inboxSettled} Inbox threads: ${service.pages} pages, ${(service.bytes / 1e6).toFixed(1)} MB`,
  );

  const cells: readonly Cell[] = Object.values(REPLICA).flatMap((replica) =>
    Object.values(PLACEMENT).map((placement) => ({ placement, replica, runs: [] })),
  );

  for (let run = 0; run < RUNS; run += 1) {
    for (const cell of cells) cell.runs.push([]);

    for (let launch = 0; launch < LAUNCHES; launch += 1) {
      for (const cell of cells) {
        const synced =
          cell.placement === PLACEMENT.WINDOW
            ? await inWindow(playwright, service.origin, cell.replica)
            : await inMainProcess(mainProcess, service.origin, cell.replica);

        cell.runs[run]?.push(synced);
        say(
          `run ${run + 1}.${launch + 1} ${cell.placement}, ${cell.replica}: list ${synced.firstListMs.toFixed(0)} ms, sync ${synced.firstSyncMs.toFixed(0)} ms, longest block ${synced.longestBlockMs.toFixed(0)} ms`,
        );
      }
    }
  }

  await service.stop();
  const summaries = cells.map(summaryOf);

  for (const { placement, replica, overall, spread, agrees, stalls } of summaries) {
    say(`\n${placement}, replica ${replica}`);

    for (const [metric, words] of METRICS) {
      say(`  ${words.padEnd(32)}${overall[metric].toFixed(0).padStart(8)}`);
    }

    say(
      `  runs ${agrees ? "agree" : "DISAGREE"} within ${AGREES_WITHIN * 100}%: ${Object.entries(
        spread,
      )
        .map(([metric, share]) => `${metric} ${(share * 100).toFixed(1)}%`)
        .join(", ")}`,
    );
    say(`  blocks for more than ${LONG_MS} ms at a time: ${stalls ? "yes" : "no"}`);
  }

  mkdirSync(values.out, { recursive: true });
  const written = path.join(values.out, "first-sync.json");

  writeFileSync(
    written,
    JSON.stringify(
      {
        measuredAt: new Date().toISOString(),
        machine: { cpu: cpus()[0]?.model, cores: cpus().length, node: process.version },
        size,
        latencyMs,
        pages: service.pages,
        bytes: service.bytes,
        summaries,
        launches: cells,
      },
      null,
      1,
    ),
  );
  say(`\nwritten to ${written}`);
} finally {
  rmSync(built, { recursive: true, force: true });
}
