import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
} from "node:fs";
import { createServer, type IncomingMessage, type Server } from "node:http";
import { createRequire } from "node:module";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { Array as Arr } from "effect";

const LABEL = /^[\w-]+$/;

const LONG_FRAME_MS = 50;

const BUILD_HEAP_MB = 6_500;

const LAUNCH_TIMEOUT_MS = 30_000;

const FIRST_USABLE = "window.first_usable";

const REPORT_PATH = "/__panel-launch";

const QUIET_MS = 2_000;

const SETTLE_DEADLINE_MS = 15_000;

const CONTENT_TYPES = new Map([
  [".html", "text/html"],
  [".js", "text/javascript"],
  [".css", "text/css"],
  [".wasm", "application/wasm"],
  [".json", "application/json"],
  [".svg", "image/svg+xml"],
  [".woff2", "font/woff2"],
]);

const REPORTER = `<script>(() => {
  const frames = [];
  let lcp = null;
  new PerformanceObserver((list) => { for (const entry of list.getEntries()) frames.push({ start: entry.startTime, duration: entry.duration, script: [...entry.scripts].sort((a, b) => b.duration - a.duration).map((s) => s.invokerType + " " + (s.sourceFunctionName || s.invoker)).at(0) ?? "" }); }).observe({ type: "long-animation-frame", buffered: true });
  new PerformanceObserver((list) => { for (const entry of list.getEntries()) lcp = entry.startTime; }).observe({ type: "largest-contentful-paint", buffered: true });
  const usableAt = () => performance.getEntriesByName("${FIRST_USABLE}").at(0)?.startTime ?? null;
  const report = (settled) => fetch("${REPORT_PATH}", { method: "POST", body: JSON.stringify({ settled, frames, lcp, firstContentfulPaint: performance.getEntriesByName("first-contentful-paint").at(0)?.startTime ?? null, firstUsable: usableAt() }) });
  const settle = () => {
    const usable = usableAt();
    const busyUntil = Math.max(usable ?? 0, ...frames.map((frame) => frame.start + frame.duration));
    if (usable !== null && performance.now() - busyUntil > ${QUIET_MS}) report(true);
    else if (performance.now() > ${SETTLE_DEADLINE_MS}) report(false);
    else setTimeout(settle, 250);
  };
  setTimeout(settle, 250);
})();</script>`;

interface Frame {
  readonly start: number;
  readonly duration: number;
  readonly script: string;
}

interface Launch {
  readonly settled: boolean;
  readonly frames: readonly Frame[];
  readonly lcp: number | null;
  readonly firstContentfulPaint: number | null;
  readonly firstUsable: number | null;
}

interface Build {
  readonly label: string;
  readonly root: string;
  readonly dist: string;
  readonly launches: Launch[];
  origin: string;
  waiting?: (launch: Launch) => void;
}

interface Playwright {
  readonly chromium: { executablePath(): string };
}

const here = path.dirname(fileURLToPath(import.meta.url));
const repositoryRoot = path.resolve(here, "../../..");

const { values } = parseArgs({
  args: process.argv.slice(2).filter((each) => each !== "--"),
  options: {
    build: { type: "string", multiple: true },
    route: { type: "string", default: "/personal/task/42?fixture=tasks-transcript" },
    runs: { type: "string", default: "10" },
    warm: { type: "string", default: "1" },
    frames: { type: "boolean", default: false },
    work: { type: "string", default: path.join(tmpdir(), "web-launch-panel") },
    "build-only": { type: "string", multiple: true },
  },
});

function say(line: string): void {
  process.stdout.write(`${line}\n`);
}

function labeled(flags: readonly string[]): Map<string, string> {
  return new Map(
    flags.map((flag) => {
      const at = flag.indexOf("=");
      const label = flag.slice(0, at);

      if (at < 1 || !LABEL.test(label)) {
        throw new Error(
          `expected label=checkout with a label of letters, digits, _ and -, got ${flag}`,
        );
      }

      return [label, path.resolve(repositoryRoot, flag.slice(at + 1))];
    }),
  );
}

function chromePath(): string {
  const require = createRequire(import.meta.url);

  try {
    // SAFETY: the playwright package's main export is the module `Playwright` names.
    return (require("playwright") as Playwright).chromium.executablePath();
  } catch {
    const root = spawnSync("npm", ["root", "-g"], { encoding: "utf8" }).stdout.trim();

    // SAFETY: the global playwright package's main export is the module `Playwright` names.
    return (require(path.join(root, "playwright")) as Playwright).chromium.executablePath();
  }
}

async function buildApp(root: string, outDir: string): Promise<void> {
  const web = path.join(root, "apps/web");
  const fromWeb = createRequire(path.join(web, "package.json"));
  const vite = await import(pathToFileURL(fromWeb.resolve("vite")).href);

  await vite.build({
    configFile: path.join(web, "vite.config.ts"),
    configLoader: "runner",
    root: web,
    logLevel: "error",
    define: { "import.meta.env.DEV": "true" },
    plugins: [
      {
        name: "app-page-only",
        config(config: {
          build: { rolldownOptions?: { input: unknown }; rollupOptions?: { input: unknown } };
        }) {
          const options = config.build.rolldownOptions ?? config.build.rollupOptions;

          if (options === undefined) throw new Error("The web build names no input to narrow");
          options.input = { app: path.join(web, "app.html") };
        },
      },
    ],
    build: { outDir, emptyOutDir: true, sourcemap: false, reportCompressedSize: false },
  });
}

function builtInChild(root: string, outDir: string): void {
  const built = spawnSync(
    process.execPath,
    [
      `--max-old-space-size=${BUILD_HEAP_MB}`,
      fileURLToPath(import.meta.url),
      "--build-only",
      root,
      "--build-only",
      outDir,
    ],
    { stdio: "inherit" },
  );

  if (built.status !== 0) throw new Error(`building ${root}'s web app failed`);
}

function withReporter(html: string): string {
  if (!html.includes("<head>")) throw new Error("app.html has no <head> to put the reporter in");

  return html.replace("<head>", `<head>${REPORTER}`);
}

function launchOf(text: string): Launch | undefined {
  try {
    // SAFETY: the page's reporter posts the JSON `Launch` names; its settled flag and frames are checked below.
    const launch = JSON.parse(text) as Partial<Launch> | null;

    if (!Arr.isArray(launch?.frames) || launch.settled === undefined) return undefined;

    // SAFETY: a report with its settled flag and frames is the reporter's whole `Launch`.
    return launch as Launch;
  } catch {
    return undefined;
  }
}

function servedFile(dist: string, asked: string, navigation: boolean): string | undefined {
  const file = path.join(dist, asked);

  const found =
    existsSync(file) &&
    statSync(file).isFile() &&
    realpathSync(file).startsWith(`${realpathSync(dist)}${path.sep}`);

  if (found) return file;

  return navigation ? path.join(dist, "app.html") : undefined;
}

function body(request: IncomingMessage): Promise<string> {
  return new Promise((resolve) => {
    let text = "";
    request.on("data", (chunk) => {
      text += chunk;
    });
    request.on("end", () => resolve(text));
  });
}

function served(build: Build): Promise<Server> {
  const server = createServer(async (request, response) => {
    const asked = new URL(request.url ?? "/", "http://localhost").pathname;

    if (asked === REPORT_PATH) {
      const launch = launchOf(await body(request));
      response.writeHead(launch === undefined ? 400 : 204).end();

      if (launch !== undefined) build.waiting?.(launch);

      return;
    }

    const file = servedFile(
      build.dist,
      asked,
      request.headers.accept?.includes("text/html") === true,
    );

    if (file === undefined) {
      response.writeHead(404).end();

      return;
    }

    const bytes = readFileSync(file);

    response.writeHead(200, {
      "content-type": CONTENT_TYPES.get(path.extname(file)) ?? "application/octet-stream",
    });
    response.end(file.endsWith("app.html") ? withReporter(bytes.toString()) : bytes);
  });

  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      // SAFETY: a server listening on a TCP port answers its address as an AddressInfo.
      build.origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
      resolve(server);
    });
  });
}

function closed(browser: ChildProcess): Promise<void> {
  return new Promise((resolve) => {
    if (browser.exitCode !== null || browser.signalCode !== null) {
      resolve();

      return;
    }

    browser.once("exit", () => resolve());
    browser.kill();
  });
}

async function launched(chrome: string, build: Build, profileDir: string): Promise<Launch> {
  const reported = new Promise<Launch>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`${build.label} never reported`)),
      LAUNCH_TIMEOUT_MS,
    );

    build.waiting = (launch) => {
      clearTimeout(timer);
      resolve(launch);
    };
  });

  const browser = spawn(
    chrome,
    [
      "--headless=new",
      ...(process.getuid?.() === 0 ? ["--no-sandbox"] : []),
      "--disable-gpu",
      "--no-first-run",
      "--window-size=1440,900",
      `--user-data-dir=${profileDir}`,
      `${build.origin}${values.route}`,
    ],
    { stdio: "ignore" },
  );

  const ended = new Promise<never>((_, reject) => {
    browser.once("error", reject);
    browser.once("exit", (code) =>
      reject(new Error(`Chrome quit (${code}) before ${build.label} reported`)),
    );
  });

  ended.catch(() => undefined);

  try {
    return await Promise.race([reported, ended]);
  } finally {
    build.waiting = undefined;
    await closed(browser);
  }
}

function percentile(numbers: readonly number[], fraction: number): number {
  const sorted = [...numbers].sort((left, right) => left - right);

  return sorted[Math.max(0, Math.ceil(sorted.length * fraction) - 1)] ?? Number.NaN;
}

function column(name: string, numbers: readonly (number | null)[]): string {
  const known = numbers.filter((each) => each !== null);
  const missing = numbers.length - known.length;
  const shown = `${name}: p50 ${percentile(known, 0.5).toFixed(0)} ms, p90 ${percentile(known, 0.9).toFixed(0)} ms`;

  return missing > 0 ? `${shown} (${missing} launches never said it)` : shown;
}

function reported(build: Build): void {
  const unsettled = build.launches.filter((launch) => !launch.settled).length;
  const launches = build.launches.filter((launch) => launch.settled);

  const long = launches.map((launch) =>
    launch.frames.filter((frame) => frame.duration >= LONG_FRAME_MS),
  );

  say(`\n${build.label} (${launches.length} launches)`);

  if (launches.length === 0) {
    say(`  no launch settled, so there is nothing to report`);

    return;
  }

  if (unsettled > 0) {
    say(
      `  ${unsettled} launches never said ${FIRST_USABLE} and settled within ${SETTLE_DEADLINE_MS} ms, and are left out: a checkout from before the panel marked it never does`,
    );
  }

  say(
    `  ${column(
      "first contentful paint",
      launches.map((launch) => launch.firstContentfulPaint),
    )}`,
  );
  say(
    `  ${column(
      "largest contentful paint",
      launches.map((launch) => launch.lcp),
    )}`,
  );
  say(
    `  ${column(
      FIRST_USABLE,
      launches.map((launch) => launch.firstUsable),
    )}`,
  );
  say(
    `  ${column(
      "longest frame",
      long.map((frames) => Math.max(0, ...frames.map((frame) => frame.duration))),
    )}`,
  );
  say(
    `  ${column(
      `time in frames over ${LONG_FRAME_MS} ms`,
      long.map((frames) => frames.reduce((sum, frame) => sum + frame.duration, 0)),
    )}`,
  );
  say(
    `  frames over ${LONG_FRAME_MS} ms: p50 ${percentile(
      long.map((frames) => frames.length),
      0.5,
    )}, p90 ${percentile(
      long.map((frames) => frames.length),
      0.9,
    )}`,
  );

  if (!values.frames) return;

  for (const frames of long) {
    say(
      `    ${frames.map((frame) => `${frame.duration.toFixed(0)} ms @${frame.start.toFixed(0)} ${frame.script}`).join(" | ")}`,
    );
  }
}

function wholeNumber(name: string, written: string): number {
  const number = Number(written);

  if (!Number.isInteger(number) || number < 0)
    throw new Error(`--${name} must be a whole number, not ${written}`);

  return number;
}

async function main(): Promise<void> {
  const [buildRoot, buildOut] = values["build-only"] ?? [];

  if (buildRoot !== undefined && buildOut !== undefined) {
    await buildApp(buildRoot, buildOut);

    return;
  }

  const warm = wholeNumber("warm", values.warm);
  const runs = wholeNumber("runs", values.runs);
  const checkouts = labeled(values.build ?? ["here=."]);

  mkdirSync(path.resolve(values.work), { recursive: true });
  const work = mkdtempSync(path.join(path.resolve(values.work), "run-"));
  const servers: Server[] = [];

  try {
    const builds: Build[] = [...checkouts].map(([label, root]) => ({
      label,
      root,
      dist: path.join(work, label, "dist"),
      launches: [],
      origin: "",
    }));

    for (const build of builds) {
      say(`building ${build.label} from ${build.root}`);
      builtInChild(build.root, build.dist);
    }

    for (const build of builds) servers.push(await served(build));
    const chrome = chromePath();

    for (let round = 0; round < warm + runs; round++) {
      for (const build of builds) {
        const profileDir = path.join(work, build.label, `profile-${round}`);
        const launch = await launched(chrome, build, profileDir);
        rmSync(profileDir, { recursive: true, force: true });

        if (round >= warm) build.launches.push(launch);
      }
    }

    for (const build of builds) reported(build);
  } finally {
    for (const server of servers) server.close();
    rmSync(work, { recursive: true, force: true });
  }
}

await main();
